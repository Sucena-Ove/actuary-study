'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const fs = require('node:fs');
const read = name => fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const bank = JSON.parse(read('source-data/bank.json'));
const map = JSON.parse(read('source-data/math-map.json'));
const source = read('source-data/app.js');
const shared = source.split('// BEGIN PROBABILITY SHARED')[1].split('// END PROBABILITY SHARED')[0];
const base = Date.UTC(2026,10,12,1,0,0);
function createEnv(storage = new Map()) {
  let now = base;
  class Clock extends Date {
    static now() { return now; }
  }
  const env = {
    Date:Clock, crypto:{ getRandomValues(value){ value.fill(2);return value; } },
    localStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)}
  };
  env.window=env;
  vm.createContext(env);
  vm.runInContext(read('assets/am-exam-core.js'),env);
  return { env, storage, move:t=>now=t };
}
function examPage(storage) {
  const fixture=createEnv(storage);
  vm.runInContext(shared,fixture.env);
  return { ...fixture, api:fixture.env.ProbabilityStudy.create(bank,map) };
}
async function practicePage(storage) {
  const fixture=createEnv(storage);
  const {env}=fixture;
  const listeners={}, nodes={};
  function node() {
    return {children:[],classList:{toggle(){}},setAttribute(){},appendChild(){},addEventListener(){},insertAdjacentHTML(){},scrollIntoView(){}};
  }
  function listen(name,fn) { (listeners[name] ||= []).push(fn); }
  Object.assign(env,{
    setTimeout(){}, clearTimeout(){},confirm(){return true;},scrollTo(){},
    location:{origin:'https://study.example',search:''},
    addEventListener:listen,sessionStorage:new Map(),
    document:{
      body:node(),getElementById:key=>nodes[key] ||= node(),querySelectorAll:()=>[],
      addEventListener:listen,createElement:node,hidden:false
    },
    fetch:async url=>({ok:true,json:async()=> url==='bank.json'?bank:map})
  });
  vm.runInContext(read('assets/account.js'),env);
  vm.runInContext(source,env);
  await new Promise(resolve=>setImmediate(resolve));
  return {...fixture,emit:(event,data)=>listeners[event].forEach(fn=>fn(data))};
}
test('exam uses the same daily draw as the ordinary practice page and exports no secrets',async()=>{
  const {api,storage}=examPage();
  assert.equal(api.todayGoal().target,null);
  const draw=await api.rollDailyGoal();
  assert.equal(draw.target,3);
  const exam=api.engine.start('daily',base,draw.ids);
  exam.answers[draw.ids[0]]=0;
  const state={...api.blank(),exam:{...exam,secret:'forbidden'},accessKey:'forbidden'};
  storage.set(api.guestKey, JSON.stringify(state));
  const {env}=await practicePage(storage);
  assert.deepEqual(Array.from(env.todayGoal().ids),Array.from(draw.ids));
  assert.match(env.app.innerHTML,/继续考试/);
  assert.doesNotMatch(JSON.stringify(env.progress),/forbidden/);
  assert.match(api.fmt('$H$'),/<img class="math"/);
  env.startDaily();
  env.choose(1);
  const loaded=api.validate(JSON.parse(storage.get(api.guestKey)));
  assert.deepEqual(Array.from(loaded.exam.ids),Array.from(exam.ids));
  assert.equal(loaded.exam.answers[draw.ids[0]],0);
  assert.equal(loaded.session.answers[draw.ids[0]],1);
  assert.equal(env.hasFullAccess(),false);
});
test('visible practice tab settles an expired paper once and keeps the regular draft and legacy import',async()=>{
  const {api,storage}=examPage();
  const draw=await api.rollDailyGoal();
  const exam=api.engine.start('daily',base,draw.ids);
  const data=api.blank();
  data.exam=exam;
  storage.set(api.guestKey,JSON.stringify(data));
  const {env,emit,move}=await practicePage(storage);
  env.startDaily();
  env.choose(2);
  const session=JSON.stringify(env.progress.session);
  move(exam.deadline+1);
  emit('visibilitychange');
  emit('visibilitychange');
  assert.equal(env.progress.records.length,1);
  assert.equal(env.progress.exam.submittedAt,exam.deadline);
  assert.equal(env.progress.wrong.length,draw.ids.length);
  assert.equal(JSON.stringify(env.progress.session),session);
  const legacy=api.blank();delete legacy.exam;
  env.receiveImport(JSON.stringify(legacy));
  assert.equal(env.progress.exam.submittedAt,exam.deadline);
  assert.equal(env.progress.session,null);
  assert.deepEqual(Array.from(env.todayGoal().ids),Array.from(draw.ids));
});
test('another tab may update the answer sheet without opening locked questions or replacing a daily draft',async()=>{
  const {api,storage}=examPage();
  const draw=await api.rollDailyGoal();
  const {env,emit}=await practicePage(storage);
  env.startDaily();env.choose(1);
  const incoming=api.validate(JSON.parse(storage.get(api.guestKey)));
  incoming.exam=api.engine.start('original',base);
  const latest=JSON.stringify(incoming);
  storage.set(api.guestKey,latest);
  emit('storage',{key:api.guestKey,newValue:latest});
  assert.equal(env.progress.exam.mode,'original');
  assert.equal(env.progress.session.answers[draw.ids[0]],1);
  assert.equal(env.screen,'session');
  assert.equal(env.hasFullAccess(),false);
  assert.doesNotMatch(env.examEntry(),/继续考试/);
  emit('storage',{key:api.guestKey,newValue:JSON.stringify(api.blank())});
  assert.equal(env.progress.exam.mode,'original');
  const legacy=api.blank();delete legacy.exam;
  env.receiveImport(JSON.stringify(legacy));
  assert.equal(env.progress.exam.startedAt,base);
  assert.equal(env.progress.exam.submittedAt,null);
});
