/* Shared by exam and ordinary study views. All times are epoch milliseconds. */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AmExam = factory();
})(typeof window === 'object' ? window : globalThis, function () {
  'use strict';
  function beijingDate(now) {
    const date = new Date(now + 8 * 60 * 60 * 1000);
    if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() > 9999) return null;
    return date.toISOString().slice(0,10);
  }

  function shuffled(source) {
    const copy = Array.from(source);
    for (let n = copy.length; n > 1; n--) {
      const i = Math.floor(Math.random() * n);
      [copy[n - 1], copy[i]] = [copy[i], copy[n - 1]];
    }
    return copy;
  }

  function create(questions) {
    return makeEngine(questions, {size:40, minutes:240, topic:'tag', papers:{paper:3401}});
  }

  function createProbability(bank) {
    return makeEngine(bank.questions, {
      size:50, minutes:bank.durationMinutes, topic:'topic', probability:true,
      papers:{original:1, paper:51}
    });
  }

  function makeEngine(questions, {size, minutes, topic, papers, probability=false}) {
    const duration = minutes * 60000;
    const durationFor = count => Math.round(duration * count / size);
    if (!Number.isSafeInteger(duration) || duration < size) throw new Error('考试时长无效。');
    const byId = new Map(), groups = new Map();
    for (const q of questions) {
      byId.set(q.id, q);
      // Daily draws may include extensions. Full random probability papers use core topics only.
      if (probability && q.scope !== 'core') continue;
      if (!groups.has(q.module)) groups.set(q.module, []);
      groups.get(q.module).push(q);
    }
    const modes = new Set([...Object.keys(papers), 'random']);
    if (probability) modes.add('daily');

    function randomIds() {
      const topics = new Set(), stems = new Set(), ids = [];
      // Shuffle the modules too, so the extra slots rotate between exams.
      const modules = shuffled(groups.values());
      modules.forEach((pool, i) => {
        const quota = Math.floor(size / modules.length) + Number(i < size % modules.length);
        const candidates = shuffled(pool);
        for (let j = 0; j < quota; j++) {
          const fresh = q => !stems.has(q.stem) && !topics.has(q[topic]);
          const q = candidates.find(fresh) || candidates.find(q => !stems.has(q.stem));
          if (!q) throw new Error('专题题量不足，暂时无法组卷。');
          topics.add(q[topic]);
          stems.add(q.stem);
          ids.push(q.id);
        }
      });
      return shuffled(ids);
    }

    function start(mode, now = Date.now(), dailyIds) {
      if (!modes.has(mode)) throw new Error('请选择试卷。');
      const ids = mode === 'daily' ? dailyIds : mode === 'random' ? randomIds()
        : Array.from({length:size}, (_,i) => papers[mode] + i);
      if (!Array.isArray(ids) || !Number.isSafeInteger(now)) throw new Error('无法开始考试。');
      const exam = validate({mode, ids, startedAt:now, deadline:now + durationFor(ids.length),
        submittedAt:null, dailyDate:beijingDate(now)});
      if (!exam) throw new Error('试卷不完整，请刷新后重试。');
      return exam;
    }

    function validate(raw) {
      if (!raw || !modes.has(raw.mode)) return null;
      const {mode, ids, startedAt, deadline, submittedAt} = raw;
      if (!Array.isArray(ids) || ids.length < 1 || ids.length > size ||
          (mode !== 'daily' && ids.length !== size) || new Set(ids).size !== ids.length) return null;
      for (const [i,id] of ids.entries()) {
        if (!byId.has(id) || (Object.hasOwn(papers, mode) && id !== papers[mode] + i)) return null;
        if (probability && mode === 'random' && byId.get(id).scope !== 'core') return null;
      }
      if (!Number.isSafeInteger(startedAt) || startedAt < 0 || !Number.isSafeInteger(deadline) ||
          deadline !== startedAt + durationFor(ids.length)) return null;
      if (mode === 'daily' && (!raw.dailyDate || raw.dailyDate !== beijingDate(startedAt))) return null;
      if (submittedAt !== null && (!Number.isSafeInteger(submittedAt) ||
          submittedAt < startedAt || submittedAt > deadline)) return null;
      const index = Number.isInteger(raw.index) && raw.index >= 0 && raw.index < ids.length ? raw.index : 0;
      const answers = {};
      if (raw.answers && typeof raw.answers === 'object' && !Array.isArray(raw.answers)) {
        for (const id of ids) {
          const answer = raw.answers[id];
          if (Object.hasOwn(raw.answers,id) && Number.isInteger(answer) &&
              answer >= 0 && answer < byId.get(id).options.length) answers[id] = answer;
        }
      }
      const flags = Array.isArray(raw.flags) ? [...new Set(raw.flags.filter(id => ids.includes(id)))] : [];
      const exam = {mode, ids:ids.slice(), index, answers, flags, startedAt, deadline, submittedAt};
      if (mode==='daily') exam.dailyDate = raw.dailyDate;
      return exam;
    }

    // Read grading snapshots only from history. Editable progress must never
    // carry a proposed grading result back to the server.
    function archived(raw) {
      const exam=validate(raw);
      if (!exam || exam.submittedAt===null) return null;
      const ids=raw.correctIds;
      if (Array.isArray(ids) && ids.length<=exam.ids.length && new Set(ids).size===ids.length &&
          ids.every(id=>exam.ids.includes(id) && Number.isInteger(exam.answers[id]))) {
        exam.correctIds=ids.slice();
      }
      return exam;
    }
    function isCorrect(exam,id) {
      return exam.correctIds ? exam.correctIds.includes(id) : exam.answers[id]===byId.get(id).answer;
    }

    function remaining(exam, now = Date.now()) {
      if (!exam || exam.submittedAt !== null) return 0;
      return Math.max(0, Math.min(exam.deadline - exam.startedAt, exam.deadline - now));
    }

    function result(exam) {
      if (!exam || exam.submittedAt == null) return null;
      let correct = 0;
      const wrong = [], blank = [];
      for (const id of exam.ids) {
        const answer = exam.answers[id];
        if (!Number.isInteger(answer) || answer < 0) blank.push(id);
        else if (isCorrect(exam,id)) correct++;
        else wrong.push(id);
      }
      return {correct, wrong, blank, score:Math.round(correct * 1000 / exam.ids.length) / 10};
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
      const graded = result(exam);
      if (probability) {
        const records = Array.isArray(progress.records) ? progress.records.slice() : [];
        records.push({total:exam.ids.length,correct:graded.correct,at});
        progress.records = records.sort((a,b)=>a.at-b.at).slice(-20);
      }
      return graded;
    }
    return Object.freeze({start, validate, archived, isCorrect, remaining, submit, result});
  }
  return Object.freeze({create, createProbability});
});
