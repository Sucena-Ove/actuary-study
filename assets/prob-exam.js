// Probability uses the practice room's own draw and verified unlock on this device.
(() => {
  'use strict';
  async function read(file) {
    const response=await fetch(file);
    if (!response.ok) throw new Error('读取题库失败');
    return response.json();
  }
  async function load() {
    const [bank,math]=await Promise.all([read('bank.json'),read('math-map.json')]);
    const session=window.ProbabilityStudy.create(bank,math);
    const sources=new Map(bank.sources.map(s=>[s.id,s.title]));
    const list=bank.questions.map(q=>({...q,tag:q.topic,source:[sources.get(q.sourceId),q.sourceRef].filter(Boolean).join(' · ')}));
    const names={original:'模拟卷 A',paper:'考前练手卷',random:'随机模拟卷',daily:'今日模拟卷'};
    let verified='', generation=0, failure='';
    function full() {
      return !!verified && session.rememberedKey()===verified;
    }
    async function verify(input) {
      const run=++generation;
      verified='';
      failure='';
      window.StudyVault.lock();
      const code=input===undefined ? session.rememberedKey() : input.trim();
      if (!code) {if (input!==undefined) failure='请先输入科一密钥。'; return false;}
      try {
        await window.StudyVault.unlock(code);
        if (run!==generation) return false;
        if (input!==undefined) localStorage.setItem(session.accessKeyName,code);
        if (session.rememberedKey()!==code) throw new Error();
        verified=code;
        return true;
      } catch (err) {
        if (run===generation) {
          failure=['FORMAT','INVALID_KEY'].includes(err.code)?'密钥未通过验证，请核对后重试。':'暂时无法验证，请检查网络及本机存储后重试。';
        }
        return false;
      }
    }
    await verify();
    function today() {
      const draw=session.todayGoal();
      return {date:draw.date, target:draw.target, damaged:draw.damaged, ids:draw.damaged?[]:draw.ids.slice(0,50)};
    }
    function allowed(paper) {
      if (full()) return true;
      if (!paper || paper.mode!=='daily') return false;
      const draw=today();
      return draw.date===paper.dailyDate && draw.ids.length===paper.ids.length &&
        paper.ids.every((id,i)=>draw.ids[i]===id);
    }
    function createExam(mode) {
      if (mode!=='daily' && !full()) return null;
      const now=Date.now();
      const ids=mode==='daily'?today().ids:undefined;
      if (ids && !ids.length) return null;
      const candidate=session.engine.start(mode,now,ids);
      return allowed(candidate)?candidate:null;
    }
    function duration(n) {
      const seconds=n*bank.durationMinutes*60/50;
      return Math.floor(seconds/60)+' 分钟'+(seconds%60?' '+seconds%60+' 秒':'');
    }
    function setup(old,preferred) {
      const open=full();
      const draw=today();
      const size=draw.ids.length;
      const stale=old && !allowed(old);
      const selected=open ? (['paper','original','random'].includes(preferred)?preferred:'original') : 'daily';
      const option=(key,caption)=>'<label><input type="radio" name="mode" value="'+key+'" '+(selected===key?'checked':'')+'><span><b>'+names[key]+'</b><small>'+caption+'</small></span></label>';
      const choices=option('original','按题库第 1 至 50 题的顺序作答。')+
        option('paper','张云翼练手卷改编，题库第 51 至 100 题。')+
        option('random','从主科题中抽取 50 题，覆盖九个专题。');
      const intro=open ? '<h2>选择试卷</h2><div class="ex-modes">'+choices+'</div>' :
        `<section class="prob-draw">
          <div><h2>${size?'今日模拟卷 · '+size+' 题':draw.damaged?'今日题组暂不可用':'掷骰子，抽取今日试题'}</h2>
          <p>${size?'今日已抽 '+draw.target+' 题，'+(draw.target>50?'取前 50 题':'全部用于本卷')+'，限时 '+duration(size)+'。':draw.damaged?'本机抽题记录不完整，请明天再试或解锁完整卷。':'与每日练习共用同一次抽题。每题 3 分 36 秒，最多 50 题。'}</p>
          <small>未解锁时仅能在本机作答和复盘当日卷，请在北京时间零点前交卷。</small></div>
          ${!draw.target?'<button type="button" class="am-solid" data-ex="roll">掷骰抽题</button>':size?'<button type="button" class="am-solid" data-ex="start">开始今日模考</button>':''}
        </section>
        <section class="prob-lock"><div><h2>完整模拟卷</h2><p>模拟卷 A、考前练手卷、随机模拟卷 · 每卷 50 题，限时 180 分钟。</p></div>
        <form id="exam-unlock" autocomplete="off"><label for="exam-code">科一密钥</label><div><input type="password" name="code" id="exam-code" autocomplete="off" maxlength="100" placeholder="输入已有密钥" required><button type="submit">解锁并记住</button></div>
        <span role="status" id="ex-unlock-status">${failure}</span></form>
        <a href="../about.html#contact">联系作者</a></section>`;
      const banner=open?'50 道单选题　·　180 分钟　·　满分 100 分':size?'今日卷 '+size+' 题　·　'+duration(size)+'　·　百分制':'每日抽题模考　·　密钥解锁完整卷';
      const blocked=stale ? '<p class="prob-notice">'+(old.submittedAt!==null?'上次成绩为 '+session.engine.result(old).score+' 分。':'上次考试仍在计时。')+
        (old.mode==='daily'?'上次试卷不属于本机今天的题组。':'完整试卷需要在本机验证密钥。')+'解锁后可查看。'+(old.submittedAt===null?'开始新考试将替换未交卷的答题卡。':'已交卷的成绩可在「我的成绩」查看。')+'</p>':'';
      return {mode:selected,banner,html:blocked+intro,open,point:open?'每题 2 分。':'按答对比例折算为百分制。'};
    }
    function subscribe(refresh) {
      let key=session.rememberedKey(), day=session.dayKey(), rev=0;
      async function check(force) {
        const newKey=session.rememberedKey(), date=session.dayKey();
        if (newKey===key && date===day && !force) return;
        const run=++rev;
        day=date;
        const changed=key!==newKey;
        key=newKey;
        if (changed || force==='access') {
          const pending=verify();
          refresh();
          await pending;
        }
        if (rev===run) refresh();
      }
      window.addEventListener('storage',event=>{
        if (event.key===session.accessKeyName || event.key===null) {session.clearDrawCache();check('access');}
        else if (event.key===session.dailyKeyName) {session.clearDrawCache();check(true);}
      });
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)check(false);});
      const timer=setInterval(()=>check(false),1000);
      window.addEventListener('pagehide',()=>clearInterval(timer));
      return async input=>{
        ++rev;
        const ok=await verify(input);
        key=session.rememberedKey();
        return ok;
      };
    }
    return {session,questions:list,allowed,createExam,setup,subscribe,
      title:exam=>names[exam.mode], points:exam=>exam.ids.length===50?'每题 2 分':'按正确率折算百分制',
      topicLink:name=>'../topics.html#module-'+(bank.modules.indexOf(name)+1)};
  }
  window.ProbabilityExam={load};
})();
