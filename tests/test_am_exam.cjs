'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {create} = require('../assets/am-exam-core.js');
const script = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const questions = JSON.parse(script('docs/actuarial/bank.js').replace(/^window\.AM_QUESTIONS\s*=\s*/, '').replace(/;\s*$/, ''));
const byId = new Map(questions.map(q => [q.id,q]));
const engine = create(questions);
const time = Date.UTC(2026,9,20,1), duration = 14400000;

test('browser export and paper preserve the supplied 40-question order and all five options', () => {
  const sandbox = {window:{}};
  vm.runInNewContext(script('assets/am-exam-core.js'), sandbox);
  const exam = sandbox.window.AmExam.create(questions).start('paper', time);
  assert.deepEqual(Array.from(exam.ids), Array.from({length:40},(_,i) => 3401+i));
  assert.ok(exam.ids.every(id => byId.get(id).options.length === 5));
  assert.equal(engine.result(exam), null);
  assert.throws(() => engine.start('unknown'));
});

test('random exams cover each module, balance the 40 slots, and vary the tested points', () => {
  for (let i=0; i<30; i++) {
    const exam = engine.start('random',time);
    const items = exam.ids.map(id => byId.get(id));
    assert.equal(items.length,40);
    assert.equal(new Set(items.map(q=>q.stem)).size,40);
    assert.equal(new Set(items.map(q=>q.tag)).size,40);
    const modules = new Set(items.map(q=>q.module));
    assert.equal(modules.size,12);
    for (const m of modules) assert.ok([3,4].includes(items.filter(q=>q.module===m).length));
    assert.deepEqual(engine.validate(exam),exam);
  }
});

test('resume on a second device keeps selections, flags, and absolute deadline', () => {
  const first = engine.start('paper',time);
  first.answers[3402]=4;
  first.index=1;
  first.flags.push(3401,3402);
  const second = create(questions).validate(JSON.parse(JSON.stringify(first)));
  assert.deepEqual(second,first);
  assert.equal(engine.remaining(second,time+90000),duration-90000);
  assert.equal(engine.remaining(second,time-90000),duration);
  assert.equal(engine.remaining(second,time+duration),0);
  second.answers[3402]=2;
  second.flags.pop();
  assert.equal(first.answers[3402],4);
  assert.deepEqual(first.flags,[3401,3402]);
});

test('rejects invalid exam identity and removes unknown input without losing valid answers', () => {
  const exam=engine.start('paper',time);
  for (const bad of [undefined,null,{},'paper',{...exam,mode:'bogus'},
    {...exam,ids:exam.ids.slice(1)},{...exam,ids:exam.ids.slice().reverse()},
    {...exam,ids:exam.ids.map(()=>3401)},{...exam,deadline:exam.deadline+1000},
    {...exam,submittedAt:exam.deadline+1},{...exam,startedAt:Infinity}]) {
    assert.equal(engine.validate(bad),null);
  }
  const dirty={...exam,extra:true,index:4000,flags:[3403,3403,6700,'3402'],
    answers:{3401:-1,3402:4,3403:5,3404:'1',9000:1,3405:0}};
  const clean=engine.validate(dirty);
  assert.deepEqual(clean,{...exam,flags:[3403],answers:{3402:4,3405:0}});
  clean.ids.reverse();
  clean.answers[3402]=0;
  clean.flags.push(3410);
  assert.equal(dirty.ids[0],3401);
  assert.equal(dirty.answers[3402],4);
  assert.equal(dirty.flags.length,4);
  const mixed=engine.start('random',time);
  const four=mixed.ids.find(id => byId.get(id).options.length===4);
  mixed.answers[four]=4;
  assert.deepEqual(engine.validate(mixed).answers,{});
});

test('corrected key drives scoring, misses and blanks enter the notebook, repeated submission is safe', () => {
  const exam=engine.start('paper',time);
  const progress={exam,wrong:[3401,3001],stars:[3402],stats:{3401:{attempts:1,correct:0,lastCorrect:false,at:time-100}},
    session:{ids:[3101],index:0,answers:{3101:1}}};
  for (const id of exam.ids) exam.answers[id]=byId.get(id).originalAnswer;
  delete exam.answers[3402];
  const expected={correct:35,wrong:[3403,3417,3430,3434],blank:[3402],score:87.5};
  assert.deepEqual(engine.submit(progress,time+12000),expected);
  assert.equal(exam.submittedAt,time+12000);
  assert.equal(engine.remaining(exam,time+13000),0);
  assert.deepEqual(progress.wrong,[3402,3403,3417,3430,3434,3001]);
  assert.deepEqual(progress.stats[3401],{attempts:2,correct:1,lastCorrect:true,at:time+12000});
  assert.equal(progress.stats[3402].lastCorrect,false);
  assert.deepEqual(progress.stars,[3402]);
  assert.deepEqual(progress.session,{ids:[3101],index:0,answers:{3101:1}});
  const before=JSON.stringify(progress);
  assert.deepEqual(engine.submit(progress,time+20000),expected);
  assert.equal(JSON.stringify(progress),before);
  assert.deepEqual(engine.result(engine.validate(JSON.parse(before).exam)),expected);
});

test('expired paper uses its original end time and respects more recent ordinary study', () => {
  const exam=engine.start('paper',time);
  for (const id of exam.ids) exam.answers[id]=byId.get(id).answer;
  const progress={exam,wrong:[3402],stats:{3402:{attempts:1,correct:0,lastCorrect:false,at:exam.deadline+5}}};
  assert.equal(engine.submit(progress,exam.deadline+80000).score,100);
  assert.equal(exam.submittedAt,time+duration);
  assert.equal(progress.stats[3401].at,exam.deadline);
  assert.deepEqual(progress.stats[3402],{attempts:2,correct:1,lastCorrect:false,at:exam.deadline+5});
  assert.deepEqual(progress.wrong,[3402]);
});
