// Both the regular practice room and the timed exam persist one subject record.
(() => {
  'use strict';
  const data = window.AM_QUESTIONS || [];
  const byId = new Map(data.map(q => [q.id,q]));
  const engine = window.AmExam.create(data);
  const guestKey = 'actuary-am-progress-v1';
  const blank = () => ({stats:{},wrong:[],stars:[],session:null,exam:null});
  const idsOnly = ids => Array.isArray(ids) ? [...new Set(ids.filter(id => byId.has(id)))] : [];
  function validate(raw) {
    const next = blank();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return next;
    next.exam = engine.validate(raw.exam);
    next.stars = idsOnly(raw.stars);
    next.wrong = idsOnly(raw.wrong);
    for (const {id} of data) {
      const t = raw.stats?.[id];
      if (t && Number.isSafeInteger(t.attempts) && t.attempts>0 && Number.isSafeInteger(t.correct) &&
          t.correct>=0 && t.correct<=t.attempts && typeof t.lastCorrect === 'boolean') {
        next.stats[id] = {attempts:t.attempts,correct:t.correct,lastCorrect:t.lastCorrect,
          at:Number.isSafeInteger(t.at) && t.at>0 ? t.at : 0};
      }
    }
    const s = raw.session;
    const ids = idsOnly(s?.ids);
    if (ids.length) {
      const session = {ids,index:0,answers:{},checked:[],title:'精算练习',done:false};
      if (Number.isInteger(s.index) && s.index>=0 && s.index<ids.length) session.index = s.index;
      if (typeof s.title==='string') session.title = s.title.slice(0,60);
      for (const id of ids) {
        const answer = s.answers?.[id];
        if (Number.isInteger(answer) && answer>=-1 && answer<byId.get(id).options.length) session.answers[id]=answer;
      }
      session.checked=idsOnly(s.checked).filter(id => ids.includes(id) && session.answers[id]!==undefined);
      session.done = s.done===true && session.checked.length===ids.length;
      next.session=session;
    }
    return next;
  }
  window.AmProgress = Object.freeze({blank, validate, engine, guestKey});
})();
