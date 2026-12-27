'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { membersHandler } = require('../lib/members.cjs');
const { memberStore } = require('../lib/members-store.cjs');
const { handler } = require('../netlify/functions/members.js');
const { createProbability, create } = require('../../assets/am-exam-core.js');
const probabilityEngine = createProbability(require('../../source-data/bank.json'));
const amEngine = create(require('../question-ids.json').am.map(id => ({ id, options: Array(id >= 3401 && id <= 3440 ? 5 : 4) })));

const site = 'https://sucena-ove.github.io';
const prefix = '/.netlify/functions/members/';
const request = (path, httpMethod = 'GET', body, token, other = {}) => {
  const [route, query] = path.split('?');
  return {
    path: prefix + route, httpMethod, queryStringParameters: Object.fromEntries(new URLSearchParams(query)),
    headers: {
      origin: site, 'content-type': 'application/json', 'x-nf-client-connection-ip': '192.0.2.1',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body === undefined ? '' : JSON.stringify(body), ...other,
  };
};

test('health checks do not require credentials and CORS never reflects arbitrary origins', async () => {
  const health = await handler(request('health', 'GET', undefined, null, { headers: {} }));
  assert.equal(health.statusCode, 200);
  assert.deepEqual(JSON.parse(health.body), { ok: true, service: 'study-members' });
  const preflight = await handler(request('progress?subject=am', 'OPTIONS'));
  assert.equal(preflight.statusCode, 204);
  assert.equal(preflight.headers['access-control-allow-origin'], site);
  assert.match(preflight.headers['access-control-allow-headers'], /Authorization/);
  for (const origin of [undefined, 'null', 'https://other.example', 'http://127.0.0.1:8892']) {
    const response = await handler(request('login', 'POST', {}, null, { headers: { origin } }));
    assert.equal(response.statusCode, 403);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
  }
});

test('malformed requests, unsupported subjects and oversized progress never query PostgreSQL', async () => {
  let calls = 0;
  const checked = membersHandler(() => { calls++; throw new Error('should not run'); });
  for (const [event, status] of [
    [request('progress'), 400], [request('progress?subject=no'), 400],
    [request('progress?subject=am&id=1'), 400],
    [request('history'), 400], [request('history?subject=am&member=1'), 400],
    [request('history?subject=am&before=70&startedAt=100'), 400],
    [request('history?subject=am&before=0', 'POST', {}), 400],
    [request('history?subject=am&before=9007199254740992'), 400],
    [request('history?subject=am&startedAt=-10'), 400],
    [request('history?subject=am&startedAt=1.5'), 400],
    [request('history?subject=am&before=2', 'GET', null, null, { multiValueQueryStringParameters: { before: ['1', '2'] } }), 400],
    [request('history?subject=probability', 'POST', { exam: 'x'.repeat(8200) }), 413],
    [request('progress?subject=am', 'GET', null, null, { multiValueQueryStringParameters: { subject: ['am', 'probability'] } }), 400],
    [request('progress?subject=am', 'PUT', { version: 0, data: { notes: '学'.repeat(350000) } }), 413],
    [request('me?token=abc'), 400], [request('delete', 'GET'), 405],
    [request('register', 'POST', []), 400], [request('register', 'POST', null, null, { body: '{' }), 400],
    [request('register', 'POST', {}, null, { headers: { origin: site, 'x-forwarded-for': '192.0.2.2' } }), 503],
  ]) assert.equal((await checked(event)).statusCode, status);
  assert.equal(calls, 0);
});

test('store errors and rate limiting have distinct responses, and neither leaks secrets', async () => {
  const failure = membersHandler(() => { throw new Error('test-only-sensitive-information'); });
  const response = await failure(request('me'));
  assert.equal(response.statusCode, 503);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.doesNotMatch(response.body, /sensitive/);
  const blocked = membersHandler(() => ({ allow: async () => false }));
  assert.equal((await blocked(request('login', 'POST', {}))).statusCode, 429);
});

test('authentication, scope and upload checks cannot be supplied through body fields', async () => {
  const checked = membersHandler(() => ({
    allow: async () => true, prune: async () => {},
    session: async () => ({ id: 'account', username: 'Alice' }),
  }));
  const token = 'a'.repeat(43);
  const progress = 'progress?subject=am';
  for (const [event, status] of [
    [request('me'), 401], [request('me', 'GET', undefined, 'bad'), 401],
    [request('register', 'POST', { username: 'qa', password: 'sample12345' }), 400],
    [request('register', 'POST', { username: 'Alice', password: 'short' }), 400],
    [request('register', 'POST', { username: 'Alice', password: 'sample12345', role: 'admin' }), 400],
    [request(progress, 'PUT', { version: 3, data: { stats: {} }, memberId: 'other' }, token), 400],
    [request(progress, 'PUT', { version: 3, data: { nested: { accessKey: 'bad' } } }, token), 400],
    [request(progress, 'PUT', { version: -1, data: {} }, token), 400],
    [request(progress, 'PUT', { version: 1, data: [] }, token), 400],
  ]) assert.equal((await checked(event)).statusCode, status);
});

// Optional test-only dependency: npm install --prefix <temp-dir> --no-save @electric-sql/pglite
// Then set NODE_PATH to <temp-dir>/node_modules before running node --test.
// Uses an in-memory PostgreSQL database only; never touches PG_* or a remote DB.
let PGlite;
try { ({ PGlite } = require('@electric-sql/pglite')); } catch (failure) {
  if (failure.code !== 'MODULE_NOT_FOUND') throw failure;
}
async function databaseFixture(t) {
  const pg = new PGlite();
  t.after(() => pg.close());
  const query = (sql, args) => pg.query(sql, args);
  // PGlite offers a single connection. Queue transaction checkouts like a pg pool with max=1.
  let available = Promise.resolve();
  const store = memberStore({ query, connect: async () => {
    const previous = available;
    let release;
    available = new Promise(resolve => { release = resolve; });
    await previous;
    return { query, release };
  } });
  const local = membersHandler(() => store);
  async function call(status, ...args) {
    const response = await local(request(...args));
    assert.equal(response.statusCode, status);
    const value = JSON.parse(response.body);
    if (status !== 200) assert.deepEqual(Object.keys(value), ['error']);
    return value;
  }
  return { pg, query, local, store, call };
}
const pgOptions = { skip: !PGlite && 'Optional in-memory PostgreSQL package not installed' };
test('PostgreSQL account lifecycle, session invalidation, optimistic locking and subject isolation', pgOptions, async (t) => {
  const { query, local, store, call } = await databaseFixture(t);
  const first = { username: '考试Abc', password: 'test-only-password' };
  const other = { username: 'second_2', password: 'test-only-password' };
  const a = await call(200, 'register', 'POST', first);
  const b = await call(200, 'register', 'POST', other);
  assert.notEqual(a.memberId, b.memberId);
  assert.notEqual(a.token, b.token);
  assert.deepEqual(Object.keys(a).sort(), ['memberId', 'token', 'username']);
  const credentials = (await query('SELECT salt, password_hash FROM study_members')).rows;
  assert.notEqual(credentials[0].salt, credentials[1].salt);
  assert.notEqual(credentials[0].password_hash, credentials[1].password_hash);
  assert.ok(credentials.every(row => row.password_hash !== first.password));
  const sessions = (await query('SELECT token_hash FROM study_sessions')).rows;
  assert.ok(sessions.every(row => ![a.token, b.token].includes(row.token_hash)));
  const alternate = { ...first, username: '考试aBC' };
  await call(409, 'register', 'POST', alternate);
  await call(401, 'login', 'POST', { ...first, password: 'wrong-password' });
  const a2 = await call(200, 'login', 'POST', alternate);
  assert.equal(a2.memberId, a.memberId);
  assert.equal(a2.username, first.username);
  const am = 'progress?subject=am';
  const probability = 'progress?subject=probability';
  const initial = { version: 0, data: null };
  const progress = { version: 0, data: { stars: [3205], notes: { 3205: '核对年金期初' } } };
  assert.deepEqual(await call(200, am, 'GET', null, a.token), initial);
  assert.deepEqual(await call(200, am, 'PUT', progress, a.token), { version: 1 });
  await call(409, am, 'PUT', progress, a2.token);
  assert.deepEqual(await call(200, am, 'GET', null, a2.token), { ...progress, version: 1 });
  assert.deepEqual(await call(200, probability, 'GET', null, a.token), initial);
  assert.deepEqual(await call(200, am, 'GET', null, b.token), initial);
  assert.deepEqual(await call(200, probability, 'PUT', progress, a.token), { version: 1 });
  assert.deepEqual(await call(200, am, 'PUT', progress, b.token), { version: 1 });
  const writes = await Promise.all([a.token, a2.token].map(token =>
    local(request(am, 'PUT', { version: 1, data: { stars: [3204] } }, token))));
  assert.deepEqual(writes.map(r => r.statusCode).sort(), [200, 409]);
  const passwords = { currentPassword: first.password, newPassword: 'updated-sample-password' };
  await call(400, 'password', 'POST', { ...passwords, currentPassword: 'wrong-password' }, a.token);
  const changed = await call(200, 'password', 'POST', passwords, a.token);
  for (const old of [a, a2]) await call(401, 'me', 'GET', null, old.token);
  const revoked = require('node:crypto').createHash('sha256').update(a.token).digest('hex');
  const owner = await store.find(first.username);
  // Simulate a request that passed initial authentication before password rotation.
  assert.equal(await store.save(owner.id, revoked, 'am', 2, {}), null);
  assert.equal(await store.read(owner.id, revoked, 'am'), undefined);
  assert.equal(await store.remove(owner, revoked), null);
  assert.deepEqual(await call(200, am, 'GET', null, changed.token), { version: 2, data: { stars: [3204] } });
  await call(401, 'login', 'POST', first);
  const current = await call(200, 'login', 'POST', { ...first, password: passwords.newPassword });
  assert.equal(current.memberId, a.memberId);
  await call(200, 'logout', 'POST', null, changed.token);
  await call(401, 'me', 'GET', null, changed.token);
  await call(400, 'delete', 'POST', { currentPassword: first.password }, current.token);
  await call(200, 'delete', 'POST', { currentPassword: passwords.newPassword }, current.token);
  await call(401, 'me', 'GET', null, current.token);
  const replacement = await call(200, 'register', 'POST', first);
  assert.notEqual(replacement.memberId, a.memberId);
  assert.deepEqual(await call(200, am, 'GET', null, replacement.token), initial);
  assert.deepEqual(await call(200, am, 'GET', null, b.token), { ...progress, version: 1 });
  assert.deepEqual((await query('SELECT member_id FROM study_progress')).rows, [{ member_id: b.memberId }]);
  await query("UPDATE study_sessions SET expires_at = now() - interval '1 minute'");
  await call(401, 'me', 'GET', null, b.token);
  await store.prune();
  assert.equal((await query('SELECT token_hash FROM study_sessions')).rows.length, 0);
  assert.equal(await store.allow('test-limiter', 1, 60), true);
  assert.equal(await store.allow('test-limiter', 1, 60), false);
});

const start = Date.UTC(2026,9,24,9);
const amHistory = 'history?subject=am';
const probHistory = 'history?subject=probability';
function amPaper(time) {
  return { ...amEngine.start('paper', time), submittedAt: time+9000, flags:[3401], answers:{3402:4} };
}
const amSnapshot = exam => ({ ...exam, correctIds:[3402] });

test('only answered or blank submitted sheets from the right course can be archived', async () => {
  const valid = amPaper(start);
  const daily = { ...probabilityEngine.start('daily', start, [1,2]), submittedAt: start+1234 };
  const random = { ...probabilityEngine.start('random', start), submittedAt: start+5000 };
  const checked = membersHandler(() => ({
    allow: async () => true, prune: async () => {},
    session: async () => ({ id:'account' }),
    appendExam: async (_, __, subject, sheet) => {
      if (subject === 'am') assert.deepEqual(amEngine.validate(sheet),sheet);
      else assert.deepEqual(probabilityEngine.validate(sheet),sheet);
      return true;
    },
  }));
  const token = 'a'.repeat(43);
  async function post(status, path, body) {
    assert.equal((await checked(request(path,'POST',body,token))).statusCode,status);
  }
  assert.equal((await checked(request(amHistory))).statusCode,401);
  await post(200,amHistory,{exam:valid});
  await post(200,probHistory,{exam:daily});
  await post(200,probHistory,{exam:random});
  await post(200,probHistory,{exam:{...probabilityEngine.start('original',start),submittedAt:start+60}});
  await post(200,probHistory,{exam:{...probabilityEngine.start('paper',start),submittedAt:start+60}});
  await post(400,probHistory,{exam:valid});
  await post(400,amHistory,{exam:daily});
  await post(400,probHistory,{exam:{...daily,dailyDate:'2026-10-26'}});
  await post(400,probHistory,{exam:{...random,ids:[89,...random.ids.slice(1)]}});
  await post(400,amHistory,{exam:valid,memberId:'another'});
  for (const patch of [
    { submittedAt:null },{ submittedAt:start-1 },{ submittedAt:valid.deadline+1 },
    { deadline:valid.deadline+1 },{ mode:'unknown' },{ ids:valid.ids.slice().reverse() },
    { ids:[...valid.ids.slice(0,-1),3401] },{ ids:[1,...valid.ids.slice(1)] },
    { flags:[1] },{ flags:[3401,3401] },{ answers:{3402:5} },{ answers:{999:1} },
    { answers:{'03401':1} },{ answers:{3402:'A'} },{ index:40 },{ score:100 },{ token:'forbidden' },
    { correctIds:[] },{ correctIds:valid.ids },
    { mode:'random',ids:[3001,...valid.ids.slice(1)],answers:{3001:4},flags:[] },
  ]) {
    const exam={...valid,...patch};
    await post(400,amHistory,{exam});
    if (exam.submittedAt!==null) {
      const put=request('progress?subject=am','PUT',{version:0,data:{exam}},token);
      assert.equal((await checked(put)).statusCode,400);
    }
  }
});

test('PostgreSQL exam history is immutable, seek-paginated and isolated across accounts and subjects', pgOptions, async t => {
  const { query, call, pg } = await databaseFixture(t);
  const first = { username:'学员Exam', password:'test-only-password' };
  const a = await call(200,'register','POST',first);
  const b = await call(200,'register','POST',{...first,username:'另一个学员'});
  const alternate = await call(200,'login','POST',first);
  const empty = {items:[],nextBefore:null};
  const page = (path,token=a.token) => call(200,path,'GET',null,token);
  const save = (version,exam,status=200) => call(status,'progress?subject=am','PUT',{version,data:{exam}},a.token);
  const legacy = amPaper(start);
  const current = amPaper(start+10000);
  // Simulate a pre-migration rolling score, including fields that must not leave the server.
  await query('INSERT INTO study_progress(member_id,subject,version,data) VALUES ($1,$2,1,$3)',
    [a.memberId,'am',JSON.stringify({exam:{...legacy,password:'never return this'},notes:'private'})]);
  assert.deepEqual(await page(amHistory),{...empty,items:[amSnapshot(legacy)]});
  assert.deepEqual(await page(amHistory+'&before='+start),empty);
  assert.deepEqual(await page(amHistory+'&startedAt='+start),{...empty,items:[amSnapshot(legacy)]});
  assert.deepEqual(await page(amHistory,b.token),empty);
  assert.deepEqual(await page(probHistory),empty);
  await save(1,{...current,submittedAt:null});
  assert.deepEqual(await page(amHistory),{...empty,items:[amSnapshot(legacy)]});
  assert.deepEqual((await query('SELECT sheet FROM study_exam_history')).rows,[{sheet:amSnapshot(legacy)}]);
  await save(2,current);
  assert.deepEqual((await page('progress?subject=am')).data.exam,current);
  const key = require('../exam-answers.json');
  const oldAnswer = key[3402];
  try {
    // Simulate a revised key in a subsequent release. Neither the new score nor
    // the old exam imported from progress may be regraded.
    key[3402] = 0;
    assert.deepEqual(await page(amHistory),{...empty,items:[current,legacy].map(amSnapshot)});
  } finally { key[3402] = oldAnswer; }
  await save(2,amPaper(start+20000),409);
  await save(3,{...current,answers:{3402:0}});
  await call(200,amHistory,'POST',{exam:{...current,answers:{3402:2}}},alternate.token);
  assert.deepEqual(await page(amHistory,alternate.token),{...empty,items:[current,legacy].map(amSnapshot)});
  // Force the archive part of a progress transaction to fail after the progress update.
  await pg.exec('ALTER TABLE study_exam_history ADD CONSTRAINT test_rollback CHECK (started_at <> '+(start+20000)+')');
  await save(4,amPaper(start+20000),503);
  await pg.exec('ALTER TABLE study_exam_history DROP CONSTRAINT test_rollback');
  assert.equal((await page('progress?subject=am')).version,4);
  assert.deepEqual(await page(amHistory),{...empty,items:[current,legacy].map(amSnapshot)});
  await save(4,null);
  const daily = {...probabilityEngine.start('daily',start,[101,18,5,2]),answers:{5:2,18:1,101:1},submittedAt:start+800};
  await call(200,'progress?subject=probability','PUT',{version:0,data:{exam:daily}},a.token);
  assert.deepEqual(await page(probHistory),{...empty,items:[{...daily,correctIds:[101,5]}]});
  const noAnswers = {...probabilityEngine.start('daily',start+900,[3,4]),submittedAt:start+1200};
  await call(200,probHistory,'POST',{exam:noAnswers},a.token);
  assert.deepEqual(await page(probHistory+'&startedAt='+noAnswers.startedAt),{...empty,items:[{...noAnswers,correctIds:[]}]});
  for (let i=2;i<52;i++) {
    const exam = amPaper(start+i*10000);
    assert.deepEqual(await call(200,amHistory,'POST',{exam},a.token),{ok:true});
  }
  const firstPage = await page(amHistory);
  assert.equal(firstPage.nextBefore,start+20000);
  assert.deepEqual(firstPage.items,Array.from({length:50},(_,i)=>amSnapshot(amPaper(start+(51-i)*10000))));
  assert.deepEqual(await page(amHistory+'&before='+firstPage.nextBefore),{...empty,items:[current,legacy].map(amSnapshot)});
  assert.deepEqual(await page(amHistory+'&startedAt='+(start+10000)),{...empty,items:[amSnapshot(current)]});
  assert.deepEqual(await page(amHistory+'&startedAt='+start,b.token),empty);
  assert.deepEqual(await page(amHistory+'&startedAt=0'),empty);
  await call(200,amHistory,'POST',{exam:legacy},b.token);
  // Before the first updated progress write, an offline retry must not replace an existing submission.
  const bPrevious = amPaper(start+10000);
  await query('INSERT INTO study_progress(member_id,subject,version,data) VALUES ($1,$2,1,$3)',
    [b.memberId,'am',JSON.stringify({exam:bPrevious})]);
  await call(200,amHistory,'POST',{exam:{...bPrevious,answers:{}}},b.token);
  assert.deepEqual(await page(amHistory,b.token),{...empty,items:[bPrevious,legacy].map(amSnapshot)});
  await call(200,'logout','POST',null,alternate.token);
  await call(401,amHistory,'GET',null,alternate.token);
  await call(401,amHistory,'POST',{exam:current},alternate.token);
  await call(200,'delete','POST',{currentPassword:first.password},a.token);
  assert.deepEqual((await query('SELECT DISTINCT member_id FROM study_exam_history')).rows,[{member_id:b.memberId}]);
  assert.deepEqual(await page(amHistory,b.token),{...empty,items:[bPrevious,legacy].map(amSnapshot)});
});
