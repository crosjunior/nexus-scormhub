// ScormHub — servidor principal (Express, compatível com Vercel Functions). Engine SCORM 1.2, 2004, xAPI e cmi5,
// dispatch, convites, relatórios, LRS xAPI, API REST e estúdio de criação de cursos com IA.
// Banco: PostgreSQL (Supabase, esquema "scormhub"). Arquivos: Vercel Blob (ou disco local em desenvolvimento).
const express = require('express');
const cookieParser = require('cookie-parser');
const multer = require('multer');
const AdmZip = require('adm-zip');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { db, id, appKey, hashPassword, verifyPassword, json, logEvent, ensureSeed } = require('./db');
const storage = require('./storage');
const { parsePackage } = require('./scorm/manifest');
const { rollup, parse12Time, parseIsoDuration } = require('./scorm/rollup');
const { playerHtml } = require('./player');
const { generateOutline, refineSection } = require('./ai/generator');
const { PROVIDERS, listModels, testConnection } = require('./ai/providers');
const { buildPackage } = require('./ai/packager');
const { APP_HTML } = require('./app-html');

const PORT = process.env.PORT || 3000;
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const PUBLIC = path.join(__dirname, '..', 'public');
const TMP = path.join(os.tmpdir(), 'scormhub');
fs.mkdirSync(TMP, { recursive: true });
const upload = multer({ dest: TMP, limits: { fileSize: Number(process.env.MAX_UPLOAD_MB || 1024) * 1024 * 1024 } });

const one = (sql, ...a) => db.prepare(sql).get(...a);
const many = (sql, ...a) => db.prepare(sql).all(...a);
const exec = (sql, ...a) => db.prepare(sql).run(...a);

// ---------- utilidades ----------
let SECRET = process.env.SECRET || null;
async function loadSecret() {
  if (SECRET) return SECRET;
  let s = (await one("SELECT value FROM scorm_settings WHERE key='secret'"))?.value;
  if (!s) { s = crypto.randomBytes(32).toString('hex'); await exec("INSERT INTO scorm_settings (key,value) VALUES ('secret',?) ON CONFLICT (key) DO NOTHING", s); s = (await one("SELECT value FROM scorm_settings WHERE key='secret'")).value; }
  return (SECRET = s);
}
const sign = (v) => crypto.createHmac('sha256', SECRET).update(String(v)).digest('base64url').slice(0, 22);
const DEFAULT_PROPS = { showNavBar: true, showTree: true, showPrevNext: true, showFinish: true, choiceNav: true, autoAdvance: false, launchMode: 'frameset', autoCommitSeconds: 60, debug: false, relaxLimits: true };
const DEFAULT_BRAND = { name: 'ScormHub', color: '#1f3a52', accent: '#5cb85c', logoText: 'ScormHub' };
const getBrand = async () => ({ ...DEFAULT_BRAND, ...json((await one("SELECT value FROM scorm_settings WHERE key='brand'"))?.value, {}) });
const nowIso = () => new Date().toISOString();

// ---------- Motor de IA: configuração por provedor, chaves criptografadas (AES-256-GCM) ----------
const aiKey = () => crypto.createHash('sha256').update(SECRET + ':ai-keys').digest();
function encrypt(text) {
  const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', aiKey(), iv);
  const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), ct].map((b) => b.toString('base64')).join(':');
}
function decrypt(enc) {
  try { const [iv, tag, ct] = String(enc).split(':').map((x) => Buffer.from(x, 'base64')); const d = crypto.createDecipheriv('aes-256-gcm', aiKey(), iv); d.setAuthTag(tag); return Buffer.concat([d.update(ct), d.final()]).toString('utf8'); } catch { return null; }
}
const getAIConfig = async () => json((await one("SELECT value FROM scorm_settings WHERE key='ai'"))?.value, { active: null, providers: {} });
const saveAIConfig = (cfg) => exec("INSERT INTO scorm_settings (key,value) VALUES ('ai',?) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", JSON.stringify(cfg));
// Monta a configuração efetiva de um provedor (chave salva na plataforma ou variável de ambiente)
function providerCfg(conf, id) {
  const p = PROVIDERS[id]; if (!p) return null;
  const c = conf.providers?.[id] || {};
  const apiKey = (c.key && decrypt(c.key)) || process.env[p.env] || '';
  return { provider: id, apiKey, model: c.model || p.model, baseUrl: c.baseUrl || p.baseUrl, keySource: c.key ? 'plataforma' : process.env[p.env] ? 'variável de ambiente' : null };
}
// Provedor a usar: o pedido explícito, o padrão escolhido, ou o primeiro com chave; null = demonstração
async function resolveAI(override = {}) {
  const conf = await getAIConfig();
  const ids = [override.provider, conf.active, ...Object.keys(PROVIDERS)].filter(Boolean);
  for (const id of ids) {
    const c = providerCfg(conf, id);
    if (c && (c.apiKey || (id === 'llama' && conf.providers?.llama?.baseUrl && !/llama\.com/.test(c.baseUrl)))) return { ...c, model: override.model || c.model };
    if (override.provider && id === override.provider) throw new Error(`O provedor ${PROVIDERS[id]?.label || id} não está configurado`);
  }
  return null;
}
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const defaultApp = () => one('SELECT * FROM scorm_apps ORDER BY created_at LIMIT 1');
const coursePrefix = (cid, version) => `courses/${cid}/v${version}`;

function courseRow(c) {
  if (!c) return null;
  return { ...c, tags: json(c.tags, []), structure: json(c.structure, {}), properties: { ...DEFAULT_PROPS, ...json(c.properties, {}) }, warnings: json(c.warnings, []) };
}
async function getCourse(cid) { return courseRow(await one('SELECT * FROM scorm_courses WHERE id=?', cid)); }
function learnerName(l) { return `${l.first_name || ''} ${l.last_name || ''}`.trim() || l.email; }

async function findOrCreateLearner({ email, firstName = '', lastName = '' }) {
  email = String(email || '').trim().toLowerCase();
  if (!email) throw new Error('E-mail obrigatório');
  let l = await one('SELECT * FROM scorm_learners WHERE email=?', email);
  if (!l) {
    const lid = id('L');
    await exec('INSERT INTO scorm_learners (id,email,first_name,last_name,portal_token) VALUES (?,?,?,?,?) ON CONFLICT (email) DO NOTHING', lid, email, firstName || '', lastName || '', crypto.randomBytes(16).toString('base64url'));
    l = await one('SELECT * FROM scorm_learners WHERE email=?', email);
    if (l.id === lid) await logEvent('learner', `Novo aluno ${learnerName(l)}`, { learnerId: lid });
  }
  return l;
}
async function findOrCreateRegistration(course, learner, { source = 'direct', sourceId = null, sandbox = 0 } = {}) {
  let r = await one("SELECT * FROM scorm_registrations WHERE course_id=? AND learner_id=? AND COALESCE(source_id,'')=COALESCE(?::text,'') AND is_sandbox=?", course.id, learner.id, sourceId, sandbox);
  if (!r) {
    const rid = id('R');
    await exec('INSERT INTO scorm_registrations (id,course_id,learner_id,app_id,version,source,source_id,is_sandbox) VALUES (?,?,?,?,?,?,?,?)', rid, course.id, learner.id, course.app_id, course.version, source, sourceId, sandbox);
    r = await one('SELECT * FROM scorm_registrations WHERE id=?', rid);
    if (!sandbox) await logEvent('registration', `Matrícula criada: ${learnerName(learner)} em '${course.title}'`, { courseId: course.id, learnerId: learner.id });
  }
  return r;
}
const launchUrl = (regId) => `${BASE_URL}/launch/${regId}?t=${sign(regId)}`;

// Importa um .zip: extrai em /tmp, interpreta o manifesto, envia os arquivos ao storage e grava no banco.
async function importZip(filePath, { appId, courseId, title, source = 'upload', user } = {}) {
  const existing = courseId ? await getCourse(courseId) : null;
  const cid = existing ? existing.id : (courseId || id('C'));
  const version = existing ? existing.version + 1 : 0;
  const dir = path.join(TMP, 'x_' + crypto.randomBytes(6).toString('hex'));
  fs.mkdirSync(dir, { recursive: true });
  try {
    let zip;
    try { zip = new AdmZip(filePath); zip.getEntries(); } catch { throw new Error('O arquivo não é um .zip válido (corrompido ou incompleto)'); }
    for (const e of zip.getEntries()) {
      const target = path.join(dir, e.entryName);
      if (!target.startsWith(dir + path.sep)) throw new Error('Pacote contém caminhos inválidos');
    }
    zip.extractAllTo(dir, true);
    const pkg = parsePackage(dir);
    const structure = { tree: pkg.tree, scos: pkg.scos, manifestFile: pkg.manifestFile, schemaversion: pkg.schemaversion, activityId: pkg.activityId || pkg.courseActivityId || null };
    const files = await storage.putDir(dir, coursePrefix(cid, version));
    if (existing) {
      await exec('UPDATE scorm_courses SET structure=?, version=?, warnings=?, standard=?, updated_at=? WHERE id=?', JSON.stringify(structure), version, JSON.stringify(pkg.warnings), pkg.standard, nowIso(), cid);
      if (existing.move_regs === 'always') await exec('UPDATE scorm_registrations SET version=? WHERE course_id=?', version, cid);
      await logEvent('course', `Nova versão ${version} do curso '${existing.title}'`, { courseId: cid, user });
    } else {
      await exec('INSERT INTO scorm_courses (id,app_id,title,standard,version,structure,warnings,source,properties) VALUES (?,?,?,?,?,?,?,?,?)',
        cid, appId || (await defaultApp()).id, title || pkg.title, pkg.standard, version, JSON.stringify(structure), JSON.stringify(pkg.warnings), source, '{}');
      await logEvent('course', `Curso importado: '${title || pkg.title}' (${pkg.standard}, ${files} arquivos)`, { courseId: cid, user });
    }
    await exec('INSERT INTO scorm_course_versions (course_id,version,structure) VALUES (?,?,?) ON CONFLICT (course_id,version) DO UPDATE SET structure=EXCLUDED.structure', cid, version, JSON.stringify(structure));
    return getCourse(cid);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rm(filePath, { force: true }, () => {});
  }
}
function tmpFile(buf) { const f = path.join(TMP, crypto.randomUUID() + '.zip'); fs.writeFileSync(f, buf); return f; }

// ---------- xAPI: conversão SCORM → statements ----------
async function emitStatement(appId, actorLearner, verb, course, extra = {}) {
  const app = await one('SELECT * FROM scorm_apps WHERE id=?', appId);
  if (app && !app.xapi_conversion) return;
  await storeStatement(appId, {
    id: crypto.randomUUID(), timestamp: nowIso(),
    actor: { objectType: 'Agent', name: learnerName(actorLearner), mbox: 'mailto:' + actorLearner.email },
    verb: { id: 'http://adlnet.gov/expapi/verbs/' + verb, display: { 'en-US': verb } },
    object: { objectType: 'Activity', id: `${BASE_URL}/courses/${course.id}`, definition: { name: { 'pt-BR': course.title }, type: 'http://adlnet.gov/expapi/activities/course' } },
    ...extra,
  });
}
async function storeStatement(appId, s) {
  s.id = s.id || crypto.randomUUID(); s.stored = nowIso(); s.timestamp = s.timestamp || s.stored;
  await exec('INSERT INTO scorm_statements (id,app_id,actor,verb,object,body) VALUES (?,?,?,?,?,?) ON CONFLICT (id) DO NOTHING', s.id, appId, JSON.stringify(s.actor || {}), s.verb?.id || '', s.object?.id || '', JSON.stringify(s));
  return s.id;
}

// ---------- runtime: gravação de dados do SCO e rollup ----------
async function applyRuntime(reg, course, body) {
  const rt = json(reg.runtime, {});
  const globals = json(reg.globals, {});
  const scoId = String(body.scoId || '');
  if (!course.structure.scos.find((s) => s.id === scoId)) throw new Error('SCO desconhecido');
  const d = rt[scoId] || { cmi: {}, totalSeconds: 0, sessions: [] };
  const cmi = {};
  for (const [k, v] of Object.entries(body.cmi || {})) if (typeof k === 'string' && k.length < 255) cmi[k] = String(v ?? '').slice(0, 64000);
  d.cmi = cmi; d.attempted = true;
  d.sessions = d.sessions || [];
  if (body.terminated && body.sessionKey && !d.sessions.includes(body.sessionKey)) {
    const st = course.standard === 'scorm12' ? parse12Time(cmi['cmi.core.session_time']) : parseIsoDuration(cmi['cmi.session_time']);
    d.totalSeconds = (d.totalSeconds || 0) + (st || Math.min(Number(body.wallSeconds) || 0, 6 * 3600));
    d.sessions.push(body.sessionKey); d.sessions = d.sessions.slice(-30);
    d.terminated = true;
    const exit = cmi['cmi.core.exit'] ?? cmi['cmi.exit'] ?? '';
    d.suspended = exit === 'suspend';
    delete d.cmi['cmi.core.session_time']; delete d.cmi['cmi.session_time']; delete d.cmi['cmi.core.exit']; delete d.cmi['cmi.exit']; delete d.cmi['adl.nav.request'];
    d.sessionCount = (d.sessionCount || 0) + 1;
  }
  rt[scoId] = d;
  globals.lastScoId = scoId;
  const r = rollup(course, rt);
  const prev = { completion: reg.completion, success: reg.success };
  const completedAt = r.completion === 'completed' && !reg.completed_at ? nowIso() : reg.completed_at;
  await exec('UPDATE scorm_registrations SET runtime=?, globals=?, completion=?, success=?, score=?, total_seconds=?, last_access=?, first_access=COALESCE(first_access,?), completed_at=? WHERE id=?',
    JSON.stringify(rt), JSON.stringify(globals), r.completion, r.success, r.score, r.totalSeconds, nowIso(), nowIso(), completedAt, reg.id);
  if (body.launchId) {
    const l = await one('SELECT * FROM scorm_launches WHERE id=? AND registration_id=?', Number(body.launchId), reg.id);
    if (l) {
      const log = json(l.log, []).concat(Array.isArray(body.log) ? body.log.slice(0, 200) : []).slice(-1000);
      await exec('UPDATE scorm_launches SET seconds=?, exited_at=?, log=? WHERE id=?', Math.max(l.seconds, Number(body.wallSeconds) || 0), body.terminated ? nowIso() : l.exited_at, JSON.stringify(log), l.id);
    }
  }
  if (!reg.is_sandbox) {
    const learner = await one('SELECT * FROM scorm_learners WHERE id=?', reg.learner_id);
    if (prev.completion !== 'completed' && r.completion === 'completed') { await emitStatement(course.app_id, learner, 'completed', course); await logEvent('completion', `${learnerName(learner)} concluiu '${course.title}'`, { courseId: course.id, learnerId: learner.id }); }
    if (prev.success !== r.success && (r.success === 'passed' || r.success === 'failed')) await emitStatement(course.app_id, learner, r.success, course, r.score != null ? { result: { score: { scaled: r.score / 100 }, success: r.success === 'passed' } } : {});
  }
  return r;
}

// ---------- app ----------
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(async (req, res, next) => { try { await ensureSeed(); await loadSecret(); next(); } catch (e) { console.error('init', e); res.status(503).json({ error: 'Banco de dados indisponível: ' + e.message }); } });
app.use(cookieParser());
app.use((req, res, next) => (req.path.startsWith('/api/blob/') ? next() : express.json({ limit: '10mb', type: ['application/json', 'text/plain'] })(req, res, next)));
app.use(express.urlencoded({ extended: true }));

async function currentUser(req) {
  const t = req.cookies.sh_session;
  if (!t) return null;
  return (await one('SELECT u.id,u.name,u.email,u.role FROM scorm_sessions s JOIN scorm_users u ON u.id=s.user_id WHERE s.token=?', t)) || null;
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((e) => { console.error(e); if (!res.headersSent) res.status(e.status || 400).json({ error: e.message }); });
const auth = wrap(async (req, res, next) => { const u = await currentUser(req); if (!u) return res.status(401).json({ error: 'Não autenticado' }); req.user = u; next(); });
const myLearner = (u) => findOrCreateLearner({ email: u.email, firstName: u.name.split(' ')[0], lastName: u.name.split(' ').slice(1).join(' ') });

// ---- Autenticação
app.post('/api/auth/login', wrap(async (req, res) => {
  const u = await one('SELECT * FROM scorm_users WHERE email=?', String(req.body.email || '').toLowerCase().trim());
  if (!u || !verifyPassword(String(req.body.password || ''), u.password)) return res.status(401).json({ error: 'E-mail ou senha inválidos' });
  const token = crypto.randomBytes(32).toString('base64url');
  await exec('INSERT INTO scorm_sessions (token,user_id) VALUES (?,?)', token, u.id);
  res.cookie('sh_session', token, { httpOnly: true, sameSite: 'lax', secure: BASE_URL.startsWith('https'), maxAge: 30 * 864e5 });
  await logEvent('auth', 'Login', { user: u.name });
  res.json({ id: u.id, name: u.name, email: u.email, role: u.role });
}));
app.post('/api/auth/logout', wrap(async (req, res) => { await exec('DELETE FROM scorm_sessions WHERE token=?', req.cookies.sh_session || ''); res.clearCookie('sh_session'); res.json({ ok: true }); }));
app.get('/api/auth/me', auth, wrap(async (req, res) => res.json({ ...req.user, brand: await getBrand(), uploads: storage.isBlob ? 'blob' : 'multipart' })));
app.get('/api/brand', wrap(async (req, res) => res.json(await getBrand())));
app.get('/api/health', wrap(async (req, res) => res.json({ ok: true, db: (await one('SELECT 1 AS ok')).ok === 1, storage: storage.isBlob ? 'blob' : 'local', time: nowIso() })));

// ---- Dashboard
app.get('/api/dashboard', auth, wrap(async (req, res) => {
  const me = await one('SELECT id FROM scorm_learners WHERE email=?', req.user.email);
  res.json({
    myTraining: me ? await many('SELECT r.id,r.completion,r.success,r.score,r.total_seconds,c.title FROM scorm_registrations r JOIN scorm_courses c ON c.id=r.course_id WHERE r.learner_id=? ORDER BY r.last_access DESC NULLS LAST LIMIT 5', me.id) : [],
    recentCourses: await many('SELECT id,title,standard,created_at FROM scorm_courses ORDER BY updated_at DESC LIMIT 5'),
    recentLearners: await many('SELECT l.id,l.first_name,l.last_name,l.email,MAX(r.last_access) la FROM scorm_learners l LEFT JOIN scorm_registrations r ON r.learner_id=l.id GROUP BY l.id ORDER BY la DESC NULLS LAST LIMIT 5'),
    counts: { courses: (await one('SELECT COUNT(*) c FROM scorm_courses')).c, learners: (await one('SELECT COUNT(*) c FROM scorm_learners WHERE archived=0')).c, registrations: (await one('SELECT COUNT(*) c FROM scorm_registrations WHERE is_sandbox=0')).c },
    activity: await many('SELECT * FROM scorm_events ORDER BY id DESC LIMIT 8'),
  });
}));

// ---- Biblioteca de cursos
app.get('/api/courses', auth, wrap(async (req, res) => {
  const { q = '', by = 'title', sort = 'created_desc', tag = '' } = req.query;
  const order = { title: 'c.title ASC', title_desc: 'c.title DESC', created: 'c.created_at ASC', created_desc: 'c.created_at DESC' }[sort] || 'c.created_at DESC';
  let where = '1=1'; const args = [];
  if (q) { where += by === 'id' ? ' AND c.id ILIKE ?' : by === 'tag' ? ' AND c.tags ILIKE ?' : ' AND c.title ILIKE ?'; args.push(`%${q}%`); }
  if (tag) { where += ' AND c.tags LIKE ?'; args.push(`%"${tag}"%`); }
  const rows = await many(`SELECT c.*, (SELECT COUNT(*) FROM scorm_registrations r WHERE r.course_id=c.id AND r.is_sandbox=0) regs, (SELECT COUNT(*) FROM scorm_dispatches d WHERE d.course_id=c.id) dispatches FROM scorm_courses c WHERE ${where} ORDER BY ${order}`, ...args);
  res.json(rows.map((r) => { const c = courseRow(r); delete c.structure; return { ...c, scoCount: json(r.structure, {}).scos?.length || 0 }; }));
}));
// Upload pequeno (multipart, até ~4 MB na Vercel) ou ambiente local
app.post('/api/courses/import', auth, upload.single('file'), wrap(async (req, res) => {
  if (!req.file) throw new Error('Envie um arquivo .zip');
  res.json(await importZip(req.file.path, { courseId: req.body.courseId || undefined, title: req.body.title || undefined, appId: req.body.appId || undefined, user: req.user.name }));
}));
// Upload direto do navegador para o Blob (arquivos grandes): emite o token de upload
app.post('/api/blob/upload', express.json(), wrap(async (req, res) => {
  const { handleUpload } = require('@vercel/blob/client');
  const out = await handleUpload({
    body: req.body, request: req, token: storage.TOKEN,
    onBeforeGenerateToken: async () => {
      if (!(await currentUser(req))) throw new Error('Não autenticado');
      return { allowedContentTypes: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream', 'multipart/x-zip'], maximumSizeInBytes: 2 * 1024 * 1024 * 1024, addRandomSuffix: true };
    },
    onUploadCompleted: async () => {},
  });
  res.json(out);
}));
// Depois do upload direto: baixa o zip do Blob, importa e apaga o zip enviado
// Baixa um arquivo para /tmp em streaming, com novas tentativas (um blob recém-enviado pode levar
// alguns segundos para ficar disponível no CDN)
async function downloadToTmp(url, attempts = 6) {
  const { Readable } = require('stream'); const { pipeline } = require('stream/promises');
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await fetch(url + (url.includes('?') ? '&' : '?') + 'cb=' + Date.now(), { cache: 'no-store' });
      if (r.ok) { const f = path.join(TMP, crypto.randomUUID() + '.zip'); await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(f)); return f; }
      last = new Error(`HTTP ${r.status}`);
    } catch (e) { last = e; }
    await new Promise((ok) => setTimeout(ok, 1000 * (i + 1)));
  }
  throw new Error('Não foi possível ler o arquivo enviado (' + last.message + ')');
}
app.post('/api/courses/import-blob', auth, wrap(async (req, res) => {
  const url = String(req.body.url || '');
  const name = String(req.body.fileName || url.split('/').pop());
  if (!storage.baseUrl() || !url.startsWith(storage.baseUrl() + '/uploads/')) throw new Error('URL de upload inválida');
  let stage = 'download';
  try {
    const f = await downloadToTmp(url);
    stage = 'import';
    res.json(await importZip(f, { courseId: req.body.courseId || undefined, title: req.body.title || undefined, user: req.user.name }));
  } catch (e) {
    console.error(`[import-blob] ${name} falhou na etapa ${stage}:`, e);
    await logEvent('error', `Falha ao importar ${name} (${stage}): ${e.message}`, { user: req.user.name });
    throw e;
  } finally { try { const { del } = require('@vercel/blob'); await del(url, { token: storage.TOKEN }); } catch {} }
}));
app.post('/api/courses/import-url', auth, wrap(async (req, res) => {
  const r = await fetch(req.body.url); if (!r.ok) throw new Error('Não foi possível baixar o pacote: ' + r.status);
  res.json(await importZip(tmpFile(Buffer.from(await r.arrayBuffer())), { courseId: req.body.courseId, user: req.user.name }));
}));
app.get('/api/courses/:id', auth, wrap(async (req, res) => {
  const c = await getCourse(req.params.id); if (!c) return res.status(404).json({ error: 'Curso não encontrado' });
  c.versions = await many('SELECT version,created_at FROM scorm_course_versions WHERE course_id=? ORDER BY version', c.id);
  c.registrations = await many('SELECT r.id,r.completion,r.success,r.score,r.total_seconds,r.last_access,r.source,l.email,l.first_name,l.last_name FROM scorm_registrations r JOIN scorm_learners l ON l.id=r.learner_id WHERE r.course_id=? AND r.is_sandbox=0 ORDER BY r.created_at DESC', c.id);
  c.dispatches = await many('SELECT * FROM scorm_dispatches WHERE course_id=?', c.id);
  c.invitations = await many('SELECT * FROM scorm_invitations WHERE course_id=?', c.id);
  const me = await myLearner(req.user);
  const sb = await one('SELECT * FROM scorm_registrations WHERE course_id=? AND learner_id=? AND is_sandbox=1', c.id, me.id);
  c.sandbox = sb ? { id: sb.id, completion: sb.completion, success: sb.success, score: sb.score, total_seconds: sb.total_seconds, version: sb.version, launches: await many('SELECT id,launched_at,exited_at,seconds FROM scorm_launches WHERE registration_id=? ORDER BY id DESC LIMIT 10', sb.id) } : null;
  res.json(c);
}));
app.put('/api/courses/:id', auth, wrap(async (req, res) => {
  const c = await getCourse(req.params.id); if (!c) throw new Error('Curso não encontrado');
  const b = req.body;
  await exec('UPDATE scorm_courses SET title=?, description=?, tags=?, properties=?, move_regs=?, updated_at=? WHERE id=?',
    b.title ?? c.title, b.description ?? c.description, JSON.stringify(b.tags ?? c.tags), JSON.stringify({ ...c.properties, ...(b.properties || {}) }), b.move_regs ?? c.move_regs, nowIso(), c.id);
  res.json(await getCourse(c.id));
}));
app.delete('/api/courses/:id', auth, wrap(async (req, res) => {
  const c = await getCourse(req.params.id); if (!c) throw new Error('Curso não encontrado');
  await exec('DELETE FROM scorm_courses WHERE id=?', c.id);
  await storage.deletePrefix(`courses/${c.id}/`);
  await logEvent('course', `Curso excluído: '${c.title}'`, { user: req.user.name });
  res.json({ ok: true });
}));
app.get('/api/courses/:id/export', auth, wrap(async (req, res) => {
  const c = await getCourse(req.params.id); if (!c) return res.status(404).end();
  const prefix = coursePrefix(c.id, req.query.version ?? c.version) + '/';
  const zip = new AdmZip();
  for (const b of await storage.listPrefix(prefix)) zip.addFile(b.pathname.slice(prefix.length), await storage.readFile(b.pathname));
  const buf = zip.toBuffer(); const fname = `${c.title.replace(/[^\w\-]+/g, '_')}.zip`;
  // Respostas de função na Vercel são limitadas (~4,5 MB): pacotes grandes saem pelo CDN do Blob
  if (storage.isBlob && buf.length > 4 * 1024 * 1024) {
    const pathname = `exports/${c.id}/${Date.now()}/${fname}`;
    await storage.putFile(pathname, buf);
    return res.redirect(302, storage.publicUrl(pathname) + '?download=1');
  }
  res.set('Content-Disposition', `attachment; filename="${fname}"`).type('application/zip').send(buf);
}));
app.get('/api/courses/:id/manifest', auth, wrap(async (req, res) => {
  const c = await getCourse(req.params.id); if (!c) return res.status(404).end();
  res.type('text/xml').send(await storage.readFile(`${coursePrefix(c.id, c.version)}/${c.structure.manifestFile}`));
}));
app.post('/api/courses/:id/sandbox', auth, wrap(async (req, res) => {
  const c = await getCourse(req.params.id); if (!c) throw new Error('Curso não encontrado');
  const r = await findOrCreateRegistration(c, await myLearner(req.user), { source: 'sandbox', sandbox: 1 });
  if (req.body.reset) await exec("UPDATE scorm_registrations SET runtime='{}',globals='{}',completion='unknown',success='unknown',score=NULL,total_seconds=0,completed_at=NULL,version=? WHERE id=?", c.version, r.id);
  if (req.body.resetGlobals) await exec("UPDATE scorm_registrations SET globals='{}' WHERE id=?", r.id);
  res.json({ registrationId: r.id, launchUrl: launchUrl(r.id) });
}));
app.get('/api/courses/:id/registrations.csv', auth, wrap(async (req, res) => {
  sendCsv(res, 'matriculas.csv', await many('SELECT l.email,l.first_name,l.last_name,r.completion,r.success,r.score,r.total_seconds,r.first_access,r.last_access,r.completed_at,r.source FROM scorm_registrations r JOIN scorm_learners l ON l.id=r.learner_id WHERE r.course_id=? AND r.is_sandbox=0', req.params.id));
}));
function sendCsv(res, name, rows) {
  const cols = rows.length ? Object.keys(rows[0]) : ['vazio'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  res.set('Content-Disposition', `attachment; filename="${name}"`).type('text/csv').send('\ufeff' + [cols.join(';'), ...rows.map((r) => cols.map((c) => q(r[c])).join(';'))].join('\n'));
}

// ---- Conteúdo dos pacotes (HTML na mesma origem do player para a API SCORM ser encontrada)
app.get('/content/:cid/:ver/*file', wrap(async (req, res) => {
  const ver = Number(String(req.params.ver).replace(/^v/, '')) || 0;
  const rel = [].concat(req.params.file).join('/');
  if (rel.split('/').includes('..') || !/^[\w-]+$/.test(req.params.cid)) return res.status(400).send('Caminho inválido');
  try { await storage.serve(res, `${coursePrefix(req.params.cid, ver)}/${rel}`); }
  catch (e) { res.status(e.status || 500).send(e.status === 404 ? 'Arquivo não encontrado' : 'Erro ao carregar conteúdo'); }
}));

// ---- Alunos (People)
app.get('/api/learners', auth, wrap(async (req, res) => {
  const { q = '', archived = '0' } = req.query;
  const rows = await many(`SELECT l.*, (SELECT COUNT(*) FROM scorm_registrations r WHERE r.learner_id=l.id AND r.is_sandbox=0) regs, (SELECT MAX(last_access) FROM scorm_registrations r WHERE r.learner_id=l.id) last_access FROM scorm_learners l WHERE archived=? AND (email ILIKE ? OR first_name ILIKE ? OR last_name ILIKE ?) ORDER BY first_name,last_name`,
    Number(archived), `%${q}%`, `%${q}%`, `%${q}%`);
  res.json(rows.map((l) => ({ ...l, tags: json(l.tags, []) })));
}));
app.post('/api/learners', auth, wrap(async (req, res) => {
  if (req.body.bulk) {
    const out = [];
    for (const ln of String(req.body.bulk).split(/\r?\n/).filter((x) => x.trim())) { const [email, first = '', last = ''] = ln.split(/[;,\t]/).map((x) => x.trim()); out.push(await findOrCreateLearner({ email, firstName: first, lastName: last })); }
    return res.json(out);
  }
  if (await one('SELECT 1 FROM scorm_learners WHERE email=?', String(req.body.email || '').toLowerCase().trim())) throw new Error('Já existe um aluno com este e-mail');
  res.json(await findOrCreateLearner({ email: req.body.email, firstName: req.body.firstName, lastName: req.body.lastName }));
}));
app.get('/api/learners/:id', auth, wrap(async (req, res) => {
  const l = await one('SELECT * FROM scorm_learners WHERE id=?', req.params.id); if (!l) return res.status(404).json({ error: 'Não encontrado' });
  l.tags = json(l.tags, []);
  l.registrations = await many('SELECT r.id,r.completion,r.success,r.score,r.total_seconds,r.last_access,r.source,c.title,c.id course_id FROM scorm_registrations r JOIN scorm_courses c ON c.id=r.course_id WHERE r.learner_id=? AND r.is_sandbox=0', l.id);
  l.portalUrl = `${BASE_URL}/my/${l.portal_token}`;
  res.json(l);
}));
app.put('/api/learners/:id', auth, wrap(async (req, res) => {
  const b = req.body;
  await exec('UPDATE scorm_learners SET first_name=COALESCE(?,first_name), last_name=COALESCE(?,last_name), tags=COALESCE(?,tags), archived=COALESCE(?::int,archived) WHERE id=?',
    b.firstName ?? null, b.lastName ?? null, b.tags ? JSON.stringify(b.tags) : null, b.archived ?? null, req.params.id);
  res.json({ ok: true });
}));
app.delete('/api/learners/:id', auth, wrap(async (req, res) => { await exec('DELETE FROM scorm_learners WHERE id=?', req.params.id); res.json({ ok: true }); }));

// ---- Matrículas
app.post('/api/registrations', auth, wrap(async (req, res) => {
  const c = await getCourse(req.body.courseId); if (!c) throw new Error('Curso não encontrado');
  const ids = req.body.learnerIds || (req.body.learnerId ? [req.body.learnerId] : []);
  const learners = ids.length ? (await Promise.all(ids.map((x) => one('SELECT * FROM scorm_learners WHERE id=?', x)))).filter(Boolean) : [await findOrCreateLearner(req.body.learner || {})];
  const out = [];
  for (const l of learners) { const r = await findOrCreateRegistration(c, l); out.push({ id: r.id, learner: l.email, launchUrl: launchUrl(r.id) }); }
  res.json(out);
}));
app.get('/api/registrations/:id', auth, wrap(async (req, res) => {
  const r = await one('SELECT * FROM scorm_registrations WHERE id=?', req.params.id); if (!r) return res.status(404).json({ error: 'Não encontrada' });
  const c = await getCourse(r.course_id);
  r.runtime = json(r.runtime, {}); r.globals = json(r.globals, {});
  r.learner = await one('SELECT * FROM scorm_learners WHERE id=?', r.learner_id);
  r.course = { id: c.id, title: c.title, standard: c.standard, scos: c.structure.scos };
  r.rollup = rollup(c, r.runtime);
  r.launches = (await many('SELECT * FROM scorm_launches WHERE registration_id=? ORDER BY id DESC', r.id)).map((l) => ({ ...l, log: json(l.log, []) }));
  r.launchUrl = launchUrl(r.id);
  res.json(r);
}));
app.post('/api/registrations/:id/reset', auth, wrap(async (req, res) => {
  await exec("UPDATE scorm_registrations SET runtime='{}',globals='{}',completion='unknown',success='unknown',score=NULL,total_seconds=0,completed_at=NULL WHERE id=?", req.params.id);
  res.json({ ok: true });
}));
app.delete('/api/registrations/:id', auth, wrap(async (req, res) => { await exec('DELETE FROM scorm_registrations WHERE id=?', req.params.id); res.json({ ok: true }); }));

// ---- Player / lançamento
async function renderPlayer(res, req, reg, { mode = 'normal', exitUrl = null } = {}) {
  const course = await getCourse(reg.course_id);
  if (!course) return res.status(404).send('Curso não encontrado');
  const version = Math.min(reg.version, course.version);
  const vStruct = json((await one('SELECT structure FROM scorm_course_versions WHERE course_id=? AND version=?', course.id, version))?.structure, course.structure);
  const learner = await one('SELECT * FROM scorm_learners WHERE id=?', reg.learner_id);
  let launchId = 0;
  if (mode !== 'preview') {
    launchId = (await one('INSERT INTO scorm_launches (registration_id,user_agent) VALUES (?,?) RETURNING id', reg.id, String(req.headers['user-agent'] || '').slice(0, 250))).id;
    await exec('UPDATE scorm_registrations SET attempts=attempts+1, last_access=?, first_access=COALESCE(first_access,?) WHERE id=?', nowIso(), nowIso(), reg.id);
  }
  const rt = json(reg.runtime, {});
  if (!reg.is_sandbox && mode !== 'preview') await logEvent('launch', `${learnerName(learner)} iniciou '${course.title}'`, { courseId: course.id, learnerId: learner.id });
  const xapiAuth = 'Basic ' + Buffer.from(`reg:${reg.id}:${sign('x' + reg.id)}`).toString('base64');
  const actor = JSON.stringify({ objectType: 'Agent', name: learnerName(learner), mbox: 'mailto:' + learner.email });
  const cfg = {
    regId: reg.id, standard: course.standard, mode, exitUrl, launchId,
    course: { id: course.id, title: course.title, tree: vStruct.tree, scos: vStruct.scos },
    runtime: rt, rollup: rollup({ ...course, structure: vStruct }, rt), lastScoId: json(reg.globals, {}).lastScoId,
    learner: { id: learner.email, firstName: learner.first_name, lastName: learner.last_name },
    properties: course.properties, contentBase: `/content/${course.id}/v${version}/`,
    runtimeUrl: `/rt/${reg.id}?t=${sign(reg.id)}`,
    xapi: { params: course.standard === 'cmi5'
      ? { endpoint: `${BASE_URL}/xapi/`, fetch: `${BASE_URL}/xapi/cmi5/fetch/${reg.id}?t=${sign(reg.id)}`, registration: reg.id, actor }
      : { endpoint: `${BASE_URL}/xapi/`, auth: xapiAuth, actor, registration: reg.id } },
  };
  res.set('Cache-Control', 'no-store').type('html').send(playerHtml(cfg, await getBrand()));
}
app.get('/launch/:rid', wrap(async (req, res) => {
  if (req.query.t !== sign(req.params.rid)) return res.status(403).send('Link de acesso inválido');
  const reg = await one('SELECT * FROM scorm_registrations WHERE id=?', req.params.rid); if (!reg) return res.status(404).send('Matrícula não encontrada');
  const learner = await one('SELECT portal_token FROM scorm_learners WHERE id=?', reg.learner_id);
  await renderPlayer(res, req, reg, { mode: reg.is_sandbox ? 'sandbox' : 'normal', exitUrl: req.query.return || (reg.is_sandbox ? `/app/library/${reg.course_id}` : `/my/${learner.portal_token}`) });
}));
app.get('/preview/:cid', auth, wrap(async (req, res) => {
  const course = await getCourse(req.params.cid); if (!course) return res.status(404).send('Curso não encontrado');
  const me = await myLearner(req.user);
  await renderPlayer(res, req, { id: 'preview', course_id: course.id, learner_id: me.id, version: Number(req.query.version ?? course.version), runtime: '{}', globals: '{}', is_sandbox: 1 }, { mode: 'preview', exitUrl: `/app/library/${course.id}` });
}));
app.post('/rt/:rid', wrap(async (req, res) => {
  if (req.query.t !== sign(req.params.rid)) return res.status(403).json({ error: 'Token inválido' });
  const reg = await one('SELECT * FROM scorm_registrations WHERE id=?', req.params.rid); if (!reg) return res.status(404).json({ error: 'Matrícula não encontrada' });
  const course = await getCourse(reg.course_id);
  const vStruct = json((await one('SELECT structure FROM scorm_course_versions WHERE course_id=? AND version=?', course.id, reg.version))?.structure, course.structure);
  const r = await applyRuntime(reg, { ...course, structure: vStruct }, typeof req.body === 'string' ? JSON.parse(req.body) : req.body);
  res.json({ ok: true, rollup: r });
}));

// ---- Portal do aluno
app.get('/my/:token', wrap(async (req, res) => {
  const l = await one('SELECT * FROM scorm_learners WHERE portal_token=?', req.params.token); if (!l) return res.status(404).send('Portal não encontrado');
  const regs = await many('SELECT r.*, c.title, c.description FROM scorm_registrations r JOIN scorm_courses c ON c.id=r.course_id WHERE r.learner_id=? AND r.is_sandbox=0 ORDER BY r.last_access DESC NULLS LAST', l.id);
  const b = await getBrand();
  const label = { completed: 'Concluído', incomplete: 'Em andamento', unknown: 'Não iniciado' };
  res.type('html').send(simplePage(b, 'Meus treinamentos', `<p class="muted">Olá, ${esc(learnerName(l))}.</p>
  ${regs.length ? regs.map((r) => { const pct = r.completion === 'completed' ? 100 : r.completion === 'incomplete' ? 50 : 0; return `<div class="item"><div style="flex:1"><b>${esc(r.title)}</b><div class="muted">${label[r.completion] || r.completion}${r.success !== 'unknown' ? ' · ' + (r.success === 'passed' ? 'Aprovado' : 'Reprovado') : ''}${r.score != null ? ' · Nota ' + Math.round(r.score) + '%' : ''}</div><div class="bar"><i style="width:${pct}%"></i></div></div><a class="btn" href="${launchUrl(r.id)}">${r.completion === 'unknown' ? 'Iniciar' : r.completion === 'completed' ? 'Revisar' : 'Continuar'}</a></div>`; }).join('') : '<p>Você ainda não tem treinamentos.</p>'}`));
}));
function simplePage(b, title, body) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} — ${esc(b.name)}</title>
<style>body{margin:0;font-family:Inter,system-ui,Segoe UI,Roboto,sans-serif;background:#f4f6f8;color:#1d2733}header{background:${b.color};color:#fff;padding:16px 22px;font-weight:700;font-size:18px}
.w{max-width:720px;margin:28px auto;padding:0 18px}.card{background:#fff;border-radius:12px;padding:24px;box-shadow:0 1px 3px rgba(0,0,0,.06)}h1{font-size:22px;margin:0 0 14px}
.muted{color:#6b7785;font-size:14px}.item{display:flex;gap:14px;align-items:center;padding:14px 0;border-top:1px solid #eef1f4}.bar{height:6px;background:#e9eef3;border-radius:3px;margin-top:8px;overflow:hidden}.bar i{display:block;height:100%;background:${b.accent}}
.btn{background:${b.accent};color:#fff;text-decoration:none;padding:9px 16px;border-radius:8px;border:0;font:inherit;cursor:pointer;white-space:nowrap}
input{width:100%;padding:11px 12px;border:1px solid #d6dde4;border-radius:8px;font:inherit;margin:6px 0 14px;box-sizing:border-box}label{font-size:14px;font-weight:600}.err{color:#c0392b}</style></head>
<body><header>${esc(b.logoText || b.name)}</header><div class="w"><div class="card"><h1>${esc(title)}</h1>${body}</div></div></body></html>`;
}

// ---- Convites
app.get('/api/invitations', auth, wrap(async (req, res) => {
  const rows = await many("SELECT i.*, c.title course_title, (SELECT COUNT(*) FROM scorm_registrations r WHERE r.source='invitation' AND r.source_id=i.id) reg_count FROM scorm_invitations i JOIN scorm_courses c ON c.id=i.course_id ORDER BY i.created_at DESC");
  res.json(rows.map((i) => ({ ...i, tags: json(i.tags, []), url: `${BASE_URL}/i/${i.id}` })));
}));
app.post('/api/invitations', auth, wrap(async (req, res) => {
  const c = await getCourse(req.body.courseId); if (!c) throw new Error('Curso não encontrado');
  const iid = id('I');
  await exec('INSERT INTO scorm_invitations (id,course_id,subject,message,is_public,is_open,reg_cap,expires_at) VALUES (?,?,?,?,?,?,?,?)',
    iid, c.id, req.body.subject || c.title, req.body.message || '', req.body.isPublic === false ? 0 : 1, 1, Number(req.body.regCap || 0), req.body.expiresAt || null);
  const links = [];
  for (const lid of req.body.learnerIds || []) { const l = await one('SELECT * FROM scorm_learners WHERE id=?', lid); if (!l) continue; const r = await findOrCreateRegistration(c, l, { source: 'invitation', sourceId: iid }); links.push({ email: l.email, name: learnerName(l), launchUrl: launchUrl(r.id) }); }
  await logEvent('invitation', `Convite criado para '${c.title}'`, { courseId: c.id, user: req.user.name });
  res.json({ id: iid, url: `${BASE_URL}/i/${iid}`, links });
}));
app.put('/api/invitations/:id', auth, wrap(async (req, res) => {
  const b = req.body;
  await exec('UPDATE scorm_invitations SET is_open=COALESCE(?::int,is_open), reg_cap=COALESCE(?::int,reg_cap), subject=COALESCE(?,subject), message=COALESCE(?,message), expires_at=COALESCE(?,expires_at) WHERE id=?',
    b.isOpen == null ? null : Number(b.isOpen), b.regCap ?? null, b.subject ?? null, b.message ?? null, b.expiresAt ?? null, req.params.id);
  res.json({ ok: true });
}));
app.delete('/api/invitations/:id', auth, wrap(async (req, res) => { await exec('DELETE FROM scorm_invitations WHERE id=?', req.params.id); res.json({ ok: true }); }));
async function invitationGuard(inv) {
  if (!inv) return 'Convite não encontrado';
  if (!inv.is_open) return 'Este convite está fechado';
  if (inv.expires_at && new Date(inv.expires_at) < new Date()) return 'Este convite expirou';
  const n = (await one("SELECT COUNT(*) c FROM scorm_registrations WHERE source='invitation' AND source_id=?", inv.id)).c;
  if (inv.reg_cap && n >= inv.reg_cap) return 'O limite de inscrições deste convite foi atingido';
  return null;
}
app.get('/i/:id', wrap(async (req, res) => {
  const inv = await one('SELECT i.*, c.title, c.description FROM scorm_invitations i JOIN scorm_courses c ON c.id=i.course_id WHERE i.id=?', req.params.id);
  const b = await getBrand(); const err = await invitationGuard(inv);
  if (err || !inv.is_public) return res.status(err ? 410 : 403).type('html').send(simplePage(b, 'Convite', `<p class="err">${esc(err || 'Convite privado')}</p>`));
  res.type('html').send(simplePage(b, inv.subject, `${inv.message ? `<p>${esc(inv.message)}</p>` : ''}<p class="muted">Curso: <b>${esc(inv.title)}</b></p>
  <form method="post"><label>Nome</label><input name="firstName" required><label>Sobrenome</label><input name="lastName"><label>E-mail</label><input name="email" type="email" required><button class="btn">Acessar treinamento</button></form>`));
}));
app.post('/i/:id', wrap(async (req, res) => {
  const inv = await one('SELECT * FROM scorm_invitations WHERE id=?', req.params.id);
  const err = await invitationGuard(inv);
  if (err || !inv.is_public) return res.status(410).type('html').send(simplePage(await getBrand(), 'Convite', `<p class="err">${esc(err || 'Convite privado')}</p>`));
  try {
    const l = await findOrCreateLearner(req.body);
    const r = await findOrCreateRegistration(await getCourse(inv.course_id), l, { source: 'invitation', sourceId: inv.id });
    res.redirect(launchUrl(r.id).replace(BASE_URL, ''));
  } catch (e) { res.status(400).type('html').send(simplePage(await getBrand(), 'Convite', `<p class="err">${esc(e.message)}</p>`)); }
}));

// ---- Dispatch
app.get('/api/dispatches', auth, wrap(async (req, res) => {
  res.json(await many("SELECT d.*, c.title course_title, (SELECT COUNT(*) FROM scorm_registrations r WHERE r.source='dispatch' AND r.source_id=d.id) regs FROM scorm_dispatches d JOIN scorm_courses c ON c.id=d.course_id ORDER BY d.created_at DESC"));
}));
app.post('/api/dispatches', auth, wrap(async (req, res) => {
  const c = await getCourse(req.body.courseId); if (!c) throw new Error('Curso não encontrado');
  const did = id('D');
  await exec('INSERT INTO scorm_dispatches (id,course_id,name,destination,reg_cap,expires_at) VALUES (?,?,?,?,?,?)', did, c.id, req.body.name || c.title, req.body.destination || '', Number(req.body.regCap || 0), req.body.expiresAt || null);
  await logEvent('dispatch', `Dispatch criado para '${c.title}' → ${req.body.destination || 'destino'}`, { courseId: c.id, user: req.user.name });
  res.json(await one('SELECT * FROM scorm_dispatches WHERE id=?', did));
}));
app.put('/api/dispatches/:id', auth, wrap(async (req, res) => {
  const b = req.body;
  await exec('UPDATE scorm_dispatches SET enabled=COALESCE(?::int,enabled), reg_cap=COALESCE(?::int,reg_cap), expires_at=COALESCE(?,expires_at), name=COALESCE(?,name), destination=COALESCE(?,destination) WHERE id=?',
    b.enabled == null ? null : Number(b.enabled), b.regCap ?? null, b.expiresAt ?? null, b.name ?? null, b.destination ?? null, req.params.id);
  res.json({ ok: true });
}));
app.delete('/api/dispatches/:id', auth, wrap(async (req, res) => { await exec('DELETE FROM scorm_dispatches WHERE id=?', req.params.id); res.json({ ok: true }); }));
app.get('/api/dispatches/:id/package', auth, wrap(async (req, res) => {
  const d = await one('SELECT d.*, c.title FROM scorm_dispatches d JOIN scorm_courses c ON c.id=d.course_id WHERE d.id=?', req.params.id); if (!d) return res.status(404).end();
  const zip = new AdmZip();
  const target = `${BASE_URL}/d/${d.id}/launch?sig=${sign('d' + d.id)}`;
  zip.addFile('imsmanifest.xml', Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="DISPATCH_${d.id}" version="1.0" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
<metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
<organizations default="O1"><organization identifier="O1"><title>${esc(d.title)}</title><item identifier="I1" identifierref="R1"><title>${esc(d.title)}</title></item></organization></organizations>
<resources><resource identifier="R1" type="webcontent" adlcp:scormtype="sco" href="launch.html"><file href="launch.html"/></resource></resources></manifest>`));
  zip.addFile('launch.html', Buffer.from(dispatchLaunchHtml(target, d.title)));
  res.set('Content-Disposition', `attachment; filename="dispatch_${d.title.replace(/[^\w\-]+/g, '_')}.zip"`).type('application/zip').send(zip.toBuffer());
}));
function dispatchLaunchHtml(target, title) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>html,body,iframe{margin:0;width:100%;height:100%;border:0}</style></head><body>
<iframe id="f" allow="autoplay; fullscreen" allowfullscreen></iframe>
<script>
(function(){var api=null,v=null,origin=new URL(${JSON.stringify(target)}).origin,fin=false;
function find(w){for(var i=0;w&&i<12;i++){if(w.API_1484_11){v='2004';return w.API_1484_11}if(w.API){v='12';return w.API}if(w.parent===w)break;w=w.parent}return null}
api=find(window.parent)||(window.opener&&find(window.opener));
function g(k){return api?(v==='12'?api.LMSGetValue(k):api.GetValue(k)):''}function s(k,x){if(api)v==='12'?api.LMSSetValue(k,String(x)):api.SetValue(k,String(x))}
function c(){if(api)v==='12'?api.LMSCommit(''):api.Commit('')}
if(api){v==='12'?api.LMSInitialize(''):api.Initialize('')}
var lid=g(v==='12'?'cmi.core.student_id':'cmi.learner_id')||'anonimo',ln=g(v==='12'?'cmi.core.student_name':'cmi.learner_name')||'';
document.getElementById('f').src=${JSON.stringify(target)}+'&learner_id='+encodeURIComponent(lid)+'&learner_name='+encodeURIComponent(ln);
var start=Date.now();
window.addEventListener('message',function(e){if(e.origin!==origin||!e.data||e.data.type!=='scormhub:rollup')return;var r=e.data.rollup;
 if(v==='12'){if(r.score!=null){s('cmi.core.score.raw',Math.round(r.score));s('cmi.core.score.min',0);s('cmi.core.score.max',100)}
  s('cmi.core.lesson_status',r.success==='passed'?'passed':r.success==='failed'?'failed':r.completion==='completed'?'completed':'incomplete')}
 else{if(r.score!=null){s('cmi.score.scaled',(r.score/100).toFixed(2));s('cmi.score.raw',Math.round(r.score))}
  s('cmi.completion_status',r.completion==='completed'?'completed':'incomplete');if(r.success!=='unknown')s('cmi.success_status',r.success)}c()});
function finish(){if(fin||!api)return;fin=true;var sec=(Date.now()-start)/1000;
 if(v==='12'){var h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),x=(sec%60).toFixed(2);s('cmi.core.session_time',('000'+h).slice(-4)+':'+('0'+m).slice(-2)+':'+(x<10?'0':'')+x);s('cmi.core.exit','suspend');c();api.LMSFinish('')}
 else{s('cmi.session_time','PT'+sec.toFixed(2)+'S');s('cmi.exit','suspend');c();api.Terminate('')}}
window.addEventListener('pagehide',finish);window.addEventListener('beforeunload',finish);})();
</script></body></html>`;
}
app.get('/d/:id/launch', wrap(async (req, res) => {
  const b = await getBrand();
  const d = await one('SELECT * FROM scorm_dispatches WHERE id=?', req.params.id);
  if (!d || req.query.sig !== sign('d' + d.id)) return res.status(403).type('html').send(simplePage(b, 'Acesso negado', '<p class="err">Dispatch inválido.</p>'));
  if (!d.enabled) return res.status(403).type('html').send(simplePage(b, 'Indisponível', '<p class="err">Este conteúdo foi desativado pelo fornecedor.</p>'));
  if (d.expires_at && new Date(d.expires_at) < new Date()) return res.status(403).type('html').send(simplePage(b, 'Expirado', '<p class="err">O acesso a este conteúdo expirou.</p>'));
  const hostId = String(req.query.learner_id || 'anonimo').slice(0, 200);
  const [last = '', first = ''] = String(req.query.learner_name || '').split(',').map((x) => x.trim());
  const email = /@/.test(hostId) ? hostId : `${hostId.replace(/[^\w.\-]+/g, '_')}@${d.id.toLowerCase()}.dispatch`;
  const learner = await findOrCreateLearner({ email, firstName: first || last, lastName: first ? last : '' });
  const existing = await one("SELECT * FROM scorm_registrations WHERE course_id=? AND learner_id=? AND source='dispatch' AND source_id=?", d.course_id, learner.id, d.id);
  if (!existing) {
    const n = (await one("SELECT COUNT(*) c FROM scorm_registrations WHERE source='dispatch' AND source_id=?", d.id)).c;
    if (d.reg_cap && n >= d.reg_cap) return res.status(403).type('html').send(simplePage(b, 'Limite atingido', '<p class="err">O limite de matrículas deste conteúdo foi atingido.</p>'));
  }
  const reg = existing || await findOrCreateRegistration(await getCourse(d.course_id), learner, { source: 'dispatch', sourceId: d.id });
  await renderPlayer(res, req, reg, { mode: 'dispatch' });
}));

// ---- Relatórios
const B = (cond) => `SUM(CASE WHEN ${cond} THEN 1 ELSE 0 END)`;
app.get('/api/reports', auth, wrap(async (req, res) => {
  const { courseId = '', from = '1970-01-01', to = '2999-12-31' } = req.query;
  const f = 'r.is_sandbox=0 AND r.created_at BETWEEN ? AND ?' + (courseId ? ' AND r.course_id=?' : '');
  const args = [from, to + 'T23:59:59.999Z', ...(courseId ? [courseId] : [])];
  const since = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  const s = await one(`SELECT COUNT(*) regs, COUNT(DISTINCT learner_id) learners, COUNT(DISTINCT course_id) courses,
    ${B("completion='completed'")} completed, ${B("success='passed'")} passed, ${B("success='failed'")} failed, ${B('first_access IS NOT NULL')} started,
    AVG(score) avg_score, SUM(total_seconds) seconds FROM scorm_registrations r WHERE ${f}`, ...args);
  const byCourse = await many(`SELECT c.id, c.title, COUNT(r.id) regs, ${B("r.completion='completed'")} completed, ${B("r.success='passed'")} passed, AVG(r.score) avg_score, SUM(r.total_seconds) seconds
    FROM scorm_courses c LEFT JOIN scorm_registrations r ON r.course_id=c.id AND ${f} GROUP BY c.id ORDER BY regs DESC`, ...args);
  const days = await many(`SELECT substr(l.launched_at,1,10) AS day, COUNT(*) launches FROM scorm_launches l JOIN scorm_registrations r ON r.id=l.registration_id WHERE ${f} AND l.launched_at >= ? GROUP BY 1 ORDER BY 1`, ...args, since);
  const completions = await many(`SELECT substr(completed_at,1,10) AS day, COUNT(*) n FROM scorm_registrations r WHERE ${f} AND completed_at IS NOT NULL AND completed_at >= ? GROUP BY 1`, ...args, since);
  const learners = await many(`SELECT l.id,l.email,l.first_name,l.last_name, COUNT(r.id) regs, ${B("r.completion='completed'")} completed, AVG(r.score) avg_score, SUM(r.total_seconds) seconds FROM scorm_learners l JOIN scorm_registrations r ON r.learner_id=l.id WHERE ${f} GROUP BY l.id ORDER BY seconds DESC NULLS LAST LIMIT 50`, ...args);
  const interactions = {};
  for (const r of await many(`SELECT runtime FROM scorm_registrations r WHERE ${f}`, ...args)) {
    for (const d of Object.values(json(r.runtime, {}))) {
      const cmi = d.cmi || {}; const ids = {};
      for (const k in cmi) { const m = /^cmi\.interactions\.(\d+)\.(id|result)$/.exec(k); if (m) (ids[m[1]] = ids[m[1]] || {})[m[2]] = cmi[k]; }
      for (const it of Object.values(ids)) { if (!it.id) continue; const x = (interactions[it.id] = interactions[it.id] || { id: it.id, total: 0, correct: 0 }); x.total++; if (it.result === 'correct') x.correct++; }
    }
  }
  res.json({ summary: s, byCourse, days, completions, learners, interactions: Object.values(interactions).sort((a, b) => a.correct / a.total - b.correct / b.total).slice(0, 30) });
}));
app.get('/api/reports/registrations.csv', auth, wrap(async (req, res) => {
  sendCsv(res, 'relatorio_matriculas.csv', await many('SELECT c.title curso, l.email, l.first_name nome, l.last_name sobrenome, r.completion conclusao, r.success aprovacao, r.score nota, ROUND((r.total_seconds/60.0)::numeric,1) minutos, r.attempts acessos, r.first_access primeiro_acesso, r.last_access ultimo_acesso, r.completed_at concluido_em, r.source origem FROM scorm_registrations r JOIN scorm_courses c ON c.id=r.course_id JOIN scorm_learners l ON l.id=r.learner_id WHERE r.is_sandbox=0 ORDER BY c.title'));
}));
app.get('/api/events', auth, wrap(async (req, res) => {
  const { type = '', limit = 100 } = req.query;
  res.json(type ? await many('SELECT * FROM scorm_events WHERE type=? ORDER BY id DESC LIMIT ?', type, Number(limit)) : await many('SELECT * FROM scorm_events ORDER BY id DESC LIMIT ?', Number(limit)));
}));

// ---- Aplicações / chaves de API
app.get('/api/apps', auth, wrap(async (req, res) => {
  const rows = await many('SELECT a.*, (SELECT COUNT(*) FROM scorm_courses c WHERE c.app_id=a.id) courses, (SELECT COUNT(*) FROM scorm_registrations r WHERE r.app_id=a.id) regs FROM scorm_apps a ORDER BY created_at');
  res.json(rows.map((a) => ({ ...a, endpoints: { rest: `${BASE_URL}/api/v2`, xapi: `${BASE_URL}/xapi/` } })));
}));
app.post('/api/apps', auth, wrap(async (req, res) => {
  const aid = appKey(); await exec('INSERT INTO scorm_apps (id,name,secret,is_management) VALUES (?,?,?,?)', aid, req.body.name || 'Nova aplicação', crypto.randomBytes(20).toString('hex'), req.body.management ? 1 : 0);
  res.json(await one('SELECT * FROM scorm_apps WHERE id=?', aid));
}));
app.put('/api/apps/:id', auth, wrap(async (req, res) => {
  if (req.body.rotate) await exec('UPDATE scorm_apps SET secret=? WHERE id=?', crypto.randomBytes(20).toString('hex'), req.params.id);
  if (req.body.name) await exec('UPDATE scorm_apps SET name=? WHERE id=?', req.body.name, req.params.id);
  if (req.body.xapi_conversion != null) await exec('UPDATE scorm_apps SET xapi_conversion=? WHERE id=?', Number(req.body.xapi_conversion), req.params.id);
  res.json(await one('SELECT * FROM scorm_apps WHERE id=?', req.params.id));
}));
app.delete('/api/apps/:id', auth, wrap(async (req, res) => {
  if ((await one('SELECT COUNT(*) c FROM scorm_courses WHERE app_id=?', req.params.id)).c) throw new Error('A aplicação possui cursos; mova ou exclua-os antes.');
  await exec('DELETE FROM scorm_apps WHERE id=?', req.params.id); res.json({ ok: true });
}));

// ---- Conta / configurações / usuários
app.get('/api/settings', auth, wrap(async (req, res) => res.json({ brand: await getBrand(), baseUrl: BASE_URL, storage: storage.isBlob ? 'Vercel Blob' : 'disco local', ai: await (async () => { const c = await resolveAI().catch(() => null); return c ? `${PROVIDERS[c.provider].label} · ${c.model}` : 'demo'; })(), users: await many('SELECT id,name,email,role,created_at FROM scorm_users ORDER BY id') })));
app.put('/api/settings', auth, wrap(async (req, res) => {
  if (req.body.brand) await exec("INSERT INTO scorm_settings (key,value) VALUES ('brand',?) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", JSON.stringify({ ...(await getBrand()), ...req.body.brand }));
  res.json({ brand: await getBrand() });
}));
app.post('/api/users', auth, wrap(async (req, res) => {
  const { name, email, password, role = 'admin' } = req.body;
  if (!email || !password || password.length < 6) throw new Error('Informe e-mail e senha (mín. 6 caracteres)');
  await exec('INSERT INTO scorm_users (name,email,password,role) VALUES (?,?,?,?)', name || email, email.toLowerCase().trim(), hashPassword(password), role);
  res.json({ ok: true });
}));
app.put('/api/users/me/password', auth, wrap(async (req, res) => {
  const u = await one('SELECT * FROM scorm_users WHERE id=?', req.user.id);
  if (!verifyPassword(req.body.current || '', u.password)) throw new Error('Senha atual incorreta');
  if (!req.body.password || req.body.password.length < 6) throw new Error('Nova senha muito curta');
  await exec('UPDATE scorm_users SET password=? WHERE id=?', hashPassword(req.body.password), u.id); res.json({ ok: true });
}));
app.delete('/api/users/:id', auth, wrap(async (req, res) => { if (Number(req.params.id) === req.user.id) throw new Error('Você não pode excluir seu próprio usuário'); await exec('DELETE FROM scorm_users WHERE id=?', Number(req.params.id)); res.json({ ok: true }); }));

// ---- Estúdio de IA
// Configuração dos provedores de IA (chaves nunca são devolvidas ao navegador)
app.get('/api/ai/providers', auth, wrap(async (req, res) => {
  const conf = await getAIConfig(); const active = await resolveAI().catch(() => null);
  res.json({ active: active?.provider || null, chosen: conf.active || null, providers: Object.entries(PROVIDERS).map(([id, p]) => {
    const c = providerCfg(conf, id); const saved = conf.providers?.[id] || {};
    return { id, label: p.label, keyUrl: p.keyUrl, defaultModel: p.model, defaultBaseUrl: p.baseUrl, editableBaseUrl: !!p.editableBaseUrl || id === 'openrouter',
      model: c.model, baseUrl: saved.baseUrl || '', configured: !!c.apiKey, keySource: c.keySource, keyHint: c.apiKey ? '••••' + c.apiKey.slice(-4) : '', lastTest: saved.lastTest || null };
  }) });
}));
app.put('/api/ai/providers/:id', auth, wrap(async (req, res) => {
  const id = req.params.id; if (!PROVIDERS[id]) throw new Error('Provedor desconhecido');
  const conf = await getAIConfig(); conf.providers = conf.providers || {}; const c = (conf.providers[id] = conf.providers[id] || {});
  if (req.body.apiKey) c.key = encrypt(String(req.body.apiKey).trim());
  if (req.body.clearKey) delete c.key;
  if (req.body.model !== undefined) c.model = String(req.body.model).trim() || undefined;
  if (req.body.baseUrl !== undefined) c.baseUrl = String(req.body.baseUrl).trim().replace(/\/$/, '') || undefined;
  if (req.body.makeActive) conf.active = id;
  await saveAIConfig(conf);
  await logEvent('ai', `Configuração de IA atualizada: ${PROVIDERS[id].label}`, { user: req.user.name });
  res.json({ ok: true });
}));
app.put('/api/ai/active', auth, wrap(async (req, res) => {
  const conf = await getAIConfig(); if (req.body.provider && !PROVIDERS[req.body.provider]) throw new Error('Provedor desconhecido');
  conf.active = req.body.provider || null; await saveAIConfig(conf); res.json({ ok: true });
}));
app.post('/api/ai/providers/:id/test', auth, wrap(async (req, res) => {
  const conf = await getAIConfig(); const cfg = providerCfg(conf, req.params.id); if (!cfg) throw new Error('Provedor desconhecido');
  if (req.body.model) cfg.model = req.body.model;
  let result;
  try { result = await testConnection(cfg); } catch (e) { result = { ok: false, error: e.message }; }
  conf.providers = conf.providers || {}; conf.providers[req.params.id] = { ...(conf.providers[req.params.id] || {}), lastTest: { ...result, at: nowIso() } };
  await saveAIConfig(conf); res.json(result);
}));
app.get('/api/ai/providers/:id/models', auth, wrap(async (req, res) => {
  const cfg = providerCfg(await getAIConfig(), req.params.id); if (!cfg) throw new Error('Provedor desconhecido');
  res.json(await listModels(cfg));
}));
app.get('/api/ai/jobs', auth, wrap(async (req, res) => res.json((await many('SELECT id,status,course_id,error,created_at,prompt FROM scorm_ai_jobs ORDER BY created_at DESC')).map((j) => ({ ...j, prompt: json(j.prompt, {}) })))));
app.get('/api/ai/jobs/:id', auth, wrap(async (req, res) => { const j = await one('SELECT * FROM scorm_ai_jobs WHERE id=?', req.params.id); if (!j) return res.status(404).end(); res.json({ ...j, prompt: json(j.prompt, {}), outline: json(j.outline, null) }); }));
app.post('/api/ai/generate', auth, wrap(async (req, res) => {
  if (!req.body.topic) throw new Error('Informe o tema do treinamento');
  const jid = id('J');
  await exec("INSERT INTO scorm_ai_jobs (id,prompt,status) VALUES (?,?,'generating')", jid, JSON.stringify(req.body));
  try {
    const cfg = await resolveAI({ provider: req.body.provider || undefined, model: req.body.model || undefined });
    const { outline, engine, model } = await generateOutline(req.body, cfg);
    await exec("UPDATE scorm_ai_jobs SET outline=?, status='draft' WHERE id=?", JSON.stringify(outline), jid);
    await logEvent('ai', `Roteiro gerado com IA (${engine}${model ? ' · ' + model : ''}): '${outline.title}'`, { user: req.user.name });
    res.json({ id: jid, outline, engine, model });
  } catch (e) { await exec("UPDATE scorm_ai_jobs SET status='error', error=? WHERE id=?", e.message, jid); throw e; }
}));
app.put('/api/ai/jobs/:id', auth, wrap(async (req, res) => { await exec('UPDATE scorm_ai_jobs SET outline=? WHERE id=?', JSON.stringify(req.body.outline), req.params.id); res.json({ ok: true }); }));
app.delete('/api/ai/jobs/:id', auth, wrap(async (req, res) => { await exec('DELETE FROM scorm_ai_jobs WHERE id=?', req.params.id); res.json({ ok: true }); }));
app.post('/api/ai/refine', auth, wrap(async (req, res) => res.json(await refineSection(req.body.section, req.body.instruction, req.body.context || '', await resolveAI({ provider: req.body.provider || undefined, model: req.body.model || undefined })))));
async function jobPackage(j, body) {
  const outline = json(j.outline, {}); const prompt = json(j.prompt, {});
  return { outline, buf: buildPackage(outline, { standard: body.standard || 'scorm12', mastery: body.mastery ?? 70, primary: body.primary, accent: body.accent, client: prompt.client }) };
}
app.post('/api/ai/jobs/:id/publish', auth, wrap(async (req, res) => {
  const j = await one('SELECT * FROM scorm_ai_jobs WHERE id=?', req.params.id); if (!j) throw new Error('Rascunho não encontrado');
  const { outline, buf } = await jobPackage(j, req.body);
  const c = await importZip(tmpFile(buf), { courseId: j.course_id || undefined, title: outline.title, source: 'ai', user: req.user.name });
  await exec('UPDATE scorm_courses SET description=? WHERE id=?', outline.description || '', c.id);
  await exec("UPDATE scorm_ai_jobs SET status='published', course_id=? WHERE id=?", c.id, j.id);
  res.json({ courseId: c.id, version: c.version });
}));
app.post('/api/ai/jobs/:id/download', auth, wrap(async (req, res) => {
  const j = await one('SELECT * FROM scorm_ai_jobs WHERE id=?', req.params.id); if (!j) throw new Error('Rascunho não encontrado');
  const { outline, buf } = await jobPackage(j, req.body);
  res.set('Content-Disposition', `attachment; filename="${String(outline.title || 'curso').replace(/[^\w\-]+/g, '_')}_${req.body.standard || 'scorm12'}.zip"`).type('application/zip').send(buf);
}));

// ---- LRS xAPI
async function xapiAuth(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Basic ')) return null;
  const [u, ...rest] = Buffer.from(h.slice(6), 'base64').toString().split(':');
  const p = rest.join(':');
  if (u === 'reg') { const [rid, tok] = p.split(':'); if (tok === sign('x' + rid)) { const r = await one('SELECT * FROM scorm_registrations WHERE id=?', rid); return r ? { appId: r.app_id, reg: r } : null; } return null; }
  const a = await one('SELECT * FROM scorm_apps WHERE id=? AND secret=?', u, p);
  return a ? { appId: a.id } : null;
}
const xapi = express.Router();
xapi.use(wrap(async (req, res, next) => {
  res.set({ 'X-Experience-API-Version': '1.0.3', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization,Content-Type,X-Experience-API-Version', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS' });
  if (req.method === 'OPTIONS') return res.end();
  if (req.path === '/about') return res.json({ version: ['1.0.3', '1.0.0'] });
  if (req.path.startsWith('/cmi5/fetch')) return next();
  req.xauth = await xapiAuth(req); if (!req.xauth) return res.status(401).json({ error: 'Credenciais xAPI inválidas' });
  next();
}));
xapi.post('/cmi5/fetch/:rid', (req, res) => {
  if (req.query.t !== sign(req.params.rid)) return res.status(401).json({ 'error-code': '3', 'error-text': 'Token inválido' });
  res.json({ 'auth-token': Buffer.from(`reg:${req.params.rid}:${sign('x' + req.params.rid)}`).toString('base64') });
});
async function trackFromStatement(xauth, s) {
  const reg = xauth.reg || (s.context?.registration && await one('SELECT * FROM scorm_registrations WHERE id=?', s.context.registration));
  if (!reg) return;
  const course = await getCourse(reg.course_id); if (!course || !['xapi', 'cmi5'].includes(course.standard)) return;
  const verb = (s.verb?.id || '').split('/').pop();
  const sco = course.structure.scos.find((x) => x.id === s.object?.id) || (course.structure.scos.length === 1 ? course.structure.scos[0] : null);
  if (!sco) return;
  const rt = json(reg.runtime, {}); const d = rt[sco.id] || { cmi: {}, totalSeconds: 0 };
  d.attempted = true;
  if (verb === 'completed') d.completion = 'completed';
  if (verb === 'passed' || verb === 'failed') { d.success = verb; if (course.standard === 'xapi') d.completion = 'completed'; }
  if (s.result?.score?.scaled != null) d.score = s.result.score.scaled * 100;
  if (s.result?.duration && ['terminated', 'exited', 'suspended'].includes(verb)) d.totalSeconds = (d.totalSeconds || 0) + parseIsoDuration(s.result.duration);
  rt[sco.id] = d;
  const r = rollup(course, rt);
  await exec("UPDATE scorm_registrations SET runtime=?, completion=?, success=?, score=?, total_seconds=?, last_access=?, completed_at=CASE WHEN ?='completed' THEN COALESCE(completed_at,?) ELSE completed_at END WHERE id=?",
    JSON.stringify(rt), r.completion, r.success, r.score, r.totalSeconds, nowIso(), r.completion, nowIso(), reg.id);
}
xapi.post('/statements', wrap(async (req, res) => {
  const ids = [];
  for (const s of Array.isArray(req.body) ? req.body : [req.body]) { ids.push(await storeStatement(req.xauth.appId, s)); await trackFromStatement(req.xauth, s); }
  res.json(ids);
}));
xapi.put('/statements', wrap(async (req, res) => { const s = { ...req.body, id: req.query.statementId }; await storeStatement(req.xauth.appId, s); await trackFromStatement(req.xauth, s); res.status(204).end(); }));
xapi.get('/statements', wrap(async (req, res) => {
  if (req.query.statementId) { const s = await one('SELECT body FROM scorm_statements WHERE id=?', req.query.statementId); return s ? res.json(JSON.parse(s.body)) : res.status(404).end(); }
  let where = 'app_id=?'; const args = [req.xauth.appId];
  if (req.query.verb) { where += ' AND verb=?'; args.push(req.query.verb); }
  if (req.query.activity) { where += ' AND object=?'; args.push(req.query.activity); }
  if (req.query.since) { where += ' AND stored>?'; args.push(req.query.since); }
  const rows = await many(`SELECT body FROM scorm_statements WHERE ${where} ORDER BY stored DESC LIMIT ?`, ...args, Math.min(Number(req.query.limit) || 100, 500));
  res.json({ statements: rows.map((r) => JSON.parse(r.body)), more: '' });
}));
const stateKey = (q) => [q.activityId, q.agent, q.registration || '', q.stateId].join('|');
xapi.get('/activities/state', wrap(async (req, res) => {
  if (req.query.stateId === 'LMS.LaunchData' && req.query.registration) {
    const reg = await one('SELECT * FROM scorm_registrations WHERE id=?', req.query.registration);
    const c = reg && await getCourse(reg.course_id); const au = c?.structure.scos.find((s) => s.id === req.query.activityId);
    if (au) return res.json({ contextTemplate: { contextActivities: { grouping: [{ id: c.structure.activityId || c.id }] }, extensions: { 'https://w3id.org/xapi/cmi5/context/extensions/sessionid': crypto.randomUUID() } }, launchMode: 'Normal', moveOn: au.moveOn || 'NotApplicable', ...(au.masteryScore != null ? { masteryScore: au.masteryScore } : {}), returnURL: `/my/${(await one('SELECT portal_token FROM scorm_learners WHERE id=?', reg.learner_id)).portal_token}` });
  }
  const r = await one('SELECT * FROM scorm_xapi_state WHERE k=?', stateKey(req.query));
  if (!r) return res.status(404).end();
  res.type(r.ctype || 'application/json').send(r.body);
}));
xapi.put('/activities/state', express.text({ type: '*/*', limit: '5mb' }), wrap(async (req, res) => {
  await exec('INSERT INTO scorm_xapi_state (k,body,ctype,updated) VALUES (?,?,?,?) ON CONFLICT (k) DO UPDATE SET body=EXCLUDED.body, ctype=EXCLUDED.ctype, updated=EXCLUDED.updated', stateKey(req.query), typeof req.body === 'string' ? req.body : JSON.stringify(req.body), req.headers['content-type'] || 'application/json', nowIso());
  res.status(204).end();
}));
xapi.post('/activities/state', wrap(async (req, res) => {
  const k = stateKey(req.query); const cur = json((await one('SELECT body FROM scorm_xapi_state WHERE k=?', k))?.body, {});
  await exec('INSERT INTO scorm_xapi_state (k,body,ctype,updated) VALUES (?,?,?,?) ON CONFLICT (k) DO UPDATE SET body=EXCLUDED.body, ctype=EXCLUDED.ctype, updated=EXCLUDED.updated', k, JSON.stringify({ ...cur, ...req.body }), 'application/json', nowIso());
  res.status(204).end();
}));
xapi.delete('/activities/state', wrap(async (req, res) => { await exec('DELETE FROM scorm_xapi_state WHERE k=?', stateKey(req.query)); res.status(204).end(); }));
xapi.all('/agents/profile', (req, res) => res.status(req.method === 'GET' ? 404 : 204).end());
xapi.all('/activities/profile', (req, res) => res.status(req.method === 'GET' ? 404 : 204).end());
app.use('/xapi', xapi);
app.get('/api/statements', auth, wrap(async (req, res) => res.json((await many('SELECT body FROM scorm_statements ORDER BY stored DESC LIMIT ?', Number(req.query.limit) || 100)).map((r) => JSON.parse(r.body)))));

// ---- API REST v2 (Basic Auth appId:secret)
const v2 = express.Router();
v2.use(wrap(async (req, res, next) => { const a = await xapiAuth(req); if (!a || a.reg) return res.status(401).json({ error: 'Use Basic Auth com appId:secretKey' }); req.appId = a.appId; next(); }));
v2.get('/ping', (req, res) => res.json({ apiMessage: 'pong', currentTime: nowIso() }));
v2.get('/courses', wrap(async (req, res) => res.json({ courses: await many('SELECT id,title,standard,version,created_at,updated_at FROM scorm_courses WHERE app_id=?', req.appId) })));
v2.get('/courses/:id', wrap(async (req, res) => { const c = await getCourse(req.params.id); if (!c || c.app_id !== req.appId) return res.status(404).json({ error: 'Não encontrado' }); res.json(c); }));
v2.post('/courses/importJobs/upload', upload.single('file'), wrap(async (req, res) => res.json(await importZip(req.file.path, { appId: req.appId, courseId: req.query.courseId }))));
v2.post('/courses/importJobs/url', wrap(async (req, res) => { const r = await fetch(req.body.url); if (!r.ok) throw new Error('Download falhou: ' + r.status); res.json(await importZip(tmpFile(Buffer.from(await r.arrayBuffer())), { appId: req.appId, courseId: req.query.courseId })); }));
v2.delete('/courses/:id', wrap(async (req, res) => { await exec('DELETE FROM scorm_courses WHERE id=? AND app_id=?', req.params.id, req.appId); res.status(204).end(); }));
v2.get('/registrations', wrap(async (req, res) => res.json({ registrations: await many(`SELECT r.id,r.course_id "courseId",l.email "learnerId",r.completion "registrationCompletion",r.success "registrationSuccess",r.score,r.total_seconds "totalSecondsTracked",r.first_access "firstAccessDate",r.last_access "lastAccessDate",r.completed_at "completedDate" FROM scorm_registrations r JOIN scorm_learners l ON l.id=r.learner_id WHERE r.app_id=? ${req.query.courseId ? 'AND r.course_id=?' : ''} AND r.is_sandbox=0`, req.appId, ...(req.query.courseId ? [req.query.courseId] : [])) })));
v2.post('/registrations', wrap(async (req, res) => {
  const c = await getCourse(req.body.courseId); if (!c || c.app_id !== req.appId) throw new Error('Curso não encontrado');
  const l = await findOrCreateLearner({ email: req.body.learner?.id || req.body.learner?.email, firstName: req.body.learner?.firstName, lastName: req.body.learner?.lastName });
  const r = await findOrCreateRegistration(c, l, { source: 'api' }); res.json({ id: r.id, launchLink: launchUrl(r.id) });
}));
v2.get('/registrations/:id', wrap(async (req, res) => { const r = await one('SELECT id,course_id,completion,success,score,total_seconds,runtime FROM scorm_registrations WHERE id=? AND app_id=?', req.params.id, req.appId); if (!r) return res.status(404).end(); res.json({ ...r, runtime: json(r.runtime, {}) }); }));
v2.post('/registrations/:id/launchLink', (req, res) => res.json({ launchLink: launchUrl(req.params.id) + (req.body.redirectOnExitUrl ? '&return=' + encodeURIComponent(req.body.redirectOnExitUrl) : '') }));
v2.delete('/registrations/:id', wrap(async (req, res) => { await exec('DELETE FROM scorm_registrations WHERE id=? AND app_id=?', req.params.id, req.appId); res.status(204).end(); }));
app.use('/api/v2', v2);

// ---- Front-end (SPA). Na Vercel os arquivos de public/ são servidos pelo CDN.
app.use('/player', express.static(path.join(PUBLIC, 'player')));
app.use('/assets', express.static(path.join(PUBLIC, 'assets'), { maxAge: '1h' }));
app.get('/', (req, res) => res.redirect('/app'));
app.get(['/app', '/app/*rest'], (req, res) => res.type('html').send(APP_HTML));
app.use((req, res) => res.status(404).json({ error: 'Rota não encontrada' }));

if (require.main === module) app.listen(PORT, () => console.log(`ScormHub rodando em ${BASE_URL}`));
module.exports = app;
module.exports.app = app;
