"""Build the separate, openly accessible subject-three practice room."""
from pathlib import Path
from hashlib import sha256
from html import escape
import json
import re
from .am_notes import render_notes


def load_questions(root: Path, probability):
    items = []
    ids = {q['id'] for q in probability}
    stems = set()
    for part in ('interest', 'life', 'risk', 'pricing', 'paper', 'life-extra', 'risk-extra', 'interest-extra'):
        for q in json.loads((root / 'content' / f'am-{part}.json').read_text(encoding='utf8')):
            choices = 5 if part == 'paper' else 4
            valid = (type(q['id']) is int and 3001 <= q['id'] <= 3999 and q['id'] not in ids
                     and q['level'] in ('基础', '进阶', '挑战') and q['stem'] not in stems
                     and len(q['options']) == len(set(q['options'])) == choices
                     and type(q['answer']) is int and 0 <= q['answer'] < choices
                     and len(q['steps']) >= 2 and isinstance(q['steps'], list)
                     and all(isinstance(v, str) and v.strip() for v in [
                         q['stem'], q['tag'], q['module'], q['source'], q['pitfall'],
                         *q['steps'], *q['options']]))
            if not valid:
                raise ValueError(f"Invalid actuarial question #{q['id']}")
            if 'table' in q:
                t = q['table']
                if not t['headers'] or not t['rows'] or any(len(r) != len(t['headers']) for r in t['rows']):
                    raise ValueError(f"Invalid table #{q['id']}")
            if part == 'paper':
                q['collection'] = 'paper'
            elif '习题集' in q['source']:
                q['collection'] = 'book'
                page = re.search(r'p\.(\d+)', q['source'])
                if not page or not 1 <= int(page[1]) <= 614:
                    raise ValueError(f"Invalid exercise page #{q['id']}")
            elif '回忆' in q['source']:
                q['collection'] = 'recall'
            elif '公式汇总' in q['source']:
                q['collection'] = 'formula'
            else:
                q['collection'] = 'original'
            ids.add(q['id'])
            stems.add(q['stem'])
            items.append(q)
    items.sort(key=lambda q: q['id'])
    paper = [q for q in items if q['collection']=='paper']
    if [q['id'] for q in paper] != list(range(3401,3441)):
        raise ValueError("Expected all 40 questions in paper order")
    return items


def asset(path):
    return f'{path.name}?v={sha256(path.read_bytes()).hexdigest()[:12]}'


def account_tags(root, prefix):
    css = asset(root/'assets/account.css')
    script = asset(root/'assets/account.js')
    return (f'<link rel="stylesheet" href="{prefix}assets/{css}">',
            f'<script src="{prefix}assets/{script}"></script>')


def build_actuarial(root, out, site_url, questions, write):
    # External data script also works on Pages deployments under a subpath.
    payload = json.dumps(questions, ensure_ascii=False, separators=(',', ':'))
    write('actuarial/bank.js', 'window.AM_QUESTIONS = ' + payload + ';\n')
    folder = out/'actuarial'
    assets = out/'assets'
    practice = out/'practice'
    paths = [practice/'vendor/waline/waline.css',practice/'comments.css',
             practice/'question-votes.css',assets/'account.css',assets/'am.css',assets/'answer-feedback.css',
             practice/'comments-config.js',practice/'comments.js',practice/'question-votes.js',
             assets/'account.js',folder/'bank.js',assets/'am-exam-core.js',assets/'am-progress.js',assets/'answer-feedback.js',assets/'am.js']
    css = scripts = ''
    for path in paths:
        source = '../' + (path.parent.relative_to(out)/asset(path)).as_posix()
        if path.suffix == '.css':
            css += f'<link rel="stylesheet" href="{source}">\n'
        else:
            scripts += f'<script src="{source}"></script>\n'
    body = (root/'content/am.html').read_text(encoding='utf8')
    url = escape(site_url+'actuarial/index.html')
    write('actuarial/notes.html',render_notes(root,questions,site_url,asset))
    write('actuarial/index.html',f'''<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>科目三 · 精算数学题库 · 精算随身练</title>
<meta name="description" content="{len(questions)} 道精算数学练习题，含 2025 年 10 月考后回忆改编、生存模型、保费与准备金、风险模型及非寿险定价，提供分步解析和错题复练。">
<meta name="theme-color" content="#e2f5fc"><link rel="canonical" href="{url}">
<link rel="icon" href="../assets/favicon.svg">{css}</head>
<body>{body}{scripts}</body></html>''')
    exam_files = [assets/'account.js',folder/'bank.js',assets/'am-exam-core.js',
                  assets/'am-progress.js',assets/'answer-feedback.js',assets/'am-exam.js']
    exam_scripts = ''.join(f'<script src="../{path.parent.name}/{asset(path)}"></script>\n' for path in exam_files)
    exam_style = ''.join(f'<link rel="stylesheet" href="../assets/{asset(assets/name)}">\n'
                        for name in ('account.css','am.css','am-exam.css','answer-feedback.css'))
    exam_body = (root/'content/am-exam.html').read_text(encoding='utf8')
    write('actuarial/exam.html',f'''<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>精算数学模拟考试 · 科目三 · 精算随身练</title>
<meta name="description" content="精算数学模拟考试，40 道单选题，限时 4 小时。可选考前练手卷或随机组卷，交卷后查看成绩和逐题解析。">
<meta name="theme-color" content="#e2f5fc"><link rel="canonical" href="{escape(site_url)}actuarial/exam.html">
<link rel="icon" href="../assets/favicon.svg">{exam_style}</head><body>{exam_body}{exam_scripts}</body></html>''')
    for q in questions:
        num = q['id']
        write(f'questions/{num}.html',f'''<!doctype html><html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>精算数学 · {escape(q["tag"])} · 第 {num} 题</title>
<meta name="robots" content="noindex,follow"><link rel="canonical" href="{url}?question={num}"></head>
<body><main><a href="../actuarial/index.html?question={num}" id="practice-entry">进入精算数学第 {num} 题</a></main>
<script src="../assets/practice-entry.js"></script></body></html>''')
