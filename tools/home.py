"""Course-neutral start page for the two study rooms."""
from collections import Counter
from html import escape
from urllib.parse import quote
import json
from .actuarial import asset


def home_page(root, site_url, questions, am):
    prob = Counter(q['module'] for q in questions)
    actuarial = Counter(q['module'] for q in am)
    curriculum = json.loads((root/'content/knowledge-map.json').read_text(encoding='utf8'))
    notes = json.loads((root/'content/am-notes.json').read_text(encoding='utf8'))
    n_tags = sum(len(g['tags']) for m in curriculum['modules'] for g in m['groups'])
    n_rules = sum(len(m['points']) for m in notes)
    n_book = sum(q['collection']=='book' for q in am)
    n_paper = sum(q['collection']=='paper' for q in am)
    def static(name):
        return 'assets/'+asset(root/'assets'/name)

    def icon(name):
        paths = {
          'book':'M12 6C9 4 6 4 2 5v14q5-1.5 10 1 5-2.5 10-1V5q-6-1.5-10 1zm0 0v14',
          'list':'M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1',
          'map':'M6 4h12v5H6zM12 9v3m-7 3v-3h14v3M2 15h6v5H2zm14 0h6v5h-6z',
          'note':'M14 3H5v18h14V8l-5-5v5h5M8 12h8M8 16h6',
          'clock':'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
          'search':'M18 10a8 8 0 1 0-16 0 8 8 0 1 0 16 0M16 16l6 6',
          'dice':'M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM8 8h.1M16 8h.1M12 12h.1M8 16h.1M16 16h.1',
          'play':'M6 4v16l13-8z'
        }
        return f'<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.85"><path d="{paths[name]}"/></svg>'

    def resource(symbol, label, hint, href):
        return f'<a class="hub-resource" href="{href}">{icon(symbol)}<b>{label}</b><span>{hint}</span></a>'

    def directory(title, label, units, room):
        collection = questions if room=='forest' else am
        rows = []
        for name in units:
            url = ('questions.html?module=' if room=='forest' else 'actuarial/index.html?module=') + quote(name)
            if room=='ocean':
                url += '#am-library'
            keywords = set()
            for q in collection:
                if q['module']==name:
                    keywords.update(q.get('tags', [q.get('tag','')]))
            meta = escape(' '.join([label,title,name,*sorted(keywords)]))
            rows.append(f'<a href="{url}" data-topic="{meta}">{escape(name)}<small>{units[name]} 题</small></a>')
        return f'<section class="hub-directory {room}"><h3>{label} · {title}</h3><div>{"".join(rows)}</div></section>'

    ordered_prob = {m['module']:prob[m['module']] for m in curriculum['modules']}
    return f"""<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>精算随身练 · 概率论与数理统计、精算数学</title>
<meta name="description" content="精算师考试学习站。科目一概率论与数理统计 {len(questions)} 题，科目三精算数学 {len(am)} 题。提供知识导图、专题练习、考前模拟考试及分步解析。">
<meta name="theme-color" content="#f7f9f8"><link rel="canonical" href="{escape(site_url)}">
<link rel="icon" href="assets/favicon.svg">
<link rel="stylesheet" href="{static('account.css')}"><link rel="stylesheet" href="{static('home.css')}">
<script src="{static('home.js')}" defer></script></head>
<body><a class="hub-skip" href="#main">跳至正文</a>
<header class="hub-header"><div class="hub-width">
<a class="hub-brand" href="index.html"><span aria-hidden="true">Σ</span><div>精算随身练<small>ACTUARIAL STUDIES</small></div></a>
<nav aria-label="主导航"><a aria-current="page" href="index.html">学习首页</a><a href="reports.html">我的成绩</a><a href="#topics">专题速查</a><a href="games/index.html">小游戏</a><a href="about.html">关于本站</a></nav>
<button type="button" data-study-account>登录 / 注册</button>
</div></header>
<main class="hub-width" id="main">
<div class="hub-heading"><h1>选择学习科目</h1><p>共 {len(questions)+len(am):,} 道练习，登录后可同步两科进度。</p></div>
<div class="hub-pair">
<section class="hub-course forest" aria-labelledby="prob-name">
<a class="hub-scene" href="practice/index.html"><div><span>科目一</span><h2 id="prob-name">概率论与数理统计</h2>
<p>{len(questions)} 道题　·　{len(prob)} 个专题</p></div></a>
<div class="hub-body"><div class="hub-actions"><a class="hub-primary" href="practice/index.html">{icon('dice')}每日抽题</a><a href="practice/exam.html">{icon('clock')}模拟考试</a></div>
{resource('map','知识导图',f'{n_tags} 个精选考点','probability.html#knowledge-map')}
<div class="hub-resource hub-index">{icon('list')}<a href="questions.html"><b>题目目录</b></a><a href="topics.html"><span>知识点目录</span></a></div>
{resource('note','学习笔记','零截断泊松与 UMVUE','notes/zero-truncated-poisson.html')}
</div></section>
<section class="hub-course ocean" aria-labelledby="am-name">
<a class="hub-scene" href="actuarial/index.html"><div><span>科目三</span><h2 id="am-name">精算数学</h2>
<p>{len(am)} 道题　·　{len(actuarial)} 个专题</p></div></a>
<div class="hub-body"><div class="hub-actions"><a class="hub-primary" href="actuarial/index.html">{icon('play')}自由练习</a><a href="actuarial/exam.html">{icon('clock')}模拟考试</a></div>
{resource('book','知识点总结',f'{n_rules} 个核心考点','actuarial/notes.html')}
{resource('list','精算数学习题集',f'{n_book} 道改编题','actuarial/index.html?source=book#am-library')}
{resource('note','考前练手卷',f'{n_paper} 题 · 逐题解析','actuarial/index.html?source=paper#am-library')}
</div></section></div>
<section id="topics"><div class="hub-find"><h2>专题速查</h2>
<label>{icon('search')}<input aria-label="搜索两科专题或考点" placeholder="搜索专题或考点，如年金、条件概率" type="search" id="hub-search" maxlength="70"></label></div>
<div class="hub-pair" id="hub-results">
{directory("概率论与数理统计","科目一",ordered_prob,"forest")}
{directory("精算数学","科目三",actuarial,"ocean")}
</div>
<p role="status" id="hub-status"></p></section>
<noscript><p id="knowledge-map"><a href="probability.html#knowledge-map">打开科目一知识导图</a></p></noscript>
</main>
<footer><div class="hub-width"><span>精算随身练 · 题库修订版</span><nav aria-label="学习帮助"><a href="about.html">资料与来源</a><a href="about.html#contact">题目反馈</a><a href="https://space.bilibili.com/247892366" rel="noopener noreferrer">B 站 · 联系作者</a></nav></div></footer>
<script src="{static('account.js')}"></script></body></html>"""
