'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const core = require('../assets/am-exam-core.js');
const bank = require('../source-data/bank.json');
const byId = new Map(bank.questions.map(q => [q.id,q]));
const engine = core.createProbability(bank);
const day = Date.UTC(2026,9,20,16), hour = 3600000;
const otherBank = {};
vm.runInNewContext(fs.readFileSync(require.resolve('../docs/actuarial/bank.js'),'utf8'),{window:otherBank});
const other = core.create(otherBank.AM_QUESTIONS);

test('both 50-question probability papers use the corresponding source and three-hour timing', () => {
  const sandbox = {window:{}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../assets/am-exam-core.js'),'utf8'),sandbox);
  const browser = sandbox.window.AmExam.createProbability(bank);
  for (const [mode,sourceId] of [['paper','user50'],['original','original']]) {
    const exam = browser.start(mode,day);
    assert.deepEqual(Array.from(exam.ids),bank.questions.filter(q=>q.sourceId===sourceId).map(q=>q.id));
    assert.equal(exam.ids.length,50);
    assert.equal(engine.remaining(exam,day+hour),2*hour);
    assert.equal(engine.result(exam),null);
    assert.equal(engine.validate({...exam,ids:exam.ids.slice().reverse()}),null);
    assert.equal(engine.validate({...exam,deadline:day+4*hour}),null);
    const progress = {exam};
    for (const id of exam.ids.slice(0,49)) exam.answers[id]=byId.get(id).answer;
    assert.equal(engine.submit(progress,day+hour).score,98);
    assert.deepEqual(progress.records,[{total:50,correct:49,at:day+hour}]);
  }
});

test('random papers cover all nine modules, without extension questions or repeated topics', () => {
  for (let n=0; n<30; n++) {
    const exam=engine.start('random',day);
    assert.deepEqual(engine.validate(exam),exam);
    const items=exam.ids.map(id=>byId.get(id));
    assert.equal(items.length,50);
    assert.ok(items.every(q=>q.scope==='core'));
    for (const field of ['id','stem','topic']) assert.equal(new Set(items.map(q=>q[field])).size,50);
    for (const m of bank.modules) assert.ok([5,6].includes(items.filter(q=>q.module===m).length));
  }
});

test('exam identity, IDs, and duration are subject-specific', () => {
  for (const mode of ['paper','random']) {
    assert.equal(engine.validate(other.start(mode,day)),null);
    assert.equal(other.validate(engine.start(mode,day)),null);
  }
  assert.throws(()=>other.start('original',day));
  assert.throws(()=>other.start('daily',day,[3401]));
  const extension = bank.questions.find(q=>q.scope==='extension').id;
  const exam=engine.start('random',day);
  exam.ids[0]=extension;
  assert.equal(engine.validate(exam),null);
  assert.deepEqual(engine.start('daily',day,[extension]).ids,[extension]);
  assert.equal(engine.validate({...engine.start('daily',day,[1]),ids:[3401]}),null);
});

test('daily papers preserve draw order, deadline and date in Beijing across a reload', () => {
  const ids=[5,23,10001], exam=engine.start('daily',day-1,ids);
  assert.equal(exam.dailyDate,'2026-10-20');
  assert.equal(engine.start('daily',day,[1]).dailyDate,'2026-10-21');
  assert.equal(engine.start('daily',day,[1]).deadline,day+216000);
  assert.equal(engine.start('daily',day,bank.questions.slice(0,50).map(q=>q.id)).deadline,day+3*hour);
  ids.shift();
  assert.deepEqual(exam.ids,[5,23,10001]);
  assert.equal(engine.remaining(exam,day-10000),648000);
  assert.equal(engine.remaining(exam,day+999),647000);
  assert.equal(engine.remaining(exam,day+648000),0);
  const valid=engine.validate({...exam, answers:{5:0,23:4,10001:1,21:3},flags:[23,23,4],index:4});
  assert.deepEqual(valid,{...exam,answers:{5:0,10001:1},flags:[23]});
  assert.deepEqual(engine.validate(JSON.parse(JSON.stringify(valid))),valid);
  for (const bad of [{dailyDate:null},{dailyDate:'2026-10-21'},{deadline:exam.deadline+1},{submittedAt:day-2}]) {
    assert.equal(engine.validate({...exam,...bad}),null);
  }
  for (const bad of [[],[1,1],[3401],['1'],[0],undefined,bank.questions.slice(0,51).map(q=>q.id)]) {
    assert.throws(()=>engine.start('daily',day,bad));
    assert.equal(engine.validate({...exam,ids:bad}),null);
  }
});

test('daily grading rounds the percentage and records a timed-out attempt only once', () => {
  const exam = engine.start('daily',day,[3,4,5]);
  exam.answers[3]=byId.get(3).answer;
  exam.answers[4]=(byId.get(4).answer+1)%4;
  const previous=Array.from({length:20},(_,i)=>({at:day-20+i,total:10,correct:6}));
  const session={ids:[51,2],answers:{2:0}};
  const progress={exam,records:previous,wrong:[3,17],stars:[1,2],session,
    stats:{4:{at:exam.deadline+1,correct:1,attempts:1,lastCorrect:true}}};
  const expected={score:33.3,correct:1,wrong:[4],blank:[5]};
  assert.deepEqual(engine.submit(progress,day+hour),expected);
  assert.equal(progress.exam.submittedAt,exam.deadline);
  assert.deepEqual(progress.records,[...previous.slice(1),{total:3,correct:1,at:exam.deadline}]);
  assert.deepEqual(progress.wrong,[5,17]);
  assert.deepEqual(progress.stars,[1,2]);
  assert.deepEqual(progress.session,session);
  assert.equal(progress.stats[5].lastCorrect,false);
  assert.equal(progress.stats[4].lastCorrect,true);
  const saved=JSON.stringify(progress);
  progress.exam=engine.validate(JSON.parse(saved).exam);
  assert.deepEqual(engine.submit(progress,day+2*hour),expected);
  assert.equal(JSON.stringify(progress),saved);
});
