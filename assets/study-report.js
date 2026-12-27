(() => {
  'use strict';
  const account=window.StudyAccount;
  const main=document.getElementById('report');
  const url=new URL(location.href);
  const subject=url.searchParams.get('subject')==='am'?'am':'probability';
  const sea=subject==='am';
  const room=sea?'actuarial':'practice';
  const name=sea?'精算数学':'概率论与数理统计';
  const primary=sea?'科目三':'科目一';
  const focusId=Number(url.searchParams.get('exam'));
  const examUrl=room+'/exam.html';
  const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const text=v=>String(v).toLowerCase().normalize('NFKC').replace(/\s+/g,'');
  const pad=n=>String(n).padStart(2,'0');
  const date=t=>new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(t);
  const duration=t=>[Math.floor(t/3600000),Math.floor(t/60000)%60,Math.floor(t/1000)%60].map(pad).join(':');
  let api, questions, records, selected, guest, currentRows=[];
  let moduleName='', query='', sort='weak', level='details', page=0, historyPage=0;
  const pageSize=10, historySize=6;
  const fmt=n=>Number(n.toFixed(1));
  const closeTag='<span aria-hidden="true">›</span>';
  const sheetHref=id=>examUrl+'?history='+id;
  const ownReport=id=>'reports.html?subject='+subject+(id?'&exam='+id:'');
  const filterBy=id=>id===selected?.startedAt;
  function header(){
    const tabs=['probability','am'].map((key,i)=>
      '<a href="reports.html?subject='+key+'" '+(key===subject?'aria-current="page"':'')+'>'+
        (i?'科目三 · 精算数学':'科目一 · 概率论与数理统计')+'</a>').join('');
    return `<div class="rp-title"><h1>我的成绩</h1><span>${account.signedIn?'个人账户 · 云端模考记录':'游客 · 仅保存在此浏览器'}</span></div>
      <nav aria-label="切换科目" class="rp-subjects">${tabs}</nav>`;
  }
  function notice(pending) {
    let html='';
    if (pending) html+='<p class="rp-alert" role="alert">同步未完成，统计可能不完整。请保持标签页打开，联网后重试。<button data-op="retry">重新同步</button></p>';
    if (account.signedIn && guest.length) html+='<div class="rp-notice">本机还有 '+guest.length+' 场游客模考未导入，导入后仅添加考试记录。<button data-op="import">导入本机成绩</button></div>';
    if (!account.signedIn) html+='<div class="rp-notice">登录后，新成绩会保存到个人账户。已有游客成绩可在登录后选择导入。</div>';
    if (focusId && !selected) html+='<p class="rp-alert">当前没有该场记录，已显示本科全部模考。</p>';
    return html;
  }
  function chart(list) {
    const recent=list.slice(0,10).reverse();
    const marks=recent.map(s=>{
      const score=api.summary(s).score;
      const label=date(s.submittedAt)+' · '+score+' 分';
      return `<a class="rp-bar ${filterBy(s.startedAt)?'chosen':''}" href="${ownReport(s.startedAt)}#accuracy" title="${label}" aria-label="${label}">
        <span>${score}</span><i style="height:${Math.max(3,score*.76)}px"></i><small>${date(s.submittedAt).slice(5,10)}</small></a>`;
    }).join('');
    return `<div class="rp-trend"><h2>成绩走势 <small>最近 ${recent.length} 场</small></h2><div class="rp-plot">${marks}</div></div>`;
  }
  function overview() {
    const scores=records.map(e=>api.summary(e).score);
    const avg=fmt(scores.reduce((s,v)=>s+v,0)/scores.length);
    const max=scores.reduce((x,y)=>Math.max(x,y),0);
    return `<div class="rp-overview"><div class="rp-banner">
      <div><span>${primary} · 最近一次</span><div class="rp-score"><b>${scores[0]}</b> / 100 分</div>
      <div class="rp-metrics"><div>已交卷<b>${records.length} 场</b></div><div>平均分<b>${avg}</b></div><div>最高分<b>${max}</b></div></div></div>
    </div>${chart(records)}</div>`;
  }
  function pager(type,current,count,size) {
    const total=Math.ceil(count/size);
    if (total<=1) return '';
    return `<div class="rp-pager"><button data-op="${type}-back" ${current?'':'disabled'}>上一页</button>
      <span>${current+1} / ${total}</span><button data-op="${type}-next" ${current+1<total?'':'disabled'}>下一页</button></div>`;
  }
  function listHistory() {
    const rows=records.slice(historyPage*historySize,(historyPage+1)*historySize).map(e=>{
      const r=api.summary(e), active=filterBy(e.startedAt);
      return `<div class="rp-entry ${active?'selected':''}">
        <div><b>${r.modeTitle}</b><small>${date(e.submittedAt)}</small></div>
        <span class="rp-number">${r.score} <small>分</small></span>
        <span>${r.correct} / ${r.total} 题<small>答对 / 总题数</small></span>
        <span>${r.wrong} 错 · ${r.blank} 未答<small>用时 ${duration(r.duration)}</small></span>
        <div class="rp-links"><a href="${ownReport(e.startedAt)}#accuracy" ${active?'aria-current="true"':''}>本场分析</a>
        <a class="rp-quiet" href="${sheetHref(e.startedAt)}">回看试卷 ${closeTag}</a></div></div>`;
    }).join('');
    document.getElementById('rp-entries').innerHTML=rows+pager('history',historyPage,records.length,historySize);
  }
  function filterPanel() {
    const items=selected?[selected]:records;
    const focus=selected?api.summary(selected):null;
    const modules=api.modules(items);
    return `<section class="rp-box" id="accuracy"><div class="rp-row">
       <h2>知识点正确率</h2><div class="rp-switch"><button data-op="details" aria-pressed="true">知识点</button><button data-op="modules" aria-pressed="false">按专题</button></div></div>
       ${selected?`<p class="rp-active">${date(selected.submittedAt)} · ${focus.modeTitle} · ${focus.score} 分　<a href="${ownReport()}#accuracy">查看全部场次</a></p>`:`<p>累计 ${records.length} 场模考，未答计入总题次。${sea?'':'一题涉及多个考点时，分别计入对应考点。'}</p>`}
       <div class="rp-filters"><input type="search" id="rp-search" aria-label="搜索知识点或专题" placeholder="搜索知识点或专题" maxlength="90">
          <select id="rp-module" aria-label="专题"><option value="">全部专题</option>${modules.map(r=>'<option>'+escape(r.module)+'</option>').join('')}</select>
          <select id="rp-sort" aria-label="排序"><option value="weak">正确率从低到高</option><option value="strong">正确率从高到低</option><option value="many">考查次数最多</option><option value="miss">错题与未答最多</option></select>
       </div>
       <div id="rp-points"></div>
       <p class="rp-rule">正确率 = 答对题次 ÷ 模考总题次。复练优先选取该考点曾经答错或未答的题目，重复题只练一次。${sea?'':'科一未解锁时，仅能复练本机今日题组中的题目。'}</p>
      </section>`;
  }
  let topicRows, moduleRows;
  function renderRows() {
    const available=level==='details'?topicRows:moduleRows;
    const rows=available.filter(r=>(!moduleName || r.module===moduleName) && text(r.module+' '+r.topic).includes(text(query)));
    if (sort==='strong') rows.sort((a,b)=>b.accuracy-a.accuracy||b.total-a.total);
    if (sort==='many') rows.sort((a,b)=>b.total-a.total||a.accuracy-b.accuracy);
    if (sort==='miss') rows.sort((a,b)=>(b.total-b.correct)-(a.total-a.correct)||b.total-a.total);
    currentRows=rows.slice(page*pageSize,(page+1)*pageSize);
    const out=document.getElementById('rp-points');
    const body=currentRows.map((r,i)=>{
      const label=level==='details'?r.topic:r.module;
      const width=r.accuracy;
      const ids=r.missedIds.length?r.missedIds:r.ids;
      return `<div class="rp-point">
        <div><b>${escape(label)}</b>${level==='details'?'<small>'+escape(r.module)+'</small>':''}</div>
        <div class="rp-rate"><div><strong>${width}%</strong><small>${r.correct} / ${r.total}</small></div><div class="rp-track"><i style="width:${width}%"></i></div></div>
        <div class="rp-misses"><span>${r.wrong} 错</span><span>${r.blank} 未答</span></div>
        <div class="rp-links"><button data-op="train" data-n="${i}">${r.missedIds.length?'复练':'巩固'} ${ids.length} 题</button>
        <a href="${sea?'actuarial/notes.html#m'+(questions.modules.indexOf(r.module)+1):'topics.html#module-'+(questions.modules.indexOf(r.module)+1)}">查知识点</a></div>
      </div>`;
    }).join('');
    out.innerHTML='<p class="rp-count" role="status">'+(rows.length?'共 '+rows.length+' 个'+(level==='details'?'知识点':'专题'):'未找到匹配的考点。请换个词或清除筛选。')+'</p>'+body+pager('topics',page,rows.length,pageSize);
  }
  async function load() {
    main.innerHTML=header()+'<p class="rp-loading" role="status">正在读取模考记录…</p>';
    const [bank,history]=await Promise.all([sea?Promise.resolve({questions:window.AM_QUESTIONS}):fetch('practice/bank.json').then(r=>r.json()),account.history(subject)]);
    questions=bank;
    if (sea) bank.modules=[...new Set(bank.questions.map(q=>q.module))];
    const engine=sea?window.AmExam.create(bank.questions):window.AmExam.createProbability(bank);
    api=window.StudyReports.create(subject,bank.questions,engine);
    records=api.exams(history.items);
    selected=records.find(s=>s.startedAt===focusId);
    if (selected) historyPage=Math.floor(records.indexOf(selected)/historySize);
    const found=new Set(records.map(e=>e.startedAt));
    guest=account.signedIn?api.exams(account.guestHistory(subject)).filter(e=>!found.has(e.startedAt)):[];
    const scope=selected?[selected]:records;
    topicRows=api.topics(scope);
    moduleRows=api.modules(scope);
    main.innerHTML=header()+notice(history.pending)+(records.length?
      overview()+`<section class="rp-box" id="history"><div class="rp-row"><h2>历次模考</h2>
      <a class="rp-cta" href="${examUrl}">进入模考</a></div>
      <p>按交卷时间排序 · 北京时间</p><div id="rp-entries"></div></section>`+filterPanel():
      `<section class="rp-banner rp-empty"><h2>${name}还没有模考成绩</h2>
      <p>交卷后可查看每场得分、用时和薄弱考点。</p>
      <a class="rp-cta" href="${examUrl}">去模拟考试</a></section>`)+
      '<p class="rp-foot">仅统计已交卷的模拟考试，日常练习不参与。旧版只可接回仍保留完整答题卡的场次。</p>';
    if (!records.length) return;
    listHistory();
    page=0;level='details';sort='weak';moduleName='';query='';
    renderRows();
    if (location.hash==='#accuracy' || location.hash==='#history') document.querySelector(location.hash).scrollIntoView();
  }
  function run() {
    load().catch(()=>{main.innerHTML=header()+'<section class="rp-box"><h2>暂时无法读取成绩</h2><p>请检查网络并重试。原有记录会保留。</p><button data-op="retry">重新读取</button></section>';});
  }
  function train(r) {
    const ids=r.missedIds.length?r.missedIds:r.ids;
    const transfer={subject,ids,owner:account.ownerId||'guest',created:Date.now()};
    try {
      sessionStorage.setItem('study-review-set',JSON.stringify(transfer));
      location.assign(room+'/index.html?review=topics');
    } catch (_) { alert('无法保存题组，请允许浏览器使用本机存储后重试。'); }
  }
  main.addEventListener('click',async event=>{
    const btn=event.target.closest('[data-op]');
    if (!btn || btn.disabled) return;
    const op=btn.dataset.op;
    if (op==='retry') return run();
    if (op==='import') {
      if(!confirm('把本机 '+guest.length+' 场'+name+'游客模考成绩和答题卡导入当前账户？不会覆盖已有记录。')) return;
      btn.disabled=true;btn.textContent='正在导入…';
      try { await account.importHistory(subject,guest);run(); }
      catch (_) {btn.disabled=false;btn.textContent='部分未同步，点击重试';}
      return;
    }
    if (op==='train') return train(currentRows[Number(btn.dataset.n)]);
    if (op==='details'||op==='modules') {
      level=op;page=0;
      main.querySelectorAll('.rp-switch button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.op===op)));
      renderRows();
    } else if (op.startsWith('topics-')) {
      page+=op.endsWith('next')?1:-1;
      renderRows();document.getElementById('accuracy').scrollIntoView();
    } else if (op.startsWith('history-')) {
      historyPage+=op.endsWith('next')?1:-1;
      listHistory();document.getElementById('history').scrollIntoView();
    }
  });
  main.addEventListener('input',e=>{
    if(e.target.id==='rp-search'){query=e.target.value;page=0;renderRows();}
  });
  main.addEventListener('change',e=>{
    if(e.target.id==='rp-module') moduleName=e.target.value;
    else if(e.target.id==='rp-sort') sort=e.target.value;
    else return;
    page=0;renderRows();
  });
  document.body.dataset.course=subject;
  window.addEventListener('pageshow',e=>{if(e.persisted) run();});
  run();
})();
