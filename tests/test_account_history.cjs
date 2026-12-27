'use strict';
// Run the same browser client as the study pages, with isolated tab and device
// storage and an in-memory HTTP responder. No production accounts are used.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const accountScript = new vm.Script(fs.readFileSync(require.resolve('../assets/account.js'),'utf8'));
const engine = require('../assets/am-exam-core.js').createProbability(require('../source-data/bank.json'));
const firstTime = Date.UTC(2026,9,23,8);
const learner = suffix => ({
  username:'fixture'+suffix, memberId:'00000000-0000-4000-8000-00000000000'+suffix,
  token:suffix.repeat(43)
});
const userA = learner('a'), userB = learner('b');
const adapter = {
  guestKey:'actuary-mobile-400-v1', blank:()=>({exam:null}), validate:structuredClone
};
function sheet(offset) {
  const exam = engine.start('daily',firstTime+offset,[1,3]);
  exam.answers[1]=2;
  engine.submit({exam},exam.startedAt+42000);
  return exam;
}
function storage() {
  const items=new Map();
  return {
    getItem:k=>items.get(k)??null,
    setItem:(k,value)=>items.set(k,String(value)),
    removeItem:k=>items.delete(k)
  };
}
function open({local=storage(),tab=storage(),user,respond}={}) {
  if (user) tab.setItem('study-member-v1',JSON.stringify(user));
  else tab.removeItem('study-member-v1');
  const calls=[];
  const node={setAttribute(){},appendChild(){},addEventListener(){}};
  const env = {
    localStorage:local, sessionStorage:tab, URL, AbortController,
    location:{origin:'http://127.0.0.1:8892'},
    document:{body:node,createElement:()=>node,querySelectorAll:()=>[],addEventListener(){}},
    addEventListener(){},setTimeout(){},clearTimeout(){},
    async fetch(path,options) {
      const url=new URL(path);
      const call={
        route:url.pathname.split('/').pop(), query:Object.fromEntries(url.searchParams),
        method:options.method, body:options.body && JSON.parse(options.body),
        authorization:options.headers.Authorization
      };
      calls.push(call);
      const response=await respond(call);
      return {ok:true,status:200,json:async()=>structuredClone(response)};
    }
  };
  env.window=env;
  accountScript.runInNewContext(env);
  return {api:env.StudyAccount,calls,local,tab};
}
const ids = rows => [...new Set(Array.from(rows, row=>row.startedAt))].sort((a,b)=>b-a);
const settle = () => new Promise(resolve=>setImmediate(resolve));

test('guest archives the legacy submission before replacing it and keeps an in-progress paper out',async()=>{
  const local=storage();
  const legacy=sheet(1),second=sheet(2);
  local.setItem(adapter.guestKey,JSON.stringify({exam:legacy,records:[{correct:9,total:10,at:4}]}));
  const guest=open({local});
  await guest.api.connect('probability',adapter);
  guest.api.save({exam:second});
  guest.api.save({exam:second});
  guest.api.save({exam:engine.start('original',firstTime+3)});
  const reloaded=open({local});
  const history=await reloaded.api.history('probability');
  assert.equal(history.pending,false);
  assert.equal(history.items.length,2);
  assert.deepEqual(ids(history.items),[second.startedAt,legacy.startedAt]);
  assert.deepEqual(ids((await reloaded.api.history('probability',legacy.startedAt)).items),[legacy.startedAt]);
  assert.equal((await reloaded.api.history('am')).items.length,0);
  assert.equal(guest.calls.length+reloaded.calls.length,0);
});

test('failed history upload does not block remote reads and later retries only the outstanding exam',async()=>{
  const server=[sheet(1)], pending=sheet(2);
  let failed=true;
  const {api,calls}=open({user:userA,respond:call=>{
    if (call.method==='POST') {
      if (failed) throw Error('upload unavailable');
      server.unshift(call.body.exam);
      return {ok:true};
    }
    return {items:server,nextBefore:null};
  }});
  await assert.rejects(api.importHistory('probability',[pending]));
  const incomplete=await api.history('probability');
  assert.equal(incomplete.pending,true);
  assert.deepEqual(ids(incomplete.items),[pending.startedAt,server[0].startedAt]);
  assert.ok(calls.some(c=>c.method==='GET'&&c.route==='history'));
  failed=false;
  const synced=await api.history('probability');
  assert.equal(synced.pending,false);
  assert.deepEqual(ids(synced.items),[pending.startedAt,firstTime+1]);
  await api.history('probability');
  assert.equal(server.length,2);
  assert.ok(calls.every(c=>c.query.subject==='probability'&&c.authorization==='Bearer '+userA.token));
});

test('failed progress save and a new exam preserve the prior answer sheet for its owner alone',async()=>{
  const local=storage(),tab=storage(),old=sheet(2);
  local.setItem(adapter.guestKey,JSON.stringify({exam:sheet(1)}));
  const a=open({local,tab,user:userA,respond:call=>{
    if (call.method==='GET') return {version:0,data:null};
    throw Error('offline');
  }});
  await a.api.connect('probability',adapter);
  a.api.save({exam:old});
  a.api.save({exam:engine.start('original',firstTime+3)});
  await settle();
  assert.ok(a.calls.some(c=>c.method==='PUT'));
  const b=open({local,tab,user:userB,respond:()=>({items:[],nextBefore:null})});
  assert.equal((await b.api.history('probability')).items.length,0);
  assert.equal((await b.api.history('am')).items.length,0);
  assert.ok(b.calls.every(c=>c.method==='GET'&&c.authorization==='Bearer '+userB.token));
  const guest=open({local,tab});
  assert.deepEqual(ids((await guest.api.history('probability')).items),[firstTime+1]);
  const uploaded=[];
  const restored=open({local,tab,user:userA,respond:call=>{
    if (call.method==='POST') {
      uploaded.push(call.body.exam);
      return {ok:true};
    }
    return {items:uploaded,nextBefore:null};
  }});
  await settle();
  assert.deepEqual(uploaded,[old]);
  assert.deepEqual(ids((await restored.api.history('probability')).items),[old.startedAt]);
  assert.ok(restored.calls.every(c=>c.query.subject==='probability'&&c.authorization==='Bearer '+userA.token));
});

test('account traverses all pages, can query one sheet, and marks incomplete results on a failed next page',async()=>{
  const rows=Array.from({length:52},(_,i)=>sheet(52-i));
  let failed=false;
  const {api,calls}=open({user:userB,respond:({query})=>{
    if (query.startedAt) return {items:rows.filter(x=>String(x.startedAt)===query.startedAt),nextBefore:null};
    if (!query.before) return {items:rows.slice(0,50),nextBefore:rows[49].startedAt};
    if (failed) throw Error('network reset');
    return {items:rows.filter(x=>x.startedAt<Number(query.before)),nextBefore:null};
  }});
  const full=await api.history('probability');
  assert.equal(full.pending,false);
  assert.deepEqual(ids(full.items),ids(rows));
  assert.equal(calls.length,2);
  assert.equal(calls[1].query.before,String(rows[49].startedAt));
  const single=await api.history('probability',rows[51].startedAt);
  assert.deepEqual(ids(single.items),[rows[51].startedAt]);
  assert.equal(calls.length,3);
  failed=true;
  const partial=await api.history('probability');
  assert.equal(partial.pending,true);
  assert.deepEqual(ids(partial.items),ids(rows.slice(0,50)));
});

test('a review selection must match the account, topic subject and expiry, then can be consumed once',()=>{
  const tab=storage();
  const set=age=>tab.setItem('study-review-set',JSON.stringify({
    owner:userA.memberId,subject:'probability',ids:[1,3,1,null,'4'],created:Date.now()-age
  }));
  set(0);
  assert.deepEqual([...open({tab,user:userB}).api.reviewSet('probability')],[]);
  assert.deepEqual([...open({tab}).api.reviewSet('probability')],[]);
  const {api}=open({tab,user:userA});
  assert.deepEqual([...api.reviewSet('am')],[]);
  assert.deepEqual([...api.reviewSet('probability')],[1,3]);
  assert.deepEqual([...api.reviewSet('probability')],[]);
  set(601000);
  assert.deepEqual([...api.reviewSet('probability')],[]);
});
