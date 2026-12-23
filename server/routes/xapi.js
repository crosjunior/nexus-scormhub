// LRS xAPI (statements, state, cmi5 fetch) e API REST v2 (Basic Auth appId:secret).
const express = require('express');
const crypto = require('crypto');
const C = require('../core');
const L = require('../lms');
const { wrap, auth, R, upload } = require('../http');
const { storeStatement } = require('../xapi-helpers');
const { parseIsoDuration } = require('../scorm/rollup');
const { one, many, exec, json, nowIso, sign, launchUrl, findOrCreateLearner, findOrCreateRegistration } = C;

async function xapiAuth(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Basic ')) return null;
  const [u, ...rest] = Buffer.from(h.slice(6), 'base64').toString().split(':');
  const p = rest.join(':');
  if (u === 'reg') { const [rid, tok] = p.split(':'); if (tok === sign('x' + rid)) { const g = await one('SELECT * FROM scorm_registrations WHERE id=?', rid); return g ? { appId: g.app_id, reg: g } : null; } return null; }
  const a = await one('SELECT * FROM scorm_apps WHERE id=? AND secret=?', u, p);
  return a ? { appId: a.id } : null;
}
const findReg = async (k) => (k ? one('SELECT * FROM scorm_registrations WHERE id=? OR registration_uuid=?', k, k) : null);

// Statement → estado da aula (xAPI/cmi5): moveOn, conclusão, aprovação, nota e tempo
async function trackFromStatement(xauth, s) {
  const reg = xauth.reg || await findReg(s.context?.registration);
  if (!reg) return;
  const course = await L.loadCourse(reg.course_id); if (!course) return;
  const tracked = course.lessons.filter((l) => l.type === 'xapi' || l.type === 'cmi5');
  const lesson = tracked.find((l) => l.sco && (l.sco.id === s.object?.id || l.sco.activityId === s.object?.id || l.sco.href === s.object?.id)) || (tracked.length === 1 ? tracked[0] : null);
  if (!lesson) return;
  const verb = (s.verb?.id || '').split('/').pop();
  const d = { ...(json(reg.runtime, {})[lesson.id] || { cmi: {}, totalSeconds: 0 }) };
  if (verb === 'completed') d.completion = 'completed';
  if (verb === 'passed' || verb === 'failed') { d.success = verb; if (lesson.type === 'xapi') d.completion = 'completed'; }
  if (s.result?.score?.scaled != null) d.score = s.result.score.scaled * 100;
  if (s.result?.duration && ['terminated', 'exited', 'suspended'].includes(verb)) d.totalSeconds = (d.totalSeconds || 0) + parseIsoDuration(s.result.duration);
  if (['launched', 'initialized', 'attempted'].includes(verb) && !d.completion) d.completion = 'incomplete';
  await L.setLessonState(reg, course, lesson.id, d);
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
  res.json({ statements: rows.map((x) => JSON.parse(x.body)), more: '' });
}));
const stateKey = (q) => [q.activityId, q.agent, q.registration || '', q.stateId].join('|');
xapi.get('/activities/state', wrap(async (req, res) => {
  if (req.query.stateId === 'LMS.LaunchData' && req.query.registration) {
    const reg = await findReg(req.query.registration);
    const c = reg && await L.loadCourse(reg.course_id);
    const lesson = c?.lessons.find((l) => l.sco && l.sco.id === req.query.activityId);
    if (lesson) {
      const au = lesson.sco;
      const portal = (await one('SELECT portal_token FROM scorm_learners WHERE id=?', reg.learner_id)).portal_token;
      return res.json({ contextTemplate: { contextActivities: { grouping: [{ id: c.id }] }, extensions: { 'https://w3id.org/xapi/cmi5/context/extensions/sessionid': crypto.randomUUID() } }, launchMode: 'Normal', moveOn: au.moveOn || 'NotApplicable', ...(au.masteryScore != null ? { masteryScore: au.masteryScore } : {}), returnURL: `/my/${portal}` });
    }
  }
  const x = await one('SELECT * FROM scorm_xapi_state WHERE k=?', stateKey(req.query));
  if (!x) return res.status(404).end();
  res.type(x.ctype || 'application/json').send(x.body);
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

// ---------- API REST v2 ----------
const v2 = express.Router();
v2.use(wrap(async (req, res, next) => { const a = await xapiAuth(req); if (!a || a.reg) return res.status(401).json({ error: 'Use Basic Auth com appId:secretKey' }); req.appId = a.appId; next(); }));
v2.get('/ping', (req, res) => res.json({ apiMessage: 'pong', currentTime: nowIso() }));
v2.get('/courses', wrap(async (req, res) => res.json({ courses: await many('SELECT id,title,code,category,status,use_modules,passing_score,created_at,updated_at FROM scorm_courses WHERE app_id=?', req.appId) })));
v2.get('/courses/:id', wrap(async (req, res) => { const c = await L.loadCourse(req.params.id); if (!c || c.app_id !== req.appId) return res.status(404).json({ error: 'Não encontrado' }); res.json(c); }));
v2.post('/courses/importJobs/upload', upload.single('file'), wrap(async (req, res) => res.json(await L.importWithDestination(req.file.path, req.query.courseId ? { mode: 'existing', courseId: req.query.courseId } : { mode: 'new', title: req.query.title }, 'API'))));
v2.delete('/courses/:id', wrap(async (req, res) => { await exec('DELETE FROM scorm_courses WHERE id=? AND app_id=?', req.params.id, req.appId); res.status(204).end(); }));
v2.get('/registrations', wrap(async (req, res) => res.json({ registrations: await many(`SELECT r.id,r.registration_uuid "registrationId",r.course_id "courseId",l.email "learnerId",r.completion "registrationCompletion",r.success "registrationSuccess",r.score,r.total_seconds "totalSecondsTracked",r.attempt_number "attempt",r.first_access "firstAccessDate",r.last_access "lastAccessDate",r.completed_at "completedDate" FROM scorm_registrations r JOIN scorm_learners l ON l.id=r.learner_id WHERE r.app_id=? ${req.query.courseId ? 'AND r.course_id=?' : ''} AND r.is_sandbox=0`, req.appId, ...(req.query.courseId ? [req.query.courseId] : [])) })));
v2.post('/registrations', wrap(async (req, res) => {
  const c = await one('SELECT * FROM scorm_courses WHERE id=?', req.body.courseId); if (!c || c.app_id !== req.appId) throw new Error('Curso não encontrado');
  const l = await findOrCreateLearner({ email: req.body.learner?.id || req.body.learner?.email, firstName: req.body.learner?.firstName, lastName: req.body.learner?.lastName });
  const g = await findOrCreateRegistration(c, l, { source: 'api', dueAt: req.body.dueAt || null }); res.json({ id: g.id, registrationId: g.registration_uuid, launchLink: launchUrl(g.id) });
}));
v2.get('/registrations/:id', wrap(async (req, res) => { const g = await one('SELECT id,registration_uuid,course_id,completion,success,score,total_seconds,attempt_number,runtime FROM scorm_registrations WHERE id=? AND app_id=?', req.params.id, req.appId); if (!g) return res.status(404).end(); res.json({ ...g, runtime: json(g.runtime, {}) }); }));
v2.post('/registrations/:id/launchLink', (req, res) => res.json({ launchLink: launchUrl(req.params.id) + (req.body.redirectOnExitUrl ? '&return=' + encodeURIComponent(req.body.redirectOnExitUrl) : '') }));
v2.delete('/registrations/:id', wrap(async (req, res) => { await exec('DELETE FROM scorm_registrations WHERE id=? AND app_id=?', req.params.id, req.appId); res.status(204).end(); }));

const r = express.Router();
r.use('/xapi', xapi);
r.use('/api/v2', v2);
r.get('/api/statements', ...R('lrs', async (req, res) => res.json((await many('SELECT body FROM scorm_statements ORDER BY stored DESC LIMIT ?', Math.min(Number(req.query.limit) || 100, 500))).map((x) => JSON.parse(x.body)))));
module.exports = { router: r };
