"""Build the public static study site; Python standard library only."""
from __future__ import annotations
import argparse, collections, datetime, hashlib, html, json, re, shutil
from pathlib import Path
from urllib.parse import quote, urlparse
from tools.knowledge_map import render_knowledge_map
from tools.home import home_page
from tools.actuarial import load_questions, build_actuarial, account_tags, asset

HERE = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument('--bank', type=Path, default=HERE / 'source-data' / 'bank.json')
parser.add_argument('--assets', type=Path, help='Folder containing math-map.json, math/, app.js and style.css')
parser.add_argument('--site-url', default='https://sucena-ove.github.io/actuary-study/')
parser.add_argument('--output', type=Path, default=HERE / 'docs')
args = parser.parse_args()
site_url = args.site_url.rstrip('/') + '/'
if urlparse(site_url).scheme not in ('https', 'http'):
    parser.error('--site-url must be an absolute HTTP(S) URL')
bank_path = args.bank.resolve()
assets_dir = (args.assets or (bank_path.parent if (bank_path.parent/'app.js').exists() else HERE/'source-data')).resolve()
bank = json.loads(bank_path.read_text(encoding='utf-8'))
questions = bank['questions']
am = load_questions(HERE, questions)
sources = {s['id']: s for s in bank['sources']}
math_map = json.loads((assets_dir/'math-map.json').read_text(encoding='utf-8'))
out = args.output.resolve()
out.mkdir(parents=True, exist_ok=True)
# Keep the public, explicit inputs so this repository can rebuild independently.
source_dir = HERE/'source-data'
source_dir.mkdir(exist_ok=True)
for src, dst in [(bank_path,source_dir/'bank.json'),(assets_dir/'math-map.json',source_dir/'math-map.json'),(assets_dir/'app.js',source_dir/'app.js'),(assets_dir/'style.css',source_dir/'style.css')]:
    if src.resolve() != dst.resolve(): shutil.copy2(src,dst)
if (assets_dir/'math').resolve() != (source_dir/'math').resolve():
    shutil.copytree(assets_dir/'math',source_dir/'math',dirs_exist_ok=True)

def esc(value): return html.escape(str(value), quote=True)
def write(path, value):
    file=out/path;file.parent.mkdir(parents=True,exist_ok=True);file.write_text(value,encoding='utf-8')
def plain(value): return re.sub(r'\$([^$]+)\$', lambda m:m.group(1), str(value))
def fmt(value, prefix=''):
    pieces=[]
    for piece in re.split(r'(\$[^$]+\$)',str(value)):
        if piece.startswith('$') and piece.endswith('$'):
            formula=piece[1:-1];item=math_map.get(formula)
            if item: pieces.append(f'<img class="math" src="{prefix}practice/{esc(item["src"])}" alt="{esc(formula)}" style="width:{item["width"]/12:g}em" loading="lazy">')
            else: pieces.append(f'<span class="math-fallback">{esc(formula)}</span>')
        else: pieces.append(esc(piece))
    return ''.join(pieces)

pages=[]
def page(path,title,description,body,prefix='',kind='website',script='',indexable=True,styles=''):
    canonical=site_url+path
    if indexable:pages.append(canonical)
    member_button = ''
    if path=='probability.html':
        account_css,account_script = account_tags(HERE,prefix)
        styles += account_css
        script += account_script
        member_button = '<button type="button" data-study-account>登录 / 注册</button>'
    content=f'''<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{esc(title)} · 精算随身练</title><meta name="description" content="{esc(description)}"><meta name="theme-color" content="#205d49"><meta name="robots" content="{"index,follow" if indexable else "noindex,follow"}">
<link rel="canonical" href="{esc(canonical)}"><meta property="og:type" content="{kind}"><meta property="og:locale" content="zh_CN"><meta property="og:site_name" content="精算随身练"><meta property="og:title" content="{esc(title)}"><meta property="og:description" content="{esc(description)}"><meta property="og:url" content="{esc(canonical)}">
<link rel="icon" href="{prefix}assets/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="{prefix}assets/{asset(HERE/'assets/site.css')}">{styles}</head><body>
<a class="sr-only" href="#main">跳至正文</a><header class="top"><div class="wrap top-inner"><a class="brand" href="{prefix}index.html"><span class="symbol" aria-hidden="true">Σ</span><span>精算随身练<small>ACTUARIAL STUDIES</small></span></a><nav class="site-nav" aria-label="主导航"><a href="{prefix}index.html#knowledge-map">知识导图</a><a href="{prefix}questions.html">题目目录</a><a href="{prefix}notes/zero-truncated-poisson.html">学习笔记</a><a href="{prefix}games/index.html">小游戏</a><a href="{prefix}practice/index.html">科目一</a><a class="nav-sea" href="{prefix}actuarial/index.html">精算数学</a>{member_button}</nav></div></header>
<main id="main" class="wrap">{body}</main><footer class="footer"><div class="wrap"><p>精算随身练 · 题库修订版<br>先思考，再看答案。每题都有一个值得弄懂的地方。</p><div><a href="{prefix}about.html">关于与来源</a><a href="{prefix}questions.html">科一题目</a><a href="{prefix}about.html#contact">联系作者</a><a href="https://space.bilibili.com/247892366" rel="noopener noreferrer">B站 · UID 247892366 ↗</a></div></div></footer>{script}</body></html>'''
    write(path,content)

modules=[m for m in bank['modules'] if any(q['module']==m for q in questions)]
for m in dict.fromkeys(q['module'] for q in questions):
    if m not in modules:modules.append(m)
module_ids={m:'module-'+str(i+1) for i,m in enumerate(modules)}
def breadcrumb(label,prefix=''):return f'<div class="breadcrumb"><a href="{prefix}index.html">首页</a> / {esc(label)}</div>'
write('index.html',home_page(HERE,site_url,questions,am))
pages.insert(0,site_url)
probability = f'''<div class="page-head">{breadcrumb("科目一")}<h1>概率论与数理统计</h1>
<p>共 {len(questions)} 道题。每天掷一次骰子，按点数抽题。解锁后可自由选题。</p>
<div class="actions"><a class="button primary" href="practice/index.html">每日抽题</a>
<a class="button" href="practice/exam.html">科目一模拟考试</a>
<a class="button" href="questions.html">题目目录</a>
<a class="button" href="notes/zero-truncated-poisson.html">零截断泊松与 UMVUE</a></div></div>
{render_knowledge_map(HERE/"content"/"knowledge-map.json", questions)}'''
page('probability.html','科目一 · 概率论与数理统计知识导图',
     f'{len(questions)} 道概率统计练习，知识点分类、分步解析、来源说明与零截断泊松进阶笔记。',probability,
     styles=f'<link rel="stylesheet" href="assets/{asset(HERE/"assets/knowledge-map.css")}">',
     script=f'<script src="assets/{asset(HERE/"assets/knowledge-map.js")}" defer></script>')

topic_body=f'<div class="page-head">{breadcrumb("知识点目录")}<span class="eyebrow">Knowledge map</span><h1>先找到你想弄懂的那一块。</h1><p>知识点标签连接相关题目；同一道题可以跨越多个考点。带“拓展提高”的题目用于深化理解，不表示属于当前考试必考范围。</p></div>'
for m in modules:
    qs=[q for q in questions if q['module']==m];tags=collections.Counter(t for q in qs for t in q['tags'])
    topic_body+=f'<section class="topic-group" id="{module_ids[m]}"><div class="section-head"><h2>{esc(m)}</h2><a href="questions.html?module={quote(m)}">查看 {len(qs)} 道题 →</a></div><div class="tag-grid">'+''.join(f'<a href="questions.html?module={quote(m)}&amp;tag={quote(t)}">{esc(t)}<small>{c}</small></a>' for t,c in tags.most_common())+'</div></section>'
page('topics.html','知识点目录','按概率、分布、随机向量、抽样分布、估计、检验与回归分类的题库知识点索引。',topic_body)

rows=[]
for q in questions:
    search=' '.join([str(q['id']),q['module'],q['topic'],*q['tags']]).lower()
    rows.append(f'<li class="question-row" data-search="{esc(search)}" data-module="{esc(q["module"])}" data-level="{esc(q["difficulty"])}" data-tags="{esc(json.dumps(q["tags"],ensure_ascii=False))}"><div class="meta"><strong>#{q["id"]:03d}</strong><span>{esc(q["module"])}</span><span>{esc(q["difficulty"])}</span><span>{"拓展提高" if q.get("scope")=="extension" else "主科目练习"}</span></div><h2><a href="questions/{q["id"]:03d}.html">{esc(q["topic"])}</a></h2><p>进入刷题区查看；未解锁时仅可打开今日随机抽中的题目。</p></li>')
catalog=f'<div class="page-head">{breadcrumb("题目目录")}<span class="eyebrow">Question library</span><h1>带着问题，找到题目。</h1><p>这里只展示知识点与题号。未解锁时仅可练习今日随机抽中的题目；输入密钥后可自由选题。</p></div><form id="search-form" class="searchbox" role="search"><label>搜索题号与考点<input id="search" type="search" placeholder="试试：零截断泊松、次序统计量、501" autocomplete="off"></label><label>知识模块<select id="filter-module"><option value="">全部模块</option>'+''.join(f'<option>{esc(m)}</option>' for m in modules)+'</select></label><label>难度<select id="filter-level"><option value="">全部难度</option><option>基础</option><option>中等</option><option>提高</option></select></label></form><div id="exact-topic-filter" class="result-count" hidden><span id="exact-topic-label"></span> <button type="button" id="clear-topic-filter" class="button">清除专题筛选</button></div>'+f'<p class="result-count" id="result-count" role="status">共 {len(questions)} 道题</p><noscript><p class="note">目录仅含题号与知识点，刷题需启用 JavaScript。</p></noscript><ol class="question-list">'+''.join(rows)+'</ol><p id="empty-result" class="empty-result" hidden>暂时没有匹配的题目。试试更短的关键词，或将模块和难度恢复为“全部”。</p>'
page('questions.html','题目目录与搜索',f'搜索{len(questions)}道概率论与数理统计题目，按知识模块和难度筛选，查看分步解析与出处。',catalog,script=f'<script src="assets/search.js?v={hashlib.sha256((HERE/"assets"/"search.js").read_bytes()).hexdigest()[:12]}" defer></script>')

# Old shared question URLs stay usable, but all question reading goes through
# the same local daily/access rules in the practice UI. No answer preview here.
for q in questions:
    entry=f'../practice/index.html?question={q["id"]}'
    body=f'<div class="page-head">{breadcrumb("题目目录","../")}<span class="eyebrow">#{q["id"]}</span><h1>{esc(q["topic"])}</h1><p>正在进入刷题区。未解锁时，只能查看今日随机抽中的题目；输入作者密钥后可自由练习。</p><a class="button primary" id="practice-entry" href="{entry}">进入刷题区 →</a><noscript><p>请启用 JavaScript 后刷题。</p></noscript></div>'
    page(f'questions/{q["id"]:03d}.html',f'第{q["id"]}题：{q["topic"]}',
         '进入每日抽题或密钥解锁后的自由练习。',body,prefix='../',
         script='<script src="../assets/practice-entry.js" defer></script>',indexable=False)

article=(HERE/'content'/'zero-truncated-poisson.html').read_text(encoding='utf-8-sig')
practice_order={qid:i for i,qid in enumerate([505,510,508,509,506,503,504,507,511,512,501,502,513,514,515,516])}
advanced_links=''.join(f'<li><a href="../questions/{q["id"]:03d}.html">#{q["id"]} · {esc(q["topic"])}</a></li>' for q in sorted((q for q in questions if '零截断泊松' in q['tags']),key=lambda q:practice_order.get(q['id'],q['id'])))
if not advanced_links:advanced_links=''.join(f'<li><a href="../questions/{q["id"]:03d}.html">#{q["id"]} · {esc(q["topic"])}</a></li>' for q in questions if '零截断泊松' in q['tags'])
article=article.replace('{{QUESTION_LINKS}}',advanced_links)
page('notes/zero-truncated-poisson.html','零截断泊松：给定T=N的条件分布与UMVUE','给定零截断泊松样本和T=N，推导固定k的单点概率UMVUE，含一般n及n=2的公式、支持范围、Stirling数与完备充分性证明。',f'<div class="page-head">{breadcrumb("学习笔记","../")}<span class="eyebrow">Study note / 统计推断</span><h1>已知 T = N，怎样求一般条件分布与 UMVUE？</h1><p>以 pλ(k)/(1 − e⁻λ) 为待估函数，保留 N 为字母，写出条件分布、无偏估计与最小方差依据。</p></div><article class="article-body">{article}</article>',prefix='../',kind='article')

source_rows=''.join('<li><strong>'+esc(s['title'])+'</strong>：'+esc(s.get('description',s.get('kind','')))+(f' <a href="{esc(s["url"])}" rel="noopener noreferrer">参考链接</a>' if s.get('url') and urlparse(s['url']).scheme in ('https','http') else '')+'</li>' for s in bank['sources'])
about=f'<div class="page-head">{breadcrumb("关于与来源")}<h1>关于这本学习题库</h1><p>把考试复盘、教材知识点和日常练习整理成一处可以查阅的地方。</p></div><article class="article-body"><h2>题库说明</h2><p>科目一收录 {len(questions)} 题，科目三精算数学另有 {len(am)} 题，包含题干、选项、答案、分步解析、易错提醒与知识点标签。考试回忆题的缺失条件与数值由编者补全，不能视为官方原题。原创同型题不代表教材原书或 SOA 原题。</p><p>{esc(bank["conventions"])}</p><h2>公开学习与本机进度</h2><p>题目目录只展示题号和知识点，题干与解析统一在刷题区展示；学习笔记继续公开。网页不需要注册，也不提供账号后台。刷题进度、错题和收藏保存在当前浏览器本机；网站不会自动上传学习记录。浏览器清理数据、更换设备或使用无痕窗口时，记录可能丢失，请在刷题区“我的”中导出备份。</p><p>手机 App 与此网站不会自动互通账号。兼容的本地学习进度可以通过导出、导入手动转移；账号同步需要另行部署服务。</p><h2>资料与出处</h2><ul>{source_rows}</ul><h2>阅读与纠错</h2><p>来源说明用于辨别题目出处和改写范围。请以题干明确写出的条件为准，注意参数化、独立性与支持集。发现疑问时，可记录题号与推导进行复核。</p><p class="note">本网站与中国精算师协会、SOA、相关院校或出版社无隶属关系。主科目与拓展标签用于学习安排，不构成官方考试范围承诺。</p></article>'
contact='<section id="contact"><h2>联系作者与题目反馈</h2><p>这里收录概率论与数理统计、精算数学两科练习。如果发现题目条件有歧义、答案有疑问，或想交流一种更直观的解法，欢迎带上题号和推导到 B 站主页私信。</p><p><strong>B站 UID：247892366</strong></p><p><a class="button primary" href="https://space.bilibili.com/247892366" rel="noopener noreferrer">前往作者 B 站主页 ↗</a></p></section>'
about=about.replace('</article>','<h2>科目一 · 每日抽题与自由练习</h2><p><a href="practice/exam.html">科目一模拟考试</a>与日常练习共用今日题组。未解锁时使用前 50 题，不足 50 则全部使用，按每题 3 分 36 秒计时。密钥可开启两套固定卷与九专题随机卷，每卷 50 题、180 分钟。</p><p>每天按北京时间掷一次 120 面骰子，系统随机抽出对应数量的不同题目。未解锁时当天只能练这一组，刷新不会重新抽取；可以回顾本组，次日重新抽取。题库包含回忆改编题与原创进阶题，所有难度都可能被抽到；具体出处和补全条件见每题说明。</p><p>输入有效密钥后，可解除每日题数和选题限制。密钥会保存在当前浏览器的独立记录中，下次打开时自动验证并恢复自由练习；不会写入网址或学习进度导出文件。共享电脑使用完可点击“清除本机解锁”。清理网站数据、无痕模式或更换浏览器后需要重新输入。</p><p>本网站没有服务器身份验证。每日限制和解锁状态在本机执行，清理或修改本机数据可以绕过；公开题库文件仍可被下载，不能提供严格的反爬或付费访问控制。50 个密钥可重复使用，不绑定账号。</p>'+contact+'</article>')
about = about[:about.index('<h2>公开学习与本机进度')] + f"""
<h2>科目三 · 精算数学</h2>
<p><a href="actuarial/index.html">进入精算数学题库</a>。测试期间开放选题，无需密钥。可参加<a href="actuarial/exam.html">科三模拟考试</a>或查看<a href="actuarial/notes.html">精算数学知识点总结</a>。按《精算数学习题集》《寿险精算公式汇总》和 2025 年 10 月考试回忆的考点改编。另收录张云翼《精算师考试考前练手 · 精算数学》的 40 道五选一练习与配套解答，依原次序整理，个别条件与答案附复核说明。均为学习资料，非官方试卷。回忆中不完整的条件已在相应题目中说明。</p>
<h2>学习账号与进度</h2><p>两科都可直接以游客身份练习，游客进度保存在本机浏览器。注册后，在同一个标签页内切换科目可共用登录状态。账号按科目分别同步练习、草稿、错题和收藏，登录不会自动上传游客记录。已交卷的答题卡和成绩按账号、科目分别保存，可在<a href="reports.html">我的成绩</a>中查看或选择导入本机游客模考记录。注销账号会删除云端的历次成绩。云端为空时可从练习页的账户窗口导入本机记录。换设备请等同步完成后再登录，发现进度冲突时可选择保留的版本。</p>
<p>学习账户由 Netlify 与 Neon 提供服务，保存用户名、加盐密码摘要、登录会话摘要和学习记录，使用网络来源限频。关闭标签页后可能需重新登录。公共设备请主动退出。可在账户窗口改密或注销。暂不提供邮件找回，勿使用其他服务的密码。评论和题目评价保持匿名，学习账户不具备评论管理权限。科一每日抽题和密钥在浏览器管理，密钥不会随进度同步。</p>
""" + about[about.index('<h2>资料与出处'):]
about=about.replace('本网站没有服务器身份验证。','题库解锁没有服务器身份验证。')
about=about.replace('</article>','<h2 id="comments-privacy">匿名评论与隐私</h2><p>题目讨论开启后，无需注册或填写昵称、邮箱即可留言。发布的内容、时间和回复关系会保存在云端，并向所有查看本题的访客公开。请勿在评论中填写电话、证件、密码或其他个人信息。</p><p>评论服务由 Netlify 托管，数据存储于 Neon。服务会处理 IP 地址，用于限制频繁发送和管理垃圾评论；IP 不向其他访客展示，管理员可在后台管理留言。匿名表示无需学习账号，不表示网络请求完全不留下记录。</p><p>评论草稿只暂存在当前浏览器标签页。刷题记录和密钥不会随评论上传。需要处理留言或反馈问题，可联系本页所列作者并说明题号、留言内容及大致时间。</p></article>')
about=about.replace('</article>','<h2 id="votes-privacy">题目评价与榜单</h2><p>每道题的“有价值”和“无价值”票数向所有访客公开。无需登录，核对答案后即可评价；同一浏览器每题保留一个选择，可以改投或撤销。票数由云端保存，其他人打开同一题也能看到。</p><p>浏览器会保存一个随机投票标识。服务端保存其不可直接还原的校验值、题号、投票方向和更新时间，并通过网络来源限制频繁操作。清除浏览器数据或更换浏览器会失去原来的投票身份；匿名投票不能保证每个自然人只投一次。</p><p>科目一的完整题目目录及好评、差评排序需要有效密钥解锁；支持按模块和专题筛选，未获评价的题目也会列出。榜单请求使用仅在成功解锁后生成的专用凭证，服务端验证后返回榜单；原始密钥、作答和错题记录不会随投票或榜单请求上传。清除本机解锁后，网页会隐藏榜单并清除内存中的榜单凭证。凭证不能代替管理员登录。</p><p>榜单权限保护本站提供的榜单功能。由于单题票数公开，访客仍可能自行汇总公开票数；这不属于秘密数据保护。</p></article>')
page('about.html','关于、联系方式与资料来源','精算随身练题库来源说明、B站联系方式、本机学习记录与匿名互动说明。',about)

shutil.copytree(HERE/'assets',out/'assets',dirs_exist_ok=True)
practice=out/'practice';practice.mkdir(exist_ok=True)
shutil.copytree(source_dir/'math',practice/'math',dirs_exist_ok=True)
for name in ['bank.json','math-map.json','style.css']:shutil.copy2(source_dir/name,practice/name)
for name in ['vault.js','vault.json']:
    if (source_dir/name).is_file():shutil.copy2(source_dir/name,practice/name)
for name in ['comments-config.js','comments.js','comments.css','question-votes.js','question-votes.css','question-catalog.js','question-catalog.css']:
    if (source_dir/name).is_file():shutil.copy2(source_dir/name,practice/name)
if (source_dir/'vendor'/'waline').is_dir():
    shutil.copytree(source_dir/'vendor'/'waline',practice/'vendor'/'waline',dirs_exist_ok=True)
if (HERE/'comment-service').is_dir():
    (HERE/'comment-service'/'question-ids.json').write_text(json.dumps({'ids':[q['id'] for q in questions],'am':[q['id'] for q in am]},separators=(',',':'))+'\n',encoding='utf-8')
    (HERE/'comment-service'/'exam-extensions.json').write_text(json.dumps([q['id'] for q in questions if q['scope']!='core'],separators=(',',':'))+'\n',encoding='utf-8')
    (HERE/'comment-service'/'exam-answers.json').write_text(json.dumps({q['id']:q['answer'] for q in questions+am},separators=(',',':'))+'\n',encoding='utf-8')
if (source_dir/'games').is_dir():
    shutil.copytree(source_dir/'games',out/'games',dirs_exist_ok=True)
    pages.extend(site_url+p for p in ['games/index.html','games/wild-lasso/index.html'])
js=(source_dir/'app.js').read_text(encoding='utf-8')
# The shared member client is independent of the local daily draw and unlock key.
replacements={
'支持离线练习，登录后可同步到其他设备。':'本公开学习站的进度保存在当前浏览器，可在“我的”中导出备份。',
'题目与公式随应用内置，学习记录保存在这台手机。':'题目与公式来自本站，学习记录保存在当前浏览器本机。',
'互联版备份保留同步编号。旧版备份先导入游客区，再合并到账号。卸载应用或清除数据前，请先同步或导出。':'本网站不提供账号服务。清理浏览器数据或更换设备前，请导出学习进度；可在其他设备手动导入。',
'题目与公式可离线使用；连接服务器并登录后才同步学习记录。':'题目与公式从本站读取。学习记录只保存在当前浏览器，不会自动跨设备同步。',
'请关闭并重新打开应用。如果仍无法读取，可重新安装同一版本，保留应用数据。':'请检查网络并刷新网页；若刚完成网站更新，请稍后重试。',
}
for old,new in replacements.items():js=js.replace(old,new)
hook="render();if(window.initializeCloud)initializeCloud()"
replacement="render();var qp=new URLSearchParams(location.search),qid=Number(qp.get('question'));if(qp.get('review')==='topics'){startReportReview()}else if(qp.has('question')&&byId.has(qid)){start([qid],'单题练习','ordered','all')}else if(qp.get('tag')&&hasFullAccess()){if(questionRankProof()){openQuestionCatalog({module:'',tag:qp.get('tag')})}else{progress.preferences=blank().preferences;progress.preferences.tag=qp.get('tag');persist();home();document.getElementById('filter-panel').scrollIntoView()}}"
if hook not in js:raise RuntimeError('App startup hook changed; review static practice integration')
js=js.replace(hook,replacement)
shared_begin,shared_end='// BEGIN PROBABILITY SHARED','// END PROBABILITY SHARED'
if js.count(shared_begin)!=1 or js.count(shared_end)!=1:
    raise RuntimeError('Missing probability practice and exam adapter')
shared=js.split(shared_begin,1)[1].split(shared_end,1)[0].strip()
write('practice/probability-shared.js',shared+'\n')
write('practice/app.js',js)
write('practice/index.html',f'''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#205d49"><meta name="description" content="精算随身练在线刷题：{len(questions)}道概率统计题，确认答案后显示分步解析，错题和进度保存在本机。"><meta name="robots" content="index,follow"><link rel="canonical" href="{esc(site_url)}practice/index.html"><title>在线刷题 · 精算随身练</title><link rel="icon" href="../assets/favicon.svg"><link rel="stylesheet" href="style.css"></head><body><header><a href="../index.html" class="brand" style="text-decoration:none;color:inherit"><span class="logo">Σ</span><div>精算随身练<small>← 返回学习站</small></div></a><span class="offline">本机保存 · 无需账号</span></header><main id="app"><div class="loading"><span class="logo">Σ</span><h2>准备好，练一题。</h2><p>正在读取题库…</p><noscript>刷题区需要 JavaScript。每日随机抽题与密钥解锁都在当前浏览器中进行。</noscript></div></main><nav id="nav"><button data-action="home">练习</button><button data-action="topics">专题</button><button data-action="wrong">错题</button><button data-action="mine">我的</button></nav><div id="toast" role="status"></div><script src="app.js"></script></body></html>''')
practice_html=(practice/'index.html').read_text(encoding='utf-8')
account_css, account_script = account_tags(HERE,'../')
practice_html=practice_html.replace('<header>', '<header class="study-header">').replace('← 返回学习站','科目一 · 概率统计')
practice_html=practice_html.replace('<span class="offline">本机保存 · 无需账号</span>', '<div class="study-account-nav"><a href="../actuarial/index.html">精算数学</a><button type="button" data-study-account>登录 / 注册</button></div>')
practice_html=practice_html.replace('</head>',account_css+'</head>').replace('<script src="app.js">',account_script+'<script src="app.js">')
practice_html=practice_html.replace('<script src="app.js">',f'<script src="../assets/{asset(out/"assets/am-exam-core.js")}"></script><script src="app.js">')
practice_html=practice_html.replace('<script src="app.js"></script>','<script src="vault.js"></script><script src="app.js"></script>')
if all((source_dir/name).is_file() for name in ['comments-config.js','comments.js','comments.css']):
    practice_html=practice_html.replace('<link rel="stylesheet" href="style.css">','<link rel="stylesheet" href="style.css"><link rel="stylesheet" href="vendor/waline/waline.css"><link rel="stylesheet" href="comments.css">')
    practice_html=practice_html.replace('<script src="app.js"></script>','<script src="comments-config.js"></script><script src="comments.js"></script><script src="app.js"></script>')
    practice_html=practice_html.replace('</main><nav','</main><section id="question-comments" aria-label="本题匿名讨论" hidden></section><nav')
if all((source_dir/name).is_file() for name in ['question-votes.js','question-votes.css']):
    practice_html=practice_html.replace('<link rel="stylesheet" href="style.css">','<link rel="stylesheet" href="style.css"><link rel="stylesheet" href="question-votes.css">')
    practice_html=practice_html.replace('<script src="app.js"></script>','<script src="question-votes.js"></script><script src="app.js"></script>')
    practice_html=practice_html.replace('</main>','</main><section id="question-votes" aria-label="本题评价" hidden></section>')
if all((source_dir/name).is_file() for name in ['question-catalog.js','question-catalog.css']):
    practice_html=practice_html.replace('<link rel="stylesheet" href="style.css">','<link rel="stylesheet" href="style.css"><link rel="stylesheet" href="question-catalog.css">')
    practice_html=practice_html.replace('<script src="app.js"></script>','<script src="question-catalog.js"></script><script src="app.js"></script>')
# A changed public configuration must not reuse an older cached script.
for asset_name in ['style.css', 'vault.js', 'comments-config.js', 'comments.js', 'comments.css', 'question-votes.js', 'question-votes.css', 'question-catalog.js', 'question-catalog.css', 'app.js', 'vendor/waline/waline.css']:
    asset_path=practice/asset_name
    if asset_path.is_file():
        asset_revision=hashlib.sha256(asset_path.read_bytes()).hexdigest()[:12]
        practice_html=practice_html.replace(f'="{asset_name}"',f'="{asset_name}?v={asset_revision}"')
feedback_css=f'<link rel="stylesheet" href="../assets/{asset(out/"assets/answer-feedback.css")}">'
feedback_script=f'<script src="../assets/{asset(out/"assets/answer-feedback.js")}"></script>'
practice_html=practice_html.replace('</head>',feedback_css+'</head>').replace('<script src="app.js?',feedback_script+'<script src="app.js?')
practice_footer='<footer style="max-width:760px;margin:auto;padding:0 20px 100px;font-size:12px;color:#68766c"><a href="../about.html#contact">联系作者 / 题目反馈</a> · <a href="https://space.bilibili.com/247892366" rel="noopener noreferrer">B站 UID 247892366 ↗</a></footer>'
write('practice/index.html',practice_html.replace('<nav id="nav">',practice_footer+'<nav id="nav">'))
pages.append(site_url+'practice/index.html')
exam_scripts=[out/'assets/account.js',out/'assets/am-exam-core.js',practice/'vault.js',
              practice/'probability-shared.js',out/'assets/prob-exam.js',out/'assets/answer-feedback.js',out/'assets/am-exam.js']
exam_js='\n'.join(f'<script src="../{p.parent.name}/{asset(p)}"></script>' for p in exam_scripts)
exam_css='\n'.join(f'<link rel="stylesheet" href="../assets/{asset(out/"assets"/name)}">'
                   for name in ('account.css','am.css','am-exam.css','prob-exam.css','answer-feedback.css'))
exam_body=(HERE/'content/am-exam.html').read_text(encoding='utf8').replace('科三题库','科一题库').replace('科目三 · 精算数学','科目一 · 概率论与数理统计')
write('practice/exam.html',f'''<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>概率论与数理统计模拟考试 · 科目一 · 精算随身练</title>
<meta name="description" content="使用当日抽题进行限时模拟考试，或解锁两套固定卷与随机模拟卷。完整卷 50 道单选题，180 分钟。交卷后可查成绩与解析。">
<meta name="theme-color" content="#e5f3eb"><link rel="canonical" href="{esc(site_url)}practice/exam.html">
<link rel="icon" href="../assets/favicon.svg">{exam_css}</head>
<body data-exam="probability">{exam_body}{exam_js}</body></html>''')
pages.append(site_url+'practice/exam.html')
build_actuarial(HERE,out,site_url,am,write)
pages.extend(site_url+'actuarial/'+name+'.html' for name in ['index','notes','exam'])
report_css=''.join(f'<link rel="stylesheet" href="assets/{asset(out/"assets"/name)}">' for name in ('account.css','home.css','study-report.css'))
report_files=[out/'assets/account.js',out/'assets/am-exam-core.js',out/'assets/study-report-core.js',out/'actuarial/bank.js',out/'assets/study-report.js']
report_js=''.join(f'<script src="{p.parent.name}/{asset(p)}"></script>' for p in report_files)
write('reports.html',f'''<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">
<link rel="icon" href="assets/favicon.svg"><link rel="canonical" href="{esc(site_url)}reports.html">
<title>我的成绩 · 精算随身练</title>{report_css}</head>
<body><header class="hub-header"><div class="hub-width"><a class="hub-brand" href="index.html"><span aria-hidden="true">Σ</span><div>精算随身练<small>ACTUARIAL STUDIES</small></div></a>
<nav aria-label="成绩导航"><a href="index.html">学习首页</a><a href="#history">历次模考</a><a href="#accuracy">知识点正确率</a></nav>
<button type="button" data-study-account>登录 / 注册</button></div></header>
<main id="report" class="hub-width"><p class="rp-loading" role="status">正在载入我的成绩…</p><noscript>请开启 JavaScript 后查看成绩。</noscript></main>
{report_js}</body></html>''')
write('.nojekyll','')
lastmod=bank.get('revisionDate',bank.get('date',datetime.date.today().isoformat()))
write('sitemap.xml','<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+''.join(f'<url><loc>{esc(url)}</loc><lastmod>{esc(lastmod)}</lastmod></url>' for url in pages)+'</urlset>')
write('robots.txt','User-agent: *\nAllow: /\nSitemap: '+site_url+'sitemap.xml\n')
write('404.html','<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>没有找到这页 · 精算随身练</title><body style="font:18px/2 system-ui;padding:10vw;background:#f7f5ee;color:#205d49"><h1>这页暂时没有找到。</h1><p>可以回到学习站，继续找题。</p><a href="'+esc(site_url)+'">返回精算随身练 →</a></body></html>')
manifest={'actuarialQuestions':len(am),'actuarialModules':len({q['module'] for q in am}),'questions':len(questions),'modules':len(modules),'pages':len(list(out.rglob('*.html'))),'indexedPages':len(pages),'siteUrl':site_url,'bankRevision':bank.get('revisionDate',bank.get('date')),'bankSHA256':hashlib.sha256(bank_path.read_bytes()).hexdigest(),'generatedAt':datetime.datetime.now(datetime.timezone.utc).isoformat()}
write('build-info.json',json.dumps(manifest,ensure_ascii=False,indent=2))
print(json.dumps(manifest,ensure_ascii=False,indent=2))
