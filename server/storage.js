// Armazenamento dos arquivos dos cursos: Vercel Blob em produção, disco local em desenvolvimento.
const fs = require('fs');
const path = require('path');

const TOKEN = process.env.BLOB_READ_WRITE_TOKEN;
const LOCAL_DIR = path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'blob');
const MIME = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', js: 'application/javascript', mjs: 'application/javascript', css: 'text/css', json: 'application/json',
  xml: 'application/xml', xsd: 'application/xml', txt: 'text/plain; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', ico: 'image/x-icon', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', vtt: 'text/vtt',
  pdf: 'application/pdf', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', eot: 'application/vnd.ms-fontobject', swf: 'application/x-shockwave-flash', zip: 'application/zip',
};
const mimeOf = (p) => MIME[String(p).split('?')[0].split('.').pop().toLowerCase()] || 'application/octet-stream';
const isBlob = !!TOKEN;

// URL pública base do store: https://<storeId>.public.blob.vercel-storage.com
function baseUrl() {
  if (process.env.BLOB_BASE_URL) return process.env.BLOB_BASE_URL.replace(/\/$/, '');
  const m = /^vercel_blob_rw_([^_]+)_/.exec(TOKEN || '');
  return m ? `https://${m[1].toLowerCase()}.public.blob.vercel-storage.com` : null;
}
const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');
const publicUrl = (pathname) => (isBlob ? `${baseUrl()}/${encodePath(pathname)}` : null);

async function putFile(pathname, buf) {
  if (isBlob) {
    const { put } = require('@vercel/blob');
    await put(pathname, buf, { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: mimeOf(pathname), cacheControlMaxAge: 3600, token: TOKEN });
    return;
  }
  const f = path.join(LOCAL_DIR, pathname);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, buf);
}

// Envia uma pasta inteira (recursivo) com concorrência limitada
async function putDir(dir, prefix, concurrency = 12) {
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else files.push(p); } };
  walk(dir);
  let i = 0;
  const worker = async () => { while (i < files.length) { const f = files[i++]; const rel = path.relative(dir, f).split(path.sep).join('/'); await putFile(`${prefix}/${rel}`, fs.readFileSync(f)); } };
  await Promise.all(Array.from({ length: Math.min(concurrency, files.length || 1) }, worker));
  return files.length;
}

async function listPrefix(prefix) {
  if (isBlob) {
    const { list } = require('@vercel/blob');
    const out = []; let cursor;
    do { const r = await list({ prefix, cursor, limit: 1000, token: TOKEN }); out.push(...r.blobs.map((b) => ({ pathname: b.pathname, url: b.url }))); cursor = r.hasMore ? r.cursor : null; } while (cursor);
    return out;
  }
  const root = path.join(LOCAL_DIR, prefix); const out = [];
  if (!fs.existsSync(root)) return out;
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out.push({ pathname: path.relative(LOCAL_DIR, p).split(path.sep).join('/'), file: p }); } };
  walk(root);
  return out;
}

async function deletePrefix(prefix) {
  if (isBlob) {
    const { del } = require('@vercel/blob');
    const items = await listPrefix(prefix);
    for (let k = 0; k < items.length; k += 500) await del(items.slice(k, k + 500).map((b) => b.url), { token: TOKEN });
    return;
  }
  fs.rmSync(path.join(LOCAL_DIR, prefix), { recursive: true, force: true });
}

async function readFile(pathname) {
  if (isBlob) {
    const r = await fetch(publicUrl(pathname));
    if (!r.ok) { const e = new Error('Arquivo não encontrado'); e.status = 404; throw e; }
    return Buffer.from(await r.arrayBuffer());
  }
  const f = path.join(LOCAL_DIR, pathname);
  if (!f.startsWith(LOCAL_DIR) || !fs.existsSync(f)) { const e = new Error('Arquivo não encontrado'); e.status = 404; throw e; }
  return fs.readFileSync(f);
}

// Serve um arquivo de curso. HTML é entregue na mesma origem (a API SCORM precisa disso);
// os demais arquivos são redirecionados para o CDN do Blob.
async function serve(res, pathname) {
  const type = mimeOf(pathname);
  if (isBlob && !type.startsWith('text/html')) return res.redirect(302, publicUrl(pathname));
  const buf = await readFile(pathname);
  res.set('Cache-Control', type.startsWith('text/html') ? 'no-cache' : 'public, max-age=3600').type(type).send(buf);
}

module.exports = { isBlob, putFile, putDir, listPrefix, deletePrefix, readFile, serve, publicUrl, baseUrl, mimeOf, TOKEN };
