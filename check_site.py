"""Check static files and subpath-safe links without third-party packages."""
import json,re,sys
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlparse,unquote

ROOT=Path(__file__).resolve().parent
DIST=ROOT/'docs'
errors=[];files=0;images=0
class Inspect(HTMLParser):
    def __init__(self,path):
        super().__init__(convert_charrefs=True);self.path=path;self.lang=False;self.canonical=False;self.title=False;self.main=False
    def handle_starttag(self,tag,attrs):
        global images
        a=dict(attrs)
        if tag=='html':self.lang=a.get('lang')=='zh-CN'
        if tag=='title':self.title=True
        if tag=='main':self.main=True
        if tag=='link' and a.get('rel')=='canonical':self.canonical=True
        if tag=='img':
            images+=1
            if not a.get('alt'):errors.append(f'{self.path}: image missing alt')
        for key in ['href','src']:
            value=a.get(key,'');u=urlparse(value)
            if not value or value.startswith('#') or u.scheme or u.netloc:continue
            if value.startswith('/'):
                errors.append(f'{self.path}: root absolute path {value}');continue
            target=(self.path.parent/unquote(u.path)).resolve()
            if not target.is_relative_to(DIST.resolve()):errors.append(f'{self.path}: escaped dist {value}')
            elif not target.exists():errors.append(f'{self.path}: missing {value}')

for path in DIST.rglob('*.html'):
    files+=1;content=path.read_text(encoding='utf-8');p=Inspect(path);p.feed(content)
    for field in ['title']:
        if not getattr(p,field):errors.append(f'{path}: missing {field}')
    if path.name!='404.html':
        for field in ['lang','canonical','main']:
            if not getattr(p,field):errors.append(f'{path}: missing {field}')
    if re.search(r'[A-Za-z]:[/\\]Users[/\\]',content):errors.append(f'{path}: local user path exposed')
    if 'sync.js' in content:errors.append(f'{path}: sync.js loaded in static site')
bank=json.loads((DIST/'practice'/'bank.json').read_text(encoding='utf-8'))
actuarial_src=(DIST/'actuarial'/'bank.js').read_text(encoding='utf-8').strip()
am=json.loads(actuarial_src.removeprefix('window.AM_QUESTIONS = ').removesuffix(';'))
paper=[q for q in am if q.get('collection')=='paper']
# Independent transcription of the supplied key. Keep errata visible to readers.
paper_key='DECBC EDCDC CDDEA CABBE DAEBD ACDEC DCBCB BDACE'.replace(' ','')
if len(paper)!=len(paper_key):errors.append('Incomplete practice paper')
for i,(q,letter) in enumerate(zip(paper,paper_key),1):
    if q['id']!=3400+i or q.get('originalAnswer')!='ABCDE'.index(letter) or len(q['options'])!=5:
        errors.append(f'Paper {i}: original answer, order or choice count changed')
    if q['answer']!=q.get('originalAnswer') and '原答案' not in q['pitfall']:
        errors.append(f'Paper {i}: missing explanation for adjusted key')
notes=(DIST/'actuarial/notes.html').read_text(encoding='utf8')
for index,module in enumerate(dict.fromkeys(q['module'] for q in am),1):
    if f'id="m{index}"' not in notes or 'index.html?module='+module+'#am-library' not in unquote(notes):
        errors.append('Missing topic in revision guide: '+module)
if not (DIST/'assets/am-mortality.svg').is_file():errors.append('Missing paper figure')
ids=json.loads((ROOT/'comment-service'/'question-ids.json').read_text(encoding='utf-8'))
if ids!={'ids':[q['id'] for q in bank['questions']],'am':[q['id'] for q in am]}:
    errors.append('Question discussion IDs do not match both practice banks')
if set(ids['ids']) & set(ids['am']):errors.append('Overlapping question identifiers')
answers=json.loads((ROOT/'comment-service'/'exam-answers.json').read_text(encoding='utf8'))
if answers!={str(q['id']):q['answer'] for q in bank['questions']+am}:errors.append('Stale exam grading manifest')
for q in am:
    if f'../actuarial/index.html?question={q["id"]}"' not in (DIST/'questions'/f'{q["id"]}.html').read_text(encoding='utf8'):
        errors.append(f'Incorrect actuarial question link {q["id"]}')
for path in ['index.html','probability.html','reports.html','practice/index.html','practice/exam.html','actuarial/index.html','actuarial/exam.html']:
    doc=(DIST/path).read_text(encoding='utf8')
    if 'data-study-account' not in doc or 'assets/account.js?' not in doc:errors.append('Missing shared account on '+path)
    if path=='reports.html':
        if 'noindex' not in doc:errors.append('Report page missing noindex')
        order=[doc.find(name+'?v=') for name in ('account.js','am-exam-core.js','study-report-core.js','actuarial/bank.js','study-report.js')]
        if min(order)<0 or order!=sorted(order):errors.append('Missing or misordered report scripts')
    if path.startswith(('actuarial/','practice/')):
        for name in ('answer-feedback.js','answer-feedback.css'):
            if name+'?v=' not in doc:errors.append('Missing '+name+' on '+path)
    if path.startswith('practice/'):
        sequence = ['account.js','am-exam-core.js','vault.js']
        sequence += ['probability-shared.js','prob-exam.js','am-exam.js'] if path.endswith('/exam.html') else ['app.js']
        order = [doc.find(name+'?v=') for name in sequence]
        if min(order)<0 or order!=sorted(order):errors.append('Missing or misordered probability scripts on '+path)
    if path.startswith('actuarial/'):
        if 'vault.js' in doc:errors.append('Unexpected key gate on actuarial course')
        entry = 'am.js' if path.endswith('/index.html') else 'am-exam.js'
        sequence = [doc.find('/'+name+'?v=') for name in ('account.js','bank.js','am-exam-core.js','am-progress.js',entry)]
        if min(sequence)<0 or sequence!=sorted(sequence):errors.append('Missing or misordered study scripts on '+path)
home=(DIST/'index.html').read_text(encoding='utf8')
for target in ['reports.html','practice/index.html','practice/exam.html','probability.html#knowledge-map','actuarial/index.html','actuarial/notes.html','actuarial/exam.html']:
    if f'href="{target}"' not in home:errors.append('Missing home navigation to '+target)
for name in ('am-coast.svg','prob-hills.svg'):
    if not (DIST/'assets'/name).is_file():errors.append('Missing course illustration '+name)
math=json.loads((DIST/'practice'/'math-map.json').read_text(encoding='utf-8'))
missing_math=[]
for q in bank['questions']:
    if not (DIST/'questions'/f'{q["id"]:03d}.html').exists():errors.append(f'Question {q["id"]}: no detail page')
    else:
        entry=(DIST/'questions'/f'{q["id"]:03d}.html').read_text(encoding='utf-8')
        if 'id="practice-entry"' not in entry or 'noindex,follow' not in entry:errors.append(f'Question {q["id"]}: missing guarded practice entry')
        if any(marker in entry for marker in ['class="stem"','class="choices"','class="answer"','class="steps"']):errors.append(f'Question {q["id"]}: static answer bypass')
    for text in [q['stem'],*q['options'],*q['steps'],q['pitfall']]:
        for formula in re.findall(r'\$([^$]+)\$',text):
            if formula not in math:missing_math.append({'id':q['id'],'formula':formula})
            elif not (DIST/'practice'/math[formula]['src']).exists():errors.append(f'Question {q["id"]}: missing SVG')
if missing_math:errors.append(f'{len(missing_math)} formula occurrences missing SVG mapping')
for file in DIST.rglob('*'):
    if file.is_file() and file.suffix.lower() in ['.pdf','.apk','.sqlite','.db','.jks','.keystore','.pem','.p12']:errors.append(f'Unexpected private/binary asset: {file}')
app=(DIST/'practice'/'app.js').read_text(encoding='utf-8')
for misleading in ['登录后可同步到其他设备','连接服务器并登录后','旧版备份先导入游客区']:
    if misleading in app:errors.append('Static app misleading claim: '+misleading)
report={'htmlFiles':files,'questions':len(bank['questions']),'actuarial':len(am),'formulaImages':images,'missingFormulaMappings':missing_math,'errors':errors}
(ROOT/'qa-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({k:v for k,v in report.items() if k!='missingFormulaMappings'},ensure_ascii=False,indent=2))
sys.exit(bool(errors))
