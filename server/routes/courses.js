// Cursos, módulos, aulas, pacotes, importação, conteúdo, pessoas, matrículas e dispatch.
const express = require('express');
const AdmZip = require('adm-zip');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const C = require('../core');
const L = require('../lms');
const storage = require('../storage');
const { R, wrap, auth, sendCsv, upload, notFound, currentUser } = require('../http');
const { one, many, exec, id, json, nowIso, logEvent, emit, learnerName, launchUrl, findOrCreateLearner, findOrCreateRegistration, BASE_URL, esc } = C;

const r = express.Router();
const COURSE_FIELDS = ['title', 'description', 'code', 'category', 'workload_hours', 'passing_score', 'visibility', 'certificate', 'cert_validity_months', 'use_modules', 'status', 'completion_source', 'launch_mode', 'max_attempts'];

async function courseStats(cid) {
  return one(`SELECT COUNT(*) regs, SUM(CASE WHEN completion='completed' THEN 1 ELSE 0 END) completed, AVG(score) avg_score, SUM(CASE WHEN first_access IS NOT NULL THEN 1 ELSE 0 END) started
    FROM scorm_registrations WHERE course_id=? AND is_sandbox=0`, cid);
}

// ---------- cursos ----------
r.get('/api/courses', ...R('courses', async (req, res) => {
  const { q = '', category = '', standard = '', status = '', sort = 'updated' } = req.query;
  const order = { title: 'c.title ASC', created: 'c.created_at DESC', updated: 'c.updated_at DESC' }[sort] || 'c.updated_at DESC';
  let where = '1=1'; const args = [];
  if (q) { where += ' AND (c.title ILIKE ? OR c.code ILIKE ? OR c.category ILIKE ?)'; args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (category) { where += ' AND c.category=?'; args.push(category); }
  if (status) { where += ' AND c.status=?'; args.push(status); }
  const rows = await many(`SELECT c.id,c.title,c.code,c.category,c.status,c.use_modules,c.passing_score,c.visibility,c.certificate,c.source,c.created_at,c.updated_at,c.workload_hours,c.standard,
      (SELECT COUNT(*) FROM scorm_modules m WHERE m.course_id=c.id) modules,
      (SELECT COUNT(*) FROM scorm_lessons l WHERE l.course_id=c.id) lessons,
      (SELECT string_agg(DISTINCT l.type, ',') FROM scorm_lessons l WHERE l.course_id=c.id) types,
      (SELECT COUNT(*) FROM scorm_registrations g WHERE g.course_id=c.id AND g.is_sandbox=0) regs,
      (SELECT COUNT(*) FROM scorm_registrations g WHERE g.course_id=c.id AND g.is_sandbox=0 AND g.completion='completed') completed,
      (SELECT AVG(g.score) FROM scorm_registrations g WHERE g.course_id=c.id AND g.is_sandbox=0) avg_score,
      (SELECT COUNT(*) FROM scorm_dispatches d WHERE d.course_id=c.id) dispatches
    FROM scorm_courses c WHERE ${where} ORDER BY ${order}`, ...args);
  const out = rows.map((c) => {
    const types = (c.types || '').split(',').filter(Boolean);
    return { ...c, types, standardLabel: !types.length ? '—' : types.length === 1 ? L.LESSON_TYPES[types[0]] : 'Misto' };
  });
  res.json(standard ? out.filter((c) => (standard === 'mixed' ? c.types.length > 1 : c.types.includes(standard))) : out);
}));
r.get('/api/courses/meta', ...R('courses', async (req, res) => {
  res.json({ categories: (await many("SELECT DISTINCT category FROM scorm_courses WHERE category<>'' ORDER BY category")).map((x) => x.category), lessonTypes: L.LESSON_TYPES });
}));
r.post('/api/courses', ...R('courses', async (req, res) => {
  if (!String(req.body.title || '').trim()) throw new Error('Informe o título do curso');
  const cid = await L.createCourse(req.body, req.user.name);
  if (req.body.use_modules !== false && req.body.firstModule) await L.addModule(cid, req.body.firstModule);
  res.json(await L.loadCourse(cid));
}));
r.get('/api/courses/:id', ...R('courses', async (req, res) => {
  const c = await L.loadCourse(req.params.id); if (!c) throw notFound('Curso não encontrado');
  c.stats = await courseStats(c.id);
  c.registrations = await many(`SELECT r.id,r.completion,r.success,r.score,r.total_seconds,r.last_access,r.source,r.attempt_number,r.due_at,r.runtime,l.email,l.first_name,l.last_name,l.id learner_id
    FROM scorm_registrations r JOIN scorm_learners l ON l.id=r.learner_id WHERE r.course_id=? AND r.is_sandbox=0 ORDER BY r.created_at DESC LIMIT 500`, c.id);
  for (const g of c.registrations) { const rr = L.rollupFor(c, json(g.runtime, {})); g.progress = rr.progress; delete g.runtime; }
  c.dispatches = await many('SELECT * FROM scorm_dispatches WHERE course_id=?', c.id);
  c.invitations = await many('SELECT * FROM scorm_invitations WHERE course_id=? ORDER BY created_at DESC', c.id);
  const me = await myLearner(req.user);
  const sb = await one('SELECT * FROM scorm_registrations WHERE course_id=? AND learner_id=? AND is_sandbox=1', c.id, me.id);
  c.sandbox = sb ? { id: sb.id, completion: sb.completion, success: sb.success, score: sb.score, total_seconds: sb.total_seconds, launches: await many('SELECT id,launched_at,exited_at,seconds FROM scorm_launches WHERE registration_id=? ORDER BY id DESC LIMIT 10', sb.id) } : null;
  res.json(c);
}));
r.put('/api/courses/:id', ...R('courses', async (req, res) => {
  const c = await L.loadCourse(req.params.id, { withPackages: false }); if (!c) throw notFound('Curso não encontrado');
  const b = req.body; const sets = []; const args = [];
  for (const f of COURSE_FIELDS) if (b[f] !== undefined) { sets.push(`${f}=?`); args.push(typeof b[f] === 'boolean' ? (b[f] ? 1 : 0) : b[f]); }
  if (b.tags) { sets.push('tags=?'); args.push(JSON.stringify(b.tags)); }
  if (b.properties) { sets.push('properties=?'); args.push(JSON.stringify({ ...c.properties, ...b.properties })); }
  if (sets.length) await exec(`UPDATE scorm_courses SET ${sets.join(',')}, updated_at=? WHERE id=?`, ...args, nowIso(), c.id);
  // Liga/desliga módulos: sem módulos as aulas vão para a raiz; com módulos as aulas soltas vão para um módulo
  if (b.use_modules !== undefined) {
    const on = b.use_modules === true || b.use_modules === 1;
    if (!on) await exec('UPDATE scorm_lessons SET module_id=NULL WHERE course_id=?', c.id);
    else if ((await one('SELECT COUNT(*) n FROM scorm_lessons WHERE course_id=? AND module_id IS NULL', c.id)).n) {
      const mid = (await one('SELECT id FROM scorm_modules WHERE course_id=? ORDER BY position LIMIT 1', c.id))?.id || await L.addModule(c.id, 'Módulo 1');
      await exec('UPDATE scorm_lessons SET module_id=? WHERE course_id=? AND module_id IS NULL', mid, c.id);
    }
  }
  if (b.status === 'published' && c.status !== 'published') { await logEvent('course', `Curso publicado: '${c.title}'`, { courseId: c.id, user: req.user.name }); await emit('course.published', { course_id: c.id, title: c.title }); }
  res.json(await L.loadCourse(c.id));
}));
r.delete('/api/courses/:id', ...R('courses', async (req, res) => {
  const c = await L.loadCourse(req.params.id); if (!c) throw notFound('Curso não encontrado');
  await exec('DELETE FROM scorm_courses WHERE id=?', c.id);
  // Remove pacotes que não são usados por outros cursos
  for (const p of c.packages) {
    if (!(await one('SELECT 1 FROM scorm_lessons WHERE package_id=? LIMIT 1', p.id))) {
      const pk = await L.getPackage(p.id);
      await exec('DELETE FROM scorm_packages WHERE id=?', p.id); L.pkgCache.delete(p.id);
      if (pk?.prefix) await storage.deletePrefix(pk.prefix + '/').catch(() => {});
    }
  }
  await logEvent('course', `Curso excluído: '${c.title}'`, { user: req.user.name });
  res.json({ ok: true });
}));
r.post('/api/courses/:id/duplicate', ...R('courses', async (req, res) => {
  const c = await L.loadCourse(req.params.id); if (!c) throw notFound('Curso não encontrado');
  const nid = await L.createCourse({ ...c, title: c.title + ' (cópia)', code: c.code ? c.code + '-COPIA' : '', status: 'draft', source: 'duplicate' }, req.user.name);
  await exec('UPDATE scorm_courses SET properties=?, tags=? WHERE id=?', JSON.stringify(c.properties), JSON.stringify(c.tags), nid);
  const map = {};
  for (const m of c.modules) map[m.id] = await L.addModule(nid, m.title);
  for (const l of c.lessons) await L.addLesson(nid, { ...l, module_id: l.module_id ? map[l.module_id] : null });
  res.json({ id: nid });
}));

// ---------- módulos ----------
r.post('/api/courses/:id/modules', ...R('courses', async (req, res) => {
  if (!String(req.body.title || '').trim()) throw new Error('Informe o título do módulo');
  res.json({ id: await L.addModule(req.params.id, req.body.title) });
}));
r.put('/api/modules/:id', ...R('courses', async (req, res) => {
  if (req.body.title !== undefined) await exec('UPDATE scorm_modules SET title=? WHERE id=?', req.body.title, req.params.id);
  res.json({ ok: true });
}));
r.delete('/api/modules/:id', ...R('courses', async (req, res) => {
  const m = await one('SELECT * FROM scorm_modules WHERE id=?', req.params.id); if (!m) throw notFound();
  if (req.query.withLessons === '1') await exec('DELETE FROM scorm_lessons WHERE module_id=?', m.id);
  else { const other = await one('SELECT id FROM scorm_modules WHERE course_id=? AND id<>? ORDER BY position LIMIT 1', m.course_id, m.id); await exec('UPDATE scorm_lessons SET module_id=? WHERE module_id=?', other?.id || null, m.id); }
  await exec('DELETE FROM scorm_modules WHERE id=?', m.id);
  res.json({ ok: true });
}));
// Reordenação completa: [{ id, lessons:[ids] }] ou { root:[ids] }
r.put('/api/courses/:id/order', ...R('courses', async (req, res) => {
  const { modules = [], root = [] } = req.body;
  for (const [i, m] of modules.entries()) {
    await exec('UPDATE scorm_modules SET position=? WHERE id=? AND course_id=?', i, m.id, req.params.id);
    for (const [j, lid] of (m.lessons || []).entries()) await exec('UPDATE scorm_lessons SET position=?, module_id=? WHERE id=? AND course_id=?', j, m.id, lid, req.params.id);
  }
  for (const [j, lid] of root.entries()) await exec('UPDATE scorm_lessons SET position=?, module_id=NULL WHERE id=? AND course_id=?', j, lid, req.params.id);
  res.json(await L.loadCourse(req.params.id));
}));

// ---------- aulas ----------
r.post('/api/courses/:id/lessons', ...R('courses', async (req, res) => {
  const c = await L.loadCourse(req.params.id, { withPackages: false }); if (!c) throw notFound('Curso não encontrado');
  const b = req.body;
  if (!L.LESSON_TYPES[b.type]) throw new Error('Tipo de aula inválido');
  if (!String(b.title || '').trim()) throw new Error('Informe o título da aula');
  if (c.use_modules && !b.module_id) throw new Error('Escolha o módulo da aula');
  if (L.SCORM_TYPES.includes(b.type)) {
    const p = await L.getPackage(b.package_id); if (!p) throw new Error('Escolha um pacote já importado (ou use Importar ZIP)');
    if (!p.structure.scos.find((s) => s.id === b.sco_id)) throw new Error('Atividade do pacote não encontrada');
  }
  if ((b.type === 'video' || b.type === 'pdf') && !b.url) throw new Error('Informe o link ou envie o arquivo');
  const content = b.content || (b.type === 'quiz' ? { questions: [], passing: c.passing_score } : b.type === 'task' ? { instructions: '' } : {});
  const lid = await L.addLesson(c.id, { ...b, module_id: c.use_modules ? b.module_id : null, content });
  await exec('UPDATE scorm_courses SET updated_at=? WHERE id=?', nowIso(), c.id);
  res.json({ id: lid });
}));
r.put('/api/lessons/:id', ...R('courses', async (req, res) => {
  const l = await one('SELECT * FROM scorm_lessons WHERE id=?', req.params.id); if (!l) throw notFound('Aula não encontrada');
  const b = req.body; const sets = []; const args = [];
  for (const f of ['title', 'duration_min', 'required', 'url', 'module_id', 'max_attempts', 'package_id', 'sco_id']) if (b[f] !== undefined) { sets.push(`${f}=?`); args.push(typeof b[f] === 'boolean' ? (b[f] ? 1 : 0) : b[f]); }
  if (b.content !== undefined) { sets.push('content=?'); args.push(JSON.stringify(b.content)); }
  if (sets.length) await exec(`UPDATE scorm_lessons SET ${sets.join(',')} WHERE id=?`, ...args, l.id);
  res.json({ ok: true });
}));
r.delete('/api/lessons/:id', ...R('courses', async (req, res) => { await exec('DELETE FROM scorm_lessons WHERE id=?', req.params.id); res.json({ ok: true }); }));

// ---------- pacotes ----------
r.get('/api/packages', ...R('courses', async (req, res) => {
  const rows = await many('SELECT p.id,p.title,p.standard,p.version,p.structure,p.created_at,(SELECT COUNT(*) FROM scorm_lessons l WHERE l.package_id=p.id) uses FROM scorm_packages p ORDER BY p.created_at DESC');
  res.json(rows.map((p) => { const s = json(p.structure, {}); delete p.structure; return { ...p, layoutSupported: !!s.layoutSupported, scos: (s.scos || []).map((x) => ({ id: x.id, title: x.title, layout: !!x.layout })) }; }));
}));
r.get('/api/packages/:id', ...R('courses', async (req, res) => {
  const p = await L.getPackage(req.params.id); if (!p) throw notFound('Pacote não encontrado');
  p.versions = await many('SELECT version,created_at FROM scorm_package_versions WHERE package_id=? ORDER BY version', p.id);
  p.courses = await many('SELECT DISTINCT c.id,c.title FROM scorm_lessons l JOIN scorm_courses c ON c.id=l.course_id WHERE l.package_id=?', p.id);
  res.json(p);
}));
r.put('/api/packages/:id', ...R('courses', async (req, res) => {
  if (req.body.move_regs) await exec('UPDATE scorm_packages SET move_regs=? WHERE id=?', req.body.move_regs, req.params.id);
  if (req.body.title) await exec('UPDATE scorm_packages SET title=? WHERE id=?', req.body.title, req.params.id);
  L.pkgCache.delete(req.params.id); res.json({ ok: true });
}));
// Reanalisa um pacote já importado para ver se ele traz dados de aula (layout da plataforma)
r.post('/api/packages/:id/detect-layout', ...R('courses', async (req, res) => {
  const p = await L.getPackage(req.params.id); if (!p) throw notFound('Pacote não encontrado');
  const { detectLayoutData } = require('../layout-page');
  const base = `${p.prefix}/v${p.version}/`;
  let found = 0;
  for (const sco of p.structure.scos || []) {
    if (!sco.href || /^https?:/i.test(sco.href)) continue;
    const lay = await detectLayoutData((rel) => storage.readFile(base + rel), sco.href);
    if (lay) { sco.layout = lay; found++; } else delete sco.layout;
  }
  p.structure.layoutSupported = found > 0;
  await exec('UPDATE scorm_packages SET structure=? WHERE id=?', JSON.stringify(p.structure), p.id);
  await exec('UPDATE scorm_package_versions SET structure=? WHERE package_id=? AND version=?', JSON.stringify(p.structure), p.id, p.version);
  L.pkgCache.delete(p.id);
  if (found && req.body.apply) for (const l of await many('SELECT id,content FROM scorm_lessons WHERE package_id=?', p.id)) await exec('UPDATE scorm_lessons SET content=? WHERE id=?', JSON.stringify({ ...json(l.content, {}), layout: req.body.apply === 'package' ? 'package' : 'platform' }), l.id);
  res.json({ layoutSupported: found > 0, scos: found });
}));
r.get('/api/packages/:id/manifest', ...R('courses', async (req, res) => {
  const p = await L.getPackage(req.params.id); if (!p) throw notFound();
  res.type('text/xml').send(await storage.readFile(`${p.prefix}/v${p.version}/${p.structure.manifestFile}`));
}));
r.get('/api/packages/:id/export', ...R('courses', async (req, res) => {
  const p = await L.getPackage(req.params.id); if (!p) throw notFound();
  const prefix = `${p.prefix}/v${req.query.version ?? p.version}/`;
  const zip = new AdmZip();
  for (const b of await storage.listPrefix(prefix)) zip.addFile(b.pathname.slice(prefix.length), await storage.readFile(b.pathname));
  const buf = zip.toBuffer(); const fname = `${p.title.replace(/[^\w\-]+/g, '_')}.zip`;
  if (storage.isBlob && buf.length > 4 * 1024 * 1024) { const pn = `exports/${p.id}/${Date.now()}/${fname}`; await storage.putFile(pn, buf); return res.redirect(302, storage.publicUrl(pn) + '?download=1'); }
  res.set('Content-Disposition', `attachment; filename="${fname}"`).type('application/zip').send(buf);
}));

// ---------- importação (destino obrigatório) ----------
async function downloadToTmp(url, attempts = 6) {
  const { Readable } = require('stream'); const { pipeline } = require('stream/promises');
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      const rr = await fetch(url + (url.includes('?') ? '&' : '?') + 'cb=' + Date.now(), { cache: 'no-store' });
      if (rr.ok) { const f = path.join(C.TMP, crypto.randomUUID() + '.bin'); await pipeline(Readable.fromWeb(rr.body), fs.createWriteStream(f)); return f; }
      last = new Error(`HTTP ${rr.status}`);
    } catch (e) { last = e; }
    await new Promise((ok) => setTimeout(ok, 1000 * (i + 1)));
  }
  throw new Error('Não foi possível ler o arquivo enviado (' + last.message + ')');
}
const parseDest = (b) => (typeof b.dest === 'string' ? json(b.dest, {}) : b.dest || {});
async function runImport(req, filePath, name) {
  const dest = parseDest(req.body);
  try { return await L.importWithDestination(filePath, dest, req.user.name); }
  catch (e) { await logEvent('error', `Falha ao importar ${name}: ${e.message}`, { user: req.user.name }); throw e; }
}
r.post('/api/import', ...[auth, (req, res, next) => (C.can(req.user, 'import') ? next() : res.status(403).json({ error: 'Sem permissão' })), upload.single('file'), wrap(async (req, res) => {
  if (!req.file) throw new Error('Envie um arquivo .zip');
  res.json(await runImport(req, req.file.path, req.file.originalname));
})]);
r.post('/api/import/blob', ...R('import', async (req, res) => {
  const url = String(req.body.url || '');
  if (!storage.baseUrl() || !url.startsWith(storage.baseUrl() + '/uploads/')) throw new Error('URL de upload inválida');
  try { const f = await downloadToTmp(url); res.json(await runImport(req, f, req.body.fileName || url.split('/').pop())); }
  finally { try { const { del } = require('@vercel/blob'); await del(url, { token: storage.TOKEN }); } catch {} }
}));
r.post('/api/import/url', ...R('import', async (req, res) => {
  const f = await downloadToTmp(String(req.body.url || ''), 2);
  res.json(await runImport(req, f, req.body.url));
}));
// Token para upload direto do navegador ao Blob (pacotes, vídeos, PDFs)
r.post('/api/blob/upload', express.json(), wrap(async (req, res) => {
  const { handleUpload } = require('@vercel/blob/client');
  res.json(await handleUpload({
    body: req.body, request: req, token: storage.TOKEN,
    onBeforeGenerateToken: async (pathname) => {
      const u = await currentUser(req); if (!u || !C.can(u, 'courses')) throw new Error('Não autenticado');
      if (!/^(uploads|media)\//.test(pathname)) throw new Error('Destino inválido');
      return { allowedContentTypes: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream', 'multipart/x-zip', 'video/*', 'application/pdf', 'audio/*', 'image/*'], maximumSizeInBytes: 2 * 1024 * 1024 * 1024, addRandomSuffix: true };
    },
    onUploadCompleted: async () => {},
  }));
}));
// Upload de mídia (vídeo/PDF) em ambiente local (sem Blob)
r.post('/api/media', ...[auth, upload.single('file'), wrap(async (req, res) => {
  if (!req.file) throw new Error('Envie um arquivo');
  const ext = path.extname(req.file.originalname).toLowerCase().replace(/[^.\w]/g, '');
  const pn = `media/${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
  await storage.putFile(pn, fs.readFileSync(req.file.path)); fs.rm(req.file.path, { force: true }, () => {});
  res.json({ url: storage.isBlob ? storage.publicUrl(pn) : `/media-file/${pn.slice(6)}` });
})]);
r.get('/media-file/:name', wrap(async (req, res) => storage.serve(res, 'media/' + req.params.name)));

// ---------- conteúdo dos pacotes (HTML na mesma origem do player) ----------
r.get('/content/:pid/:ver/*file', wrap(async (req, res) => {
  const ver = Number(String(req.params.ver).replace(/^v/, '')) || 0;
  const rel = [].concat(req.params.file).join('/');
  if (rel.split('/').includes('..') || !/^[\w-]+$/.test(req.params.pid)) return res.status(400).send('Caminho inválido');
  const p = await L.getPackage(req.params.pid);
  const prefix = p ? p.prefix : `courses/${req.params.pid}`;
  // Layout padrão da plataforma (gerado; fica na pasta do SCO para os caminhos relativos funcionarem)
  if (p && rel.endsWith('__nexus.html')) {
    const st = ver === p.version ? p.structure : await L.packageVersionStructure(p.id, ver);
    const sco = (st?.scos || []).find((x) => x.id === req.query.s) || (st?.scos || []).find((x) => x.layout);
    if (!sco?.layout) return res.status(404).send('Esta aula não tem dados para o layout da plataforma');
    const { layoutHtml } = require('../layout-page');
    return res.set('Cache-Control', 'no-store').type('html').send(layoutHtml(await C.getBrand(), { std: p.standard, layout: sco.layout, lessonId: String(req.query.l || '') }));
  }
  try { await storage.serve(res, `${prefix}/v${ver}/${rel}`); }
  catch (e) { res.status(e.status || 500).send(e.status === 404 ? 'Arquivo não encontrado' : 'Erro ao carregar conteúdo'); }
}));

// ---------- sandbox, prévia e CSV do curso ----------
async function myLearner(u) { return findOrCreateLearner({ email: u.email, fullName: u.name }); }
r.post('/api/courses/:id/sandbox', ...R('courses.read', async (req, res) => {
  const c = await L.loadCourse(req.params.id, { withPackages: false }); if (!c) throw notFound('Curso não encontrado');
  const g = await findOrCreateRegistration(c, await myLearner(req.user), { source: 'sandbox', sandbox: 1 });
  if (req.body.reset) await exec("UPDATE scorm_registrations SET runtime='{}',globals='{}',completion='unknown',success='unknown',score=NULL,total_seconds=0,completed_at=NULL,attempt_number=1 WHERE id=?", g.id);
  res.json({ registrationId: g.id, launchUrl: launchUrl(g.id, req.body.lessonId) });
}));
r.get('/api/courses/:id/registrations.csv', ...R('reports', async (req, res) => {
  sendCsv(res, 'matriculas.csv', await many(`SELECT l.email, l.first_name nome, l.last_name sobrenome, r.completion conclusao, r.success aprovacao, r.score nota, ROUND((r.total_seconds/60.0)::numeric,1) minutos, r.attempt_number tentativa, r.first_access primeiro_acesso, r.last_access ultimo_acesso, r.completed_at concluido_em, r.due_at prazo, r.source origem
    FROM scorm_registrations r JOIN scorm_learners l ON l.id=r.learner_id WHERE r.course_id=? AND r.is_sandbox=0`, req.params.id));
}));

// ---------- pessoas ----------
r.get('/api/learners', ...R('people', async (req, res) => {
  const { q = '', archived = '0' } = req.query;
  const rows = await many(`SELECT l.*, (SELECT COUNT(*) FROM scorm_registrations r WHERE r.learner_id=l.id AND r.is_sandbox=0) regs,
      (SELECT COUNT(*) FROM scorm_registrations r WHERE r.learner_id=l.id AND r.is_sandbox=0 AND r.completion='completed') completed,
      (SELECT MAX(last_access) FROM scorm_registrations r WHERE r.learner_id=l.id) last_access
    FROM scorm_learners l WHERE archived=? AND (email ILIKE ? OR first_name ILIKE ? OR last_name ILIKE ? OR department ILIKE ?) ORDER BY first_name,last_name LIMIT 1000`,
    Number(archived), `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  res.json(rows.map((l) => ({ ...l, tags: json(l.tags, []), prefs: undefined })));
}));
r.post('/api/learners', ...R('people', async (req, res) => {
  if (req.body.bulk) {
    const out = [];
    for (const ln of String(req.body.bulk).split(/\r?\n/).filter((x) => x.trim())) { const [email, first = '', last = '', dept = ''] = ln.split(/[;,\t]/).map((x) => x.trim()); const l = await findOrCreateLearner({ email, firstName: first, lastName: last }); if (dept) await exec('UPDATE scorm_learners SET department=? WHERE id=?', dept, l.id); out.push(l); }
    return res.json(out);
  }
  if (await one('SELECT 1 FROM scorm_learners WHERE email=?', String(req.body.email || '').toLowerCase().trim())) throw new Error('Já existe um participante com este e-mail');
  const l = await findOrCreateLearner(req.body);
  if (req.body.department || req.body.job_title) await exec('UPDATE scorm_learners SET department=?, job_title=? WHERE id=?', req.body.department || '', req.body.job_title || '', l.id);
  res.json(l);
}));
r.get('/api/learners/:id', ...R('people', async (req, res) => {
  const l = await one('SELECT * FROM scorm_learners WHERE id=?', req.params.id); if (!l) throw notFound('Participante não encontrado');
  l.tags = json(l.tags, []);
  l.registrations = await many('SELECT r.id,r.completion,r.success,r.score,r.total_seconds,r.last_access,r.source,r.due_at,r.attempt_number,c.title,c.id course_id FROM scorm_registrations r JOIN scorm_courses c ON c.id=r.course_id WHERE r.learner_id=? AND r.is_sandbox=0', l.id);
  l.certificates = await many('SELECT z.code,z.issued_at,z.expires_at,z.score,c.title FROM scorm_certificates z JOIN scorm_courses c ON c.id=z.course_id WHERE z.learner_id=? ORDER BY z.issued_at DESC', l.id);
  l.portalUrl = C.portalUrl(l);
  res.json(l);
}));
r.put('/api/learners/:id', ...R('people', async (req, res) => {
  const b = req.body;
  await exec('UPDATE scorm_learners SET first_name=COALESCE(?,first_name), last_name=COALESCE(?,last_name), tags=COALESCE(?,tags), archived=COALESCE(?::int,archived), department=COALESCE(?,department), job_title=COALESCE(?,job_title) WHERE id=?',
    b.firstName ?? null, b.lastName ?? null, b.tags ? JSON.stringify(b.tags) : null, b.archived ?? null, b.department ?? null, b.job_title ?? null, req.params.id);
  res.json({ ok: true });
}));
r.delete('/api/learners/:id', ...R('people', async (req, res) => { await exec('DELETE FROM scorm_learners WHERE id=?', req.params.id); res.json({ ok: true }); }));

// ---------- matrículas ----------
r.post('/api/registrations', ...R('invites', async (req, res) => {
  const c = await L.loadCourse(req.body.courseId, { withPackages: false }); if (!c) throw notFound('Curso não encontrado');
  const ids = req.body.learnerIds || (req.body.learnerId ? [req.body.learnerId] : []);
  const learners = ids.length ? (await Promise.all(ids.map((x) => one('SELECT * FROM scorm_learners WHERE id=?', x)))).filter(Boolean) : [await findOrCreateLearner(req.body.learner || {})];
  const out = [];
  for (const l of learners) { const g = await findOrCreateRegistration(c, l, { dueAt: req.body.dueAt || null }); out.push({ id: g.id, learner: l.email, name: learnerName(l), launchUrl: launchUrl(g.id) }); }
  res.json(out);
}));
r.get('/api/registrations/:id', ...R('reports', async (req, res) => {
  const g = await one('SELECT * FROM scorm_registrations WHERE id=?', req.params.id); if (!g) throw notFound('Matrícula não encontrada');
  const c = await L.loadCourse(g.course_id);
  g.runtime = json(g.runtime, {}); g.globals = json(g.globals, {});
  g.learner = await one('SELECT id,email,first_name,last_name,portal_token FROM scorm_learners WHERE id=?', g.learner_id);
  g.course = { id: c.id, title: c.title, passing_score: c.passing_score, completion_source: c.completion_source, use_modules: c.use_modules, modules: c.modules, lessons: c.lessons.map((l) => ({ id: l.id, title: l.title, type: l.type, moduleTitle: l.moduleTitle, required: l.required })) };
  g.rollup = L.rollupFor(c, g.runtime);
  g.launches = (await many('SELECT * FROM scorm_launches WHERE registration_id=? ORDER BY id DESC LIMIT 50', g.id)).map((l) => ({ ...l, log: json(l.log, []) }));
  g.attempts = await many('SELECT id,attempt_number,registration_uuid,completion,success,score,total_seconds,started_at,finished_at FROM scorm_attempts WHERE registration_id=? ORDER BY attempt_number DESC', g.id);
  g.assessments = await many('SELECT id,lesson_id,kind,score,status,feedback,created_at,graded_at FROM scorm_assessments WHERE registration_id=? ORDER BY created_at DESC', g.id);
  g.certificates = await many('SELECT code,issued_at,expires_at FROM scorm_certificates WHERE registration_id=?', g.id);
  g.launchUrl = launchUrl(g.id);
  res.json(g);
}));
r.post('/api/registrations/:id/reset', ...R('assessments', async (req, res) => {
  await exec("UPDATE scorm_registrations SET runtime='{}',globals='{}',completion='unknown',success='unknown',score=NULL,total_seconds=0,completed_at=NULL WHERE id=?", req.params.id);
  res.json({ ok: true });
}));
r.post('/api/registrations/:id/attempt', ...R('assessments', async (req, res) => {
  const g = await one('SELECT * FROM scorm_registrations WHERE id=?', req.params.id); if (!g) throw notFound();
  await L.newAttempt(g, await L.loadCourse(g.course_id, { withPackages: false }), req.user.name);
  res.json({ ok: true });
}));
r.put('/api/registrations/:id', ...R('invites', async (req, res) => {
  if (req.body.dueAt !== undefined) await exec('UPDATE scorm_registrations SET due_at=? WHERE id=?', req.body.dueAt || null, req.params.id);
  res.json({ ok: true });
}));
r.delete('/api/registrations/:id', ...R('invites', async (req, res) => { await exec('DELETE FROM scorm_registrations WHERE id=?', req.params.id); res.json({ ok: true }); }));

// ---------- dispatch ----------
r.get('/api/dispatches', ...R('dispatch', async (req, res) => {
  res.json(await many("SELECT d.*, c.title course_title, (SELECT COUNT(*) FROM scorm_registrations r WHERE r.source='dispatch' AND r.source_id=d.id) regs FROM scorm_dispatches d JOIN scorm_courses c ON c.id=d.course_id ORDER BY d.created_at DESC"));
}));
r.post('/api/dispatches', ...R('dispatch', async (req, res) => {
  const c = await one('SELECT * FROM scorm_courses WHERE id=?', req.body.courseId); if (!c) throw notFound('Curso não encontrado');
  const did = id('D');
  await exec('INSERT INTO scorm_dispatches (id,course_id,name,destination,reg_cap,expires_at) VALUES (?,?,?,?,?,?)', did, c.id, req.body.name || c.title, req.body.destination || '', Number(req.body.regCap || 0), req.body.expiresAt || null);
  await logEvent('dispatch', `Dispatch criado para '${c.title}' → ${req.body.destination || 'destino'}`, { courseId: c.id, user: req.user.name });
  res.json(await one('SELECT * FROM scorm_dispatches WHERE id=?', did));
}));
r.put('/api/dispatches/:id', ...R('dispatch', async (req, res) => {
  const b = req.body;
  await exec('UPDATE scorm_dispatches SET enabled=COALESCE(?::int,enabled), reg_cap=COALESCE(?::int,reg_cap), expires_at=COALESCE(?,expires_at), name=COALESCE(?,name), destination=COALESCE(?,destination) WHERE id=?',
    b.enabled == null ? null : Number(b.enabled), b.regCap ?? null, b.expiresAt ?? null, b.name ?? null, b.destination ?? null, req.params.id);
  res.json({ ok: true });
}));
r.delete('/api/dispatches/:id', ...R('dispatch', async (req, res) => { await exec('DELETE FROM scorm_dispatches WHERE id=?', req.params.id); res.json({ ok: true }); }));
r.get('/api/dispatches/:id/package', ...R('dispatch', async (req, res) => {
  const d = await one('SELECT d.*, c.title FROM scorm_dispatches d JOIN scorm_courses c ON c.id=d.course_id WHERE d.id=?', req.params.id); if (!d) throw notFound();
  const zip = new AdmZip();
  const target = `${BASE_URL}/d/${d.id}/launch?sig=${C.sign('d' + d.id)}`;
  zip.addFile('imsmanifest.xml', Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="DISPATCH_${d.id}" version="1.0" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
<metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
<organizations default="O1"><organization identifier="O1"><title>${esc(d.title)}</title><item identifier="I1" identifierref="R1"><title>${esc(d.title)}</title></item></organization></organizations>
<resources><resource identifier="R1" type="webcontent" adlcp:scormtype="sco" href="launch.html"><file href="launch.html"/></resource></resources></manifest>`));
  zip.addFile('launch.html', Buffer.from(require('../dispatch-html').dispatchLaunchHtml(target, d.title)));
  res.set('Content-Disposition', `attachment; filename="dispatch_${d.title.replace(/[^\w\-]+/g, '_')}.zip"`).type('application/zip').send(zip.toBuffer());
}));

module.exports = { router: r, myLearner };
