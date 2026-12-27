'use strict';
// Exercise the actual browser adapter and generated shared draw. The vault and
// browser storage are isolated fixtures; there are no production credentials.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const scripts = ['assets/am-exam-core.js','docs/practice/probability-shared.js','assets/prob-exam.js']
  .map(file => new vm.Script(read(file),{filename:file}));
const files = {'bank.json': JSON.parse(read('source-data/bank.json')),
  'math-map.json': JSON.parse(read('source-data/math-map.json'))};
const fullModes = ['original','paper','random'];
const validCode = 'fixture-only-valid-code';
const start = Date.UTC(2026,10,12,15,59,59);
const settle = () => new Promise(resolve => setImmediate(resolve));

async function open({storage = new Map(), roll = 1, first = 0, unlock} = {}) {
  let now = start, randomCalls = 0;
  const events = new Map();
  const listen = (name,fn) => events.set(name,fn);
  class Clock extends Date { static now() {return now;} }
  const env = {
    Date:Clock,
    document:{hidden:false,addEventListener:listen},
    addEventListener:listen,
    setInterval:fn=>listen('tick',fn),clearInterval(){},
    crypto:{getRandomValues(array) {
      array[0] = randomCalls++ === 0 ? roll-1 : first;
      return array;
    }},
    localStorage:{getItem:key=>storage.get(key)??null,setItem:(key,v)=>storage.set(key,String(v))},
    fetch:async url => {
      assert.ok(Object.hasOwn(files,url));
      return {ok:true,json:async()=>files[url]};
    },
    StudyVault:{lock(){},unlock:unlock || (async code=>{
      if (code!==validCode) throw Object.assign(Error('Rejected test code'),{code:'INVALID_KEY'});
    })}
  };
  env.window = env;
  vm.createContext(env);
  scripts.forEach(s => s.runInContext(env));
  const api = await env.ProbabilityExam.load();
  let refreshes = 0;
  const verify = api.subscribe(()=>{refreshes++;});
  return {api,storage,verify,session:api.session,advance:ms=>{now+=ms;},
    fire:(name,arg)=>events.get(name)(arg),calls:()=>randomCalls,refreshes:()=>refreshes};
}
function locked(api) {
  assert.equal(api.setup(null).open,false);
  for (const mode of fullModes) assert.equal(api.createExam(mode),null);
}

test('no daily exam before a roll or with a damaged pool, even after a prior visit',async()=>{
  const {api,session,storage,fire} = await open({roll:3});
  locked(api);
  assert.equal(api.createExam('daily'),null);
  const draw = await session.rollDailyGoal();
  const paper = api.createExam('daily');
  assert.ok(api.allowed(paper));
  for (const ids of [[1,2,2],[1,2],[1,2,999999]]) {
    storage.set(session.dailyKeyName,JSON.stringify({...draw,ids}));
    fire('storage',{key:session.dailyKeyName});
    assert.equal(api.allowed(paper),false);
    assert.equal(api.createExam('daily'),null);
    assert.equal((await session.rollDailyGoal()).damaged,true);
  }
  storage.delete(session.dailyKeyName);
  fire('storage',{key:session.dailyKeyName});
  assert.equal(api.allowed(paper),false);
  assert.equal(api.createExam('daily'),null);
});

for (const roll of [1,49,50,120]) {
  test('locked roll '+roll+' shares the ordinary pool and does not redraw on repeat or reload',async()=>{
    const {api,session,storage,calls} = await open({roll,first:590});
    const draw = await session.rollDailyGoal();
    const expected = Array.from(draw.ids).slice(0,50);
    assert.equal(draw.target,roll);
    assert.ok(expected[0]>=10001,'include non-contiguous question IDs');
    const used = calls();
    locked(api);
    const exam = api.createExam('daily');
    assert.deepEqual(Array.from(exam.ids),expected);
    assert.equal(exam.deadline-exam.startedAt,Math.min(50,roll)*216000);
    assert.ok(api.allowed(exam));
    assert.deepEqual(Array.from((await session.rollDailyGoal()).ids),Array.from(draw.ids));
    assert.deepEqual(Array.from(api.createExam('daily').ids),expected);
    assert.equal(calls(),used);
    const reloaded = await open({storage,roll:2});
    const restored = reloaded.session.validate({...session.blank(),exam}).exam;
    assert.ok(reloaded.api.allowed(restored));
    assert.deepEqual(Array.from(reloaded.api.createExam('daily').ids),expected);
    assert.equal(reloaded.calls(),0);
    if (roll>50) {
      const other = session.engine.start('daily',start,draw.ids.slice(1,51));
      assert.equal(api.allowed(other),false,'same pool cannot be shifted on a retake');
    }
  });
}

test('synced daily records do not grant access on a different device or after Beijing midnight',async()=>{
  const first = await open({roll:3,first:1});
  await first.session.rollDailyGoal();
  const exam = first.api.createExam('daily');
  const other = await open({roll:3,first:2});
  const loaded = other.session.validate({...first.session.blank(),exam});
  assert.equal(other.api.allowed(loaded.exam),false);
  await other.session.rollDailyGoal();
  assert.equal(other.api.allowed(loaded.exam),false);
  const graded = {...first.session.blank(),exam:structuredClone(exam)};
  first.session.engine.submit(graded,start+100);
  assert.equal(other.api.allowed(graded.exam),false);
  first.advance(1000);
  await first.fire('tick');
  assert.ok(first.refreshes()>0);
  assert.equal(first.api.allowed(exam),false);
  assert.equal(first.api.allowed(graded.exam),false);
  assert.equal(first.api.createExam('daily'),null);
  await first.session.rollDailyGoal();
  assert.equal(first.api.allowed(exam),false,'even identical IDs cannot revive yesterday’s draw');
  assert.equal(first.api.createExam('daily').dailyDate,'2026-11-13');
});

test('full papers and their review require a verified key even if IDs overlap a daily draw',async()=>{
  const {storage,api,verify,session,fire} = await open({roll:50});
  await session.rollDailyGoal();
  assert.equal(await verify('wrong-fixture'),false);
  locked(api);
  assert.equal(await verify(validCode),true);
  const papers = fullModes.map(mode=>api.createExam(mode));
  const restored=await open({storage});
  for(const exam of papers) {
    assert.equal(exam.ids.length,50);
    assert.ok(restored.api.allowed(exam));
    assert.ok(restored.api.createExam(exam.mode));
  }
  const completed = {...session.blank(),exam:structuredClone(papers[0])};
  session.engine.submit(completed,start+100);
  storage.delete(session.accessKeyName);
  fire('storage',{key:session.accessKeyName});
  locked(api);
  for (const exam of [...papers,completed.exam]) {
    assert.equal(api.allowed(exam),false);
    assert.equal(api.setup(exam,exam.mode).mode,'daily');
  }
  assert.ok(api.allowed(api.createExam('daily')));
  storage.set(session.accessKeyName,'unverified-string');
  locked((await open({storage})).api);
});

test('older asynchronous verification cannot reopen access after a different tab clears the key',async()=>{
  let release;
  const tab = await open({unlock:()=>new Promise(resolve=>{release=resolve;})});
  tab.storage.set(tab.session.accessKeyName,validCode);
  tab.fire('storage',{key:tab.session.accessKeyName});
  locked(tab.api);
  assert.equal(typeof release,'function');
  tab.storage.delete(tab.session.accessKeyName);
  tab.fire('storage',{key:null});
  release();
  await settle();
  locked(tab.api);
  assert.equal(tab.storage.has(tab.session.accessKeyName),false);
});
