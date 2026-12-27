'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const core = require('../assets/am-exam-core.js');
const reports = require('../assets/study-report-core.js');
const bank = require('../source-data/bank.json');
const sandbox = {window:{}};
vm.runInNewContext(fs.readFileSync(require.resolve('../docs/actuarial/bank.js'),'utf8'),sandbox);
const amQuestions = sandbox.window.AM_QUESTIONS;
const probEngine = core.createProbability(bank);
const amEngine = core.create(amQuestions);
const prob = reports.create('probability',bank.questions,probEngine);
const am = reports.create('am',amQuestions,amEngine);
const time = Date.UTC(2026,9,23,15,59);
test('archived marks survive a later answer correction in summaries, topic reports and review',()=>{
  const sheet=daily(0,[1,3,4],{1:2,3:0});
  assert.equal(prob.summary(sheet).correct,1);
  const historical={...sheet,correctIds:[3]};
  assert.equal(probEngine.archived(historical).correctIds[0],3);
  assert.equal(probEngine.isCorrect(historical,1),false);
  assert.equal(probEngine.isCorrect(historical,3),true);
  assert.equal(probEngine.validate(historical).correctIds,undefined);
  assert.deepEqual(prob.modules([historical])[0].missedIds,[1,4]);
  assert.equal(prob.summary({...sheet,correctIds:[]}).score,0);
  assert.equal(prob.summary({...sheet,correctIds:[1,3]}).score,66.7);
  for (const invalid of [[1,1],[4],[5],['3']]) {
    assert.equal(prob.summary({...sheet,correctIds:invalid}).score,33.3);
  }
});
function daily(offset,ids,answers) {
  const exam = probEngine.start('daily',time+offset,ids);
  exam.answers = answers;
  probEngine.submit({exam},exam.startedAt+500);
  return exam;
}

test('browser API labels use the correct subject, discard source tags and deduplicate each label',()=>{
  const browser={window:{}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../assets/study-report-core.js'),'utf8'),browser);
  const api=browser.window.StudyReports.create('probability',bank.questions,probEngine);
  const q=bank.questions.find(x=>x.id===411);
  assert.deepEqual([...api.labels(q)],['系统可靠性','整数边界']);
  assert.deepEqual([...api.labels({...q,tags:['系统可靠性',' 系统可靠性 ','','计算器练习','SOA同型练习']})],['系统可靠性']);
  assert.deepEqual([...api.labels({...q,tags:['原创进阶','进阶挑战','照片回忆补充','回忆进阶16题','Ross拓展']})],[q.topic]);
  assert.deepEqual(am.labels(amQuestions.find(x=>x.id===3013)),['偿债基金']);
  assert.throws(()=>reports.create('unknown',bank.questions,probEngine));
});

test('records normalize and sort by submission time, leaving progress and duplicate copies intact',()=>{
  const first=daily(0,[1,3],{1:2,3:0});
  first.submittedAt=time+5000;
  const second=daily(1500,[10001],{10001:2});
  const malformed={...second,startedAt:second.startedAt+2000,ids:[99999]};
  const active=probEngine.start('original',time+3000);
  const input=[null,{},active,{total:50,correct:42,at:time},second,malformed,
    {...first,extra:'ignore'},structuredClone(first)];
  const snapshot=structuredClone(input);
  const clean=prob.exams(input);
  assert.deepEqual(clean,[first,second]);
  clean[0].ids[0]=999;
  clean[0].answers[1]=0;
  assert.deepEqual(input,snapshot);
  assert.deepEqual(prob.exams(undefined),[]);
  assert.equal(prob.summary(active),null);
  assert.equal(prob.summary({...first,subject:'am'}),null);
  assert.deepEqual(am.exams(input),[]);
  assert.deepEqual(prob.topics([]),[]);
});

test('daily report includes blanks, invalid options and reattempts without counting duplicate IDs for review',()=>{
  const a=daily(0,[1,363,3],{1:2,363:0,3:4});
  const b=daily(1000,[1,3],{3:0});
  assert.deepEqual(prob.summary(a),{score:33.3,correct:1,wrong:1,blank:1,total:3,duration:500,modeTitle:'今日模拟卷'});
  const rows=prob.topics([a,b,a]);
  assert.equal(rows.length,3);
  assert.deepEqual(rows.map(x=>x.accuracy),[0,0,33.3]);
  const bayes=rows.find(x=>x.topic==='贝叶斯公式');
  assert.deepEqual(bayes,{module:'概率基本性质',topic:'贝叶斯公式',correct:1,wrong:1,blank:1,total:3,
    accuracy:33.3,ids:[1,363],missedIds:[1,363]});
  const modules=prob.modules([a,b,b]);
  assert.equal(modules.length,1);
  assert.deepEqual(modules[0],{module:'概率基本性质',topic:'概率基本性质',correct:1,wrong:2,blank:2,total:5,
    accuracy:20,ids:[1,3,363],missedIds:[1,3,363]});
});

test('same label in separate modules has separate counts; weak ties show larger samples first',()=>{
  const exam=daily(0,[3,4,15,58],{3:1,15:1});
  const rows=prob.topics([exam]);
  const independences=rows.filter(r=>r.topic==='独立性');
  assert.equal(independences.length,2);
  assert.equal(rows[0],independences[0]);
  assert.equal(rows[0].module,'概率基本性质');
  assert.equal(rows[0].total,3);
  assert.equal(rows[0].blank,2);
  assert.equal(independences[1].module,'随机向量');
  assert.equal(independences[1].accuracy,100);
  assert.deepEqual(independences[1].missedIds,[]);
  assert.equal(prob.modules([exam]).reduce((acc,row)=>acc+row.total,0),4);
});

test('actuarial paper uses the corrected key, handles option E and uses elapsed time capped at deadline',()=>{
  const exam=amEngine.start('paper',time);
  for (const q of amQuestions.filter(q=>q.collection==='paper')) exam.answers[q.id]=q.originalAnswer;
  amEngine.submit({exam},exam.deadline+10000);
  assert.deepEqual(am.summary(exam),{score:90,correct:36,wrong:4,blank:0,total:40,duration:14400000,modeTitle:'考前练手卷'});
  assert.deepEqual(prob.exams([exam]),[]);
  assert.equal(am.topics([exam]).reduce((acc,row)=>acc+row.total,0),40);
  const incorrect=am.modules([exam]).flatMap(row=>row.missedIds).sort((a,b)=>a-b);
  assert.deepEqual(incorrect,[3403,3417,3430,3434]);
  assert.equal(am.summary({...exam,submittedAt:time}).duration,0);
});
