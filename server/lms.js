// Domínio LMS: pacotes, cursos, módulos, aulas, importação, rollup, tentativas e certificados.
const AdmZip = require('adm-zip');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const C = require('./core');
const storage = require('./storage');
const { parsePackage } = require('./scorm/manifest');
const { courseRollup, parse12Time, parseIsoDuration, SCORM_TYPES } = require('./scorm/rollup');
const { one, many, exec, id, json, nowIso, logEvent, emit, learnerName } = C;

const DEFAULT_PROPS = { showNavBar: true, showTree: true, showPrevNext: true, showFinish: true, choiceNav: true, autoAdvance: false, autoCommitSeconds: 60, debug: false, strictSuspendData: false, showConsole: false };
const LESSON_TYPES = { scorm12: 'SCORM 1.2', scorm2004: 'SCORM 2004', cmi5: 'cmi5', xapi: 'xAPI', video: 'Vídeo', pdf: 'PDF', quiz: 'Teste / Quiz', task: 'Tarefa' };
const STD_LABEL = { scorm12: 'SCORM 1.2', scorm2004: 'SCORM 2004', xapi: 'xAPI', cmi5: 'cmi5', mixed: 'Misto', native: 'Nativo' };

// ---------- pacotes ----------
const pkgCache = new Map();
async function getPackage(pid) {
  if (!pid) return null;
  const c = pkgCache.get(pid); if (c && Date.now() - c.t < 30000) return c.p;
  const p = await one('SELECT * FROM scorm_packages WHERE id=?', pid);
  if (p) { p.structure = json(p.structure, {}); p.warnings = json(p.warnings, []); }
  pkgCache.set(pid, { p, t: Date.now() });
  return p;
}
async function packageVersionStructure(pid, version) {
  const v = await one('SELECT structure FROM scorm_package_versions WHERE package_id=? AND version=?', pid, version);
  return v ? json(v.structure, {}) : (await getPackage(pid))?.structure;
}

// Extrai, valida e publica o pacote no storage. Cria pacote novo ou nova versão.
async function importPackage(filePath, { packageId, title, user } = {}) {
  const existing = packageId ? await getPackage(packageId) : null;
  const pid = existing ? existing.id : id('P');
  const version = existing ? existing.version + 1 : 0;
  const prefix = existing ? existing.prefix : `packages/${pid}`;
  const dir = path.join(C.TMP, 'x_' + crypto.randomBytes(6).toString('hex'));
  fs.mkdirSync(dir, { recursive: true });
  try {
    let zip;
    try { zip = new AdmZip(filePath); zip.getEntries(); } catch { const e = new Error('O arquivo não é um .zip válido (corrompido ou incompleto)'); e.validation = [{ key: 'zip', label: 'Arquivo ZIP legível', ok: false, level: 'error' }]; throw e; }
    for (const e of zip.getEntries()) if (!path.join(dir, e.entryName).startsWith(dir + path.sep)) throw new Error('Pacote contém caminhos inválidos');
    zip.extractAllTo(dir, true);
    const pkg = parsePackage(dir);
    const errors = pkg.validation.filter((v) => v.level === 'error');
    if (errors.length) { const e = new Error('Pacote reprovado na validação: ' + errors.map((v) => `${v.label} — ${v.detail}`).join('; ')); e.validation = pkg.validation; throw e; }
    const { detectLayoutData } = require('./layout-page');
    for (const sco of pkg.scos) if (sco.href && !/^https?:/i.test(sco.href)) { const lay = await detectLayoutData((rel) => fs.readFileSync(path.join(dir, rel), 'utf8'), sco.href); if (lay) sco.layout = lay; }
    const structure = { tree: pkg.tree, scos: pkg.scos, layoutSupported: pkg.scos.some((x) => x.layout), manifestFile: pkg.manifestFile, schemaversion: pkg.schemaversion, activityId: pkg.activityId || pkg.courseActivityId || null, fileCount: pkg.fileCount };
    await storage.putDir(dir, `${prefix}/v${version}`);
    if (existing) {
      await exec('UPDATE scorm_packages SET structure=?, version=?, warnings=?, standard=?, manifest_hash=?, updated_at=? WHERE id=?', JSON.stringify(structure), version, JSON.stringify(pkg.warnings), pkg.standard, pkg.manifestHash, nowIso(), pid);
    } else {
      await exec('INSERT INTO scorm_packages (id,title,standard,version,prefix,structure,warnings,manifest_hash) VALUES (?,?,?,?,?,?,?,?)', pid, title || pkg.title, pkg.standard, version, prefix, JSON.stringify(structure), JSON.stringify(pkg.warnings), pkg.manifestHash);
    }
    await exec('INSERT INTO scorm_package_versions (package_id,version,structure) VALUES (?,?,?) ON CONFLICT (package_id,version) DO UPDATE SET structure=EXCLUDED.structure', pid, version, JSON.stringify(structure));
    pkgCache.delete(pid);
    return { package: await getPackage(pid), parsed: pkg, isNewVersion: !!existing };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rm(filePath, { force: true }, () => {});
  }
}

// ---------- cursos ----------
function courseRow(c) {
  if (!c) return null;
  return { ...c, tags: json(c.tags, []), properties: { ...DEFAULT_PROPS, ...json(c.properties, {}) }, use_modules: Number(c.use_modules ?? 1), certificate: Number(c.certificate || 0) };
}
async function loadCourse(cid, { withPackages = true } = {}) {
  const c = courseRow(await one('SELECT * FROM scorm_courses WHERE id=?', cid));
  if (!c) return null;
  c.modules = await many('SELECT * FROM scorm_modules WHERE course_id=? ORDER BY position, created_at', cid);
  const lessons = await many('SELECT * FROM scorm_lessons WHERE course_id=? ORDER BY position, created_at', cid);
  const modIndex = Object.fromEntries(c.modules.map((m, i) => [m.id, i]));
  lessons.forEach((l) => { l.content = json(l.content, {}); l.required = Number(l.required ?? 1); });
  // Ordem plana: módulos em ordem; aulas sem módulo (ou curso sem módulos) na raiz
  const ordered = c.use_modules
    ? [...lessons].sort((a, b) => ((modIndex[a.module_id] ?? 1e6) - (modIndex[b.module_id] ?? 1e6)) || (a.position - b.position))
    : lessons;
  const pkgs = {};
  if (withPackages) for (const l of ordered) if (l.package_id && !pkgs[l.package_id]) pkgs[l.package_id] = await getPackage(l.package_id);
  c.lessons = ordered.map((l) => {
    const p = pkgs[l.package_id];
    const sco = p?.structure?.scos?.find((s) => s.id === l.sco_id) || null;
    const mod = c.modules.find((m) => m.id === l.module_id);
    return { ...l, standard: l.type, sco, hasLayoutData: !!sco?.layout, packageVersion: p?.version ?? null, packageTitle: p?.title || null, moduleTitle: c.use_modules ? (mod?.title || 'Sem módulo') : null };
  });
  c.packages = Object.values(pkgs).filter(Boolean).map((p) => ({ id: p.id, title: p.title, standard: p.standard, version: p.version, warnings: p.warnings, move_regs: p.move_regs, manifestFile: p.structure.manifestFile, fileCount: p.structure.fileCount, layoutSupported: !!p.structure.layoutSupported }));
  const types = [...new Set(c.lessons.map((l) => l.type))];
  c.standardLabel = types.length === 0 ? '—' : types.length === 1 ? (LESSON_TYPES[types[0]] || types[0]) : 'Misto';
  return c;
}
async function nextPosition(table, where, ...args) {
  return Number((await one(`SELECT COALESCE(MAX(position),-1)+1 AS p FROM ${table} WHERE ${where}`, ...args)).p);
}
async function createCourse(data, user) {
  const cid = id('C');
  const app = await one('SELECT id FROM scorm_apps ORDER BY created_at LIMIT 1');
  await exec(`INSERT INTO scorm_courses (id,app_id,title,description,standard,version,structure,code,category,workload_hours,passing_score,visibility,certificate,cert_validity_months,use_modules,status,completion_source,launch_mode,max_attempts,source,properties)
    VALUES (?,?,?,?,?,0,'{}',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    cid, data.appId || app.id, String(data.title || 'Novo curso').slice(0, 250), data.description || '', data.standard || 'mixed', data.code || '', data.category || '',
    Number(data.workload_hours || 0), Number(data.passing_score ?? 80), data.visibility || 'private', data.certificate ? 1 : 0, Number(data.cert_validity_months || 0),
    data.use_modules === false || data.use_modules === 0 ? 0 : 1, data.status || 'draft', data.completion_source || 'content', data.launch_mode || 'iframe', Number(data.max_attempts || 0), data.source || 'manual', '{}');
  await logEvent('course', `Curso cadastrado: '${data.title}'`, { courseId: cid, user });
  return cid;
}
async function addModule(cid, title) {
  const mid = id('M');
  await exec('INSERT INTO scorm_modules (id,course_id,title,position) VALUES (?,?,?,?)', mid, cid, String(title).slice(0, 250), await nextPosition('scorm_modules', 'course_id=?', cid));
  return mid;
}
async function addLesson(cid, l) {
  const lid = id('A');
  const pos = await nextPosition('scorm_lessons', 'course_id=? AND COALESCE(module_id,\'\')=COALESCE(?::text,\'\')', cid, l.module_id || null);
  await exec('INSERT INTO scorm_lessons (id,course_id,module_id,title,type,position,duration_min,required,package_id,sco_id,url,content,max_attempts) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
    lid, cid, l.module_id || null, String(l.title || 'Aula').slice(0, 250), l.type, pos, Number(l.duration_min || 0), l.required === false || l.required === 0 ? 0 : 1,
    l.package_id || null, l.sco_id || null, l.url || null, JSON.stringify(l.content || {}), Number(l.max_attempts || 0));
  return lid;
}

// Converte a árvore do manifesto em módulos e aulas
function structureFromPackage(pkg, useModules) {
  const scoType = pkg.standard === 'scorm12' ? 'scorm12' : pkg.standard === 'scorm2004' ? 'scorm2004' : pkg.standard;
  const leaves = (n, acc = []) => { if (n.href) acc.push(n); (n.children || []).forEach((c) => leaves(c, acc)); return acc; };
  const top = pkg.structure.tree?.children || [];
  const modules = [];
  if (useModules) {
    let loose = [];
    for (const n of top) {
      if (n.children?.length) {
        if (loose.length) { modules.push({ title: pkg.title, lessons: loose }); loose = []; }
        modules.push({ title: n.title, lessons: leaves(n) });
      } else if (n.href) loose.push(n);
    }
    if (loose.length) modules.push({ title: modules.length ? 'Outras aulas' : (pkg.structure.tree?.title || pkg.title), lessons: loose });
  } else modules.push({ title: null, lessons: top.flatMap((n) => leaves(n)) });
  return modules.map((m) => ({ title: m.title, lessons: m.lessons.map((n) => ({ title: n.title, type: scoType, package_id: pkg.id, sco_id: n.id })) }));
}

// Layout de visualização da aula: 'platform' (padrão da plataforma, quando o pacote traz os dados da aula) ou 'package'
function layoutFor(pkg, scoId, choice) {
  const sco = pkg.structure.scos.find((x) => x.id === scoId);
  return { layout: choice !== 'package' && sco?.layout ? 'platform' : 'package' };
}

// Importação com destino: novo curso, curso existente (+ módulo) ou nova versão de pacote
async function importWithDestination(filePath, dest, user) {
  const d = dest || {};
  const { package: pkg, parsed, isNewVersion } = await importPackage(filePath, { packageId: d.mode === 'version' ? d.packageId : undefined, title: d.packageTitle, user });
  let courseId = d.courseId, created = [];
  if (d.mode === 'version') {
    if (pkg.move_regs === 'always') {
      const lessons = await many('SELECT DISTINCT course_id FROM scorm_lessons WHERE package_id=?', pkg.id);
      courseId = lessons[0]?.course_id;
    }
    await logEvent('course', `Nova versão ${pkg.version} do pacote '${pkg.title}'`, { courseId, user });
  } else if (d.mode === 'existing') {
    const course = await loadCourse(courseId, { withPackages: false }); if (!course) throw new Error('Curso de destino não encontrado');
    let moduleId = d.moduleId || null;
    if (course.use_modules && !moduleId) moduleId = await addModule(course.id, d.newModuleTitle || pkg.title);
    const struct = structureFromPackage(pkg, false)[0];
    for (const [i, l] of struct.lessons.entries()) created.push(await addLesson(course.id, { ...l, content: layoutFor(pkg, l.sco_id, d.layout), module_id: course.use_modules ? moduleId : null, title: struct.lessons.length === 1 && d.lessonTitle ? d.lessonTitle : l.title }));
    await exec('UPDATE scorm_courses SET updated_at=? WHERE id=?', nowIso(), course.id);
    await logEvent('course', `Pacote '${pkg.title}' importado em '${course.title}' (${created.length} aula(s))`, { courseId: course.id, user });
  } else {
    const useModules = d.useModules !== false && d.useModules !== 'false';
    courseId = await createCourse({ title: d.title || pkg.title, code: d.code, category: d.category, passing_score: d.passing_score ?? 80, use_modules: useModules, standard: pkg.standard, source: d.source || 'upload', workload_hours: d.workload_hours, description: d.description }, user);
    for (const m of structureFromPackage(pkg, useModules)) {
      const mid = useModules ? await addModule(courseId, m.title) : null;
      for (const l of m.lessons) created.push(await addLesson(courseId, { ...l, content: layoutFor(pkg, l.sco_id, d.layout), module_id: mid }));
    }
    await logEvent('course', `Curso importado: '${d.title || pkg.title}' (${pkg.standard}, ${created.length} aula(s), ${parsed.fileCount} arquivos)`, { courseId, user });
  }
  await emit('course.imported', { course_id: courseId, package_id: pkg.id, version: pkg.version, lessons: created.length });
  const layoutSupported = !!pkg.structure.layoutSupported;
  return { courseId, packageId: pkg.id, version: pkg.version, lessonsCreated: created.length, validation: parsed.validation, warnings: parsed.warnings, isNewVersion, layoutSupported, layoutApplied: layoutSupported && d.layout !== 'package' && d.mode !== 'version' ? 'platform' : 'package' };
}

// ---------- runtime / rollup ----------
function lessonsForRollup(course) { return course.lessons.map((l) => ({ id: l.id, type: l.type, sco: l.sco, required: l.required })); }
function rollupFor(course, runtime) { return courseRollup(course, lessonsForRollup(course), runtime || {}); }

async function saveRollup(reg, course, rt, globals) {
  const r = rollupFor(course, rt);
  const prev = { completion: reg.completion, success: reg.success };
  const completedAt = r.completion === 'completed' && !reg.completed_at ? nowIso() : r.completion === 'completed' ? reg.completed_at : null;
  await exec('UPDATE scorm_registrations SET runtime=?, globals=?, completion=?, success=?, score=?, total_seconds=?, last_access=?, first_access=COALESCE(first_access,?), completed_at=? WHERE id=?',
    JSON.stringify(rt), JSON.stringify(globals || json(reg.globals, {})), r.completion, r.success, r.score, r.totalSeconds, nowIso(), nowIso(), completedAt, reg.id);
  if (!reg.is_sandbox) await afterStatusChange(reg, course, prev, r);
  return r;
}

async function afterStatusChange(reg, course, prev, r) {
  const learner = await one('SELECT * FROM scorm_learners WHERE id=?', reg.learner_id);
  const base = { registration_id: reg.id, course_id: course.id, course_title: course.title, learner: { id: learner.id, email: learner.email, name: learnerName(learner) }, score: r.score, attempt: reg.attempt_number || 1 };
  const { emitStatement } = require('./xapi-helpers');
  if (prev.completion !== 'completed' && r.completion === 'completed') {
    await emitStatement(course.app_id, learner, 'completed', course);
    await logEvent('completion', `${learnerName(learner)} concluiu '${course.title}'`, { courseId: course.id, learnerId: learner.id });
    await emit('registration.completed', base);
  }
  if (prev.success !== r.success && (r.success === 'passed' || r.success === 'failed')) {
    await emitStatement(course.app_id, learner, r.success, course, r.score != null ? { result: { score: { scaled: r.score / 100 }, success: r.success === 'passed' } } : {});
    await emit('registration.' + r.success, base);
    await logEvent('completion', `${learnerName(learner)} ${r.success === 'passed' ? 'foi aprovado' : 'foi reprovado'} em '${course.title}'${r.score != null ? ` (${Math.round(r.score)}%)` : ''}`, { courseId: course.id, learnerId: learner.id });
  }
  // Certificado: só com conclusão E aprovação (ou curso sem nota); nunca para concluído + reprovado
  if (course.certificate && r.completion === 'completed' && r.success !== 'failed') await issueCertificate(reg, course, learner, r);
}

async function issueCertificate(reg, course, learner, r) {
  const exists = await one('SELECT id FROM scorm_certificates WHERE registration_id=? AND issued_at >= ?', reg.id, reg.completed_at || '1970');
  if (exists) return;
  const code = crypto.randomBytes(5).toString('hex').toUpperCase();
  const months = Number(course.cert_validity_months || 0);
  const expires = months ? new Date(Date.now() + months * 30.44 * 864e5).toISOString() : null;
  await exec('INSERT INTO scorm_certificates (id,code,registration_id,course_id,learner_id,score,expires_at) VALUES (?,?,?,?,?,?,?)', id('K'), code, reg.id, course.id, learner.id, r.score, expires);
  await logEvent('certificate', `Certificado ${code} emitido para ${learnerName(learner)} em '${course.title}'`, { courseId: course.id, learnerId: learner.id });
  await emit('certificate.issued', { code, course_id: course.id, learner_email: learner.email, expires_at: expires, url: `${C.BASE_URL}/cert/${code}` });
}

// Aplica dados de runtime de uma aula SCORM (commit/terminate do adaptador)
async function applyRuntime(reg, course, body) {
  const rt = json(reg.runtime, {});
  const globals = json(reg.globals, {});
  const lessonId = String(body.scoId || body.lessonId || '');
  const lesson = course.lessons.find((l) => l.id === lessonId);
  if (!lesson) throw new Error('Aula desconhecida');
  const d = rt[lessonId] || { cmi: {}, totalSeconds: 0, sessions: [] };
  const cmi = {};
  for (const [k, v] of Object.entries(body.cmi || {})) if (typeof k === 'string' && k.length < 255) cmi[k] = String(v ?? '').slice(0, 64000);
  d.cmi = cmi; d.attempted = true; d.version = d.version ?? lesson.packageVersion;
  d.sessions = d.sessions || [];
  if (body.terminated && body.sessionKey && !d.sessions.includes(body.sessionKey)) {
    const st = lesson.type === 'scorm12' ? parse12Time(cmi['cmi.core.session_time']) : parseIsoDuration(cmi['cmi.session_time']);
    d.totalSeconds = (d.totalSeconds || 0) + (st || Math.min(Number(body.wallSeconds) || 0, 6 * 3600));
    d.sessions.push(body.sessionKey); d.sessions = d.sessions.slice(-30);
    d.terminated = true;
    const exit = cmi['cmi.core.exit'] ?? cmi['cmi.exit'] ?? '';
    d.suspended = exit === 'suspend';
    for (const k of ['cmi.core.session_time', 'cmi.session_time', 'cmi.core.exit', 'cmi.exit', 'adl.nav.request']) delete d.cmi[k];
    d.sessionCount = (d.sessionCount || 0) + 1;
  }
  rt[lessonId] = d;
  globals.lastLessonId = lessonId;
  const r = await saveRollup(reg, course, rt, globals);
  if (body.launchId) {
    const l = await one('SELECT * FROM scorm_launches WHERE id=? AND registration_id=?', Number(body.launchId), reg.id);
    if (l) {
      const log = json(l.log, []).concat(Array.isArray(body.log) ? body.log.slice(0, 200) : []).slice(-1000);
      await exec('UPDATE scorm_launches SET seconds=?, exited_at=?, log=? WHERE id=?', Math.max(l.seconds, Number(body.wallSeconds) || 0), body.terminated ? nowIso() : l.exited_at, JSON.stringify(log), l.id);
    }
  }
  return r;
}

// Atualiza o estado de uma aula nativa (vídeo, PDF, teste, tarefa) ou aplica correção manual
async function setLessonState(reg, course, lessonId, patch) {
  const rt = json(reg.runtime, {});
  rt[lessonId] = { ...(rt[lessonId] || { cmi: {}, totalSeconds: 0 }), ...patch, attempted: true };
  const globals = json(reg.globals, {}); globals.lastLessonId = lessonId;
  return saveRollup(reg, course, rt, globals);
}

// Nova tentativa: arquiva a atual e reinicia o progresso
async function newAttempt(reg, course, user) {
  if (course.max_attempts && (reg.attempt_number || 1) >= course.max_attempts) throw new Error(`Limite de ${course.max_attempts} tentativa(s) atingido`);
  await exec('INSERT INTO scorm_attempts (id,registration_id,attempt_number,registration_uuid,entry_mode,completion,success,score,total_seconds,runtime,started_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (registration_id,attempt_number) DO NOTHING',
    id('T'), reg.id, reg.attempt_number || 1, reg.registration_uuid || crypto.randomUUID(), reg.first_access ? 'resume' : 'ab_initio', reg.completion, reg.success, reg.score, reg.total_seconds, reg.runtime || '{}', reg.first_access);
  await exec("UPDATE scorm_registrations SET runtime='{}', globals='{}', completion='unknown', success='unknown', score=NULL, total_seconds=0, completed_at=NULL, first_access=NULL, attempt_number=?, registration_uuid=? WHERE id=?",
    (reg.attempt_number || 1) + 1, crypto.randomUUID(), reg.id);
  await logEvent('registration', `Nova tentativa (${(reg.attempt_number || 1) + 1}) em '${course.title}'`, { courseId: course.id, learnerId: reg.learner_id, user });
}

module.exports = { layoutFor, DEFAULT_PROPS, LESSON_TYPES, STD_LABEL, getPackage, packageVersionStructure, importPackage, importWithDestination, loadCourse, createCourse, addModule, addLesson, structureFromPackage, rollupFor, saveRollup, applyRuntime, setLessonState, newAttempt, issueCertificate, courseRow, pkgCache, SCORM_TYPES };
