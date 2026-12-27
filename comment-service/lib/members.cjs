'use strict';

const { randomBytes, randomUUID, randomInt, createHash, scrypt, timingSafeEqual } = require('node:crypto');
const { isIP } = require('node:net');
const { promisify } = require('node:util');
const { examSheet } = require('./exam-history.cjs');

const base = '/.netlify/functions/members/';
const methods = new Map(Object.entries({
  health: ['GET'], login: ['POST'], register: ['POST'], logout: ['POST'],
  password: ['POST'], delete: ['POST'], me: ['GET'], progress: ['GET', 'PUT'],
  history: ['GET', 'POST'],
}));
const subjects = new Set(['am', 'probability']);
const maxData = 1024 * 1024;
const derive = promisify(scrypt);
const hashToken = (token) => createHash('sha256').update(token).digest('hex');
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const validPassword = (value) => typeof value === 'string' && value.isWellFormed()
  && [...value].length >= 10 && [...value].length <= 128 && value.trim().length > 0;
const passwordError = '密码请使用 10–128 个字符，不能全为空白。';
const credentialsError = '用户名或密码不正确。';
const expired = '登录已失效，请重新登录。';

function passwordHash(password, salt) {
  return derive(password, Buffer.from(salt, 'hex'), 32, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 });
}

async function validMember(member, password) {
  // Unknown users take the same password hashing path.
  const hash = await passwordHash(password, member?.salt ?? randomBytes(16).toString('hex'));
  return !!member && timingSafeEqual(hash, Buffer.from(member.password_hash, 'hex'));
}

function readBody(event, headers, limit) {
  if (headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return null;
  const bytes = Buffer.from(event.body || '', event.isBase64Encoded ? 'base64' : 'utf8');
  if (bytes.length > limit) return 'large';
  try {
    const parsed = JSON.parse(bytes.toString('utf8'));
    return object(parsed) ? parsed : null;
  } catch { return null; }
}

function validProgress(data) {
  if (!object(data)) return false;
  // Keep credentials out of synced backups, including legacy imported objects.
  const pending = [[data, 1]];
  while (pending.length) {
    const [item, depth] = pending.pop();
    if (depth > 32) return false;
    for (const [k, v] of Object.entries(item)) {
      if (/^(?:__proto__|constructor|prototype|password|accessKey|token|secret|authorization|unlockKey)$/i.test(k)) return false;
      if (!k.isWellFormed() || k.includes('\0')) return false;
      if (typeof v === 'string' && (!v.isWellFormed() || v.includes('\0'))) return false;
      if (v && typeof v === 'object') pending.push([v, depth + 1]);
    }
  }
  return true;
}

function validQuery(route, method, query) {
  const keys = Object.keys(query);
  if (route !== 'progress' && route !== 'history') return !keys.length;
  if (!Object.hasOwn(query, 'subject') || !subjects.has(query.subject)) return false;
  if (keys.length === 1) return true;
  if (route !== 'history' || method !== 'GET' || keys.length !== 2) return false;
  const which = keys.find(key => key !== 'subject');
  const cursor = query[which];
  return ['before','startedAt'].includes(which) && typeof cursor === 'string' &&
    /^(?:0|[1-9]\d{0,15})$/.test(cursor) && Number.isSafeInteger(Number(cursor));
}

function membersHandler(getStore, siteOrigin = 'https://sucena-ove.github.io') {
  return async function handle(event) {
    const headers = Object.fromEntries(Object.entries(event.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
    const allowed = headers.origin === siteOrigin;
    const send = (statusCode, value, extra = {}) => ({
      statusCode, body: value ? JSON.stringify(value) : '',
      headers: {
        'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
        'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', vary: 'Origin',
        ...(allowed ? {
          'access-control-allow-origin': siteOrigin, 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
          'access-control-allow-headers': 'Content-Type, Authorization', 'access-control-max-age': '600',
        } : {}), ...extra,
      },
    });
    const fail = (status, error) => send(status, { error });
    const limited = () => fail(429, '操作过于频繁，请稍后再试。');
    const unavailable = () => fail(503, '学习账户暂时无法连接，请稍后再试。');
    try {
      const route = event.path?.startsWith(base) ? event.path.slice(base.length) : '';
      const method = event.httpMethod;
      if (!methods.has(route)) return fail(404, '接口不存在。');
      if (!allowed && (route !== 'health' || headers.origin)) return fail(403, '请从学习站访问。');
      if (method === 'OPTIONS' && allowed) return send(204);
      if (!methods.get(route).includes(method)) return fail(405, '请求方式有误。');
      const query = event.queryStringParameters || {};
      const subject = query.subject;
      if (Object.entries(event.multiValueQueryStringParameters || {}).some(([key, v]) =>
        !Array.isArray(v) || v.length !== 1 || v[0] !== query[key]) ||
        !validQuery(route, method, query)) {
        return fail(400, '科目或查询参数无效。');
      }
      if (route === 'health') return send(200, { ok: true, service: 'study-members' });
      const ip = headers['x-nf-client-connection-ip'] || event.requestContext?.identity?.sourceIp;
      if (!ip || !isIP(ip)) return unavailable();
      let body;
      if (method !== 'GET' && route !== 'logout') {
        body = readBody(event, headers, route === 'progress' ? maxData + 128 : route === 'history' ? 8192 : 2048);
        if (body === 'large') return fail(413, route === 'progress' ? '数据过大，单科进度上限为 1 MB。' : '请求数据过大。');
        if (!body) return fail(400, '请求内容有误。');
      }
      const store = getStore();
      const auth = route === 'register' || route === 'login';
      if (!await store.allow((auth ? 'auth:' : 'api:') + ip, auth ? 30 : 600, 60)) return limited();
      if (randomInt(100) === 0) await store.prune();
      if (auth) {
        if (Object.keys(body).length !== 2 || typeof body.username !== 'string' ||
            !/^[\p{Script=Han}a-zA-Z0-9_]{3,24}$/u.test(body.username)) {
          return fail(400, '用户名需要 3–24 个汉字、英文字母、数字或下划线。');
        }
        const { username, password } = body;
        if (!validPassword(password)) return fail(400, passwordError);
        const token = randomBytes(32).toString('base64url');
        if (route === 'register') {
          if (!await store.allow('register:' + ip, 12, 600)) return limited();
          const memberId = randomUUID();
          const salt = randomBytes(16).toString('hex');
          const hash = (await passwordHash(password, salt)).toString('hex');
          if (!await store.register(memberId, username, salt, hash, hashToken(token))) {
            return fail(409, '该用户名已注册，请登录或换个用户名。');
          }
          return send(200, { username, memberId, token });
        }
        if (!await store.allow('login:' + username.toLowerCase(), 12, 300)) return limited();
        const member = await store.find(username);
        if (!await validMember(member, password) || !await store.login(member, hashToken(token))) {
          return fail(401, credentialsError);
        }
        return send(200, { username: member.username, memberId: member.id, token });
      }
      const bearer = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(headers.authorization || '');
      if (!bearer) return fail(401, expired);
      const digest = hashToken(bearer[1]);
      const member = await store.session(digest);
      if (!member) return fail(401, expired);
      const identity = { username: member.username, memberId: member.id };
      if (route === 'me') return send(200, identity);
      if (route === 'logout') {
        await store.logout(digest);
        return send(200, { ok: true });
      }
      if (route === 'password' || route === 'delete') {
        if (!await store.allow('manage:' + member.id, 10, 300)) return limited();
        if (Object.keys(body).length !== (route === 'password' ? 2 : 1) || !validPassword(body.currentPassword) ||
            !await validMember(member, body.currentPassword)) return fail(400, '当前密码不正确。');
        if (route === 'delete') {
          if (!await store.remove(member, digest)) return fail(401, expired);
          return send(200, { ok: true });
        }
        if (!validPassword(body.newPassword)) return fail(400, passwordError);
        if (body.currentPassword === body.newPassword) return fail(400, '新密码需与当前密码不同。');
        const salt = randomBytes(16).toString('hex');
        const token = randomBytes(32).toString('base64url');
        const hash = (await passwordHash(body.newPassword, salt)).toString('hex');
        if (!await store.changePassword(member, digest, salt, hash, hashToken(token))) return fail(401, expired);
        return send(200, { ...identity, token });
      }
      if (!await store.allow('progress:' + member.id, 180, 60)) return limited();
      if (route === 'history') {
        if (method === 'GET') {
          const page = await store.history(member.id, digest, subject, {
            before: query.before === undefined ? undefined : Number(query.before),
            startedAt: query.startedAt === undefined ? undefined : Number(query.startedAt),
          });
          return page ? send(200, page) : fail(401, expired);
        }
        const exam = examSheet(subject, body.exam);
        if (Object.keys(body).length !== 1 || !exam || exam.submittedAt === null) {
          return fail(400, '请提交该科目已交卷的有效答题卡。');
        }
        return await store.appendExam(member.id, digest, subject, exam)
          ? send(200, { ok: true }) : fail(401, expired);
      }
      if (method === 'GET') {
        const current = await store.read(member.id, digest, subject);
        return current ? send(200, current) : fail(401, expired);
      }
      if (Object.keys(body).length !== 2 || !Number.isInteger(body.version) || body.version < 0 ||
          body.version >= 2147483647 || !validProgress(body.data)) return fail(400, '学习记录格式有误。');
      if (body.data.exam != null) {
        const exam = examSheet(subject, body.data.exam);
        if (!exam) return fail(400, '该科目答题卡格式有误。');
        body.data.exam = exam;
      }
      if (Buffer.byteLength(JSON.stringify(body.data)) > maxData) return fail(413, '单科进度上限为 1 MB。');
      const saved = await store.save(member.id, digest, subject, body.version, body.data);
      if (saved === null) return fail(401, expired);
      return saved ? send(200, saved) : fail(409, '其他设备已更新记录，请重新读取后再保存。');
    } catch {
      // Do not log request bodies, session tokens, or PostgreSQL diagnostics.
      return unavailable();
    }
  };
}

module.exports = { membersHandler };
