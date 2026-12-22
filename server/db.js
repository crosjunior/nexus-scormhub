// Camada de dados — PostgreSQL (Supabase). Interface db.prepare(sql).get/all/run assíncrona,
// com placeholders "?" convertidos para $1..$n. Esquema: scormhub (migração em sql/schema.sql).
const { Pool, types } = require('pg');
const crypto = require('crypto');

types.setTypeParser(20, (v) => Number(v));    // bigint (COUNT)
types.setTypeParser(1700, (v) => Number(v));  // numeric (AVG/SUM)

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.DB_POOL_MAX || 5),
  idleTimeoutMillis: 10000,
  ssl: /localhost|127\.0\.0\.1|\/tmp/.test(process.env.DATABASE_URL || '') || process.env.DB_SSL === 'off' ? false : { rejectUnauthorized: false },
});


function convert(sql) { let i = 0; return sql.replace(/\?/g, () => '$' + ++i); }
async function query(sql, args = []) { return pool.query(convert(sql), args.map((a) => (a === undefined ? null : a))); }

const db = {
  query,
  prepare(sql) {
    return {
      get: async (...a) => (await query(sql, a)).rows[0],
      all: async (...a) => (await query(sql, a)).rows,
      run: async (...a) => { const r = await query(sql, a); return { changes: r.rowCount, rows: r.rows }; },
    };
  },
};

const id = (prefix = '') => prefix + crypto.randomBytes(9).toString('base64url');
const appKey = () => crypto.randomBytes(5).toString('hex').toUpperCase();

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function verifyPassword(pw, stored) {
  const [salt, h] = String(stored).split(':');
  if (!salt || !h) return false;
  return crypto.timingSafeEqual(crypto.scryptSync(pw, salt, 64), Buffer.from(h, 'hex'));
}

let seeded = null;
function ensureSeed() {
  if (!seeded) seeded = (async () => {
    const c = await pool.connect();
    try {
      await c.query('SELECT pg_advisory_lock(842001)'); // evita seed duplicado com várias instâncias
      await seed();
    } finally { await c.query('SELECT pg_advisory_unlock(842001)').catch(() => {}); c.release(); }
  })().catch((e) => { seeded = null; throw e; });
  return seeded;
}
async function seed() {
  {
    if (!(await db.prepare('SELECT COUNT(*) c FROM scorm_users').get()).c) {
      const email = process.env.ADMIN_EMAIL || 'admin@scormhub.local';
      const pw = process.env.ADMIN_PASSWORD || 'admin123';
      await db.prepare('INSERT INTO scorm_users (name,email,password) VALUES (?,?,?) ON CONFLICT DO NOTHING').run(process.env.ADMIN_NAME || 'Administrador', email.toLowerCase(), hashPassword(pw));
    }
    if (!(await db.prepare('SELECT COUNT(*) c FROM scorm_apps').get()).c) {
      await db.prepare('INSERT INTO scorm_apps (id,name,secret) VALUES (?,?,?)').run(appKey(), 'Aplicação Padrão', crypto.randomBytes(20).toString('hex'));
    }
  }
}

const json = (s, fallback) => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };

async function logEvent(type, message, extra = {}) {
  try {
    await db.prepare('INSERT INTO scorm_events (type,message,user_name,course_id,learner_id) VALUES (?,?,?,?,?)')
      .run(type, message, extra.user || null, extra.courseId || null, extra.learnerId || null);
  } catch (e) { console.error('logEvent', e.message); }
}

module.exports = { db, pool, id, appKey, hashPassword, verifyPassword, json, logEvent, ensureSeed };
