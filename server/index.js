// ScormHub v2 — servidor (Express, compatível com Vercel Functions).
// Curso → Módulos (opcional) → Aulas (SCORM 1.2/2004, cmi5, xAPI, vídeo, PDF, teste, tarefa).
// Banco: PostgreSQL (Supabase, esquema "scormhub", tabelas scorm_*). Arquivos: Vercel Blob (ou disco local).
const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const crypto = require('crypto');
const C = require('./core');
const L = require('./lms');
const { APP_HTML } = require('./app-html');
const { one, many, exec, json, id, nowIso, pool } = { ...C, pool: require('./db').pool };

const PUBLIC = path.join(__dirname, '..', 'public');

// Migração de dados v1 → v2: cada curso antigo vira pacote + aulas (uma por SCO), e o
// progresso salvo por SCO passa a ser indexado pela aula. Idempotente e protegida por lock.
async function migrateV1() {
  if (await C.getSetting('migrated_v1', false)) return;
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(842002)');
    if (await C.getSetting('migrated_v1', false)) return;
    const courses = await many("SELECT * FROM scorm_courses c WHERE NOT EXISTS (SELECT 1 FROM scorm_lessons l WHERE l.course_id=c.id)");
    for (const c of courses) {
      const st = json(c.structure, {});
      if (!st.scos?.length) continue;
      const pid = c.id;
      if (!(await one('SELECT 1 FROM scorm_packages WHERE id=?', pid))) {
        await exec('INSERT INTO scorm_packages (id,title,standard,version,prefix,structure,warnings,move_regs) VALUES (?,?,?,?,?,?,?,?)', pid, c.title, c.standard, c.version, `courses/${c.id}`, c.structure, c.warnings || '[]', c.move_regs || 'always');
        for (const v of await many('SELECT * FROM scorm_course_versions WHERE course_id=?', c.id)) await exec('INSERT INTO scorm_package_versions (package_id,version,structure) VALUES (?,?,?) ON CONFLICT DO NOTHING', pid, v.version, v.structure);
      }
      const type = ['scorm12', 'scorm2004', 'cmi5', 'xapi'].includes(c.standard) ? c.standard : 'scorm12';
      const map = {};
      for (const s of st.scos) map[s.id] = await L.addLesson(c.id, { title: s.title, type, package_id: pid, sco_id: s.id });
      await exec("UPDATE scorm_courses SET use_modules=0, status='published', passing_score=COALESCE(passing_score,80) WHERE id=?", c.id);
      for (const g of await many('SELECT id,runtime,globals FROM scorm_registrations WHERE course_id=?', c.id)) {
        const rt = json(g.runtime, {}); const nrt = {};
        for (const [k, v] of Object.entries(rt)) nrt[map[k] || k] = { ...v, version: v.version ?? c.version };
        const gl = json(g.globals, {}); if (gl.lastScoId && map[gl.lastScoId]) gl.lastLessonId = map[gl.lastScoId];
        await exec('UPDATE scorm_registrations SET runtime=?, globals=?, registration_uuid=COALESCE(registration_uuid,?) WHERE id=?', JSON.stringify(nrt), JSON.stringify(gl), crypto.randomUUID(), g.id);
      }
      await C.logEvent('course', `Curso migrado para a estrutura v2: '${c.title}' (${st.scos.length} aula(s))`, { courseId: c.id });
    }
    await exec("UPDATE scorm_registrations SET registration_uuid=md5(random()::text || id) WHERE registration_uuid IS NULL");
    await C.setSetting('migrated_v1', true);
  } finally {
    await client.query('SELECT pg_advisory_unlock(842002)').catch(() => {});
    client.release();
  }
}

let ready = null;
const init = () => (ready = ready || (async () => { await C.ensureSeed(); await C.loadSecret(); await migrateV1(); })().catch((e) => { ready = null; throw e; }));

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(async (req, res, next) => { try { await init(); next(); } catch (e) { console.error('init', e); res.status(503).json({ error: 'Banco de dados indisponível: ' + e.message }); } });
app.use(cookieParser());
app.use((req, res, next) => (req.path.startsWith('/api/blob/') ? next() : express.json({ limit: '10mb', type: ['application/json', 'text/plain'] })(req, res, next)));
app.use(express.urlencoded({ extended: true }));

app.use(require('./routes/ops').router);
app.use(require('./routes/courses').router);
app.use(require('./routes/learning').router);
app.use(require('./routes/xapi').router);

app.use('/player', express.static(path.join(PUBLIC, 'player')));
app.use('/assets', express.static(path.join(PUBLIC, 'assets'), { maxAge: '1h' }));
app.get('/', (req, res) => res.redirect('/app'));
app.get(['/app', '/app/*rest'], (req, res) => res.type('html').send(APP_HTML));
app.use((req, res) => res.status(404).json({ error: 'Rota não encontrada' }));

if (require.main === module) app.listen(C.PORT, () => console.log(`ScormHub rodando em ${C.BASE_URL}`));
module.exports = app;
module.exports.app = app;
