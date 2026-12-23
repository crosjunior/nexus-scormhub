// Middleware HTTP compartilhado: sessão, RBAC, tratamento de erros, CSV e upload.
const multer = require('multer');
const { one, can, TMP } = require('./core');

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((e) => {
  if (e.status !== 403 && e.status !== 404) console.error(e);
  if (!res.headersSent) res.status(e.status || 400).json({ error: e.message, ...(e.validation ? { validation: e.validation } : {}) });
});
async function currentUser(req) {
  const t = req.cookies?.sh_session;
  if (!t) return null;
  const u = await one('SELECT u.id,u.name,u.email,u.role,u.prefs FROM scorm_sessions s JOIN scorm_users u ON u.id=s.user_id WHERE s.token=?', t);
  if (u) { try { u.prefs = JSON.parse(u.prefs || '{}'); } catch { u.prefs = {}; } }
  return u || null;
}
const auth = wrap(async (req, res, next) => { const u = await currentUser(req); if (!u) return res.status(401).json({ error: 'Não autenticado' }); req.user = u; next(); });
// need('courses') — exige a permissão (leitura aceita 'courses.read' para GET)
const need = (perm) => (req, res, next) => {
  const p = req.method === 'GET' && !perm.includes('.') ? perm + '.read' : perm;
  if (can(req.user, p) || can(req.user, perm)) return next();
  res.status(403).json({ error: 'Seu perfil não tem permissão para esta ação' });
};
const R = (perm, fn) => (perm ? [auth, need(perm), wrap(fn)] : [auth, wrap(fn)]);
function sendCsv(res, name, rows, columns) {
  const cols = columns || (rows.length ? Object.keys(rows[0]) : ['vazio']);
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  res.set('Content-Disposition', `attachment; filename="${name}"`).type('text/csv; charset=utf-8').send('\ufeff' + [cols.join(';'), ...rows.map((r) => cols.map((c) => q(r[c])).join(';'))].join('\n'));
}
const upload = multer({ dest: TMP, limits: { fileSize: Number(process.env.MAX_UPLOAD_MB || 1024) * 1024 * 1024 } });
const notFound = (msg = 'Não encontrado') => Object.assign(new Error(msg), { status: 404 });
module.exports = { wrap, auth, need, R, currentUser, sendCsv, upload, notFound };
