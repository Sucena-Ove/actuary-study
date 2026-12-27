(() => {
  'use strict';
  const root = document.querySelector('.am-shell');
  const main = root.querySelector('main');
  const byId = new Map();
  const data = window.AM_QUESTIONS;
  const letters = 'ABCDE';
  const collections = {book:'习题集改编', paper:'考前练手卷', recall:'考后回忆', formula:'公式汇总', original:'原创综合'};
  const paper = (data || []).filter(q => q.collection==='paper');
  const isPaper = s => s.ids.length===paper.length && s.ids.every((id,i)=>id===paper[i].id);
  function collectionName(q) {
    if (q.collection==='paper') return '练手卷 · 第 '+(q.id-3400)+' 题';
    if (q.collection==='book') return '习题集 · '+(q.source.match(/p[.][0-9]+/)?.[0] || '改编');
    return collections[q.collection];
  }
  const scopes = {all:'全部题目',fresh:'未练',wrong:'错题',stars:'收藏'};
  const levelList = ['基础','进阶','挑战'];
  const perPage = 12;
  const escape = v => String(v).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const icon = name => '<svg class="am-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + ({
    shuffle:'M3 6h2q2 0 3 1.5l7.5 9Q16.5 18 19 18h2m-3-3 3 3-3 3M3 18h2q2 0 3-1.5l1.5-2M14 9l1.5-1.5Q16.5 6 19 6h2m-3-3 3 3-3 3',
    clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3.5 2',
    book:'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
    search:'M18 10A7.5 7.5 0 1 1 3 10a7.5 7.5 0 0 1 15 0m-2 5.5 5 5',
    star:'M12 2.6l3.1 6.1 6.8 1-4.9 4.8 1.2 6.9-6.2-3.2-6.2 3.2L7 14.5 2.1 9.7l6.8-1z',
    tick:'M4 12l5 5L20 6',cross:'M5 5l14 14M19 5 5 19',
    start:'M6 4l13 8-13 8z',back:'M14 6l-6 6 6 6'
  })[name] + '"/></svg>';
  let progress, modules, recall, state = 'home', activeId = 0, toastTimer, previousSession;
  const filters = {module:'',source:'',level:'',text:'',scope:'all',page:0};
  const normalize = s => String(s).normalize('NFKC').toLowerCase().trim();
  const {engine, guestKey, blank, validate} = window.AmProgress;
  let examTimer;
  function checkDeadline() {
    clearTimeout(examTimer);
    if (!progress?.exam || progress.exam.submittedAt!==null) return;
    const left=engine.remaining(progress.exam);
    if (left>0) {
      examTimer=setTimeout(checkDeadline,left);
      return;
    }
    // Another tab may still be saving the exam. Recheck when this one is visible.
    if (document.hidden) return;
    engine.submit(progress);
    // Merely following a single-question link must not replace a previous draft.
    save(true);
    if (state==='home' && main.querySelector('.am-exam-link')) home();
    announce('模拟考试已到时并自动交卷，可查看考试结果。');
  }
  function announce(msg) {
    const box=root.querySelector('.am-toast');
    box.textContent=msg;
    box.hidden=false;
    clearTimeout(toastTimer);
    toastTimer=setTimeout(() => {box.hidden=true;},3300);
  }
  function save(keepPreview=false) {
    if (!keepPreview) previousSession=undefined;
    const data=previousSession===undefined ? progress : {...progress,session:previousSession};
    try { window.StudyAccount.save(data); }
    catch { announce('记录暂未保存，请检查浏览器存储设置。'); }
  }
  function panels(q,checked=false) {
    const id=q?.id || 0;
    const votes=document.getElementById('question-votes');
    const comments=document.getElementById('question-comments');
    const jobs=[
      [window.ActuaryVotes,votes,id ? {questionId:id,canVote:checked} : null],
      [window.ActuaryComments,comments,id && checked ? {questionId:id,questionTitle:q.tag} : null]
    ];
    for (const [api,el,options] of jobs) {
      try {
        if (activeId!==id || !options) { api?.unmount(); el.hidden=true; }
        if (options) api?.mount(el,options);
      } catch { el.hidden=true; }
    }
    activeId=id;
  }
  function syncUrl(add=false) {
    const url = new URL(location.href);
    for (const k of ['source','module','level']) {
      if (filters[k]) url.searchParams.set(k,filters[k]);
      else url.searchParams.delete(k);
    }
    if (state==='question') url.searchParams.set('question',progress.session.ids[progress.session.index]);
    else url.searchParams.delete('question');
    url.hash=state==='summary' ? 'summary' : '';
    try { history[add?'pushState':'replaceState']({am:state},'',url); } catch {}
  }
  function go(view,add=false) {
    window.StudyFeedback?.stop();
    if (view==='home' && previousSession!==undefined) {
      progress.session=previousSession;
      previousSession=undefined;
    }
    state=view;
    syncUrl(add);
    if (view==='home') home();
    else if (view==='summary') summary();
    else showQuestion();
    main.focus({preventScroll:true});
    window.scrollTo(0,0);
  }
  function fromUrl() {
    const url=new URL(location.href);
    if (url.searchParams.get('review')==='topics') {
      const ids=window.StudyAccount.reviewSet('am').filter(id=>byId.has(id));
      url.searchParams.delete('review');
      history.replaceState(null,'',url);
      go('home');
      if(ids.length) start(ids,'考点复练');
      else announce('复练题组已过期，请从我的成绩重新选择。');
      return;
    }
    const id=Number(url.searchParams.get('question'));
    const key = url.searchParams.get('source');
    filters.source=Object.hasOwn(collections,key) ? key : '';
    filters.module=modules.includes(url.searchParams.get('module')) ? url.searchParams.get('module') : '';
    filters.level=levelList.includes(url.searchParams.get('level')) ? url.searchParams.get('level') : '';
    const s=progress.session;
    if (s && location.hash==='#summary') return go('summary');
    if (byId.has(id)) {
      if (s?.ids.includes(id)) {
        s.index=s.ids.indexOf(id);
        return go('question');
      }
      // A link or an account-switch reload is not itself an attempt.
      previousSession=s;
      progress.session={ids:[id],title:'单题练习',index:0,answers:{},checked:[],done:false};
      return go('question');
    }
    go('home');
    if (url.hash==='#am-library') document.getElementById('am-library').scrollIntoView();
    if (url.searchParams.has('question')) announce('没有找到这道精算数学题，可以从目录重新选择。');
  }
  function home() {
    panels(null);
    const answered=Object.values(progress.stats);
    const right=answered.filter(t => t.lastCorrect).length;
    const s=progress.session;
    const showResume=s && !s.done && s.checked.length<s.ids.length;
    const examLabel=!progress.exam ? '模拟考试' : progress.exam.submittedAt===null ? '继续考试' : '查看考试结果';
    const modOptions=modules.map(m => '<option'+(m===filters.module?' selected':'')+'>'+escape(m)+'</option>').join('');
    const sourceOptions=Object.entries(collections).map(([key,label]) =>
      '<option value="'+key+'"'+(key===filters.source?' selected':'')+'>'+label+' · '+data.filter(q=>q.collection===key).length+' 题</option>').join('');
    const levelOptions=levelList.map(l => '<option'+(l===filters.level?' selected':'')+'>'+l+'</option>').join('');
    main.innerHTML=`
      <section class="am-hero">
        <div class="am-kicker">科目三 <span>开放测试 · 免密钥</span></div>
        <h1>精算数学</h1>
        <p>${data.length} 道单选题，${modules.length} 个专题。先作答，再看分步解析。</p>
        <div class="am-actions">
          <button class="am-solid" data-am="shuffle">${icon('shuffle')}随机练 ${Math.min(10,data.length)} 题</button>
          <a class="am-exam-link" href="exam.html">${icon('clock')}${examLabel}</a>
          <a class="am-notes-link" href="notes.html">${icon('book')}知识点总结</a>
        </div>
      </section>
      <nav class="am-collections" aria-label="专项练习">
        <button data-am="paper"><strong>考前练手卷</strong><span>全卷 ${paper.length} 题 · 逐题看解析</span></button>
        <button data-am="book"><strong>精算数学习题集</strong><span>${data.filter(q=>q.collection==='book').length} 道改编题 · 按专题选题</span></button>
        <button data-am="recall"><strong>2025 年 10 月回忆</strong><span>${recall.length} 道改编与进阶题</span></button>
      </nav>
      <section class="am-progress" aria-label="学习进度">
        <div><span>已练 <b>${answered.length}</b> / ${data.length} 题</span>
        <progress value="${answered.length}" max="${data.length}" aria-label="已练题数"></progress>
        <span>最近作答正确率 <b>${answered.length ? Math.round(100*right/answered.length)+'%':'—'}</b></span></div>
        <a href="../reports.html?subject=am" class="am-review-link">我的成绩</a>
        ${showResume?'<button class="am-resume" data-am="resume">'+icon('start')+'继续上次 · '+(s.index+1)+' / '+s.ids.length+'</button>':''}
      </section>
      <section class="am-library" id="am-library" aria-labelledby="am-heading">
        <div class="am-headline">
          <h2 id="am-heading">题目目录</h2>
          <div class="am-tabs" aria-label="按练习状态筛选">
            ${Object.entries(scopes).map(([key,title]) => '<button data-am="scope" data-key="'+key+'" aria-pressed="'+(filters.scope===key)+'">'+title+(key==='wrong'||key==='stars'?' '+progress[key].length:'')+'</button>').join('')}
          </div>
        </div>
        <div class="am-filters">
          <label>${icon('search')}<input type="search" aria-label="搜索题目" maxlength="100" placeholder="搜索题号、考点或题干" id="am-search" value="${escape(filters.text)}"></label>
          <select aria-label="选择来源" id="am-source"><option value="">全部来源</option>${sourceOptions}</select>
          <select aria-label="选择专题" id="am-module"><option value="">全部专题</option>${modOptions}</select>
          <select aria-label="选择难度" id="am-level"><option value="">全部难度</option>${levelOptions}</select>
        </div>
        <div id="am-results"></div>
      </section>`;
    results();
  }
  function matches() {
    const words=normalize(filters.text).split(/\s+/);
    return data.filter(q => (!filters.source || filters.source===q.collection) && (!filters.module || filters.module===q.module) && (!filters.level || filters.level===q.level) &&
      (filters.scope==='all' || (filters.scope==='fresh' ? !progress.stats[q.id] : progress[filters.scope].includes(q.id))) &&
      words.every(word => normalize([q.id,q.module,q.tag,q.stem,q.source].join(' ')).includes(word)));
  }
  function results() {
    if (state==='home') syncUrl();
    const target=document.getElementById('am-results');
    const list=matches();
    const n=list.length, pages=Math.ceil(n/perPage);
    if (!n) {
      const empty = filters.scope==='wrong' && !progress.wrong.length ? '还没有错题。答错或选择不会的题会自动放在这里，答对后移出。'
        : filters.scope==='stars' && !progress.stars.length ? '还没有收藏。在做题时点一下星标，就能在这里找到它。'
        : filters.scope==='fresh' && Object.keys(progress.stats).length===data.length ? '已练完所有题目，可以再复习错题。' : '没有符合条件的题目，请换个关键词或调整筛选。';
      target.innerHTML='<div class="am-empty"><p role="status">'+empty+'</p><button data-am="reset">查看全部题目</button></div>';
      return;
    }
    filters.page=Math.max(0,Math.min(filters.page,pages-1));
    const start=perPage*filters.page;
    const rows=list.slice(start,start+perPage).map(q => {
      const star=progress.stars.includes(q.id);
      const status=progress.stats[q.id];
      return `<li><button class="am-result" data-am="single" data-id="${q.id}">
        <span class="am-id">#${q.id}</span>
        <span class="am-info">
          <span class="am-line"><strong>${escape(q.tag)}</strong><span class="am-level am-l${levelList.indexOf(q.level)}">${escape(q.level)}</span>
          ${star?'<span aria-label="已收藏" class="am-gold">'+icon('star')+'</span>':''}
          <span class="am-module">${escape(q.module)}</span><span class="am-origin">${escape(collectionName(q))}</span></span>
          <span class="am-stem">${escape(q.stem)}</span>
        </span>
        <span class="am-status ${status ? status.lastCorrect?'am-good':'am-bad':''}">${status ? status.lastCorrect?'已答对':'待复练':'未练'}</span>
      </button></li>`;
    }).join('');
    target.innerHTML=`
      <div class="am-result-head">
        <span role="status">共 <b>${n}</b> 题${filters.module||filters.source||filters.level||filters.text ? '<button class="am-link am-clear" data-am="reset">清除筛选</button>':''}</span>
        <div class="am-actions"><button data-am="random">随机练习</button>
          <button class="am-solid" data-am="ordered">${filters.scope==='wrong'?'错题复练':'顺序练习'}</button>
        </div>
      </div>
      ${filters.source==='paper' ? '<p class="am-paper-byline">张云翼 · 精算师考试考前练手卷，原卷 4 小时，每题 2.5 分。题后附原答案与复核说明。</p>':''}
      <ul class="am-rows">${rows}</ul>
      ${pages>1?`<div class="am-pager"><button data-am="prev-page" ${start?'':'disabled'}>上一页</button>
        <span>${filters.page+1} / ${pages}</span><button data-am="next-page" ${filters.page+1<pages?'':'disabled'}>下一页</button></div>`:''}`;
  }
  function randomize(ids) {
    const next=ids.slice();
    for (let i=next.length-1;i>0;i--) {
      const j=Math.floor(Math.random()*(i+1));
      [next[i],next[j]]=[next[j],next[i]];
    }
    return next;
  }
  function start(ids,title,push=state==='home') {
    if (!ids.length) return;
    const old=progress.session;
    if (old && !old.done && old.checked.length<old.ids.length && (old.checked.length || Object.keys(old.answers).length)) {
      if (!confirm('开始新练习将替换上一次未完成的题组。已核对的成绩、错题和收藏会保留，是否继续？')) return;
    }
    progress.session={ids:ids.slice(),title,index:0,answers:{},checked:[],done:false};
    save();
    go('question',push);
  }
  function favorite(id) {
    const star=progress.stars.includes(id);
    return '<button class="am-star" data-am="star" aria-pressed="'+star+'">'+icon('star')+(star?'已收藏':'收藏')+'</button>';
  }
  function figure(q) {
    if (q.id===3427) return '<img class="am-figure" src="../assets/am-mortality.svg" alt="左边的年度死亡概率在高龄时陡增。右边的指标先升至约 85 岁时的峰值，再降到接近零。">';
    if (!q.table) return '';
    const row = (items,cell) => '<tr>'+items.map(v=>'<'+cell+'>'+escape(v)+'</'+cell+'>').join('')+'</tr>';
    return '<div class="am-scroll" tabindex="0" role="region" aria-label="题目数据，可左右滑动"><table><thead>'+row(q.table.headers,'th')+'</thead><tbody>'+q.table.rows.map(items=>row(items,'td')).join('')+'</tbody></table></div>';
  }
  function showQuestion() {
    const s=progress.session;
    const id=s.ids[s.index], q=byId.get(id);
    const checked=s.checked.includes(id);
    const pick=s.answers[id], correct=pick===q.answer;
    const opt=q.options.map((label,i) => {
      const result=checked ? i===q.answer?' am-right':pick===i?' am-missed':'' : '';
      return `<button type="button" data-am="pick" class="am-option${result}" data-i="${i}" aria-pressed="${i===pick}" ${checked?'disabled':''}>
        <span>${letters[i]}</span><span>${escape(label)}</span>${result ? icon(i===q.answer?'tick':'cross'):''}
      </button>`;
    }).join('');
    main.innerHTML=`
      <div class="am-practice">
        <div class="am-bar"><button class="am-link" data-am="home">${icon('back')}题目目录</button>
          <span>${escape(s.title)} · ${s.index+1} / ${s.ids.length}</span>${favorite(id)}
        </div>
        <progress value="${s.checked.length}" max="${s.ids.length}" aria-label="已核对题数"></progress>
        <article class="am-card">
          <div class="am-question-meta"><span>#${id}</span> ${escape(collectionName(q))} · ${escape(q.module)} · ${escape(q.tag)}
            <span class="am-level am-l${levelList.indexOf(q.level)}">${escape(q.level)}</span></div>
          <h1 class="am-question">${escape(q.stem)}</h1>
          ${figure(q)}
          <div class="am-options" role="group" aria-label="单选题">${opt}</div>
          ${checked ? `<div class="am-verdict ${correct?'am-correct':'am-incorrect'}" tabindex="-1" role="status">
            <strong>${correct?'回答正确':pick===-1?'已加入错题':'回答错误'}</strong>
            <span>${pick>=0&&!correct?'你的选择 '+letters[pick]+' · ':''}正确答案 ${letters[q.answer]}</span>
          </div>` : `<div class="am-controls">
            <button data-am="skip" class="am-link">不会，查看解析</button>
            <button class="am-solid" data-am="check" ${pick>=0?'':'disabled'}>确认答案</button></div>`}
          ${checked ? `<section class="am-explainer">
            <h2>分步解析</h2><ol>${q.steps.map(v=>'<li>'+escape(v)+'</li>').join('')}</ol>
            <p class="am-pit"><strong>易错点</strong>${escape(q.pitfall)}</p>
            ${q.collection==='paper' ? '<p class="am-rubric">原卷答案 '+letters[q.originalAnswer]+(q.originalAnswer===q.answer?' · 与复核一致':' · 本站按复核答案 '+letters[q.answer]+' 判分，差异见易错点')+'</p>':''}
            <p class="am-source">参考 · ${escape(q.source)}</p>
            <a class="am-review-link" href="notes.html#m${modules.indexOf(q.module)+1}">复习 · ${escape(q.module)}</a>
          </section>`:''}
          <div class="am-controls am-bottom">
            <button data-am="previous" ${s.index>0?'':'disabled'}>上一题</button>
            <button data-am="summary" class="am-link">查看小结</button>
            ${s.index+1<s.ids.length?'<button data-am="next" class="am-solid">下一题</button>':checked?'<button data-am="summary" class="am-solid">本组小结</button>':''}
          </div>
        </article>
      </div>`;
    const summaryLink=main.querySelector('.am-bottom .am-link');
    if (s.index+1===s.ids.length && checked) summaryLink.remove();
    panels(q,checked);
  }
  function check(skip) {
    const s=progress.session, id=s.ids[s.index];
    if (s.checked.includes(id) || (!skip && !(s.answers[id]>=0))) return;
    if (skip) s.answers[id]=-1;
    const ok=s.answers[id]===byId.get(id).answer;
    s.checked.push(id);
    const prev=progress.stats[id]||{attempts:0,correct:0};
    progress.stats[id]={attempts:prev.attempts+1,correct:prev.correct+Number(ok),lastCorrect:ok,at:Date.now()};
    progress.wrong=progress.wrong.filter(v=>v!==id);
    if (!ok) progress.wrong.unshift(id);
    save();
    showQuestion();
    const verdict=main.querySelector('.am-verdict');
    if (!skip) window.StudyFeedback?.play('am',ok,verdict);
    verdict.focus({preventScroll:true});
    if (verdict.getBoundingClientRect().bottom>window.innerHeight-90) verdict.scrollIntoView({block:'center'});
  }
  function summary() {
    panels(null);
    const s=progress.session;
    const missed=s.checked.filter(id=>s.answers[id]!==byId.get(id).answer);
    const left=s.ids.length-s.checked.length;
    if (!left && !s.done) {s.done=true;save();}
    main.innerHTML=`<div class="am-practice">
      <div class="am-bar"><button class="am-link" data-am="home">${icon('back')}题目目录</button><span>${escape(s.title)}</span></div>
      <article class="am-card">
        <h1>本组小结</h1>
        ${isPaper(s)?'<p class="am-score">考前练手卷 · 已得 '+(s.checked.length-missed.length)*2.5+' / 100 分</p><p>每题 2.5 分，按复核答案计分。未核对的题暂不计分。</p>':''}
        <p class="am-summary-count"><b>${s.checked.length-missed.length}</b> 题答对　<b>${missed.length}</b> 题待复练　<b>${left}</b> 题未核对</p>
        <div class="am-actions">
          ${left?'<button class="am-solid" data-am="continue">继续未完成</button>':''}
          ${missed.length?'<button data-am="missed" '+(left?'':'class="am-solid"')+'>复练本组错题</button>':''}
          <button data-am="repeat" ${left||missed.length?'':'class="am-solid"'}>再练一遍</button>
        </div>
        <h2>逐题回看</h2>
        <ul class="am-rows">${s.ids.map((id,i)=>{
          const status=s.checked.includes(id)?s.answers[id]===byId.get(id).answer?1:-1:0;
          return `<li><button data-am="review" data-i="${i}" class="am-review"><span>#${id}　${escape(byId.get(id).tag)}</span>
            <span class="${status===1?'am-good':status===-1?'am-bad':''}">${status===1?'答对':status===-1?'待复练':'未核对'}</span>
          </button></li>`;
        }).join('')}</ul>
      </article>
    </div>`;
  }
  function handle(e) {
    const btn=e.target.closest('button[data-am]');
    if (!btn || btn.disabled) return;
    const s=progress.session;
    const id=s?.ids[s.index];
    const i=Number(btn.dataset.i);
    switch (btn.dataset.am) {
      case 'home': go('home'); break;
      case 'resume': go('question',true); break;
      case 'shuffle': start(randomize(data.map(q=>q.id)).slice(0,10),'随机练习'); break;
      case 'paper':
        if (s && isPaper(s) && !s.done && s.checked.length<s.ids.length) go('question',true);
        else start(paper.map(q=>q.id),'考前练手卷');
        break;
      case 'book':
        Object.assign(filters,{scope:'all',module:'',source:'book',level:'',text:'',page:0});
        home();
        document.getElementById('am-library').scrollIntoView();
        break;
      case 'recall': start(recall,'回忆改编'); break;
      case 'scope':
        filters.scope=btn.dataset.key;
        filters.page=0;
        main.querySelectorAll('[data-am="scope"]').forEach(b=>b.setAttribute('aria-pressed',b===btn));
        results();
        break;
      case 'prev-page':
      case 'next-page':
        filters.page+=btn.dataset.am==='prev-page'?-1:1;
        results();
        document.getElementById('am-library').scrollIntoView();
        break;
      case 'reset':
        Object.assign(filters,{scope:'all',module:'',source:'',level:'',text:'',page:0});
        home();
        break;
      case 'single': start([Number(btn.dataset.id)],'单题练习'); break;
      case 'ordered': start(matches().map(q=>q.id),filters.scope==='wrong'?'错题复练':'顺序练习'); break;
      case 'random': start(randomize(matches().map(q=>q.id)),'随机练习'); break;
      case 'pick':
        if (s.checked.includes(id)) break;
        s.answers[id]=i;
        save();
        main.querySelectorAll('.am-option').forEach(el=>el.setAttribute('aria-pressed',el===btn));
        main.querySelector('[data-am="check"]').disabled=false;
        break;
      case 'check': check(false); break;
      case 'skip': check(true); break;
      case 'star':
        if (progress.stars.includes(id)) progress.stars=progress.stars.filter(v=>v!==id);
        else progress.stars.push(id);
        save();
        btn.outerHTML=favorite(id);
        main.querySelector('.am-star').focus({preventScroll:true});
        break;
      case 'next':
      case 'previous':
      case 'review':
      case 'continue': {
        const step=btn.dataset.am;
        s.index=step==='continue'?s.ids.findIndex(id=>!s.checked.includes(id)):step==='review'?i:s.index+(step==='next'?1:-1);
        save();
        go('question');
        break;
      }
      case 'summary': go('summary'); break;
      case 'repeat': start(s.ids,s.title); break;
      case 'missed': start(s.checked.filter(id=>s.answers[id]!==byId.get(id).answer),'错题复练'); break;
    }
  }
  async function init() {
    if (!Array.isArray(data) || !data.length) throw Error('empty');
    for (const q of data) byId.set(q.id,q);
    modules=[...new Set(data.map(q=>q.module))];
    recall=data.filter(q=>/2025\s*年\s*10\s*月回忆/.test(q.source)).map(q=>q.id);
    progress=validate(await window.StudyAccount.connect('am',{
      guestKey,blank,validate,
      apply:(obj,source)=>{
        const next=validate(obj);
        if (source==='storage' && progress) {
          const saved=previousSession===undefined ? progress.session : previousSession;
          if (JSON.stringify(next.session)===JSON.stringify(saved)) {
            // A parallel exam tab updated the score or answer sheet only.
            progress={...next,session:progress.session};
            checkDeadline();
            if (state==='home') home();
            return;
          }
        }
        previousSession=undefined;
        progress=next;
        checkDeadline();
        Object.assign(filters,{scope:'all',module:'',source:'',level:'',text:'',page:0});
        go('home');
      }
    }));
    checkDeadline();
    document.addEventListener('visibilitychange',()=>{ if (!document.hidden) checkDeadline(); });
    window.addEventListener('pagehide',()=>clearTimeout(examTimer));
    main.addEventListener('click',handle);
    main.addEventListener('input',e=>{
      if (e.target.id!=='am-search') return;
      filters.text=e.target.value;
      filters.page=0;
      results();
    });
    main.addEventListener('change',e=>{
      if (e.target.id==='am-source') filters.source=e.target.value;
      else if (e.target.id==='am-module') filters.module=e.target.value;
      else if (e.target.id==='am-level') filters.level=e.target.value;
      else return;
      filters.page=0;
      results();
    });
    window.addEventListener('popstate',fromUrl);
    fromUrl();
  }
  init().catch(()=>{
    main.innerHTML='<div class="am-empty" role="alert">题库或学习记录暂时无法打开，请检查网络。<p><button type="button">重新加载</button></p></div>';
    main.querySelector('button').onclick=()=>location.reload();
  });
})();
