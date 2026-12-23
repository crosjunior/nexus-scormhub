// Gestão: autenticação, painel, busca global, convites, avaliações, relatórios, auditoria,
// configurações (marca, usuários/papéis, e-mail, webhooks, acessibilidade), aplicações/API, Estúdio IA.
const express = require('express');
const crypto = require('crypto');
const C = require('../core');
const L = require('../lms');
const storage = require('../storage');
const { R, wrap, auth, sendCsv, notFound } = require('../http');
const { PROVIDERS, listModels, testConnection } = require('../ai/providers');
const { generateOutline, refineSection } = require('../ai/generator');
const { buildPackage } = require('../ai/packager');
const { one, many, exec, id, json, nowIso, logEvent, emit, learnerName, launchUrl, findOrCreateLearner, findOrCreateRegistration, BASE_URL, ROLES, can, hashPassword, verifyPassword } = C;

const r = express.Router();
const B = (cond) => `SUM(CASE WHEN ${cond} THEN 1 ELSE 0 END)`;

// ---------- autenticação ----------
r.post('/api/auth/login', wrap(async (req, res) => {
  const u = await one('SELECT * FROM scorm_users WHERE email=?', String(req.body.email || '').toLowerCase().trim());
  if (!u || !verifyPassword(String(req.body.password || ''), u.password)) return res.status(401).json({ error: 'E-mail ou senha inválidos' });
  const token = crypto.randomBytes(32).toString('base64url');
  await exec('INSERT INTO scorm_sessions (token,user_id) VALUES (?,?)', token, u.id);
  res.cookie('sh_session', token, { httpOnly: true, sameSite: 'lax', secure: BASE_URL.startsWith('https'), maxAge: 30 * 864e5 });
  await logEvent('auth', `Login de ${u.name}`, { user: u.name });
  res.json({ ok: true });
}));
r.post('/api/auth/logout', wrap(async (req, res) => { await exec('DELETE FROM scorm_sessions WHERE token=?', req.cookies.sh_session || ''); res.clearCookie('sh_session'); res.json({ ok: true }); }));
r.get('/api/auth/me', ...R(null, async (req, res) => {
  const perms = ROLES[req.user.role]?.perms || [];
  res.json({ ...req.user, roleLabel: ROLES[req.user.role]?.label || req.user.role, perms, brand: await C.getBrand(), uploads: storage.isBlob ? 'blob' : 'multipart', roles: Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, v.label])) });
}));
r.put('/api/auth/prefs', ...R(null, async (req, res) => {
  const prefs = { ...(req.user.prefs || {}), ...(req.body || {}) };
  await exec('UPDATE scorm_users SET prefs=? WHERE id=?', JSON.stringify(prefs), req.user.id);
  res.json(prefs);
}));
r.put('/api/users/me/password', ...R(null, async (req, res) => {
  const u = await one('SELECT * FROM scorm_users WHERE id=?', req.user.id);
  if (!verifyPassword(req.body.current || '', u.password)) throw new Error('Senha atual incorreta');
  if (!req.body.password || req.body.password.length < 8) throw new Error('A nova senha precisa ter ao menos 8 caracteres');
  await exec('UPDATE scorm_users SET password=? WHERE id=?', hashPassword(req.body.password), u.id); res.json({ ok: true });
}));
r.get('/api/brand', wrap(async (req, res) => res.json(await C.getBrand())));
r.get('/api/health', wrap(async (req, res) => res.json({ ok: true, db: (await one('SELECT 1 AS ok')).ok === 1, storage: storage.isBlob ? 'blob' : 'local', time: nowIso() })));

// ---------- painel ----------
r.get('/api/dashboard', ...R(null, async (req, res) => {
  const k = await one(`SELECT (SELECT COUNT(*) FROM scorm_courses) courses, (SELECT COUNT(*) FROM scorm_courses WHERE status='published') published,
    (SELECT COUNT(*) FROM scorm_learners WHERE archived=0) learners,
    (SELECT COUNT(*) FROM scorm_registrations WHERE is_sandbox=0) regs,
    (SELECT ${B("completion='completed'")} FROM scorm_registrations WHERE is_sandbox=0) completed,
    (SELECT AVG(score) FROM scorm_registrations WHERE is_sandbox=0 AND score IS NOT NULL) avg_score,
    (SELECT COUNT(*) FROM scorm_assessments WHERE status='pending') pending_reviews,
    (SELECT COUNT(*) FROM scorm_invitations WHERE type<>'public' AND status='pending') pending_invites,
    (SELECT COUNT(*) FROM scorm_registrations WHERE is_sandbox=0 AND due_at IS NOT NULL AND due_at < ? AND completion<>'completed') overdue,
    (SELECT COUNT(*) FROM scorm_lessons WHERE type IN ('scorm12','scorm2004','cmi5','xapi')) packages_lessons`, nowIso());
  const in30 = new Date(Date.now() + 30 * 864e5).toISOString();
  const expiring = await many(`SELECT z.code,z.expires_at,c.title,l.first_name,l.last_name,l.email FROM scorm_certificates z JOIN scorm_courses c ON c.id=z.course_id JOIN scorm_learners l ON l.id=z.learner_id WHERE z.expires_at IS NOT NULL AND z.expires_at BETWEEN ? AND ? ORDER BY z.expires_at LIMIT 8`, nowIso(), in30);
  const recentCourses = await many(`SELECT c.id,c.title,c.code,c.category,c.status,c.updated_at,(SELECT COUNT(*) FROM scorm_lessons l WHERE l.course_id=c.id) lessons,(SELECT string_agg(DISTINCT l.type, ',') FROM scorm_lessons l WHERE l.course_id=c.id) types,
      (SELECT COUNT(*) FROM scorm_registrations g WHERE g.course_id=c.id AND g.is_sandbox=0) regs,(SELECT ${B("g.completion='completed'")} FROM scorm_registrations g WHERE g.course_id=c.id AND g.is_sandbox=0) completed
    FROM scorm_courses c ORDER BY c.updated_at DESC LIMIT 6`);
  const reviews = await many(`SELECT a.id,a.kind,a.created_at,c.title course,s.title lesson,l.first_name,l.last_name,l.email FROM scorm_assessments a JOIN scorm_courses c ON c.id=a.course_id LEFT JOIN scorm_lessons s ON s.id=a.lesson_id JOIN scorm_learners l ON l.id=a.learner_id WHERE a.status='pending' ORDER BY a.created_at LIMIT 6`);
  const since = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
  const activity = await many("SELECT substr(launched_at,1,10) AS day, COUNT(*) n FROM scorm_launches WHERE launched_at >= ? GROUP BY 1 ORDER BY 1", since);
  const events = await many('SELECT id,type,message,user_name,created_at FROM scorm_events ORDER BY id DESC LIMIT 8');
  res.json({ kpis: k, expiring, recentCourses: recentCourses.map((c) => ({ ...c, types: (c.types || '').split(',').filter(Boolean) })), reviews, activity, events });
}));

// ---------- busca global (Ctrl+K) ----------
r.get('/api/search', ...R(null, async (req, res) => {
  const q = String(req.query.q || '').trim(); if (q.length < 2) return res.json([]);
  const like = `%${q}%`;
  const out = [];
  if (can(req.user, 'courses.read')) {
    for (const c of await many('SELECT id,title,code,category FROM scorm_courses WHERE title ILIKE ? OR code ILIKE ? OR category ILIKE ? LIMIT 6', like, like, like)) out.push({ kind: 'Curso', title: c.title, sub: [c.code, c.category].filter(Boolean).join(' · '), to: `/app/courses/${c.id}` });
    for (const l of await many('SELECT l.id,l.title,l.type,l.course_id,c.title course FROM scorm_lessons l JOIN scorm_courses c ON c.id=l.course_id WHERE l.title ILIKE ? LIMIT 6', like)) out.push({ kind: 'Aula', title: l.title, sub: `${L.LESSON_TYPES[l.type]} · ${l.course}`, to: `/app/courses/${l.course_id}` });
  }
  if (can(req.user, 'people.read')) for (const l of await many("SELECT id,email,first_name,last_name,department FROM scorm_learners WHERE email ILIKE ? OR first_name ILIKE ? OR last_name ILIKE ? OR (first_name || ' ' || last_name) ILIKE ? LIMIT 6", like, like, like, like)) out.push({ kind: 'Participante', title: learnerName(l), sub: [l.email, l.department].filter(Boolean).join(' · '), to: `/app/people/${l.id}` });
  if (can(req.user, 'invites')) for (const i of await many("SELECT i.id,i.email,i.recipient_name,c.title FROM scorm_invitations i JOIN scorm_courses c ON c.id=i.course_id WHERE i.email ILIKE ? OR i.recipient_name ILIKE ? LIMIT 4", like, like)) out.push({ kind: 'Convite', title: i.recipient_name || i.email, sub: i.title, to: '/app/invites' });
  res.json(out);
}));

// ---------- convites ----------
const inviteStatus = (i) => (i.status === 'revoked' ? 'revoked' : i.status === 'accepted' ? 'accepted' : (i.due_at || i.expires_at) && new Date(i.due_at || i.expires_at) < new Date() ? 'expired' : 'pending');
const genCode = () => Array.from(crypto.randomBytes(6)).map((b) => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join('');
async function sendInvite(inv) {
  const brand = await C.getBrand();
  const c = await one('SELECT title FROM scorm_courses WHERE id=?', inv.course_id);
  const url = `${BASE_URL}/i/${inv.id}`;
  const isTest = inv.type === 'test';
  const lesson = isTest && inv.lesson_id ? await one('SELECT title FROM scorm_lessons WHERE id=?', inv.lesson_id) : null;
  const body = `<p>Olá${inv.recipient_name ? ', ' + C.esc(inv.recipient_name.split(' ')[0]) : ''}!</p><p>${C.esc(inv.message || (isTest ? `Você foi convidado(a) para realizar o teste${lesson ? ` <strong>${C.esc(lesson.title)}</strong>` : ''} do curso <strong>${C.esc(c.title)}</strong>.` : `Você foi convidado(a) para o curso <strong>${C.esc(c.title)}</strong>.`))}</p>
    ${inv.due_at ? `<p>Prazo: <strong>${new Date(inv.due_at).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</strong></p>` : ''}
    ${isTest ? `<p>Código de acesso: <strong style="font-family:monospace;font-size:18px;letter-spacing:2px">${inv.access_code}</strong>${inv.max_attempts ? ` · ${inv.max_attempts} tentativa(s)` : ''}</p>` : ''}`;
  const result = await C.sendMail({ to: inv.email, subject: inv.subject || (isTest ? `Convite para teste: ${c.title}` : `Convite: ${c.title}`), html: C.mailLayout(brand, isTest ? 'Convite para teste' : 'Convite para curso', body, url, isTest ? 'Iniciar teste' : 'Acessar curso') });
  await exec('UPDATE scorm_invitations SET sent_count=sent_count+1, last_sent_at=? WHERE id=?', nowIso(), inv.id);
  return { ...result, url };
}
r.get('/api/invitations', ...R('invites', async (req, res) => {
  const { type = '', status = '', courseId = '', q = '' } = req.query;
  let where = '1=1'; const args = [];
  if (type) { where += ' AND i.type=?'; args.push(type); }
  if (courseId) { where += ' AND i.course_id=?'; args.push(courseId); }
  if (q) { where += ' AND (i.email ILIKE ? OR i.recipient_name ILIKE ? OR c.title ILIKE ?)'; args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const rows = await many(`SELECT i.*, c.title course_title, s.title lesson_title, (SELECT COUNT(*) FROM scorm_registrations g WHERE g.source='invitation' AND g.source_id=i.id) regs,
      g.completion, g.success, g.score
    FROM scorm_invitations i JOIN scorm_courses c ON c.id=i.course_id LEFT JOIN scorm_lessons s ON s.id=i.lesson_id LEFT JOIN scorm_registrations g ON g.id=i.registration_id WHERE ${where} ORDER BY i.created_at DESC LIMIT 1000`, ...args);
  const out = rows.map((i) => ({ ...i, computed_status: i.type === 'public' ? (i.is_open ? 'open' : 'closed') : inviteStatus(i), url: `${BASE_URL}/i/${i.id}`, tags: json(i.tags, []) }));
  res.json(status ? out.filter((i) => i.computed_status === status) : out);
}));
r.post('/api/invitations', ...R('invites', async (req, res) => {
  const b = req.body;
  const course = await one('SELECT * FROM scorm_courses WHERE id=?', b.courseId); if (!course) throw notFound('Escolha o curso');
  const type = ['participant', 'test', 'public'].includes(b.type) ? b.type : 'participant';
  if (type === 'test') { const l = await one('SELECT * FROM scorm_lessons WHERE id=? AND course_id=?', b.lessonId, course.id); if (!l) throw new Error('Escolha a avaliação (aula) do curso'); }
  if (type === 'public') {
    const iid = id('I');
    await exec('INSERT INTO scorm_invitations (id,course_id,subject,message,is_public,is_open,reg_cap,expires_at,type,status) VALUES (?,?,?,?,1,1,?,?,?,?)', iid, course.id, b.subject || course.title, b.message || '', Number(b.regCap || 0), b.dueAt || null, 'public', 'pending');
    await logEvent('invite', `Link público criado para '${course.title}'`, { courseId: course.id, user: req.user.name });
    return res.json([{ id: iid, url: `${BASE_URL}/i/${iid}` }]);
  }
  // Lista de destinatários: "Nome <email>", "email;nome" ou só e-mail, um por linha
  const recips = (b.recipients || []).length ? b.recipients : String(b.emails || '').split(/[\n,]+/).map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = /^(.*?)<([^>]+)>$/.exec(s); if (m) return { name: m[1].trim(), email: m[2].trim() };
    const [e, n = ''] = s.split(/[;\t]/).map((x) => x.trim()); return { email: e, name: n };
  });
  if (!recips.length) throw new Error('Informe ao menos um destinatário');
  if (recips.length > 500) throw new Error('Máximo de 500 destinatários por vez');
  const out = [];
  for (const rc of recips) {
    const learner = await findOrCreateLearner({ email: rc.email, fullName: rc.name });
    const iid = id('I');
    // Teste: matrícula separada por convite (tentativas e código próprios). Participante: matrícula única no curso.
    const reg = await findOrCreateRegistration(course, learner, { source: 'invitation', sourceId: type === 'test' ? iid : null, inviteId: iid, dueAt: b.dueAt || null });
    if (type === 'participant' && !reg.invite_id) await exec('UPDATE scorm_registrations SET invite_id=? WHERE id=?', iid, reg.id);
    await exec(`INSERT INTO scorm_invitations (id,course_id,subject,message,is_public,is_open,type,recipient_name,email,learner_id,lesson_id,due_at,max_attempts,access_code,status,registration_id)
      VALUES (?,?,?,?,0,1,?,?,?,?,?,?,?,?,?,?)`, iid, course.id, b.subject || '', b.message || '', type, rc.name || learnerName(learner), learner.email, learner.id, type === 'test' ? b.lessonId : null,
      b.dueAt || null, Number(b.maxAttempts || 0), type === 'test' ? genCode() : null, 'pending', reg.id);
    if (type === 'test' && b.maxAttempts) await exec('UPDATE scorm_lessons SET max_attempts=GREATEST(max_attempts,0) WHERE id=?', b.lessonId);
    const inv = await one('SELECT * FROM scorm_invitations WHERE id=?', iid);
    const sent = b.send === false ? { sent: false, reason: 'Envio manual' } : await sendInvite(inv);
    out.push({ id: iid, email: learner.email, name: inv.recipient_name, url: `${BASE_URL}/i/${iid}`, code: inv.access_code, ...sent });
  }
  await logEvent('invite', `${out.length} convite(s) de ${type === 'test' ? 'teste' : 'participante'} para '${course.title}'`, { courseId: course.id, user: req.user.name });
  res.json(out);
}));
r.post('/api/invitations/:id/resend', ...R('invites', async (req, res) => {
  const inv = await one('SELECT * FROM scorm_invitations WHERE id=?', req.params.id); if (!inv || inv.type === 'public') throw notFound();
  if (inv.status === 'revoked') throw new Error('Convite revogado — reative antes de reenviar');
  if (req.body.newCode && inv.type === 'test') await exec('UPDATE scorm_invitations SET access_code=? WHERE id=?', genCode(), inv.id);
  if (req.body.dueAt) { await exec('UPDATE scorm_invitations SET due_at=? WHERE id=?', req.body.dueAt, inv.id); await exec('UPDATE scorm_registrations SET due_at=? WHERE id=?', req.body.dueAt, inv.registration_id); }
  res.json(await sendInvite(await one('SELECT * FROM scorm_invitations WHERE id=?', inv.id)));
}));
r.post('/api/invitations/:id/revoke', ...R('invites', async (req, res) => {
  const inv = await one('SELECT * FROM scorm_invitations WHERE id=?', req.params.id); if (!inv) throw notFound();
  const st = req.body.restore ? (inv.accepted_at ? 'accepted' : 'pending') : 'revoked';
  await exec('UPDATE scorm_invitations SET status=?, is_open=? WHERE id=?', st, st === 'revoked' ? 0 : 1, inv.id);
  await logEvent('invite', `Convite ${st === 'revoked' ? 'revogado' : 'reativado'}: ${inv.email || inv.subject}`, { courseId: inv.course_id, user: req.user.name });
  res.json({ ok: true });
}));
r.put('/api/invitations/:id', ...R('invites', async (req, res) => {
  const b = req.body;
  await exec('UPDATE scorm_invitations SET is_open=COALESCE(?::int,is_open), reg_cap=COALESCE(?::int,reg_cap), subject=COALESCE(?,subject), message=COALESCE(?,message), due_at=COALESCE(?,due_at), max_attempts=COALESCE(?::int,max_attempts) WHERE id=?',
    b.isOpen == null ? null : Number(b.isOpen), b.regCap ?? null, b.subject ?? null, b.message ?? null, b.dueAt ?? null, b.maxAttempts ?? null, req.params.id);
  res.json({ ok: true });
}));
r.delete('/api/invitations/:id', ...R('invites', async (req, res) => { await exec('DELETE FROM scorm_invitations WHERE id=?', req.params.id); res.json({ ok: true }); }));
r.get('/api/invitations.csv', ...R('invites', async (req, res) => {
  const rows = await many("SELECT i.type tipo, i.recipient_name nome, i.email, c.title curso, s.title avaliacao, i.access_code codigo, i.due_at prazo, i.max_attempts tentativas, i.status situacao, i.sent_count envios, i.last_sent_at ultimo_envio, i.accepted_at aceito_em FROM scorm_invitations i JOIN scorm_courses c ON c.id=i.course_id LEFT JOIN scorm_lessons s ON s.id=i.lesson_id WHERE i.type<>'public' ORDER BY i.created_at DESC");
  sendCsv(res, 'convites.csv', rows.map((x) => ({ ...x, situacao: inviteStatus({ ...x, status: x.situacao, due_at: x.prazo }) })));
}));

// ---------- avaliações (fila de correção) ----------
r.get('/api/assessments', ...R('assessments', async (req, res) => {
  const { status = 'pending', courseId = '', q = '' } = req.query;
  let where = '1=1'; const args = [];
  if (status && status !== 'all') { where += ' AND a.status=?'; args.push(status); }
  if (courseId) { where += ' AND a.course_id=?'; args.push(courseId); }
  if (q) { where += ' AND (l.email ILIKE ? OR l.first_name ILIKE ? OR l.last_name ILIKE ?)'; args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const rows = await many(`SELECT a.*, c.title course_title, c.passing_score, s.title lesson_title, s.type lesson_type, l.email, l.first_name, l.last_name
    FROM scorm_assessments a JOIN scorm_courses c ON c.id=a.course_id LEFT JOIN scorm_lessons s ON s.id=a.lesson_id JOIN scorm_learners l ON l.id=a.learner_id WHERE ${where} ORDER BY a.created_at ${status === 'pending' ? 'ASC' : 'DESC'} LIMIT 500`, ...args);
  const counts = Object.fromEntries((await many('SELECT status, COUNT(*) n FROM scorm_assessments GROUP BY status')).map((x) => [x.status, x.n]));
  res.json({ counts, items: rows.map((a) => ({ ...a, submission: json(a.submission, {}), history: json(a.history, []) })) });
}));
r.get('/api/assessments/:id', ...R('assessments', async (req, res) => {
  const a = await one(`SELECT a.*, c.title course_title, c.passing_score, s.title lesson_title, s.type lesson_type, s.content lesson_content, l.email, l.first_name, l.last_name FROM scorm_assessments a JOIN scorm_courses c ON c.id=a.course_id LEFT JOIN scorm_lessons s ON s.id=a.lesson_id JOIN scorm_learners l ON l.id=a.learner_id WHERE a.id=?`, req.params.id);
  if (!a) throw notFound('Avaliação não encontrada');
  a.submission = json(a.submission, {}); a.history = json(a.history, []); a.lesson_content = json(a.lesson_content, {});
  // Revisão de tentativas SCORM: interações registradas pela aula
  const reg = await one('SELECT runtime FROM scorm_registrations WHERE id=?', a.registration_id);
  const cmi = json(reg?.runtime, {})[a.lesson_id]?.cmi || {};
  const its = {};
  for (const k in cmi) { const m = /^cmi\.interactions\.(\d+)\.(id|result|learner_response|student_response|correct_responses\.0\.pattern|description|type)$/.exec(k); if (m) (its[m[1]] = its[m[1]] || {})[m[2]] = cmi[k]; }
  a.interactions = Object.values(its);
  res.json(a);
}));
// Lança nota: Aprovado / Reprovado / Em revisão, com feedback; recalcula o curso
r.put('/api/assessments/:id', ...R('assessments', async (req, res) => {
  const a = await one('SELECT * FROM scorm_assessments WHERE id=?', req.params.id); if (!a) throw notFound();
  res.json(await gradeAssessment(a, req.body, req.user));
}));
async function gradeAssessment(a, b, user) {
  const req = { user };
  const score = b.score === '' || b.score == null ? null : Math.max(0, Math.min(100, Number(b.score)));
  const course = await L.loadCourse(a.course_id);
  const passing = Number(b.passing ?? course.passing_score ?? 80);
  const status = ['approved', 'failed', 'review'].includes(b.status) ? b.status : score == null ? 'review' : score >= passing ? 'approved' : 'failed';
  const history = json(a.history, []).concat([{ at: nowIso(), by: req.user.name, from: a.status, to: status, score: a.score, newScore: score }]).slice(-50);
  await exec('UPDATE scorm_assessments SET score=?, status=?, feedback=?, graded_by=?, graded_at=?, history=? WHERE id=?', score, status, String(b.feedback || '').slice(0, 10000), req.user.name, nowIso(), JSON.stringify(history), a.id);
  const reg = await one('SELECT * FROM scorm_registrations WHERE id=?', a.registration_id);
  if (reg && a.lesson_id && status !== 'review') {
    const lesson = course.lessons.find((l) => l.id === a.lesson_id);
    const patch = { score, success: status === 'approved' ? 'passed' : 'failed', completion: 'completed', pending: false };
    if (lesson && L.SCORM_TYPES.includes(lesson.type)) patch.override = { score, success: patch.success, completion: 'completed', by: req.user.name };
    await L.setLessonState(reg, course, a.lesson_id, patch);
  }
  await logEvent('assessment', `Nota lançada (${status === 'approved' ? 'Aprovado' : status === 'failed' ? 'Reprovado' : 'Em revisão'}${score != null ? ', ' + score + '%' : ''}) em '${course.title}'`, { courseId: course.id, learnerId: a.learner_id, user: req.user.name });
  await emit('assessment.graded', { assessment_id: a.id, registration_id: a.registration_id, course_id: course.id, lesson_id: a.lesson_id, score, status, graded_by: req.user.name });
  return { ok: true, status };
}
// Lança nota manual numa aula de uma matrícula (sem submissão prévia: ex. revisão de tentativa SCORM)
r.post('/api/registrations/:id/grade', ...R('assessments', async (req, res) => {
  const reg = await one('SELECT * FROM scorm_registrations WHERE id=?', req.params.id); if (!reg) throw notFound();
  const aid = id('V');
  await exec("INSERT INTO scorm_assessments (id,registration_id,course_id,lesson_id,learner_id,kind,submission,status) VALUES (?,?,?,?,?,'manual','{}','review')", aid, reg.id, reg.course_id, req.body.lessonId, reg.learner_id);
  res.json(await gradeAssessment(await one('SELECT * FROM scorm_assessments WHERE id=?', aid), req.body, req.user));
}));

// ---------- relatórios ----------
function reportFilter(q) {
  let f = 'r.is_sandbox=0'; const args = [];
  if (q.courseId) { f += ' AND r.course_id=?'; args.push(q.courseId); }
  if (q.category) { f += ' AND c.category=?'; args.push(q.category); }
  if (q.from) { f += ' AND r.created_at >= ?'; args.push(q.from); }
  if (q.to) { f += ' AND r.created_at <= ?'; args.push(q.to + 'T23:59:59.999Z'); }
  if (q.department) { f += ' AND l.department=?'; args.push(q.department); }
  if (q.status === 'completed') f += " AND r.completion='completed'";
  if (q.status === 'in_progress') f += " AND r.completion='incomplete'";
  if (q.status === 'not_started') f += " AND r.completion='unknown'";
  if (q.status === 'passed') f += " AND r.success='passed'";
  if (q.status === 'failed') f += " AND r.success='failed'";
  if (q.status === 'overdue') { f += " AND r.due_at IS NOT NULL AND r.due_at < ? AND r.completion<>'completed'"; args.push(nowIso()); }
  if (q.q) { f += ' AND (l.email ILIKE ? OR l.first_name ILIKE ? OR l.last_name ILIKE ?)'; args.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
  return { f, args };
}
const REPORT_FROM = 'scorm_registrations r JOIN scorm_courses c ON c.id=r.course_id JOIN scorm_learners l ON l.id=r.learner_id';
r.get('/api/reports', ...R('reports', async (req, res) => {
  const { f, args } = reportFilter(req.query);
  const k = await one(`SELECT COUNT(*) regs, COUNT(DISTINCT r.learner_id) learners, ${B("r.completion='completed'")} completed, ${B("r.success='passed'")} passed, ${B("r.success='failed'")} failed,
    ${B("r.completion='incomplete'")} in_progress, ${B("r.completion='unknown'")} not_started, AVG(r.score) avg_score, SUM(r.total_seconds) seconds,
    ${B(`r.due_at IS NOT NULL AND r.due_at < '${nowIso()}' AND r.completion<>'completed'`)} overdue FROM ${REPORT_FROM} WHERE ${f}`, ...args);
  k.audit_events = (await one('SELECT COUNT(*) n FROM scorm_events')).n;
  const rows = await many(`SELECT r.id, r.course_id, c.title course, c.passing_score, l.id learner_id, l.email, l.first_name, l.last_name, l.department, r.completion, r.success, r.score, r.total_seconds, r.attempt_number, r.due_at, r.last_access, r.completed_at, r.runtime
    FROM ${REPORT_FROM} WHERE ${f} ORDER BY r.last_access DESC NULLS LAST LIMIT 2000`, ...args);
  const cache = {};
  for (const g of rows) {
    const course = cache[g.course_id] || (cache[g.course_id] = await L.loadCourse(g.course_id, { withPackages: true }));
    const ro = L.rollupFor(course, json(g.runtime, {}));
    g.progress = ro.progress; g.lessonsDone = ro.lessonsDone; g.lessonsTotal = ro.lessonsTotal; delete g.runtime;
    const idle = g.last_access ? (Date.now() - new Date(g.last_access)) / 864e5 : null;
    const daysLeft = g.due_at ? (new Date(g.due_at) - Date.now()) / 864e5 : null;
    g.risk = g.completion === 'completed' ? null : daysLeft != null && daysLeft < 0 ? 'Vencido' : daysLeft != null && daysLeft < 7 && g.progress < 70 ? 'Prazo próximo' : idle != null && idle > 14 ? 'Inativo há 14+ dias' : g.success === 'failed' ? 'Reprovado' : null;
  }
  const byCourse = await many(`SELECT c.id, c.title, COUNT(r.id) regs, ${B("r.completion='completed'")} completed, ${B("r.success='passed'")} passed, AVG(r.score) avg_score FROM ${REPORT_FROM} WHERE ${f} GROUP BY c.id, c.title ORDER BY regs DESC LIMIT 30`, ...args);
  const since = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  const completions = await many(`SELECT substr(r.completed_at,1,10) AS day, COUNT(*) n FROM ${REPORT_FROM} WHERE ${f} AND r.completed_at >= ? GROUP BY 1 ORDER BY 1`, ...args, since);
  const filters = { courses: await many('SELECT id,title FROM scorm_courses ORDER BY title'), categories: (await many("SELECT DISTINCT category FROM scorm_courses WHERE category<>'' ORDER BY 1")).map((x) => x.category), departments: (await many("SELECT DISTINCT department FROM scorm_learners WHERE department<>'' ORDER BY 1")).map((x) => x.department) };
  res.json({ kpis: k, rows, byCourse, completions, filters });
}));
r.get('/api/reports.csv', ...R('reports', async (req, res) => {
  const { f, args } = reportFilter(req.query);
  sendCsv(res, 'relatorio.csv', await many(`SELECT c.title curso, c.code codigo, l.first_name nome, l.last_name sobrenome, l.email, l.department departamento, r.completion conclusao, r.success aprovacao, r.score nota, ROUND((r.total_seconds/60.0)::numeric,1) minutos, r.attempt_number tentativa, r.due_at prazo, r.first_access primeiro_acesso, r.last_access ultimo_acesso, r.completed_at concluido_em, r.registration_uuid registro
    FROM ${REPORT_FROM} WHERE ${f} ORDER BY c.title, l.first_name`, ...args));
}));
r.get('/api/audit', ...R('audit', async (req, res) => {
  const { type = '', q = '', limit = 200 } = req.query;
  let where = '1=1'; const args = [];
  if (type) { where += ' AND type=?'; args.push(type); }
  if (q) { where += ' AND (message ILIKE ? OR user_name ILIKE ?)'; args.push(`%${q}%`, `%${q}%`); }
  res.json(await many(`SELECT * FROM scorm_events WHERE ${where} ORDER BY id DESC LIMIT ?`, ...args, Math.min(Number(limit) || 200, 2000)));
}));
r.get('/api/audit.csv', ...R('audit', async (req, res) => sendCsv(res, 'auditoria.csv', await many('SELECT id, created_at data, type tipo, message mensagem, user_name usuario, course_id curso, learner_id participante, ip FROM scorm_events ORDER BY id DESC LIMIT 20000'))));
r.get('/api/events', ...R(null, async (req, res) => res.json(await many('SELECT * FROM scorm_events ORDER BY id DESC LIMIT ?', Math.min(Number(req.query.limit) || 50, 500)))));

// ---------- configurações ----------
r.get('/api/settings', ...R('settings', async (req, res) => {
  const email = await C.emailConfig();
  const saved = await C.getSetting('email', {});
  res.json({
    brand: await C.getBrand(), baseUrl: BASE_URL, storage: storage.isBlob ? 'Vercel Blob' : 'disco local',
    users: await many('SELECT id,name,email,role,created_at FROM scorm_users ORDER BY id'), roles: Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, v.label])),
    email: { enabled: email.enabled, from: email.from, replyTo: email.replyTo, keySource: saved.key ? 'plataforma' : process.env.RESEND_API_KEY ? 'variável de ambiente' : null },
    lms: await C.getSetting('lms', { defaultPassing: 80, defaultLaunchMode: 'iframe', completionSource: 'content' }),
  });
}));
r.put('/api/settings', ...R('settings', async (req, res) => {
  if (req.body.brand) {
    const b = { ...(await C.getBrand()), ...req.body.brand };
    if (b.color && !/^#[0-9a-f]{6}$/i.test(b.color)) throw new Error('Cor inválida (use #RRGGBB)');
    for (const k of ['logoUrl', 'bannerUrl']) { if (b[k] && !/^(https:\/\/|\/media-file\/)/.test(b[k])) throw new Error('Use um link https:// para a imagem'); b[k] = b[k] ? String(b[k]).slice(0, 1000) : ''; }
    await C.setSetting('brand', b); await logEvent('settings', 'Identidade visual atualizada', { user: req.user.name });
  }
  if (req.body.lms) await C.setSetting('lms', { ...(await C.getSetting('lms', {})), ...req.body.lms });
  if (req.body.email) {
    const cur = await C.getSetting('email', {}); const e = req.body.email;
    if (e.apiKey) cur.key = C.encrypt(String(e.apiKey).trim());
    if (e.clearKey) delete cur.key;
    if (e.from !== undefined) cur.from = String(e.from).trim();
    if (e.replyTo !== undefined) cur.replyTo = String(e.replyTo).trim();
    await C.setSetting('email', cur); await logEvent('settings', 'Configuração de e-mail atualizada', { user: req.user.name });
  }
  res.json({ ok: true });
}));
r.post('/api/settings/email/test', ...R('settings', async (req, res) => {
  const brand = await C.getBrand();
  res.json(await C.sendMail({ to: req.body.to || req.user.email, subject: `Teste de e-mail — ${brand.name}`, html: C.mailLayout(brand, 'Tudo certo!', '<p>O envio de e-mails da plataforma está funcionando.</p>') }));
}));
r.post('/api/users', ...R('settings', async (req, res) => {
  const { name, email, password, role = 'instructor' } = req.body;
  if (!ROLES[role]) throw new Error('Papel inválido');
  if (!email || !password || password.length < 8) throw new Error('Informe e-mail e senha (mín. 8 caracteres)');
  if (await one('SELECT 1 FROM scorm_users WHERE email=?', email.toLowerCase().trim())) throw new Error('Já existe um usuário com este e-mail');
  await exec('INSERT INTO scorm_users (name,email,password,role) VALUES (?,?,?,?)', name || email, email.toLowerCase().trim(), hashPassword(password), role);
  await logEvent('settings', `Usuário criado: ${email} (${ROLES[role].label})`, { user: req.user.name });
  res.json({ ok: true });
}));
r.put('/api/users/:id', ...R('settings', async (req, res) => {
  const uid = Number(req.params.id);
  if (req.body.role) { if (!ROLES[req.body.role]) throw new Error('Papel inválido'); if (uid === req.user.id && req.body.role !== 'admin') throw new Error('Você não pode remover seu próprio acesso de administrador'); await exec('UPDATE scorm_users SET role=? WHERE id=?', req.body.role, uid); }
  if (req.body.name) await exec('UPDATE scorm_users SET name=? WHERE id=?', req.body.name, uid);
  if (req.body.password) { if (req.body.password.length < 8) throw new Error('Senha muito curta'); await exec('UPDATE scorm_users SET password=? WHERE id=?', hashPassword(req.body.password), uid); await exec('DELETE FROM scorm_sessions WHERE user_id=?', uid); }
  await logEvent('settings', `Usuário #${uid} atualizado`, { user: req.user.name });
  res.json({ ok: true });
}));
r.delete('/api/users/:id', ...R('settings', async (req, res) => {
  if (Number(req.params.id) === req.user.id) throw new Error('Você não pode excluir seu próprio usuário');
  await exec('DELETE FROM scorm_users WHERE id=?', Number(req.params.id)); res.json({ ok: true });
}));

// ---------- webhooks ----------
r.get('/api/webhooks', ...R('settings', async (req, res) => {
  const hooks = await many('SELECT * FROM scorm_webhooks ORDER BY created_at');
  for (const h of hooks) { h.events = json(h.events, ['*']); h.deliveries = await many('SELECT id,event,status_code,ok,response,created_at FROM scorm_webhook_deliveries WHERE webhook_id=? ORDER BY id DESC LIMIT 15', h.id); }
  res.json({ events: C.WEBHOOK_EVENTS, hooks });
}));
r.post('/api/webhooks', ...R('settings', async (req, res) => {
  if (!/^https?:\/\//.test(req.body.url || '')) throw new Error('Informe uma URL http(s)');
  const hid = id('W');
  await exec('INSERT INTO scorm_webhooks (id,url,events,secret) VALUES (?,?,?,?)', hid, req.body.url, JSON.stringify(req.body.events?.length ? req.body.events : ['*']), 'whsec_' + crypto.randomBytes(18).toString('hex'));
  res.json(await one('SELECT * FROM scorm_webhooks WHERE id=?', hid));
}));
r.put('/api/webhooks/:id', ...R('settings', async (req, res) => {
  const b = req.body;
  await exec('UPDATE scorm_webhooks SET url=COALESCE(?,url), events=COALESCE(?,events), enabled=COALESCE(?::int,enabled) WHERE id=?', b.url ?? null, b.events ? JSON.stringify(b.events) : null, b.enabled == null ? null : Number(b.enabled), req.params.id);
  if (b.rotate) await exec('UPDATE scorm_webhooks SET secret=? WHERE id=?', 'whsec_' + crypto.randomBytes(18).toString('hex'), req.params.id);
  res.json(await one('SELECT * FROM scorm_webhooks WHERE id=?', req.params.id));
}));
r.delete('/api/webhooks/:id', ...R('settings', async (req, res) => { await exec('DELETE FROM scorm_webhooks WHERE id=?', req.params.id); res.json({ ok: true }); }));
r.post('/api/webhooks/:id/test', ...R('settings', async (req, res) => {
  const h = await one('SELECT * FROM scorm_webhooks WHERE id=?', req.params.id); if (!h) throw notFound();
  res.json(await C.deliver(h, 'ping', { message: 'Teste de webhook', at: nowIso() }));
}));

// ---------- aplicações (chaves de API / xAPI) ----------
r.get('/api/apps', ...R('settings', async (req, res) => {
  const rows = await many('SELECT a.*, (SELECT COUNT(*) FROM scorm_courses c WHERE c.app_id=a.id) courses, (SELECT COUNT(*) FROM scorm_registrations r WHERE r.app_id=a.id) regs FROM scorm_apps a ORDER BY created_at');
  res.json(rows.map((a) => ({ ...a, endpoints: { rest: `${BASE_URL}/api/v2`, xapi: `${BASE_URL}/xapi/` } })));
}));
r.post('/api/apps', ...R('settings', async (req, res) => {
  const aid = C.appKey(); await exec('INSERT INTO scorm_apps (id,name,secret,is_management) VALUES (?,?,?,?)', aid, req.body.name || 'Nova aplicação', crypto.randomBytes(20).toString('hex'), req.body.management ? 1 : 0);
  res.json(await one('SELECT * FROM scorm_apps WHERE id=?', aid));
}));
r.put('/api/apps/:id', ...R('settings', async (req, res) => {
  if (req.body.rotate) await exec('UPDATE scorm_apps SET secret=? WHERE id=?', crypto.randomBytes(20).toString('hex'), req.params.id);
  if (req.body.name) await exec('UPDATE scorm_apps SET name=? WHERE id=?', req.body.name, req.params.id);
  res.json(await one('SELECT * FROM scorm_apps WHERE id=?', req.params.id));
}));
r.delete('/api/apps/:id', ...R('settings', async (req, res) => {
  if ((await one('SELECT COUNT(*) c FROM scorm_courses WHERE app_id=?', req.params.id)).c) throw new Error('A aplicação possui cursos; mova ou exclua-os antes.');
  await exec('DELETE FROM scorm_apps WHERE id=?', req.params.id); res.json({ ok: true });
}));

// ---------- motores de IA ----------
const getAIConfig = () => C.getSetting('ai', {});
const saveAIConfig = (c) => C.setSetting('ai', c);
function providerCfg(conf, pid) {
  const p = PROVIDERS[pid]; if (!p) return null;
  const c = conf.providers?.[pid] || {};
  const apiKey = (c.key && C.decrypt(c.key)) || process.env[p.env] || '';
  return { provider: pid, apiKey, model: c.model || p.model, baseUrl: c.baseUrl || p.baseUrl, keySource: c.key ? 'plataforma' : process.env[p.env] ? 'variável de ambiente' : null };
}
async function resolveAI(override = {}) {
  const conf = await getAIConfig();
  for (const pid of [override.provider, conf.active, ...Object.keys(PROVIDERS)].filter(Boolean)) {
    const c = providerCfg(conf, pid);
    if (c && (c.apiKey || (pid === 'llama' && conf.providers?.llama?.baseUrl && !/llama\.com/.test(c.baseUrl)))) return { ...c, model: override.model || c.model };
    if (override.provider && pid === override.provider) throw new Error(`O provedor ${PROVIDERS[pid]?.label || pid} não está configurado`);
  }
  return null;
}
r.get('/api/ai/providers', ...R('ai', async (req, res) => {
  const conf = await getAIConfig(); const active = await resolveAI().catch(() => null);
  res.json({ active: active?.provider || null, chosen: conf.active || null, providers: Object.entries(PROVIDERS).map(([pid, p]) => {
    const c = providerCfg(conf, pid); const saved = conf.providers?.[pid] || {};
    return { id: pid, label: p.label, keyUrl: p.keyUrl, defaultModel: p.model, defaultBaseUrl: p.baseUrl, editableBaseUrl: !!p.editableBaseUrl || pid === 'openrouter',
      model: c.model, baseUrl: saved.baseUrl || '', configured: !!c.apiKey, keySource: c.keySource, keyHint: c.apiKey ? '••••' + c.apiKey.slice(-4) : '', lastTest: saved.lastTest || null };
  }) });
}));
r.put('/api/ai/providers/:id', ...R('settings', async (req, res) => {
  const pid = req.params.id; if (!PROVIDERS[pid]) throw new Error('Provedor desconhecido');
  const conf = await getAIConfig(); conf.providers = conf.providers || {}; const c = (conf.providers[pid] = conf.providers[pid] || {});
  if (req.body.apiKey) c.key = C.encrypt(String(req.body.apiKey).trim());
  if (req.body.clearKey) delete c.key;
  if (req.body.model !== undefined) c.model = String(req.body.model).trim() || undefined;
  if (req.body.baseUrl !== undefined) c.baseUrl = String(req.body.baseUrl).trim().replace(/\/$/, '') || undefined;
  if (req.body.makeActive) conf.active = pid;
  await saveAIConfig(conf);
  await logEvent('ai', `Configuração de IA atualizada: ${PROVIDERS[pid].label}`, { user: req.user.name });
  res.json({ ok: true });
}));
r.put('/api/ai/active', ...R('settings', async (req, res) => {
  const conf = await getAIConfig(); if (req.body.provider && !PROVIDERS[req.body.provider]) throw new Error('Provedor desconhecido');
  conf.active = req.body.provider || null; await saveAIConfig(conf); res.json({ ok: true });
}));
r.post('/api/ai/providers/:id/test', ...R('settings', async (req, res) => {
  const conf = await getAIConfig(); const cfg = providerCfg(conf, req.params.id); if (!cfg) throw new Error('Provedor desconhecido');
  if (req.body.model) cfg.model = req.body.model;
  let result; try { result = await testConnection(cfg); } catch (e) { result = { ok: false, error: e.message }; }
  conf.providers = conf.providers || {}; conf.providers[req.params.id] = { ...(conf.providers[req.params.id] || {}), lastTest: { ...result, at: nowIso() } };
  await saveAIConfig(conf); res.json(result);
}));
r.get('/api/ai/providers/:id/models', ...R('settings', async (req, res) => {
  const cfg = providerCfg(await getAIConfig(), req.params.id); if (!cfg) throw new Error('Provedor desconhecido');
  res.json(await listModels(cfg));
}));
r.get('/api/ai/jobs', ...R('ai', async (req, res) => res.json((await many('SELECT id,status,course_id,error,created_at,prompt FROM scorm_ai_jobs ORDER BY created_at DESC')).map((j) => ({ ...j, prompt: json(j.prompt, {}) })))));
r.get('/api/ai/jobs/:id', ...R('ai', async (req, res) => { const j = await one('SELECT * FROM scorm_ai_jobs WHERE id=?', req.params.id); if (!j) throw notFound(); res.json({ ...j, prompt: json(j.prompt, {}), outline: json(j.outline, null) }); }));
r.post('/api/ai/generate', ...R('ai', async (req, res) => {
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
r.put('/api/ai/jobs/:id', ...R('ai', async (req, res) => { await exec('UPDATE scorm_ai_jobs SET outline=? WHERE id=?', JSON.stringify(req.body.outline), req.params.id); res.json({ ok: true }); }));
r.delete('/api/ai/jobs/:id', ...R('ai', async (req, res) => { await exec('DELETE FROM scorm_ai_jobs WHERE id=?', req.params.id); res.json({ ok: true }); }));
r.post('/api/ai/refine', ...R('ai', async (req, res) => res.json(await refineSection(req.body.section, req.body.instruction, req.body.context || '', await resolveAI({ provider: req.body.provider || undefined, model: req.body.model || undefined })))));
async function jobPackage(j, body) {
  const outline = json(j.outline, {}); const prompt = json(j.prompt, {});
  const brand = await C.getBrand();
  return { outline, buf: buildPackage(outline, { standard: body.standard || 'scorm12', mastery: body.mastery ?? 70, primary: body.primary || brand.color, accent: body.accent, client: prompt.client }) };
}
// Publica o roteiro como curso (cada seção do roteiro vira uma aula SCORM do pacote)
r.post('/api/ai/jobs/:id/publish', ...R('ai', async (req, res) => {
  const j = await one('SELECT * FROM scorm_ai_jobs WHERE id=?', req.params.id); if (!j) throw new Error('Rascunho não encontrado');
  const { outline, buf } = await jobPackage(j, req.body);
  const f = require('path').join(C.TMP, crypto.randomUUID() + '.zip'); require('fs').writeFileSync(f, buf);
  const existingPkg = j.course_id ? (await one('SELECT package_id FROM scorm_lessons WHERE course_id=? AND package_id IS NOT NULL LIMIT 1', j.course_id))?.package_id : null;
  const dest = existingPkg ? { mode: 'version', packageId: existingPkg } : { mode: 'new', title: outline.title, description: outline.description || '', useModules: req.body.useModules !== false, source: 'ai', passing_score: req.body.mastery ?? 70, category: req.body.category || '', workload_hours: req.body.workload_hours || 0 };
  const out = await L.importWithDestination(f, dest, req.user.name);
  const cid = existingPkg ? j.course_id : out.courseId;
  await exec("UPDATE scorm_ai_jobs SET status='published', course_id=? WHERE id=?", cid, j.id);
  res.json({ courseId: cid, version: out.version });
}));
r.post('/api/ai/jobs/:id/download', ...R('ai', async (req, res) => {
  const j = await one('SELECT * FROM scorm_ai_jobs WHERE id=?', req.params.id); if (!j) throw new Error('Rascunho não encontrado');
  const { outline, buf } = await jobPackage(j, req.body);
  res.set('Content-Disposition', `attachment; filename="${String(outline.title || 'curso').replace(/[^\w\-]+/g, '_')}_${req.body.standard || 'scorm12'}.zip"`).type('application/zip').send(buf);
}));

module.exports = { router: r, resolveAI };
