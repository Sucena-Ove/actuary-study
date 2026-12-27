"""Generate a printable, linkable revision guide from the live question metadata."""
from collections import Counter
from html import escape as h
from urllib.parse import quote
import json


def render_notes(root, questions, site_url, asset):
    notes = json.loads((root / 'content/am-notes.json').read_text(encoding='utf8'))
    counts = Counter(q['module'] for q in questions)
    order = list(counts)
    if len(notes) != len(counts) or set(counts) != {n['module'] for n in notes}:
        raise ValueError('Each actuarial module needs exactly one set of notes')
    notes.sort(key=lambda n: order.index(n['module']))
    contents, chapters = [], []
    for index, section in enumerate(notes, 1):
        module = section['module']
        example = section['example']
        num = example['id']
        if not any(q['id']==num and q['module']==module for q in questions):
            raise ValueError(f'Invalid example {num} for {module}')
        if not section['points'] or not section['lead'] or not section['pitfall']:
            raise ValueError(f'Incomplete notes for {module}')
        contents.append(f'<a href="#m{index}">{h(module)} <span>{counts[module]} 题</span></a>')
        points = ''.join(f"""<li><h3>{h(p['title'])}</h3><div class="an-formula">{h(p['rule'])}</div>
          <p>{h(p['why'])}</p></li>""" for p in section['points'])
        chapters.append(f"""
        <article id="m{index}" class="an-unit">
          <div class="an-heading"><h2>{h(module)}</h2>
            <a href="index.html?module={quote(module)}#am-library">练习本专题 · {counts[module]} 题</a></div>
          <p class="an-lead">{h(section['lead'])}</p>
          <ul>{points}</ul>
          <section class="an-case"><b>例题 · {h(example['title'])}</b><p>{h(example['solve'])}</p>
            <a href="index.html?question={num}">自己做一遍 · #{num}</a></section>
          <p class="an-tip"><b>易错点</b>　{h(section['pitfall'])}</p>
          <a class="an-back" href="#guide">返回专题目录</a>
        </article>""")
    def static(name):
        return '../assets/'+asset(root/'assets'/name)
    return f"""<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>精算数学知识点总结 · 科目三 · 精算随身练</title>
<meta name="description" content="按专题整理精算数学公式、适用条件、例题与易错点。含利息理论、寿险与非寿险，可打印并转到题库练习。">
<link rel="canonical" href="{h(site_url)}actuarial/notes.html"><link rel="icon" href="../assets/favicon.svg">
<link rel="stylesheet" href="{static('account.css')}"><link rel="stylesheet" href="{static('am.css')}">
<link rel="stylesheet" href="{static('am-notes.css')}"></head>
<body><div class="am-shell an-guide">
<header class="am-header"><div class="am-wrap am-top">
<a class="am-brand" href="../index.html"><span aria-hidden="true">Σ</span>精算随身练</a>
<nav aria-label="学习导航"><a href="index.html">精算数学题库</a><button data-study-account type="button">登录 / 注册</button></nav>
</div></header>
<main class="am-wrap" id="guide">
  <div class="an-intro"><div class="am-kicker">科目三 · 精算数学</div>
    <h1>知识点总结</h1><p>{len(notes)} 个专题 · {sum(len(n['points']) for n in notes)} 个核心考点 · {len(questions)} 道配套练习</p>
    <div class="an-tools"><label>查找考点<input type="search" id="an-search" placeholder="例如 免赔额、死亡力、B-F" maxlength="80"></label>
      <button id="an-reset" type="button">全部专题</button><button id="an-print" type="button">打印当前内容</button>
    </div><p id="an-status" role="status"></p>
  </div>
  <div class="an-layout"><nav class="an-menu" aria-label="专题目录">{''.join(contents)}</nav>
  <div class="an-chapters">{''.join(chapters)}</div></div>
</main>
<footer class="am-wrap am-foot"><a href="index.html">返回科三练习</a><a href="../about.html#contact">题目反馈</a></footer></div>
<script src="{static('account.js')}"></script><script src="{static('am-notes.js')}"></script></body></html>"""
