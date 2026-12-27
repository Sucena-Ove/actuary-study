// Exam page uses this same validator and daily pool but decides access separately.
window.ProbabilityStudy = (function() {
'use strict';
var STORAGE='actuary-mobile-400-v1';
var DAILY_STORAGE='actuary-study-daily-goal-v1';
var ACCESS_STORAGE='actuary-study-access-key-v1';
function dayKey(at){return new Date((at==null?Date.now():at)+8*60*60*1000).toISOString().slice(0,10)}
function randomBelow(max){var limit=Math.floor(4294967296/max)*max,value=new Uint32Array(1);do{crypto.getRandomValues(value)}while(value[0]>=limit);return value[0]%max}
function randomIds(ids,count){var copy=ids.slice();for(var i=0;i<count;i++){var j=i+randomBelow(copy.length-i),temp=copy[i];copy[i]=copy[j];copy[j]=temp}return copy.slice(0,count)}
function rememberedKey(){try{var value=localStorage.getItem(ACCESS_STORAGE);return typeof value==='string'&&value.length<=100?value:''}catch(e){return ''}}
function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function create(BANK,MATH,notice){
 var byId=new Map(BANK.questions.map(function(q){return [q.id,q]}));
 var dailyMemory=null,progress=null,volatileDraw=false;
 var engine=window.AmExam&&typeof window.AmExam.createProbability==='function'?window.AmExam.createProbability(BANK):null;
 function toast(msg){if(notice)notice(msg)}
function progressIdOK(id){return Number.isInteger(id)&&(byId.has(id)||(id>=10001&&id<=9999999))}
function fmt(v){return String(v).split(/(\$[^$]+\$)/g).map(function(x){if(x.charAt(0)!=='$')return esc(x);var t=x.slice(1,-1),m=MATH[t];return m?'<img class="math" alt="'+esc(t)+'" src="'+esc(m.src)+'" style="width:'+m.width/12+'em">':esc(t)}).join('')}
function blank(){return {bankId:BANK.id,app:'actuary-mobile',version:1,session:null,exam:null,stats:{},stars:[],wrong:[],records:[],preferences:{source:'',module:'',tag:'',difficulty:'',scope:'',amount:'20',order:'random'}}}
function idsOK(a){return Array.isArray(a)&&a.length<=100000&&new Set(a).size===a.length&&a.every(progressIdOK)}
function validate(input){
 var d=JSON.parse(JSON.stringify(input));
 if(!d||!['prob-stat-complete-v3','prob-stat-expanded-250-v2'].includes(d.bankId))throw Error('题库版本不匹配');
 if(d.app!=='actuary-mobile'){
  var old=d,n=blank();n.stars=old.stars;n.wrong=old.wrong;n.stats=old.history||{};n.records=[];
  if(old.state){var s=old.state;n.session={ids:s.ids,index:s.current,answers:s.answers,checked:s.status==='submitted'?s.ids:s.revealed,notes:s.notes,at:s.startedAt,done:s.status==='submitted',title:'已导入的练习'};}d=n;
 }
 if(!idsOK(d.stars)||!idsOK(d.wrong))throw Error('题目记录有误');
 if(!d.stats||typeof d.stats!=='object'||Array.isArray(d.stats))throw Error('学习记录有误');
 Object.keys(d.stats).forEach(function(id){var h=d.stats[id];if(!progressIdOK(+id)||!h||!Number.isInteger(h.attempts)||h.attempts<1||!Number.isInteger(h.correct)||h.correct<0||h.correct>h.attempts||typeof h.lastCorrect!=='boolean'||!Number.isFinite(h.at))throw Error('学习记录有误');d.stats[id]={attempts:h.attempts,correct:h.correct,lastCorrect:h.lastCorrect,at:h.at}});
 if(d.session){var s=d.session;
  if(!idsOK(s.ids)||!s.ids.length||!Number.isInteger(s.index)||s.index<0||s.index>=s.ids.length||!idsOK(s.checked)||!s.checked.every(function(id){return s.ids.includes(id)})||typeof s.done!=='boolean'||!Number.isFinite(s.at))throw Error('练习记录有误');
  if(!s.answers||!s.notes||typeof s.answers!=='object'||Array.isArray(s.answers)||typeof s.notes!=='object'||Array.isArray(s.notes))throw Error('作答记录有误');
  Object.keys(s.answers).forEach(function(id){var a=s.answers[id];if(!s.ids.includes(+id)||!Number.isInteger(a)||a < -1||a>3)throw Error('答案记录有误')});
  Object.keys(s.notes).forEach(function(id){if(!s.ids.includes(+id)||typeof s.notes[id]!=='string'||s.notes[id].length>10000)throw Error('草稿记录有误')});
  s.title=String(s.title||'逐题练习').slice(0,100);
  d.session={ids:s.ids,index:s.index,answers:s.answers,checked:s.checked,notes:s.notes,at:s.at,done:s.done,title:s.title,dailyDate:typeof s.dailyDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s.dailyDate)?s.dailyDate:null,returnTo:s.returnTo==='rankings'?'rankings':'home'};
 }
 d.bankId=BANK.id;d.app='actuary-mobile';d.version=1;
 d.preferences=Object.assign(blank().preferences,d.preferences||{});
 var preferences={};['source','module','tag','difficulty','scope','amount','order'].forEach(function(k){preferences[k]=typeof d.preferences[k]==='string'?d.preferences[k]:''});d.preferences=preferences;
 d.records=Array.isArray(d.records)?d.records.filter(function(r){return r&&Number.isInteger(r.total)&&r.total>0&&r.total<=100000&&Number.isInteger(r.correct)&&r.correct>=0&&r.correct<=r.total&&Number.isFinite(r.at)}).slice(-20).map(function(r){return {total:r.total,correct:r.correct,at:r.at}}):[];
 return {bankId:d.bankId,app:d.app,version:d.version,session:d.session||null,exam:engine?engine.validate(d.exam):null,stats:d.stats,stars:d.stars,wrong:d.wrong,records:d.records,preferences:d.preferences};
}
function dailyOwner(){
 return window.StudyAccount && StudyAccount.ownerId;
}
function saveGoal(data){dailyMemory=data;try{
 var owner=dailyOwner();
 if(owner){
  var original=JSON.parse(localStorage.getItem(DAILY_STORAGE)||'null');
  if(!original||original.date!==data.date||original.version!==2)localStorage.setItem(DAILY_STORAGE,JSON.stringify(Object.assign({},data,{submitted:[],answers:{}})));
  sessionStorage.setItem(DAILY_STORAGE+':'+owner,JSON.stringify({date:data.date,submitted:data.submitted,answers:data.answers}));
 }else localStorage.setItem(DAILY_STORAGE,JSON.stringify(data))
 volatileDraw=false;
}catch(e){volatileDraw=true;toast('当前浏览器不能保存今日抽题，关闭页面后记录可能丢失。')}}
function todayGoal(){
 var date=dayKey(),data=dailyMemory;
 try{var raw=localStorage.getItem(DAILY_STORAGE);data=raw?JSON.parse(raw):(volatileDraw?dailyMemory:null)}catch(e){}
 if(!data||data.date!==date)data={version:2,date:date,target:null,ids:[],submitted:[],answers:{}};
 var target=Number.isInteger(data.target)&&data.target>=1&&data.target<=120?Math.min(data.target,BANK.questions.length):null;
 if(target!==null&&data.version!==2){
  // Keep a pre-update roll; already seen questions fill its fixed pool first.
  var previous=Array.isArray(data.submitted)?Array.from(new Set(data.submitted.filter(function(id){return byId.has(id)}))).slice(0,target):[];
  var remaining=BANK.questions.map(function(q){return q.id}).filter(function(id){return !previous.includes(id)});
  data={version:2,date:date,target:target,ids:previous.concat(randomIds(remaining,target-previous.length)),submitted:previous,answers:{}};saveGoal(data);
 }
 if(dailyOwner()&&target!==null){
  var mineToday=null;
  try{mineToday=JSON.parse(sessionStorage.getItem(DAILY_STORAGE+':'+dailyOwner()))}catch(e){}
  if(!mineToday||mineToday.date!==date||!Array.isArray(mineToday.submitted)||!mineToday.answers||typeof mineToday.answers!=='object')mineToday={submitted:[],answers:{}};
  data.submitted=mineToday.submitted;data.answers=mineToday.answers;
  var existing=progress&&progress.session;
  if(existing&&existing.dailyDate===date&&existing.ids.length===data.ids?.length&&existing.ids.every(function(id,i){return id===data.ids[i]})){
   existing.checked.forEach(function(id){if(!data.submitted.includes(id))data.submitted.push(id);data.answers[id]=existing.answers[id]});
  }
 }
 if(target===null){data={version:2,date:date,target:null,ids:[],submitted:[],answers:{}}}
 else if(!Array.isArray(data.ids)||data.ids.length!==target||new Set(data.ids).size!==target||!data.ids.every(function(id){return byId.has(id)})){
  // A damaged local draw cannot introduce additional questions that day.
  data={version:2,date:date,target:target,ids:[],submitted:[],answers:{},damaged:true};
 }else{
  data={version:2,date:date,target:target,ids:data.ids.slice(),submitted:Array.isArray(data.submitted)?Array.from(new Set(data.submitted.filter(function(id){return data.ids.includes(id)}))):[],answers:data.answers&&typeof data.answers==='object'&&!Array.isArray(data.answers)?data.answers:{}};
  var clean={};data.submitted.forEach(function(id){var answer=data.answers[id];if(Number.isInteger(answer)&&answer>=-1&&answer<=3)clean[id]=answer});data.answers=clean;
 }
 dailyMemory=data;return data;
}
function rollDailyGoal(){
 if(window.navigator&&navigator.locks&&typeof navigator.locks.request==='function')return navigator.locks.request('actuary-study-daily-draw',commitDailyRoll);
 return commitDailyRoll();
}
function commitDailyRoll(){
 var data=todayGoal();if(data.target!==null)return data;
 data.target=Math.min(randomBelow(120)+1,BANK.questions.length);data.ids=randomIds(BANK.questions.map(function(q){return q.id}),data.target);data.version=2;saveGoal(data);return data;
}
function markDailyAttempt(id,answer){var data=todayGoal();if(!data.ids.includes(id))return;if(!data.submitted.includes(id))data.submitted.push(id);data.answers[id]=answer;saveGoal(data)}
 return Object.freeze({engine:engine,blank:blank,validate:validate,fmt:fmt,todayGoal:todayGoal,dayKey:dayKey,
  guestKey:STORAGE,dailyKeyName:DAILY_STORAGE,accessKeyName:ACCESS_STORAGE,
  rememberedKey:rememberedKey,rollDailyGoal:rollDailyGoal,markDailyAttempt:markDailyAttempt,
  setProgress:function(value){progress=value},clearDrawCache:function(){dailyMemory=null}});
}
return Object.freeze({create:create,escape:esc,guestKey:STORAGE,dailyKeyName:DAILY_STORAGE,accessKeyName:ACCESS_STORAGE,
 dayKey:dayKey,rememberedKey:rememberedKey});
})();
