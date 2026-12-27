"""Build the separate, openly accessible subject-three practice room."""
from pathlib import Path
from hashlib import sha256
from html import escape
import json


def load_questions(root: Path, probability):
    items = []
    ids = {q['id'] for q in probability}
    stems = set()
    for part in ('interest', 'life', 'risk', 'pricing'):
        for q in json.loads((root / 'content' / f'am-{part}.json').read_text(encoding='utf8')):
            valid = (type(q['id']) is int and 3001 <= q['id'] <= 3399 and q['id'] not in ids
                     and q['level'] in ('基础', '进阶', '挑战') and q['stem'] not in stems
                     and len(q['options']) == len(set(q['options'])) == 4
                     and type(q['answer']) is int and 0 <= q['answer'] <= 3
                     and len(q['steps']) >= 2 and isinstance(q['steps'], list)
                     and all(isinstance(v, str) and v.strip() for v in [
                         q['stem'], q['tag'], q['module'], q['source'], q['pitfall'],
                         *q['steps'], *q['options']]))
            if not valid:
                raise ValueError(f"Invalid actuarial question #{q['id']}")
            ids.add(q['id'])
            stems.add(q['stem'])
            items.append(q)
    return sorted(items, key=lambda q: q['id'])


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
             practice/'question-votes.css',assets/'account.css',assets/'am.css',
             practice/'comments-config.js',practice/'comments.js',practice/'question-votes.js',
             assets/'account.js',folder/'bank.js',assets/'am.js']
    css = scripts = ''
    for path in paths:
        source = '../' + (path.parent.relative_to(out)/asset(path)).as_posix()
        if path.suffix == '.css':
            css += f'<link rel="stylesheet" href="{source}">\n'
        else:
            scripts += f'<script src="{source}"></script>\n'
    body = (root/'content/am.html').read_text(encoding='utf8')
    url = escape(site_url+'actuarial/index.html')
    write('actuarial/index.html',f'''<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>科目三 · 精算数学题库 · 精算随身练</title>
<meta name="description" content="{len(questions)} 道精算数学练习题，含 2025 年 10 月考后回忆改编、生存模型、保费与准备金、风险模型及非寿险定价，提供分步解析和错题复练。">
<meta name="theme-color" content="#e2f5fc"><link rel="canonical" href="{url}">
<link rel="icon" href="../assets/favicon.svg">{css}</head>
<body>{body}{scripts}</body></html>''')
    for q in questions:
        num = q['id']
        write(f'questions/{num}.html',f'''<!doctype html><html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>精算数学 · {escape(q["tag"])} · 第 {num} 题</title>
<meta name="robots" content="noindex,follow"><link rel="canonical" href="{url}?question={num}"></head>
<body><main><a href="../actuarial/index.html?question={num}" id="practice-entry">进入精算数学第 {num} 题</a></main>
<script src="../assets/practice-entry.js"></script></body></html>''')
