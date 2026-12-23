// Experiência do participante: player, runtime SCORM, aulas nativas (vídeo, PDF, teste, tarefa),
// portal do aluno, certificados, páginas de convite e lançamento via dispatch.
const express = require('express');
const crypto = require('crypto');
const C = require('../core');
const L = require('../lms');
const { wrap, auth, notFound } = require('../http');
const { playerHtml, pageShell } = require('../player');
const { one, many, exec, id, json, nowIso, esc, sign, logEvent, emit, learnerName, launchUrl, findOrCreateLearner, findOrCreateRegistration, BASE_URL } = C;

const r = express.Router();
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '');

// ---------- player ----------
async function lessonHref(course, reg, l, rt) {
  if (L.SCORM_TYPES.includes(l.type)) {
    const p = await L.getPackage(l.package_id); if (!p || !l.sco) return null;
    const pinned = rt[l.id]?.version;
    const ver = p.move_regs === 'never' && pinned != null ? pinned : p.version;
    let sco = l.sco;
    if (ver !== p.version) { const st = await L.packageVersionStructure(p.id, ver); sco = st?.scos?.find((s) => s.id === l.sco_id) || sco; }
    if (l.content?.layout === 'platform' && sco.layout && !/^https?:/i.test(sco.href)) {
      const dir = sco.href.split(/[?#]/)[0].includes('/') ? sco.href.slice(0, sco.href.split(/[?#]/)[0].lastIndexOf('/') + 1) : '';
      return { href: `/content/${p.id}/v${ver}/${dir}__nexus.html?l=${encodeURIComponent(l.id)}&s=${encodeURIComponent(sco.id)}`, sco, version: ver };
    }
    return { href: /^https?:/i.test(sco.href) ? sco.href : `/content/${p.id}/v${ver}/${sco.href}`, sco, version: ver };
  }
  return { href: `/lv/${reg.id}/${l.id}?t=${sign(reg.id)}`, sco: null };
}
async function renderPlayer(req, res, reg, { mode = 'normal', exitUrl = null, onlyLesson = null } = {}) {
  const course = await L.loadCourse(reg.course_id);
  if (!course) return res.status(404).send('Curso não encontrado');
  const learner = await one('SELECT * FROM scorm_learners WHERE id=?', reg.learner_id);
  const rt = json(reg.runtime, {});
  let launchId = 0;
  if (mode !== 'preview') {
    launchId = (await one('INSERT INTO scorm_launches (registration_id,user_agent) VALUES (?,?) RETURNING id', reg.id, String(req.headers['user-agent'] || '').slice(0, 250))).id;
    await exec('UPDATE scorm_registrations SET attempts=attempts+1, last_access=?, first_access=COALESCE(first_access,?) WHERE id=?', nowIso(), nowIso(), reg.id);
    if (!reg.is_sandbox) await logEvent('launch', `${learnerName(learner)} abriu '${course.title}'`, { courseId: course.id, learnerId: learner.id });
  }
  const lessons = [];
  for (const l of course.lessons) {
    if (onlyLesson && l.id !== onlyLesson) continue;
    const h = await lessonHref(course, reg, l, rt);
    if (!h) continue;
    lessons.push({ id: l.id, title: l.title, type: l.type, moduleId: l.module_id, moduleTitle: l.moduleTitle, required: l.required, duration: l.duration_min, href: h.href,
      sco: h.sco ? { launchData: h.sco.launchData, masteryScore: h.sco.masteryScore, maxTimeAllowed: h.sco.maxTimeAllowed, completionThreshold: h.sco.completionThreshold, scaledPassingScore: h.sco.scaledPassingScore, scormType: h.sco.scormType, id: h.sco.id } : null });
  }
  const xapiAuth = 'Basic ' + Buffer.from(`reg:${reg.id}:${sign('x' + reg.id)}`).toString('base64');
  const actor = JSON.stringify({ objectType: 'Agent', name: learnerName(learner), mbox: 'mailto:' + learner.email });
  const rollup = L.rollupFor(course, rt);
  const canRetry = rollup.completion === 'completed' && (!course.max_attempts || (reg.attempt_number || 1) < course.max_attempts) && mode !== 'preview';
  const cfg = {
    regId: reg.id, mode, exitUrl, launchId, attempt: reg.attempt_number || 1, registrationUuid: reg.registration_uuid, canRetry, dueAt: reg.due_at,
    course: { id: course.id, title: course.title, code: course.code, useModules: !!course.use_modules, passing: course.passing_score, modules: course.modules.map((m) => ({ id: m.id, title: m.title })), launchMode: course.launch_mode, completionSource: course.completion_source },
    lessons, runtime: rt, rollup, lastLessonId: req.query.lesson || json(reg.globals, {}).lastLessonId,
    learner: { id: learner.email, firstName: learner.first_name, lastName: learner.last_name },
    properties: course.properties, runtimeUrl: `/rt/${reg.id}?t=${sign(reg.id)}`, retryUrl: `/rt/${reg.id}/retry?t=${sign(reg.id)}`,
    xapi: { cmi5: { endpoint: `${BASE_URL}/xapi/`, fetch: `${BASE_URL}/xapi/cmi5/fetch/${reg.id}?t=${sign(reg.id)}`, registration: reg.registration_uuid || reg.id, actor }, xapi: { endpoint: `${BASE_URL}/xapi/`, auth: xapiAuth, actor, registration: reg.registration_uuid || reg.id } },
  };
  res.set('Cache-Control', 'no-store').type('html').send(playerHtml(cfg, await C.getBrand()));
}
r.get('/launch/:rid', wrap(async (req, res) => {
  if (req.query.t !== sign(req.params.rid)) return res.status(403).send('Link de acesso inválido');
  const reg = await one('SELECT * FROM scorm_registrations WHERE id=?', req.params.rid); if (!reg) return res.status(404).send('Matrícula não encontrada');
  const learner = await one('SELECT portal_token FROM scorm_learners WHERE id=?', reg.learner_id);
  const inv = reg.invite_id ? await one('SELECT * FROM scorm_invitations WHERE id=?', reg.invite_id) : null;
  if (inv && inv.status === 'revoked') return res.status(403).type('html').send(pageShell(await C.getBrand(), 'Acesso revogado', '<p>Este acesso foi revogado. Fale com o responsável pelo treinamento.</p>'));
  await renderPlayer(req, res, reg, { mode: reg.is_sandbox ? 'sandbox' : 'normal', onlyLesson: inv?.type === 'test' ? inv.lesson_id : null, exitUrl: req.query.return || (reg.is_sandbox ? `/app/courses/${reg.course_id}` : `/my/${learner.portal_token}`) });
}));
r.get('/preview/:cid', auth, wrap(async (req, res) => {
  const course = await one('SELECT id FROM scorm_courses WHERE id=?', req.params.cid); if (!course) return res.status(404).send('Curso não encontrado');
  const { myLearner } = require('./courses');
  const me = await myLearner(req.user);
  await renderPlayer(req, res, { id: 'preview', course_id: course.id, learner_id: me.id, runtime: '{}', globals: '{}', is_sandbox: 1, attempt_number: 1 }, { mode: 'preview', exitUrl: `/app/courses/${course.id}` });
}));
r.post('/rt/:rid', wrap(async (req, res) => {
  if (req.query.t !== sign(req.params.rid)) return res.status(403).json({ error: 'Token inválido' });
  const reg = await one('SELECT * FROM scorm_registrations WHERE id=?', req.params.rid); if (!reg) return res.status(404).json({ error: 'Matrícula não encontrada' });
  const course = await L.loadCourse(reg.course_id);
  const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  res.json({ ok: true, rollup: await L.applyRuntime(reg, course, body) });
}));
r.post('/rt/:rid/retry', wrap(async (req, res) => {
  if (req.query.t !== sign(req.params.rid)) return res.status(403).json({ error: 'Token inválido' });
  const reg = await one('SELECT * FROM scorm_registrations WHERE id=?', req.params.rid); if (!reg) return res.status(404).json({ error: 'Matrícula não encontrada' });
  const course = await L.loadCourse(reg.course_id, { withPackages: false });
  if (reg.completion !== 'completed') throw new Error('A tentativa atual ainda não foi concluída');
  await L.newAttempt(reg, course, 'participante');
  res.json({ ok: true });
}));

// ---------- aulas nativas ----------
async function lvContext(req) {
  if (req.query.t !== sign(req.params.rid)) throw Object.assign(new Error('Token inválido'), { status: 403 });
  const reg = req.params.rid === 'preview' ? null : await one('SELECT * FROM scorm_registrations WHERE id=?', req.params.rid);
  const lesson = await one('SELECT * FROM scorm_lessons WHERE id=?', req.params.lid);
  if (!lesson) throw notFound('Aula não encontrada');
  lesson.content = json(lesson.content, {});
  const course = await L.loadCourse(lesson.course_id, { withPackages: false });
  const inv = reg?.invite_id ? await one('SELECT * FROM scorm_invitations WHERE id=?', reg.invite_id) : null;
  return { reg, lesson, course, inv, data: reg ? json(reg.runtime, {})[lesson.id] || {} : {} };
}
r.get('/lv/:rid/:lid', wrap(async (req, res) => {
  const { reg, lesson, course, inv, data } = await lvContext(req);
  const brand = await C.getBrand();
  const evUrl = `/lv/${req.params.rid}/${lesson.id}/event?t=${req.query.t}`;
  const maxAttempts = Number(inv?.type === 'test' && inv.lesson_id === lesson.id ? inv.max_attempts : lesson.max_attempts) || 0;
  res.type('html').send(require('../lesson-views').render({ brand, lesson, course, data, evUrl, maxAttempts, preview: !reg }));
}));
function gradeQuiz(lesson, answers) {
  const qs = lesson.content.questions || [];
  let got = 0, total = 0, open = 0; const detail = [];
  qs.forEach((q, i) => {
    const pts = Number(q.points || 1); const a = answers?.[i];
    if (q.type === 'open') { open++; detail.push({ i, type: 'open', answer: String(a || '').slice(0, 5000), points: pts }); total += pts; return; }
    total += pts;
    const correct = q.type === 'multiple' ? [...(q.correct || [])].sort().join(',') === [...(Array.isArray(a) ? a : [])].map(Number).sort().join(',') : Number(a) === Number(q.correct);
    if (correct) got += pts;
    detail.push({ i, answer: a, correct, points: correct ? pts : 0 });
  });
  const autoTotal = total - qs.filter((q) => q.type === 'open').reduce((s, q) => s + Number(q.points || 1), 0);
  return { got, total, open, autoTotal, detail, scorePct: total ? Math.round((got / total) * 10000) / 100 : 0 };
}
r.post('/lv/:rid/:lid/event', wrap(async (req, res) => {
  const { reg, lesson, course, inv, data } = await lvContext(req);
  if (!reg) return res.json({ ok: true, preview: true, result: req.body.kind === 'quiz' ? gradeQuiz(lesson, req.body.answers) : null });
  const b = req.body; const secs = Math.min(Number(b.seconds) || 0, 4 * 3600);
  const patch = { totalSeconds: (data.totalSeconds || 0) + secs };
  let result = null;
  if (b.kind === 'progress') { if (b.position != null) patch.position = Number(b.position) || 0; patch.progress = Math.max(data.progress || 0, Number(b.progress) || 0); if (patch.progress >= 90 && lesson.type === 'video') patch.completion = 'completed'; else if (!data.completion) patch.completion = 'incomplete'; }
  if (b.kind === 'complete') patch.completion = 'completed';
  if (b.kind === 'quiz') {
    const attemptsUsed = data.quizAttempts || 0;
    const max = Number(inv?.type === 'test' && inv.lesson_id === lesson.id ? inv.max_attempts : lesson.max_attempts) || 0;
    if (max && attemptsUsed >= max) throw new Error(`Limite de ${max} tentativa(s) atingido`);
    const g = gradeQuiz(lesson, b.answers || {});
    const passing = Number(lesson.content.passing ?? course.passing_score ?? 80);
    patch.quizAttempts = attemptsUsed + 1;
    const status = g.open ? 'pending' : g.scorePct >= passing ? 'approved' : 'failed';
    if (g.open) { patch.pending = true; patch.completion = 'incomplete'; patch.score = null; patch.success = 'unknown'; }
    else { patch.pending = false; patch.completion = 'completed'; patch.score = g.scorePct; patch.success = status === 'approved' ? 'passed' : 'failed'; }
    await exec('INSERT INTO scorm_assessments (id,registration_id,course_id,lesson_id,learner_id,kind,attempt,submission,score,status,graded_by,graded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      id('V'), reg.id, course.id, lesson.id, reg.learner_id, 'quiz', patch.quizAttempts, JSON.stringify({ answers: b.answers, detail: g.detail, got: g.got, total: g.total }), g.open ? null : g.scorePct, status, g.open ? null : 'correção automática', g.open ? null : nowIso());
    result = { ...g, passing, status, attemptsLeft: max ? max - patch.quizAttempts : null, explanations: lesson.content.showFeedback === false ? null : (lesson.content.questions || []).map((q) => ({ correct: q.correct, explanation: q.explanation })) };
  }
  if (b.kind === 'task') {
    patch.pending = true; patch.completion = 'incomplete';
    await exec('INSERT INTO scorm_assessments (id,registration_id,course_id,lesson_id,learner_id,kind,attempt,submission,status) VALUES (?,?,?,?,?,?,?,?,?)',
      id('V'), reg.id, course.id, lesson.id, reg.learner_id, 'task', (data.taskAttempts || 0) + 1, JSON.stringify({ text: String(b.text || '').slice(0, 20000), link: String(b.link || '').slice(0, 1000) }), 'pending');
    patch.taskAttempts = (data.taskAttempts || 0) + 1;
    result = { status: 'pending' };
  }
  const full = await L.loadCourse(course.id);
  const rollup = await L.setLessonState(reg, full, lesson.id, patch);
  res.json({ ok: true, rollup, result });
}));

// ---------- portal do aluno ----------
r.get('/my/:token', wrap(async (req, res) => {
  const l = await one('SELECT * FROM scorm_learners WHERE portal_token=?', req.params.token); if (!l) return res.status(404).send('Portal não encontrado');
  const brand = await C.getBrand();
  const regs = await many(`SELECT r.*, c.title, c.description, c.code, c.category, c.workload_hours FROM scorm_registrations r JOIN scorm_courses c ON c.id=r.course_id
    WHERE r.learner_id=? AND r.is_sandbox=0 AND COALESCE((SELECT status FROM scorm_invitations i WHERE i.id=r.invite_id),'')<>'revoked' ORDER BY r.due_at NULLS LAST, r.last_access DESC NULLS LAST`, l.id);
  const certs = await many('SELECT z.*, c.title FROM scorm_certificates z JOIN scorm_courses c ON c.id=z.course_id WHERE z.learner_id=? ORDER BY z.issued_at DESC', l.id);
  const catalog = await many("SELECT id,title,description,category,workload_hours FROM scorm_courses WHERE status='published' AND visibility='catalog' AND id NOT IN (SELECT course_id FROM scorm_registrations WHERE learner_id=? AND is_sandbox=0) ORDER BY title", l.id);
  const cards = [];
  for (const g of regs) {
    const course = await L.loadCourse(g.course_id, { withPackages: false });
    const ro = L.rollupFor(course, json(g.runtime, {}));
    const overdue = g.due_at && g.completion !== 'completed' && new Date(g.due_at) < new Date();
    const daysLeft = g.due_at ? Math.ceil((new Date(g.due_at) - Date.now()) / 864e5) : null;
    const label = g.completion === 'completed' ? (g.success === 'failed' ? 'Concluído · Reprovado' : g.success === 'passed' ? 'Concluído · Aprovado' : 'Concluído') : g.completion === 'incomplete' ? 'Em andamento' : 'Não iniciado';
    cards.push(`<article class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div class="flex items-start justify-between gap-3"><div class="min-w-0"><p class="text-[11px] font-semibold uppercase tracking-wider text-brand-600">${esc([g.code, g.category].filter(Boolean).join(' · ') || 'Curso')}</p>
      <h3 class="mt-1 font-bold">${esc(g.title)}</h3><p class="mt-1 text-xs text-slate-500">${label}${g.score != null ? ` · Nota ${Math.round(g.score)}%` : ''}${g.workload_hours ? ` · ${g.workload_hours}h` : ''}</p></div>
      ${g.due_at ? `<span class="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${overdue ? 'bg-rose-100 text-rose-700' : daysLeft <= 7 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}">${overdue ? 'Vencido em ' : 'Prazo '}${fmtDate(g.due_at)}</span>` : ''}</div>
      <div class="mt-4 flex items-center gap-3"><div class="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div class="h-full rounded-full bg-emerald-500" style="width:${ro.progress}%"></div></div><span class="text-xs font-bold tabular-nums">${ro.progress}%</span></div>
      <div class="mt-4 flex justify-end"><a href="${launchUrl(g.id)}" class="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700">${g.completion === 'unknown' ? 'Iniciar curso' : g.completion === 'completed' ? 'Revisar' : 'Continuar'}</a></div></article>`);
  }
  const body = `<p class="text-sm text-slate-500">Olá, <strong>${esc(learnerName(l))}</strong>. Aqui estão seus treinamentos.</p>
  <h2 class="mt-6 text-xs font-semibold uppercase tracking-wider text-slate-500">Meus cursos</h2>
  <div class="mt-3 grid gap-4 md:grid-cols-2">${cards.join('') || '<p class="text-sm text-slate-500">Você ainda não tem cursos.</p>'}</div>
  ${certs.length ? `<h2 class="mt-8 text-xs font-semibold uppercase tracking-wider text-slate-500">Certificados</h2><div class="mt-3 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"><table class="w-full text-left text-sm"><tbody class="divide-y divide-slate-200 dark:divide-slate-800">
    ${certs.map((z) => `<tr><td class="px-5 py-3 font-semibold">${esc(z.title)}</td><td class="px-4 py-3 text-xs text-slate-500">Emitido em ${fmtDate(z.issued_at)}${z.expires_at ? ` · válido até ${fmtDate(z.expires_at)}` : ''}</td><td class="px-5 py-3 text-right"><a class="text-xs font-semibold text-brand-600 hover:underline" href="/cert/${z.code}" target="_blank">Ver certificado</a></td></tr>`).join('')}</tbody></table></div>` : ''}
  ${catalog.length ? `<h2 class="mt-8 text-xs font-semibold uppercase tracking-wider text-slate-500">Catálogo</h2><div class="mt-3 grid gap-4 md:grid-cols-2">${catalog.map((c) => `<form method="post" action="/my/${l.portal_token}/enroll/${c.id}" class="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"><p class="text-[11px] font-semibold uppercase tracking-wider text-brand-600">${esc(c.category || 'Curso')}</p><h3 class="mt-1 font-bold">${esc(c.title)}</h3><p class="mt-1 line-clamp-2 text-xs text-slate-500">${esc(c.description || '')}</p><div class="mt-4 flex justify-end"><button class="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700">Inscrever-me</button></div></form>`).join('')}</div>` : ''}`;
  res.type('html').send(pageShell(brand, 'Meus treinamentos', body, { wide: true }));
}));
r.post('/my/:token/enroll/:cid', wrap(async (req, res) => {
  const l = await one('SELECT * FROM scorm_learners WHERE portal_token=?', req.params.token); if (!l) return res.status(404).send('Portal não encontrado');
  const c = await one("SELECT * FROM scorm_courses WHERE id=? AND status='published' AND visibility='catalog'", req.params.cid); if (!c) return res.status(404).send('Curso indisponível');
  const g = await findOrCreateRegistration(c, l, { source: 'catalog' });
  res.redirect(launchUrl(g.id).replace(BASE_URL, ''));
}));

// ---------- certificado ----------
r.get('/cert/:code', wrap(async (req, res) => {
  const z = await one(`SELECT z.*, c.title, c.workload_hours, c.code course_code, l.first_name, l.last_name, l.email FROM scorm_certificates z JOIN scorm_courses c ON c.id=z.course_id JOIN scorm_learners l ON l.id=z.learner_id WHERE z.code=?`, String(req.params.code).toUpperCase());
  const brand = await C.getBrand();
  if (!z) return res.status(404).type('html').send(pageShell(brand, 'Certificado não encontrado', '<p>Verifique o código informado.</p>'));
  const expired = z.expires_at && new Date(z.expires_at) < new Date();
  res.type('html').send(require('../certificate').certificateHtml(brand, z, expired));
}));

// ---------- páginas de convite ----------
async function inviteState(inv) {
  if (!inv) return { error: 'Convite não encontrado' };
  if (inv.status === 'revoked') return { error: 'Este convite foi revogado' };
  if (inv.type === 'public' && !inv.is_open) return { error: 'Este convite está fechado' };
  if ((inv.due_at || inv.expires_at) && new Date(inv.due_at || inv.expires_at) < new Date() && inv.status !== 'accepted') return { error: 'Este convite expirou' };
  if (inv.type === 'public' && inv.reg_cap) { const n = (await one("SELECT COUNT(*) c FROM scorm_registrations WHERE source='invitation' AND source_id=?", inv.id)).c; if (n >= inv.reg_cap) return { error: 'O limite de inscrições deste convite foi atingido' }; }
  return {};
}
async function acceptInvite(inv, reg) {
  if (inv.status !== 'accepted') {
    await exec("UPDATE scorm_invitations SET status='accepted', accepted_at=? WHERE id=? AND type<>'public'", nowIso(), inv.id);
    if (inv.type !== 'public') await emit('invite.accepted', { invite_id: inv.id, type: inv.type, course_id: inv.course_id, email: inv.email, registration_id: reg.id });
  }
}
r.get('/i/:id', wrap(async (req, res) => {
  const inv = await one('SELECT i.*, c.title, c.description FROM scorm_invitations i JOIN scorm_courses c ON c.id=i.course_id WHERE i.id=?', req.params.id);
  const brand = await C.getBrand(); const st = await inviteState(inv);
  if (st.error) return res.status(410).type('html').send(pageShell(brand, 'Convite', `<p class="text-rose-600">${esc(st.error)}</p>`));
  if (inv.type === 'participant') {
    const reg = await one('SELECT * FROM scorm_registrations WHERE id=?', inv.registration_id);
    if (!reg) return res.status(410).type('html').send(pageShell(brand, 'Convite', '<p>Matrícula não encontrada.</p>'));
    await acceptInvite(inv, reg);
    return res.redirect(launchUrl(reg.id).replace(BASE_URL, ''));
  }
  const input = 'w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800';
  const head = `${inv.message ? `<p class="text-sm">${esc(inv.message)}</p>` : ''}<p class="mt-2 text-xs text-slate-500">Curso: <strong>${esc(inv.title)}</strong>${inv.due_at ? ` · Prazo ${fmtDate(inv.due_at)}` : ''}</p>`;
  if (inv.type === 'test') {
    return res.type('html').send(pageShell(brand, inv.subject || 'Convite para teste', `${head}<form method="post" class="mt-5 space-y-3"><label class="block text-xs font-semibold">Código de acesso</label><input name="code" required autocomplete="off" class="${input} font-mono uppercase"><button class="w-full rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">Iniciar teste</button>${inv.max_attempts ? `<p class="text-center text-xs text-slate-500">Limite de ${inv.max_attempts} tentativa(s)</p>` : ''}</form>`));
  }
  res.type('html').send(pageShell(brand, inv.subject || 'Inscrição no curso', `${head}<form method="post" class="mt-5 space-y-3"><div><label class="mb-1 block text-xs font-semibold">Nome completo</label><input name="fullName" required class="${input}"></div><div><label class="mb-1 block text-xs font-semibold">E-mail</label><input name="email" type="email" required class="${input}"></div><button class="w-full rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">Acessar treinamento</button></form>`));
}));
r.post('/i/:id', express.urlencoded({ extended: true }), wrap(async (req, res) => {
  const inv = await one('SELECT * FROM scorm_invitations WHERE id=?', req.params.id);
  const brand = await C.getBrand(); const st = await inviteState(inv);
  if (st.error) return res.status(410).type('html').send(pageShell(brand, 'Convite', `<p class="text-rose-600">${esc(st.error)}</p>`));
  try {
    if (inv.type === 'test') {
      if (String(req.body.code || '').trim().toUpperCase() !== String(inv.access_code || '').toUpperCase()) return res.status(403).type('html').send(pageShell(brand, 'Código incorreto', `<p>O código informado não confere.</p><p class="mt-4"><a class="text-brand-600 font-semibold" href="/i/${inv.id}">Tentar novamente</a></p>`));
      const reg = await one('SELECT * FROM scorm_registrations WHERE id=?', inv.registration_id);
      await acceptInvite(inv, reg);
      return res.redirect(launchUrl(reg.id, inv.lesson_id).replace(BASE_URL, ''));
    }
    const l = await findOrCreateLearner(req.body);
    const course = await one('SELECT * FROM scorm_courses WHERE id=?', inv.course_id);
    const reg = await findOrCreateRegistration(course, l, { source: 'invitation', sourceId: inv.id, inviteId: inv.id, dueAt: inv.due_at });
    res.redirect(launchUrl(reg.id).replace(BASE_URL, ''));
  } catch (e) { res.status(400).type('html').send(pageShell(brand, 'Convite', `<p class="text-rose-600">${esc(e.message)}</p>`)); }
}));

// ---------- dispatch (roda dentro do LMS do cliente) ----------
r.get('/d/:id/launch', wrap(async (req, res) => {
  const b = await C.getBrand();
  const d = await one('SELECT * FROM scorm_dispatches WHERE id=?', req.params.id);
  if (!d || req.query.sig !== sign('d' + d.id)) return res.status(403).type('html').send(pageShell(b, 'Acesso negado', '<p>Dispatch inválido.</p>'));
  if (!d.enabled) return res.status(403).type('html').send(pageShell(b, 'Indisponível', '<p>Este conteúdo foi desativado pelo fornecedor.</p>'));
  if (d.expires_at && new Date(d.expires_at) < new Date()) return res.status(403).type('html').send(pageShell(b, 'Expirado', '<p>O acesso a este conteúdo expirou.</p>'));
  const hostId = String(req.query.learner_id || 'anonimo').slice(0, 200);
  const [last = '', first = ''] = String(req.query.learner_name || '').split(',').map((x) => x.trim());
  const email = /@/.test(hostId) ? hostId : `${hostId.replace(/[^\w.\-]+/g, '_')}@${d.id.toLowerCase()}.dispatch`;
  const learner = await findOrCreateLearner({ email, firstName: first || last, lastName: first ? last : '' });
  const existing = await one("SELECT * FROM scorm_registrations WHERE course_id=? AND learner_id=? AND source='dispatch' AND source_id=?", d.course_id, learner.id, d.id);
  if (!existing && d.reg_cap) {
    const n = (await one("SELECT COUNT(*) c FROM scorm_registrations WHERE source='dispatch' AND source_id=?", d.id)).c;
    if (n >= d.reg_cap) return res.status(403).type('html').send(pageShell(b, 'Limite atingido', '<p>O limite de matrículas deste conteúdo foi atingido.</p>'));
  }
  const course = await one('SELECT * FROM scorm_courses WHERE id=?', d.course_id);
  const reg = existing || await findOrCreateRegistration(course, learner, { source: 'dispatch', sourceId: d.id });
  await renderPlayer(req, res, reg, { mode: 'dispatch' });
}));

module.exports = { router: r, renderPlayer, gradeQuiz };
