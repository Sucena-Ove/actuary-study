/* Shared by exam and ordinary study views. All times are epoch milliseconds. */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AmExam = factory();
})(typeof window === 'object' ? window : globalThis, function () {
  'use strict';
  const size = 40, duration = 4 * 60 * 60 * 1000;

  function shuffled(source) {
    const copy = Array.from(source);
    for (let n = copy.length; n > 1; n--) {
      const i = Math.floor(Math.random() * n);
      [copy[n - 1], copy[i]] = [copy[i], copy[n - 1]];
    }
    return copy;
  }

  function create(questions) {
    const byId = new Map(), groups = new Map();
    for (const q of questions) {
      byId.set(q.id, q);
      if (!groups.has(q.module)) groups.set(q.module, []);
      groups.get(q.module).push(q);
    }
    const paper = Array.from({length:size}, (_,i) => 3401 + i);

    function randomIds() {
      const topics = new Set(), stems = new Set(), ids = [];
      // Shuffle the modules too, so the four extra slots rotate between exams.
      const modules = shuffled(groups.values());
      modules.forEach((pool, i) => {
        const quota = Math.floor(size / modules.length) + Number(i < size % modules.length);
        const candidates = shuffled(pool);
        for (let j = 0; j < quota; j++) {
          const fresh = q => !stems.has(q.stem) && !topics.has(q.tag);
          const q = candidates.find(fresh) || candidates.find(q => !stems.has(q.stem));
          if (!q) throw new Error('专题题量不足，暂时无法组卷。');
          topics.add(q.tag);
          stems.add(q.stem);
          ids.push(q.id);
        }
      });
      return shuffled(ids);
    }

    function start(mode, now = Date.now()) {
      if (mode !== 'paper' && mode !== 'random') throw new Error('请选择试卷。');
      const ids = mode === 'paper' ? paper.slice() : randomIds();
      if (ids.length !== size || ids.some(id => !byId.has(id))) throw new Error('试卷不完整，请刷新后重试。');
      return {mode, ids, index:0, answers:{}, flags:[], startedAt:now, deadline:now + duration, submittedAt:null};
    }

    function validate(raw) {
      if (!raw || !['paper','random'].includes(raw.mode)) return null;
      const {mode, ids, startedAt, deadline, submittedAt} = raw;
      if (!Array.isArray(ids) || ids.length !== size || new Set(ids).size !== size ||
          ids.some((id, i) => !byId.has(id) || (mode === 'paper' && id !== paper[i]))) return null;
      if (!Number.isSafeInteger(startedAt) || startedAt < 0 || !Number.isSafeInteger(deadline) ||
          deadline !== startedAt + duration) return null;
      if (submittedAt !== null && (!Number.isSafeInteger(submittedAt) ||
          submittedAt < startedAt || submittedAt > deadline)) return null;
      const index = Number.isInteger(raw.index) && raw.index >= 0 && raw.index < size ? raw.index : 0;
      const answers = {};
      if (raw.answers && typeof raw.answers === 'object' && !Array.isArray(raw.answers)) {
        for (const id of ids) {
          const answer = raw.answers[id];
          if (Object.hasOwn(raw.answers,id) && Number.isInteger(answer) &&
              answer >= 0 && answer < byId.get(id).options.length) answers[id] = answer;
        }
      }
      const flags = Array.isArray(raw.flags) ? [...new Set(raw.flags.filter(id => ids.includes(id)))] : [];
      return {mode, ids:ids.slice(), index, answers, flags, startedAt, deadline, submittedAt};
    }

    function remaining(exam, now = Date.now()) {
      if (!exam || exam.submittedAt !== null) return 0;
      return Math.max(0, Math.min(duration, exam.deadline - now));
    }

    function result(exam) {
      if (!exam || exam.submittedAt == null) return null;
      let correct = 0;
      const wrong = [], blank = [];
      for (const id of exam.ids) {
        const answer = exam.answers[id];
        if (!Number.isInteger(answer) || answer < 0) blank.push(id);
        else if (answer === byId.get(id).answer) correct++;
        else wrong.push(id);
      }
      return {correct, wrong, blank, score:correct * (100 / size)};
    }

    function submit(progress, now = Date.now()) {
      const exam = progress.exam;
      if (!exam || exam.submittedAt !== null) return result(exam);
      const at = Math.max(exam.startedAt, Math.min(now, exam.deadline));
      exam.submittedAt = at;
      const stats = progress.stats || (progress.stats = {});
      const previous = new Set(progress.wrong);
      const missed = [];
      for (const id of exam.ids) {
        const ok = exam.answers[id] === byId.get(id).answer;
        const old = stats[id] || {attempts:0, correct:0, at:0};
        // An expired paper may be finalized after a newer ordinary practice answer.
        const latest = old.at <= at;
        stats[id] = {attempts:old.attempts+1, correct:old.correct+Number(ok),
          lastCorrect:latest ? ok : old.lastCorrect, at:latest ? at : old.at};
        if (latest) {
          previous.delete(id);
          if (!ok) missed.push(id);
        }
      }
      progress.wrong = missed.concat([...previous]);
      return result(exam);
    }
    return Object.freeze({start, validate, remaining, submit, result});
  }
  return Object.freeze({create});
});
