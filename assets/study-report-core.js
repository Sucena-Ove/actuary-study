// Exam history only. Ordinary practice stats and the old "records" list can
// contain non-exam activity, so neither is sufficient to reconstruct a paper.
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StudyReports = factory();
})(typeof window === 'object' ? window : globalThis, function () {
  'use strict';
  const titles = Object.freeze({
    original:'模拟卷 A', paper:'考前练手卷', random:'随机模拟卷', daily:'今日模拟卷'
  });
  // These labels group questions by source, release, or practice format.
  const metadata = /回忆|新增|进阶挑战|原创进阶|照片|计算器练习|^(?:Ross|SOA|JYSG|教材|南审)/i;

  function create(subject, questions, engine) {
    if (!['probability','am'].includes(subject)) throw new TypeError('科目无效');
    const byId = new Map(questions.map(q => [q.id,q]));

    function labels(q) {
      const trim = text => typeof text === 'string' ? text.trim() : '';
      if (subject === 'am') return [trim(q.tag) || q.module];
      const tags = Array.isArray(q.tags) ? q.tags : [];
      const points = new Set(tags.map(trim).filter(t => t && !metadata.test(t)));
      return points.size ? [...points] : [trim(q.topic) || q.module];
    }

    function completed(raw) {
      if (!raw || raw.submittedAt == null || (raw.subject != null && raw.subject !== subject)) return null;
      const exam = engine.archived(raw);
      if (!exam || !Number.isFinite(new Date(exam.submittedAt).getTime()) ||
          exam.ids.some(id => !byId.has(id))) return null;
      return exam;
    }

    function exams(rawArray) {
      const unique = new Map();
      if (!Array.isArray(rawArray)) return [];
      for (const raw of rawArray) {
        const exam = completed(raw);
        // Keep the first valid copy (callers can put server records first).
        if (exam && !unique.has(exam.startedAt)) unique.set(exam.startedAt,exam);
      }
      return [...unique.values()].sort((a,b) => b.submittedAt-a.submittedAt || b.startedAt-a.startedAt);
    }

    function summary(raw) {
      const exam = completed(raw);
      if (!exam) return null;
      const result = engine.result(exam);
      return {
        score:result.score, correct:result.correct, wrong:result.wrong.length,
        blank:result.blank.length, total:exam.ids.length,
        duration:exam.submittedAt-exam.startedAt, modeTitle:titles[exam.mode]
      };
    }

    function aggregate(rawArray, byTopic) {
      const grouped = new Map();
      for (const exam of exams(rawArray)) {
        for (const id of exam.ids) {
          const q = byId.get(id);
          const module = q.module;
          const pick = exam.answers[id];
          // Topic counts can overlap. A module still counts a question once.
          for (const topic of byTopic ? labels(q) : [module]) {
            const key = JSON.stringify([module,topic]);
            let item = grouped.get(key);
            if (!item) {
              item = {module,topic,correct:0,wrong:0,blank:0,total:0,ids:new Set(),missedIds:new Set()};
              grouped.set(key,item);
            }
            item.total++;
            item.ids.add(id);
            if (engine.isCorrect(exam,id)) item.correct++;
            else {
              if (pick === undefined) item.blank++;
              else item.wrong++;
              item.missedIds.add(id);
            }
          }
        }
      }
      // Count each appearance in a submitted exam, but never repeat a question
      // in a review set. Unanswered items count towards the denominator.
      return [...grouped.values()].sort((a,b) =>
        a.correct*b.total-b.correct*a.total || b.total-a.total ||
        a.module.localeCompare(b.module,'zh-CN') || a.topic.localeCompare(b.topic,'zh-CN')
      ).map(row => ({
        ...row, accuracy:Math.round(1000*row.correct/row.total)/10,
        ids:[...row.ids], missedIds:[...row.missedIds]
      }));
    }
    return Object.freeze({
      exams, summary, labels, topics:list => aggregate(list,true), modules:list => aggregate(list,false)
    });
  }
  return Object.freeze({create});
});
