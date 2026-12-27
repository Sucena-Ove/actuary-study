'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { membersHandler } = require('../lib/members.cjs');
const { memberStore } = require('../lib/members-store.cjs');
const { handler } = require('../netlify/functions/members.js');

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
test('PostgreSQL account lifecycle, session invalidation, optimistic locking and subject isolation', {
  skip: !PGlite && 'Optional in-memory PostgreSQL package not installed',
}, async (t) => {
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
