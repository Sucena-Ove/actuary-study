'use strict';

const { randomBytes, createHmac } = require('node:crypto');
const { Pool } = require('pg');
const { examSheet, gradedSheet } = require('./exam-history.cjs');

// Learning accounts never participate in Waline's first-user/administrator flow.
const schema = [
  `CREATE TABLE IF NOT EXISTS study_members (
     id uuid PRIMARY KEY, username text NOT NULL, name_key text UNIQUE NOT NULL,
     salt text NOT NULL, password_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS study_sessions (
     token_hash text PRIMARY KEY, member_id uuid NOT NULL REFERENCES study_members(id) ON DELETE CASCADE,
     expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days'
   )`,
  'CREATE INDEX IF NOT EXISTS study_sessions_member ON study_sessions(member_id)',
  'CREATE INDEX IF NOT EXISTS study_sessions_expiry ON study_sessions(expires_at)',
  `CREATE TABLE IF NOT EXISTS study_progress (
     member_id uuid NOT NULL REFERENCES study_members(id) ON DELETE CASCADE,
     subject text NOT NULL CHECK (subject IN ('probability', 'am')),
     version integer NOT NULL CHECK (version > 0),
     data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
     updated_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (member_id, subject)
   )`,
  // The primary key is also the seek index for newest-first, per-course pages.
  `CREATE TABLE IF NOT EXISTS study_exam_history (
     member_id uuid NOT NULL REFERENCES study_members(id) ON DELETE CASCADE,
     subject text NOT NULL CHECK (subject IN ('probability', 'am')),
     started_at bigint NOT NULL CHECK (started_at >= 0),
     sheet jsonb NOT NULL CHECK (jsonb_typeof(sheet) = 'object' AND jsonb_typeof(sheet->'submittedAt') = 'number'),
     PRIMARY KEY (member_id, subject, started_at)
   )`,
  `CREATE TABLE IF NOT EXISTS study_limits (
     key_hash text PRIMARY KEY, count integer NOT NULL, expires_at timestamptz NOT NULL
   )`,
  'CREATE INDEX IF NOT EXISTS study_limits_expiry ON study_limits(expires_at)',
  `CREATE TABLE IF NOT EXISTS study_limiter_key (
     singleton boolean PRIMARY KEY CHECK (singleton), seed text NOT NULL
   )`,
];

function memberPool(env) {
  if (!env.PG_HOST || !env.PG_DB || !env.PG_USER || !env.PG_PASSWORD || env.PG_SSL !== 'true') {
    throw new Error('Missing member database configuration');
  }
  return new Pool({
    host: env.PG_HOST, database: env.PG_DB, user: env.PG_USER,
    password: env.PG_PASSWORD, port: Number(env.PG_PORT || 5432),
    max: 2, connectionTimeoutMillis: 10000, idleTimeoutMillis: 10000,
    ssl: { rejectUnauthorized: true },
  });
}

function memberStore(pool) {
  async function transaction(action) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await action(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  }

  let ready;
  function initialize() {
    ready ||= transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(236407, 3)');
      for (const sql of schema) await client.query(sql);
      await client.query('INSERT INTO study_limiter_key VALUES (true, $1) ON CONFLICT DO NOTHING',
        [randomBytes(32).toString('hex')]);
      return (await client.query('SELECT seed FROM study_limiter_key')).rows[0].seed;
    }).catch((error) => { ready = undefined; throw error; });
    return ready;
  }

  async function issue(client, id, digest) {
    await client.query('INSERT INTO study_sessions (member_id, token_hash) VALUES ($1, $2)', [id, digest]);
  }

  async function archive(client, id, subject, sheet) {
    // First submitted version wins, including retries from a stale or offline tab.
    await client.query(`INSERT INTO study_exam_history(member_id,subject,started_at,sheet)
      VALUES ($1,$2,$3,$4) ON CONFLICT (member_id,subject,started_at) DO NOTHING`,
    [id, subject, sheet.startedAt, JSON.stringify(gradedSheet(sheet))]);
  }

  // Password verification, throttling and validation happen outside the lock.
  // Recheck ownership before writing, and hold the session until commit.
  // Always acquire locks in member -> session order to match account removal.
  async function withCurrentSession(id, digest, action) {
    return transaction(async (client) => {
      await client.query('SELECT id FROM study_members WHERE id=$1 FOR UPDATE', [id]);
      const active = await client.query(`SELECT member_id FROM study_sessions
        WHERE member_id=$1 AND token_hash=$2 AND expires_at > clock_timestamp() FOR SHARE`, [id, digest]);
      if (!active.rows.length) return null;
      return action(client);
    });
  }

  return {
    async allow(key, limit, seconds) {
      const hash = createHmac('sha256', await initialize()).update(key).digest('hex');
      const result = await pool.query(`
        INSERT INTO study_limits (key_hash, count, expires_at)
        VALUES ($1, 1, now() + $2 * interval '1 second')
        ON CONFLICT (key_hash) DO UPDATE SET
          count=CASE WHEN study_limits.expires_at <= now() THEN 1 ELSE study_limits.count+1 END,
          expires_at=CASE WHEN study_limits.expires_at <= now() THEN EXCLUDED.expires_at ELSE study_limits.expires_at END
        WHERE study_limits.count < $3 OR study_limits.expires_at <= now()
        RETURNING count`, [hash, seconds, limit]);
      return result.rows.length === 1;
    },
    async prune() {
      await pool.query('DELETE FROM study_limits WHERE expires_at <= now()');
      await pool.query('DELETE FROM study_sessions WHERE expires_at <= now()');
    },
    async register(id, username, salt, hash, digest) {
      return transaction(async (client) => {
        const { rows } = await client.query(`
          INSERT INTO study_members (id, username, name_key, salt, password_hash) VALUES ($1,$2,$3,$4,$5)
          ON CONFLICT (name_key) DO NOTHING RETURNING id`, [id, username, username.toLowerCase(), salt, hash]);
        if (!rows.length) return false;
        await issue(client, id, digest);
        return true;
      });
    },
    async find(name) {
      return (await pool.query('SELECT id, username, salt, password_hash FROM study_members WHERE name_key=$1',
        [name.toLowerCase()])).rows[0];
    },
    async login(member, digest) {
      return transaction(async (client) => {
        // Recheck after the expensive password verification. A concurrent password
        // change must invalidate *all* sessions made with the former password.
        const { rows } = await client.query(
          'SELECT id FROM study_members WHERE id=$1 AND password_hash=$2 FOR UPDATE',
          [member.id, member.password_hash]);
        if (!rows.length) return false;
        await issue(client, member.id, digest);
        return true;
      });
    },
    async session(digest) {
      return (await pool.query(`
        SELECT m.id, m.username, m.salt, m.password_hash FROM study_members m
        JOIN study_sessions s ON m.id=s.member_id
        WHERE s.token_hash=$1 AND s.expires_at > now()`, [digest])).rows[0];
    },
    async logout(digest) {
      await pool.query('DELETE FROM study_sessions WHERE token_hash=$1', [digest]);
    },
    async changePassword(member, current, salt, hash, digest) {
      return withCurrentSession(member.id, current, async (client) => {
        const { rows } = await client.query(`
          UPDATE study_members SET salt=$3, password_hash=$4
          WHERE id=$1 AND password_hash=$2 RETURNING id`, [member.id, member.password_hash, salt, hash]);
        if (!rows.length) return false;
        await client.query('DELETE FROM study_sessions WHERE member_id=$1', [member.id]);
        await issue(client, member.id, digest);
        return true;
      });
    },
    async remove(member, digest) {
      return withCurrentSession(member.id, digest, async (client) => {
        const result = await client.query('DELETE FROM study_members WHERE id=$1 AND password_hash=$2 RETURNING id',
          [member.id, member.password_hash]);
        return result.rows.length === 1;
      });
    },
    async read(id, digest, subject) {
      const { rows } = await pool.query(`SELECT COALESCE(p.version, 0) AS version, p.data
        FROM study_sessions s LEFT JOIN study_progress p ON p.member_id=s.member_id AND p.subject=$3
        WHERE s.member_id=$1 AND s.token_hash=$2 AND s.expires_at>now()`, [id, digest, subject]);
      return rows[0];
    },
    async history(id, digest, subject, { before, startedAt }) {
      const pageSize = 50;
      // Read the rolling pre-upgrade record and the archive in one snapshot.
      // No writes on GET. A future progress update archives the old last exam.
      const boundary = startedAt === undefined ? 'started_at < $4' : 'started_at = $4';
      const { rows } = await pool.query(`
        WITH active AS (
          SELECT member_id FROM study_sessions
          WHERE member_id=$1 AND token_hash=$2 AND expires_at>now()
        )
        SELECT true AS legacy, p.data->'exam' AS sheet
          FROM active s LEFT JOIN study_progress p ON p.member_id=s.member_id AND p.subject=$3
        UNION ALL
        (SELECT false AS legacy, h.sheet FROM study_exam_history h
          WHERE h.member_id=$1 AND h.subject=$3 AND ${boundary} AND EXISTS (SELECT 1 FROM active)
          ORDER BY h.started_at DESC LIMIT $5)`,
      [id, digest, subject, startedAt ?? before ?? Number.MAX_SAFE_INTEGER, pageSize + 1]);
      if (!rows.length) return null;
      const legacy = examSheet(subject, rows.find(row => row.legacy)?.sheet, true);
      const items = rows.filter(row => !row.legacy).map(row => row.sheet);
      if (legacy && legacy.submittedAt !== null && (before === undefined || legacy.startedAt < before) &&
          (startedAt === undefined || legacy.startedAt === startedAt) &&
          !items.some(sheet => sheet.startedAt === legacy.startedAt)) items.push(gradedSheet(legacy));
      items.sort((a,b) => b.startedAt - a.startedAt);
      const nextBefore = items.length > pageSize ? items[pageSize - 1].startedAt : null;
      return { items: items.slice(0,pageSize), nextBefore };
    },
    async appendExam(id, digest, subject, exam) {
      return withCurrentSession(id, digest, async client => {
        // An old, not-yet-archived submission may race a retry from another tab.
        const { rows } = await client.query(`SELECT data->'exam' AS exam FROM study_progress
          WHERE member_id=$1 AND subject=$2 AND data->'exam'->>'startedAt'=$3`,
        [id, subject, String(exam.startedAt)]);
        const legacy = examSheet(subject, rows[0]?.exam, true);
        await archive(client, id, subject, legacy && legacy.submittedAt !== null ? legacy : exam);
        return true;
      });
    },
    async save(id, digest, subject, version, data) {
      // Version zero can only insert. Other versions can only update a matching
      // row, so concurrent writes on another device never silently win.
      const params = [id, subject, JSON.stringify(data)];
      return withCurrentSession(id, digest, async (client) => {
        const { rows } = version === 0
          ? await client.query(`INSERT INTO study_progress(member_id, subject, version, data) VALUES ($1,$2,1,$3)
              ON CONFLICT (member_id, subject) DO NOTHING RETURNING version`, params)
          : await client.query(`WITH prev AS (
              SELECT data->'exam' AS exam FROM study_progress
              WHERE member_id=$1 AND subject=$2 AND version=$4
            )
            UPDATE study_progress SET version=version+1, data=$3, updated_at=now()
            WHERE member_id=$1 AND subject=$2 AND version=$4
            RETURNING version,(SELECT exam FROM prev) AS previous`, [...params, version]);
        if (!rows.length) return undefined;
        const previous = examSheet(subject, rows[0].previous, true);
        if (previous && previous.submittedAt !== null) await archive(client, id, subject, previous);
        if (data.exam && data.exam.submittedAt !== null && (!previous || previous.submittedAt === null ||
            previous.startedAt !== data.exam.startedAt)) await archive(client, id, subject, data.exam);
        return { version: rows[0].version };
      });
    },
  };
}

module.exports = { memberPool, memberStore };
