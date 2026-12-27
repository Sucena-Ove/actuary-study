(() => {
  'use strict';
  const main = document.getElementById('main');
  const dialog = document.querySelector('.ex-prompt');
  const account = window.StudyAccount;
  const questions = window.AM_QUESTIONS || [];
  const all = new Map(questions.map(q => [q.id,q]));
  const modules = [...new Set(questions.map(q => q.module))];
  const {engine, blank, validate, guestKey} = window.AmProgress;
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const letter = i => 'ABCDE'[i] || '未答';
  const title = exam => exam.mode==='paper' ? '考前练手卷' : '随机模拟卷';
  let progress, paper, screen, interval, filter='all', index=0, mode='paper';
  const groupNames={all:'全部',missed:'错题与未答',flags:'已标记'};
  const view = html => {
    main.innerHTML=html;
    main.focus({preventScroll:true});
    window.scrollTo(0,0);
  };
  const save = () => account.save(progress);
  const answered = id => Number.isInteger(paper.answers[id]);
  const flagged = id => paper.flags.includes(id);
  const correct = id => paper.answers[id]===all.get(id).answer;
  const fmt = ms => {
    const seconds = Math.max(0,Math.ceil(ms/1000));
    return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
  };
  const action = (key,text,cls='',extra='') => '<button type="button" class="'+cls+'" data-ex="'+key+'" '+extra+'>'+text+'</button>';
  const disabled = v => v?'disabled':'';
  const flagIcon='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" aria-hidden="true"><path d="M5 22V3m0 1c6-5 9 4 15 0v11c-6 4-9-5-15 0"/></svg>';
  function statusLine() {
    return '<p class="ex-saved" data-study-status>'+esc(account.status || '自动保存进度')+'</p>';
  }
  function intro() {
    screen='intro';
    view(`<section class="am-hero ex-banner">
      <div class="am-kicker">科目三 <span>模拟考试</span></div>
      <h1>精算数学</h1>
      <p>40 道单选题　·　4 小时　·　满分 100 分</p>
    </section>
    <section class="am-card ex-setup">
      <h2>选择试卷</h2>
      <div class="ex-modes">
       <label><input type="radio" name="mode" value="paper" ${mode==='paper'?'checked':''}><span><b>考前练手卷</b><small>按张云翼练手卷原顺序作答。每题 5 个选项，按本站复核答案计分。</small></span></label>
       <label><input type="radio" name="mode" value="random" ${mode==='random'?'checked':''}><span><b>随机模拟卷</b><small>从 ${questions.length} 道题中抽取，覆盖 ${modules.length} 个专题。每个专题 3 至 4 题，每题 4 或 5 个选项。</small></span></label>
      </div>
      <div class="ex-rules"><h3>考前须知</h3><ul>
        <li>每题 2.5 分。考中可改选、跳题、标记，交卷后统一查看解析。</li>
        <li>点击开始后连续计时。刷新或离开不暂停，超时自动交卷。关闭页面后，下次打开时按截止时间结算。</li>
        <li>错题和未答题会进入科三错题本。新一场考试会替换上次的答题卡，日常练习进度保留。</li>
      </ul></div>
      <div class="ex-row"><span class="ex-hint">${account.signedIn?'使用同一账号继续作答，请等同步完成再换设备。':'游客成绩保存在此浏览器。需要同步请先登录。'}</span>
      ${action('start','开始考试','am-solid ex-start')}</div>
      ${paper?.submittedAt ? action('result','返回上次成绩','am-link'):''}
    </section>`);
  }
  function start() {
    if (paper && paper.submittedAt===null) return showExam();
    paper = progress.exam = engine.start(mode);
    save();
    openRecord();
  }
  function tableFor(q) {
    if (q.id===3427) return '<img class="am-figure" src="../assets/am-mortality.svg" alt="年度死亡率与待识别指标随年龄的变化">';
    if (!q.table) return '';
    const row = (values,cell) => '<tr>'+values.map(v=>'<'+cell+'>'+esc(v)+'</'+cell+'>').join('')+'</tr>';
    return '<div class="am-scroll" tabindex="0" role="region" aria-label="题目数据，可横向滚动"><table><thead>'+row(q.table.headers,'th')+'</thead><tbody>'+q.table.rows.map(r=>row(r,'td')).join('')+'</tbody></table></div>';
  }
  function item(n,review=false) {
    const id=paper.ids[n], q=all.get(id), pick=paper.answers[id];
    const mark=flagged(id);
    const options=q.options.map((text,i)=>{
      const state=review ? (i===q.answer?' am-right':i===pick?' am-missed':'') : '';
      const verdict=review ? (i===q.answer?'正确答案':i===pick?'你的选择':'') : '';
      return action('pick','<span>'+letter(i)+'</span><span>'+esc(text)+'</span>'+(verdict?'<small>'+verdict+'</small>':''),'am-option'+state,
        'data-value="'+i+'" aria-pressed="'+(i===pick)+'" '+disabled(review));
    }).join('');
    return `<article class="am-card ex-item">
    <div class="ex-row"><b>第 ${n+1} 题 <span class="ex-hint"> / ${paper.ids.length} 题</span></b>
    ${review?'<span class="ex-hint">#'+id+' · '+esc(q.tag)+'</span>':action('flag',flagIcon+(mark?'已标记':'标记本题'),'ex-flag','aria-pressed="'+mark+'"')}</div>
    <h2 class="am-question">${esc(q.stem)}</h2>${tableFor(q)}
    <div class="am-options" role="group" aria-label="选择答案">${options}</div>
    ${review ? explanation(q,pick) : '<div class="ex-below">'+action('clear','清除选择','am-link',disabled(!answered(id)))+'<span>每题 2.5 分</span></div>'}
    </article>`;
  }
  function explanation(q,pick) {
    const right=pick===q.answer;
    return `<section class="am-explainer">
    <div class="am-verdict ${right?'am-correct':'am-incorrect'}"><b>${right?'回答正确':pick===undefined?'未作答':'回答错误'}</b>
      <span>你的选择　${letter(pick)}　 正确答案　${letter(q.answer)}</span></div>
    <h3>分步解析</h3><ol>${q.steps.map(s=>'<li>'+esc(s)+'</li>').join('')}</ol>
    <p class="am-pit"><strong>易错点</strong>${esc(q.pitfall)}</p>
    ${q.collection==='paper'?'<p class="am-rubric">原卷答案 '+letter(q.originalAnswer)+(q.originalAnswer===q.answer?' · 与复核一致':' · 按复核答案 '+letter(q.answer)+' 计分')+'</p>':''}
    <p class="am-source">${esc(q.source)}</p>
    <a class="am-review-link" href="notes.html#m${modules.indexOf(q.module)+1}">复习 · ${esc(q.module)}</a>
    </section>`;
  }
  function sheet(review=false) {
    const total=paper.ids.filter(answered).length;
    const nav=paper.ids.map((id,n)=>{
      const state=review ? (!answered(id)?'empty':correct(id)?'good':'bad') : (answered(id)?'filled':'empty');
      const name=({good:'答对',bad:'答错',empty:'未答',filled:'已答'})[state];
      const mark=flagged(id);
      return action(review?'review':'jump',n+1,'ex-number '+state+(mark?' marked':''),
        'data-value="'+n+'" aria-label="第 '+(n+1)+' 题，'+name+(mark?'，已标记':'')+'"'+(!review && n===paper.index?' aria-current="step"':''));
    }).join('');
    return `<aside id="ex-sheet" class="am-card ex-sheet" tabindex="-1">
      <div class="ex-row"><h2>答题卡</h2><span>已答 ${total} / 40</span></div>
      <div class="ex-legend">${review?'<span class="good">答对</span><span class="bad">答错</span>':'<span class="filled">已答</span>'}<span>未答 ${40-total}</span><span class="marked">标记 ${paper.flags.length}</span></div>
      <div class="ex-numbers">${nav}</div>
      ${review?'':action('submit','交卷','am-solid ex-submit')+statusLine()}
    </aside>`;
  }
  function updateAnswer() {
    const id=paper.ids[paper.index];
    main.querySelectorAll('[data-ex=pick]').forEach(b=>b.setAttribute('aria-pressed', Number(b.dataset.value)===paper.answers[id]));
    main.querySelector('[data-ex=clear]').disabled=!answered(id);
    const b=main.querySelector('[data-ex=flag]');
    b.setAttribute('aria-pressed',flagged(id));
    b.innerHTML=flagIcon+(flagged(id)?'已标记':'标记本题');
    main.querySelector('#ex-sheet').outerHTML=sheet();
    main.querySelector('progress').value=paper.ids.filter(answered).length;
  }
  function showExam() {
    if (!paper || paper.submittedAt!==null) return openRecord();
    if (!engine.remaining(paper)) return grade();
    screen='exam';
    const last=paper.index===paper.ids.length-1;
    view(`<div class="ex-title">
      <h1>精算数学<span> · ${title(paper)}</span></h1>
      ${action('sheet','答题卡','ex-mobile')}
      <div class="ex-time">剩余时间 <strong role="timer" id="ex-timer">${fmt(engine.remaining(paper))}</strong></div>
    </div>
    <progress aria-label="已作答" value="${paper.ids.filter(answered).length}" max="40"></progress>
    <div class="ex-layout"><div class="ex-left">${item(paper.index)}
      <div class="ex-controls">
        ${action('prev','上一题','',disabled(paper.index===0))}
        ${action('submit','交卷','ex-mobile')}
        ${last?action('sheet','检查答题卡','am-solid'):action('next','下一题','am-solid')}
      </div></div>
      ${sheet()}
    </div>`);
    tick();
  }
  function tick() {
    // A hidden tab may be behind a newer answer sheet in another tab.
    // The absolute deadline still applies when it is brought back into view.
    if (document.hidden || !paper || paper.submittedAt!==null) return;
    const remaining=engine.remaining(paper);
    if (remaining===0) return grade();
    const timer=document.getElementById('ex-timer');
    if (timer) {
      timer.textContent=fmt(remaining);
      timer.classList.toggle('urgent',remaining<=600000);
    }
  }
  function openPrompt() {
    const unanswered=paper.ids.filter(id=>!answered(id)).length;
    dialog.innerHTML=`<h2 id="prompt-title">确认交卷？</h2>
    <p>已答 ${40-unanswered} 题，未答 ${unanswered} 题，标记 ${paper.flags.length} 题。</p>
    <p>交卷后不能更改答案。未答题计 0 分，和错题一起加入错题本。</p>
    <div class="ex-row">${action('cancel','继续检查')}${action('grade','确认交卷','am-solid')}</div>`;
    dialog.showModal();
  }
  function grade() {
    clearInterval(interval);
    if (dialog.open) dialog.close();
    if (!paper || paper.submittedAt!==null) return;
    engine.submit(progress);
    save();
    results();
  }
  function results() {
    screen='result';
    filter='all';
    const r=engine.result(paper);
    const byModule = new Map();
    for (const id of paper.ids) {
      const name = all.get(id).module;
      if (!byModule.has(name)) byModule.set(name,{right:0,n:0});
      const row=byModule.get(name);
      row.n++;
      row.right+=Number(correct(id));
    }
    const details=[...byModule].sort(([,a],[,b])=>a.right/a.n-b.right/b.n).map(([key,val])=>
      '<a href="notes.html#m'+(modules.indexOf(key)+1)+'"><span>'+esc(key)+'</span><b>'+val.right+' / '+val.n+'</b></a>').join('');
    view(`<div class="ex-title"><h1>模拟考试成绩</h1>${action('again','重新组卷')}</div>
      <div class="ex-layout"><div class="ex-left">
      <section class="am-card ex-result">
       <p>${title(paper)} · ${paper.submittedAt===paper.deadline?'到时自动交卷':'已交卷'} · 用时 ${fmt(paper.submittedAt-paper.startedAt)}</p>
       <div class="ex-total"><b>${r.score}</b> / 100 分</div>
       <div class="ex-summary">答对 ${r.correct} 题　答错 ${r.wrong.length} 题　未答 ${r.blank.length} 题</div>
       <div class="am-actions">${action('all','逐题看解析','am-solid')}
       ${action('missed','只看错题与未答','',disabled(!r.wrong.length&&!r.blank.length))}
       ${action('flags','查看标记','',disabled(!paper.flags.length))}</div>
       <p class="ex-hint">错题和未答题已计入科三练习记录。<a href="index.html">前往题库复练</a></p>
       ${statusLine()}
      </section>
      <section class="am-card ex-modules"><h2>专题表现</h2><p class="ex-hint">按正确率从低到高排列，点击专题复习。</p><div>${details}</div></section>
      </div>${sheet(true)}</div>`);
  }
  function reviewIds() {
    return paper.ids.map((id,i)=>i).filter(n=>filter==='all'||(filter==='missed'?!correct(paper.ids[n]):flagged(paper.ids[n])));
  }
  function review(n) {
    screen='review';
    index=n;
    const subset=reviewIds(),pos=subset.indexOf(n);
    view(`<div class="am-practice ex-review"><div class="ex-title">${action('result','返回成绩')}
       <h1>${groupNames[filter]} · ${pos+1} / ${subset.length}</h1></div>
      ${item(index,true)}
      <div class="ex-controls">${action('prev','上一题','',disabled(pos===0))}
        ${pos+1===subset.length?action('result','返回成绩','am-solid'):action('next','下一题','am-solid')}</div></div>`);
  }
  function openRecord() {
    if (dialog.open) dialog.close();
    clearInterval(interval);
    if (!paper) return intro();
    mode=paper.mode;
    if (paper.submittedAt!==null) return results();
    interval=setInterval(tick,500);
    showExam();
  }
  function handle(event) {
    const btn=event.target.closest('button[data-ex]');
    if (!btn || btn.disabled || !progress) return;
    const cmd=btn.dataset.ex, n=Number(btn.dataset.value);
    if (screen==='intro' && cmd==='start') return start();
    if (!paper) return;
    if (paper.submittedAt!==null) {
      if (cmd==='again') return intro();
      if (cmd==='result') return results();
      if (cmd==='review') {filter='all';return review(n);}
      if (Object.hasOwn(groupNames,cmd)) {
        filter=cmd;
        if (reviewIds().length) review(reviewIds()[0]);
      } else if (cmd==='next'||cmd==='prev') {
        const list=reviewIds();
        review(list[list.indexOf(index)+(cmd==='prev'?-1:1)]);
      }
      return;
    }
    if (!engine.remaining(paper)) return grade();
    const id=paper.ids[paper.index];
    if (cmd==='submit') return openPrompt();
    if (cmd==='cancel') return dialog.close();
    if (cmd==='grade') return grade();
    if (cmd==='sheet') {
      const sheetEl=main.querySelector('#ex-sheet');
      sheetEl.focus();sheetEl.scrollIntoView({block:'start'});return;
    }
    if (cmd==='pick'||cmd==='clear'||cmd==='flag') {
      if (cmd==='pick') paper.answers[id]=n;
      if (cmd==='clear') delete paper.answers[id];
      if (cmd==='flag') paper.flags=flagged(id)?paper.flags.filter(x=>x!==id):[...paper.flags,id];
      save();
      updateAnswer();
    } else if (['prev','next','jump'].includes(cmd)) {
      const move=cmd==='jump'?n:paper.index+(cmd==='prev'?-1:1);
      if (move<0||move>=paper.ids.length) return;
      paper.index=move;
      save();
      showExam();
    }
  }
  async function init() {
    if (!questions.length) throw Error('bank');
    function apply(raw,source) {
      const old=paper;
      progress=validate(raw);
      paper=progress.exam;
      if (source==='storage' && old && JSON.stringify(old)===JSON.stringify(paper)) return;
      openRecord();
    }
    const loaded=await account.connect('am',{guestKey,blank,validate,apply});
    main.addEventListener('click',handle);
    dialog.addEventListener('click',handle);
    main.addEventListener('change',e=>{if(e.target.name==='mode') mode=e.target.value;});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden) tick();});
    window.addEventListener('pagehide',()=>clearInterval(interval));
    apply(loaded);
  }
  init().catch(()=>{main.innerHTML='<div class="am-empty">考试进度暂时无法读取，请刷新重试。<p><a href="index.html">返回科三题库</a></p></div>';});
})();
