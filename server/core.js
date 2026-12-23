// Núcleo compartilhado: banco, segredos, marca, RBAC, auditoria, e-mail e webhooks.
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { db, id, appKey, hashPassword, verifyPassword, json, logEvent: rawLogEvent, ensureSeed } = require('./db');

const PORT = process.env.PORT || 3000;
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const TMP = path.join(os.tmpdir(), 'scormhub');
fs.mkdirSync(TMP, { recursive: true });

const one = (sql, ...a) => db.prepare(sql).get(...a);
const many = (sql, ...a) => db.prepare(sql).all(...a);
const exec = (sql, ...a) => db.prepare(sql).run(...a);
const nowIso = () => new Date().toISOString();
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- segredo da instância (assina links e criptografa chaves) ----------
const S = { secret: process.env.SECRET || null };
async function loadSecret() {
  if (S.secret) return S.secret;
  let s = (await one("SELECT value FROM scorm_settings WHERE key='secret'"))?.value;
  if (!s) { s = crypto.randomBytes(32).toString('hex'); await exec("INSERT INTO scorm_settings (key,value) VALUES ('secret',?) ON CONFLICT (key) DO NOTHING", s); s = (await one("SELECT value FROM scorm_settings WHERE key='secret'")).value; }
  return (S.secret = s);
}
const sign = (v) => crypto.createHmac('sha256', S.secret).update(String(v)).digest('base64url').slice(0, 22);
const encKey = () => crypto.createHash('sha256').update(S.secret + ':ai-keys').digest();
function encrypt(text) {
  const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), ct].map((b) => b.toString('base64')).join(':');
}
function decrypt(enc) {
  try { const [iv, tag, ct] = String(enc).split(':').map((x) => Buffer.from(x, 'base64')); const d = crypto.createDecipheriv('aes-256-gcm', encKey(), iv); d.setAuthTag(tag); return Buffer.concat([d.update(ct), d.final()]).toString('utf8'); } catch { return null; }
}

// ---------- configurações ----------
const getSetting = async (key, fallback) => json((await one('SELECT value FROM scorm_settings WHERE key=?', key))?.value, fallback);
const setSetting = (key, value) => exec('INSERT INTO scorm_settings (key,value) VALUES (?,?) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', key, JSON.stringify(value));
const DEFAULT_BRAND = { name: 'ScormHub', logoText: 'ScormHub', subtitle: 'LMS & SCORM Studio', initials: 'SH', color: '#4f46e5', tagline: '' };
async function getBrand() {
  const b = { ...DEFAULT_BRAND, ...(await getSetting('brand', {})) };
  if (!/^#[0-9a-f]{6}$/i.test(b.color || '')) b.color = DEFAULT_BRAND.color;
  if (!b.initials) b.initials = (b.name || 'SH').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return b;
}

// ---------- RBAC: papéis e permissões ----------
const ROLES = {
  admin: { label: 'Administrador', perms: ['*'] },
  instructor: { label: 'Instrutor', perms: ['courses', 'import', 'invites', 'assessments', 'reports', 'people', 'ai', 'dispatch', 'lrs'] },
  group_leader: { label: 'Líder de grupo', perms: ['reports', 'invites', 'people.read', 'courses.read'] },
  auditor: { label: 'Auditor', perms: ['reports', 'audit', 'courses.read', 'people.read', 'lrs'] },
};
function can(user, perm) {
  const p = ROLES[user?.role]?.perms || [];
  if (p.includes('*') || p.includes(perm)) return true;
  if (perm.endsWith('.read')) return p.includes(perm.replace(/\.read$/, ''));
  return false;
}

// ---------- auditoria ----------
const logEvent = (type, message, extra = {}) => rawLogEvent(type, message, extra);

// ---------- e-mail (Resend, opcional) ----------
async function emailConfig() {
  const c = await getSetting('email', {});
  const apiKey = (c.key && decrypt(c.key)) || process.env.RESEND_API_KEY || '';
  return { enabled: !!apiKey && !!(c.from || process.env.EMAIL_FROM), apiKey, from: c.from || process.env.EMAIL_FROM || '', replyTo: c.replyTo || '' };
}
async function sendMail({ to, subject, html, text }) {
  const c = await emailConfig();
  if (!c.enabled) return { sent: false, reason: 'E-mail não configurado (Integrações › E-mail)' };
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { authorization: 'Bearer ' + c.apiKey, 'content-type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({ from: c.from, to: [to], subject, html, text, ...(c.replyTo ? { reply_to: c.replyTo } : {}) }),
    signal: AbortSignal.timeout(15000),
  });
  const t = await r.text();
  if (!r.ok) return { sent: false, reason: `Falha no envio (${r.status}): ${t.slice(0, 200)}` };
  return { sent: true };
}
function mailLayout(brand, title, bodyHtml, ctaUrl, ctaLabel) {
  return `<div style="font-family:Arial,sans-serif;background:#f1f5f9;padding:24px"><div style="max-width:560px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0">
<div style="background:${brand.color};color:#fff;padding:18px 24px;font-weight:bold;font-size:18px">${esc(brand.logoText || brand.name)}</div>
<div style="padding:24px;color:#0f172a;font-size:15px;line-height:1.6"><h2 style="margin:0 0 12px;font-size:20px">${esc(title)}</h2>${bodyHtml}
${ctaUrl ? `<p style="margin:24px 0"><a href="${ctaUrl}" style="background:${brand.color};color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:bold">${esc(ctaLabel || 'Acessar')}</a></p><p style="font-size:12px;color:#64748b">Ou copie: ${ctaUrl}</p>` : ''}</div></div></div>`;
}

// ---------- webhooks (assinados com HMAC-SHA256) ----------
const WEBHOOK_EVENTS = ['registration.created', 'registration.completed', 'registration.passed', 'registration.failed', 'certificate.issued', 'assessment.graded', 'invite.accepted', 'course.imported', 'course.published'];
async function emit(event, data) {
  let hooks = [];
  try { hooks = (await many('SELECT * FROM scorm_webhooks WHERE enabled=1')).filter((h) => { const ev = json(h.events, ['*']); return ev.includes('*') || ev.includes(event); }); } catch { return; }
  if (!hooks.length) return;
  await Promise.allSettled(hooks.map((h) => deliver(h, event, data)));
}
async function deliver(h, event, data) {
  const payload = JSON.stringify({ id: crypto.randomUUID(), event, created_at: nowIso(), data });
  let status = 0, ok = 0, resp = '';
  try {
    const sig = crypto.createHmac('sha256', h.secret).update(payload).digest('hex');
    const r = await fetch(h.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-scormhub-event': event, 'x-scormhub-signature': 'sha256=' + sig }, body: payload, signal: AbortSignal.timeout(5000) });
    status = r.status; ok = r.ok ? 1 : 0; resp = (await r.text()).slice(0, 500);
  } catch (e) { resp = e.message; }
  await exec('INSERT INTO scorm_webhook_deliveries (webhook_id,event,status_code,ok,response,payload) VALUES (?,?,?,?,?,?)', h.id, event, status, ok, resp, payload.slice(0, 4000)).catch(() => {});
  return { status_code: status, ok, response: resp };
}

// ---------- pessoas e matrículas ----------
const learnerName = (l) => `${l.first_name || ''} ${l.last_name || ''}`.trim() || l.email;
async function findOrCreateLearner({ email, firstName = '', lastName = '', fullName = '' }) {
  email = String(email || '').trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+$/.test(email)) throw new Error('Informe um e-mail válido');
  if (fullName && !firstName) { const p = String(fullName).trim().split(/\s+/); firstName = p.shift() || ''; lastName = p.join(' '); }
  let l = await one('SELECT * FROM scorm_learners WHERE email=?', email);
  if (!l) {
    const lid = id('L');
    await exec('INSERT INTO scorm_learners (id,email,first_name,last_name,portal_token) VALUES (?,?,?,?,?) ON CONFLICT (email) DO NOTHING', lid, email, firstName || '', lastName || '', crypto.randomBytes(16).toString('base64url'));
    l = await one('SELECT * FROM scorm_learners WHERE email=?', email);
    if (l.id === lid) await logEvent('learner', `Novo participante: ${learnerName(l)}`, { learnerId: lid });
  }
  return l;
}
async function findOrCreateRegistration(course, learner, { source = 'direct', sourceId = null, sandbox = 0, dueAt = null, inviteId = null } = {}) {
  let r = await one("SELECT * FROM scorm_registrations WHERE course_id=? AND learner_id=? AND COALESCE(source_id,'')=COALESCE(?::text,'') AND is_sandbox=?", course.id, learner.id, sourceId, sandbox);
  if (!r) {
    const rid = id('R');
    await exec('INSERT INTO scorm_registrations (id,course_id,learner_id,app_id,version,source,source_id,is_sandbox,registration_uuid,due_at,invite_id,completion) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      rid, course.id, learner.id, course.app_id, 0, source, sourceId, sandbox, crypto.randomUUID(), dueAt, inviteId, 'unknown');
    r = await one('SELECT * FROM scorm_registrations WHERE id=?', rid);
    if (!sandbox) {
      await logEvent('registration', `Matrícula: ${learnerName(learner)} em '${course.title}'`, { courseId: course.id, learnerId: learner.id });
      await emit('registration.created', { registration_id: rid, course_id: course.id, course_title: course.title, learner: { id: learner.id, email: learner.email, name: learnerName(learner) } });
    }
  } else if (dueAt && !r.due_at) {
    await exec('UPDATE scorm_registrations SET due_at=? WHERE id=?', dueAt, r.id);
  }
  return r;
}
const launchUrl = (regId, lessonId) => `${BASE_URL}/launch/${regId}?t=${sign(regId)}${lessonId ? '&lesson=' + encodeURIComponent(lessonId) : ''}`;
const portalUrl = (l) => `${BASE_URL}/my/${l.portal_token}`;

module.exports = {
  db, id, appKey, hashPassword, verifyPassword, json, ensureSeed, loadSecret, sign, encrypt, decrypt, S,
  one, many, exec, nowIso, esc, BASE_URL, TMP, PORT,
  getSetting, setSetting, getBrand, DEFAULT_BRAND, ROLES, can, logEvent,
  emailConfig, sendMail, mailLayout, WEBHOOK_EVENTS, emit, deliver,
  learnerName, findOrCreateLearner, findOrCreateRegistration, launchUrl, portalUrl,
};
