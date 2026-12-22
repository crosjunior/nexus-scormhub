// ScormHub — front-end administrativo (React). Rotas sob /app.
import React, { useEffect, useState, useCallback, useRef, createContext, useContext } from 'react';
import { createRoot } from 'react-dom/client';
import { upload as blobUpload } from '@vercel/blob/client';

// ---------------- infraestrutura ----------------
async function api(path, opts = {}) {
  const isForm = opts.body instanceof FormData;
  const r = await fetch(path, { credentials: 'same-origin', ...opts, headers: isForm ? {} : { 'Content-Type': 'application/json', ...(opts.headers || {}) }, body: isForm ? opts.body : opts.body ? JSON.stringify(opts.body) : undefined });
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error(data?.error || r.statusText);
  return data;
}
async function download(path, body, fallbackName) {
  const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error('Falha no download');
  const name = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '')?.[1] || fallbackName;
  const url = URL.createObjectURL(await r.blob()); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
// Envia um .zip: direto para o Blob (arquivos grandes, produção) ou multipart (local)
async function uploadZip(file, extra = {}, mode = 'multipart', onProgress) {
  if (mode === 'blob') {
    let b;
    try { b = await blobUpload(`uploads/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, '_')}`, file, { access: 'public', handleUploadUrl: '/api/blob/upload', contentType: 'application/zip', multipart: file.size > 50 * 1048576, onUploadProgress: (e) => onProgress?.(e.percentage) }); }
    catch (e) { throw new Error('Falha no envio do arquivo: ' + (e.message || e)); }
    onProgress?.(100);
    return api('/api/courses/import-blob', { method: 'POST', body: { url: b.url, fileName: file.name, ...extra } });
  }
  const fd = new FormData(); fd.append('file', file); for (const [k, v] of Object.entries(extra)) if (v) fd.append(k, v);
  return api('/api/courses/import', { method: 'POST', body: fd });
}
const Ctx = createContext(null);
const useApp = () => useContext(Ctx);
function navigate(to) { history.pushState({}, '', to); window.dispatchEvent(new Event('popstate')); }
function Link({ to, children, ...p }) { return <a href={to} onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); navigate(to); }} {...p}>{children}</a>; }
function useLoad(fn, deps = []) {
  const [state, set] = useState({ data: null, loading: true, error: null });
  const reload = useCallback(() => { set((s) => ({ ...s, loading: true })); fn().then((data) => set({ data, loading: false, error: null })).catch((error) => set({ data: null, loading: false, error })); }, deps); // eslint-disable-line
  useEffect(reload, [reload]);
  return { ...state, reload };
}
const fmtTime = (s) => { s = Math.round(s || 0); if (!s) return '0s'; const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return [h && h + 'h', m && m + 'min', !h && x + 's'].filter(Boolean).join(' '); };
const fmtDate = (d) => (d ? new Date(d.includes('T') ? d : d.replace(' ', 'T') + 'Z').toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const STD = { scorm12: 'SCORM 1.2', scorm2004: 'SCORM 2004', xapi: 'xAPI', cmi5: 'cmi5' };
const PT = { completed: 'concluído', incomplete: 'incompleto', unknown: 'desconhecido', passed: 'aprovado', failed: 'reprovado' };
const St = ({ v }) => <span className={'st-' + v}>{PT[v] || v}</span>;
const name = (l) => `${l.first_name || ''} ${l.last_name || ''}`.trim() || l.email;
const copy = (t, toast) => { navigator.clipboard?.writeText(t); toast('Copiado para a área de transferência'); };

// ---------------- ícones ----------------
const I = {
  home: <path d="M3 11l9-8 9 8v10h-6v-6H9v6H3z" />, library: <path d="M3 6h7l2 2h9v11H3z" />, people: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>,
  dispatch: <path d="M4 4h10v4h-2V6H6v12h6v-2h2v4H4zM14 9l6 3-6 3v-2h-5v-2h5z" />, invite: <path d="M3 5h18v14H3zM3 6l9 7 9-7" fill="none" strokeWidth="2" stroke="currentColor" />,
  history: <path d="M6 3l5 5-2 2 6 6-2 2-6-6-2 2-5-5z" />, xapi: <path d="M4 7h11l-3-3 1.5-1.5L19 8l-5.5 5.5L12 12l3-3H4zm16 10H9l3 3-1.5 1.5L5 16l5.5-5.5L12 12l-3 3h11z" />,
  apps: <path d="M10 14a4 4 0 0 1 0-5.7l3-3a4 4 0 0 1 5.7 5.7l-1.5 1.5-1.4-1.4 1.5-1.5a2 2 0 0 0-2.9-2.9l-3 3a2 2 0 0 0 0 2.9zm4-4a4 4 0 0 1 0 5.7l-3 3a4 4 0 0 1-5.7-5.7l1.5-1.5 1.4 1.4-1.5 1.5a2 2 0 0 0 2.9 2.9l3-3a2 2 0 0 0 0-2.9z" />,
  account: <path d="M6 10V8a6 6 0 0 1 12 0v2h1v11H5V10zm2 0h8V8a4 4 0 0 0-8 0z" />, ai: <path d="M12 2l2.2 6.3L20 10l-5.8 1.7L12 18l-2.2-6.3L4 10l5.8-1.7zM19 15l1 2.5 2.5 1-2.5 1L19 22l-1-2.5-2.5-1 2.5-1z" />,
};
const Icon = ({ n }) => <svg viewBox="0 0 24 24" fill="currentColor">{I[n]}</svg>;
const Logo = () => <svg viewBox="0 0 32 32"><path d="M9 24a6 6 0 0 1-.6-12A8 8 0 0 1 24 10a6 6 0 0 1 0 14z" fill="none" stroke="currentColor" strokeWidth="2.2" /><path d="M17 12l-4 6h3l-1 5 4-6h-3z" fill="#f5c542" /></svg>;

const NAV = [
  ['home', 'Início', '/app', 'var(--c-home)'], ['library', 'Biblioteca', '/app/library', 'var(--c-library)'], ['people', 'Pessoas', '/app/people', 'var(--c-people)'],
  ['ai', 'Estúdio IA', '/app/ai', 'var(--c-ai)'], ['dispatch', 'Dispatch', '/app/dispatch', 'var(--c-dispatch)'], ['invite', 'Convites', '/app/invitations', 'var(--c-invite)'],
  ['history', 'Relatórios', '/app/reports', 'var(--c-history)'], ['xapi', 'xAPI LRS', '/app/lrs', 'var(--c-xapi)'], ['apps', 'Apps / API', '/app/apps', 'var(--c-apps)'], ['account', 'Conta', '/app/account', 'var(--c-account)'],
];

// ---------------- componentes base ----------------
function Panel({ title, color = 'var(--c-home)', right, children, pad = true }) {
  return <section className="panel"><div className="ph" style={{ background: color }}><span>{title}</span>{right}</div>{pad ? <div className="pb">{children}</div> : children}</section>;
}
function Modal({ title, onClose, children, footer, wide }) {
  return <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><div className={'modal' + (wide ? ' wide' : '')}><div className="mh">{title}<button className="btn sm ghost" onClick={onClose}>✕</button></div><div className="mb">{children}</div>{footer && <div className="mf">{footer}</div>}</div></div>;
}
const Field = ({ label, children }) => <label className="field"><span>{label}</span>{children}</label>;
function Loading({ s }) { if (s.loading && !s.data) return <div className="empty"><span className="spinner" /></div>; if (s.error) return <div className="empty">Erro: {s.error.message}</div>; return null; }

// ---------------- Login ----------------
function Login({ onLogin }) {
  const [f, set] = useState({ email: '', password: '' }); const [err, setErr] = useState(''); const [brand, setBrand] = useState({ name: 'ScormHub' });
  useEffect(() => { api('/api/brand').then(setBrand).catch(() => {}); }, []);
  const submit = async (e) => { e.preventDefault(); setErr(''); try { await api('/api/auth/login', { method: 'POST', body: f }); onLogin(); } catch (x) { setErr(x.message); } };
  return <div className="login"><form onSubmit={submit}><div className="logo"><Logo />{brand.logoText || brand.name}</div>
    <Field label="E-mail"><input type="email" value={f.email} onChange={(e) => set({ ...f, email: e.target.value })} required autoFocus /></Field>
    <Field label="Senha"><input type="password" value={f.password} onChange={(e) => set({ ...f, password: e.target.value })} required /></Field>
    {err && <p style={{ color: '#b23a35' }}>{err}</p>}<button className="btn green" style={{ width: '100%', justifyContent: 'center', padding: 11 }}>Entrar</button></form></div>;
}

// ---------------- Layout ----------------
function Shell({ user, path, children }) {
  const [menu, setMenu] = useState(false); const [side, setSide] = useState(false); const { modal } = useApp();
  const active = NAV.slice().reverse().find(([, , to]) => (to === '/app' ? path === '/app' || path === '/app/' : path.startsWith(to)));
  const logout = async () => { await api('/api/auth/logout', { method: 'POST' }); location.href = '/app'; };
  return <>
    <div className="top"><button className="burger" onClick={() => setSide(!side)}>☰</button><Link to="/app" className="logo" style={{ textDecoration: 'none' }}><Logo />{user.brand.logoText || user.brand.name}</Link><div className="sp" />
      <div style={{ position: 'relative' }}><button className="add" onClick={() => setMenu(!menu)}>＋ Adicionar conteúdo ▾</button>
        {menu && <div className="menu" onMouseLeave={() => setMenu(false)}>
          <button onClick={() => { setMenu(false); modal('import'); }}>📦 Importar pacote SCORM, xAPI ou cmi5</button>
          <button onClick={() => { setMenu(false); modal('importUrl'); }}>🔗 Importar de uma URL</button>
          <button onClick={() => { setMenu(false); navigate('/app/ai'); }}>✨ Criar treinamento com IA</button>
        </div>}</div></div>
    <div className="shell"><aside className={'side' + (side ? ' open' : '')} onClick={() => setSide(false)}>
      <div className="who"><b>{user.name}</b><div className="mini"><Link to="/app/account">⚙ Configurações</Link><button onClick={logout}>⎋ Sair</button></div></div>
      <div className="label">Seu ambiente</div>
      <nav className="nav">{NAV.map(([k, label, to, color]) => <Link key={k} to={to} className={active?.[0] === k ? 'on' : ''} style={active?.[0] === k ? { background: color } : {}}><Icon n={k} />{label}</Link>)}</nav>
    </aside><main className="main">{children}</main></div>
  </>;
}

// ---------------- Home ----------------
function Home() {
  const s = useLoad(() => api('/api/dashboard'));
  if (!s.data) return <Loading s={s} />;
  const d = s.data;
  return <>
    <h1>Seus treinamentos</h1>
    <table style={{ marginBottom: 28 }}><thead><tr><th /><th>Conclusão</th><th>Status</th><th>Nota</th><th>Tempo</th></tr></thead><tbody>
      {d.myTraining.length ? d.myTraining.map((r) => <tr key={r.id}><td><Link to={`/app/registrations/${r.id}`}>{r.title}</Link></td><td><St v={r.completion} /></td><td><St v={r.success} /></td><td>{r.score != null ? Math.round(r.score) + '%' : '0%'}</td><td>{fmtTime(r.total_seconds)}</td></tr>)
        : <tr><td colSpan="5" className="muted">Abra um curso da biblioteca e use “Iniciar” no sandbox para testá-lo.</td></tr>}</tbody></table>
    <div className="grid4" style={{ marginBottom: 24 }}>
      <div className="stat"><div className="k">Cursos</div><div className="v" style={{ color: 'var(--c-library)' }}>{d.counts.courses}</div></div>
      <div className="stat"><div className="k">Alunos</div><div className="v" style={{ color: 'var(--c-people)' }}>{d.counts.learners}</div></div>
      <div className="stat"><div className="k">Matrículas</div><div className="v" style={{ color: 'var(--c-home)' }}>{d.counts.registrations}</div></div>
      <div className="stat"><div className="k">Criar com IA</div><div style={{ marginTop: 10 }}><Link to="/app/ai" className="btn gold">✨ Novo curso</Link></div></div>
    </div>
    <div className="grid2">
      <div><h2>📂 Cursos recentes</h2><div className="list">{d.recentCourses.map((c) => <Link key={c.id} to={`/app/library/${c.id}`}>{c.title}</Link>)}<Link className="foot" to="/app/library">Ir para a biblioteca ({d.counts.courses} cursos)</Link></div></div>
      <div><h2>👤 Usuários ativos recentes</h2><div className="list">{d.recentLearners.map((l) => <Link key={l.id} to={`/app/people/${l.id}`}>{name(l)}</Link>)}<Link className="foot" to="/app/people">Ir para pessoas ({d.counts.learners} alunos)</Link></div></div>
    </div>
    <h2 style={{ marginTop: 28 }}>📌 Atividade recente</h2>
    <div className="list" style={{ maxWidth: 640 }}>{d.activity.map((e) => <div key={e.id}>{e.message} <span className="muted small">· {fmtDate(e.created_at)}</span></div>)}<Link className="foot" to="/app/reports">Ir para o histórico</Link></div>
  </>;
}

// ---------------- Biblioteca ----------------
function Library() {
  const [q, setQ] = useState({ q: '', by: 'title', sort: 'created_desc' }); const [sel, setSel] = useState([]); const { modal, toast } = useApp();
  const s = useLoad(() => api('/api/courses?' + new URLSearchParams(q)), [q.q, q.by, q.sort]);
  const del = async () => { if (!sel.length || !confirm(`Excluir ${sel.length} curso(s) e todas as matrículas?`)) return; for (const id of sel) await api('/api/courses/' + id, { method: 'DELETE' }); setSel([]); s.reload(); toast('Curso(s) excluído(s)'); };
  const addTags = async () => { const t = prompt('Tags separadas por vírgula'); if (!t) return; for (const id of sel) { const c = s.data.find((x) => x.id === id); await api('/api/courses/' + id, { method: 'PUT', body: { tags: [...new Set([...c.tags, ...t.split(',').map((x) => x.trim()).filter(Boolean)])] } }); } s.reload(); };
  useEffect(() => { const h = () => s.reload(); window.addEventListener('courses-changed', h); return () => window.removeEventListener('courses-changed', h); }, [s.reload]);
  return <>
    <h1><span style={{ color: 'var(--c-library)' }}>📂</span> Sua biblioteca de cursos</h1>
    <div className="toolbar"><label>Buscar por<select value={q.by} onChange={(e) => setQ({ ...q, by: e.target.value })}><option value="title">Título</option><option value="id">ID do curso</option><option value="tag">Tag</option></select></label>
      <label className="grow">Busca<input value={q.q} onChange={(e) => setQ({ ...q, q: e.target.value })} placeholder="Digite para filtrar…" /></label>
      <label>Ordenar<select value={q.sort} onChange={(e) => setQ({ ...q, sort: e.target.value })}><option value="title">Nome do curso</option><option value="title_desc">Nome (Z-A)</option><option value="created">Data de inclusão</option><option value="created_desc">Mais recentes</option></select></label></div>
    <div className="row" style={{ marginBottom: 12 }}>
      <button className="btn blue" onClick={addTags} disabled={!sel.length}>🏷 Adicionar tags</button>
      <button className="btn purple" disabled={sel.length !== 1} onClick={() => modal('dispatch', { courseId: sel[0] })}>Dispatch</button>
      <button className="btn teal" disabled={sel.length !== 1} onClick={() => modal('invite', { courseId: sel[0] })}>✉ Convidar</button>
      <button className="btn red" onClick={del} disabled={!sel.length}>🗑 Excluir</button><div className="grow" /><span className="tag std">{s.data?.length || 0} cursos</span>
    </div>
    <Loading s={s} />
    {s.data && (s.data.length ? <table><thead><tr><th style={{ width: 30 }}><input type="checkbox" checked={sel.length === s.data.length && sel.length > 0} onChange={(e) => setSel(e.target.checked ? s.data.map((c) => c.id) : [])} /></th><th>Nome do curso</th><th>Incluído em</th><th>Matrículas</th><th>Tags</th><th>Dispatches</th><th>Padrão</th></tr></thead>
      <tbody>{s.data.map((c) => <tr key={c.id}><td><input type="checkbox" checked={sel.includes(c.id)} onChange={(e) => setSel(e.target.checked ? [...sel, c.id] : sel.filter((x) => x !== c.id))} /></td>
        <td><Link to={`/app/library/${c.id}`}><b>{c.title}</b></Link> {c.source === 'ai' && <span className="tag" style={{ background: '#fbeacc', color: '#8a5a00' }}>IA</span>}<div className="small muted">{c.scoCount} SCO(s) · v{c.version}</div></td>
        <td>{fmtDate(c.created_at)} <a href={`/preview/${c.id}`} target="_blank" title="Pré-visualizar">👁</a></td><td>{c.regs}</td><td>{c.tags.length ? c.tags.map((t) => <span key={t} className="tag" style={{ marginRight: 4 }}>{t}</span>) : <span className="muted">(sem tags)</span>}</td>
        <td>{c.dispatches || ''}</td><td><span className="tag std">{STD[c.standard]}</span></td></tr>)}</tbody></table>
      : <div className="empty">Nenhum curso. <button className="btn green" onClick={() => modal('import')}>Importar pacote</button> ou <Link to="/app/ai">crie com IA</Link>.</div>)}
  </>;
}

function CourseDetail({ id }) {
  const s = useLoad(() => api('/api/courses/' + id), [id]); const { toast, modal, user } = useApp();
  const [tab, setTab] = useState('nav'); const [props, setProps] = useState(null); const [search, setSearch] = useState('');
  useEffect(() => { if (s.data) setProps(s.data.properties); }, [s.data]);
  if (!s.data) return <Loading s={s} />;
  const c = s.data;
  const sandbox = async (opts = {}) => { const r = await api(`/api/courses/${id}/sandbox`, { method: 'POST', body: opts }); if (opts.reset || opts.resetGlobals) { toast('Progresso do sandbox reiniciado'); s.reload(); } else window.open(r.launchUrl, '_blank'); };
  const rename = async () => { const t = prompt('Novo título', c.title); if (t) { await api('/api/courses/' + id, { method: 'PUT', body: { title: t } }); s.reload(); } };
  const editTags = async () => { const t = prompt('Tags (separadas por vírgula)', c.tags.join(', ')); if (t != null) { await api('/api/courses/' + id, { method: 'PUT', body: { tags: t.split(',').map((x) => x.trim()).filter(Boolean) } }); s.reload(); } };
  const upVersion = async (file) => { toast('Enviando nova versão…'); try { await uploadZip(file, { courseId: id }, user.uploads); toast('Nova versão enviada'); s.reload(); } catch (e) { toast(e.message, true); } };
  const saveProps = async () => { await api('/api/courses/' + id, { method: 'PUT', body: { properties: props } }); toast('Propriedades salvas'); };
  const p = (k) => ({ checked: !!props?.[k], onChange: (e) => setProps({ ...props, [k]: e.target.checked }) });
  const sb = c.sandbox || { completion: 'unknown', success: 'unknown', score: null, total_seconds: 0, launches: [] };
  const regs = c.registrations.filter((r) => !search || (r.email + name(r)).toLowerCase().includes(search.toLowerCase()));
  return <>
    <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}><h1 style={{ margin: 0 }}>{c.title} <button className="btn sm ghost" onClick={rename}>✎</button></h1>
      <div className="row"><a className="btn ghost" href={`/preview/${id}`} target="_blank">👁 Pré-visualizar</a><button className="btn ghost" onClick={() => copy(location.origin + `/preview/${id}`, toast)}>Compartilhar</button></div></div>
    <div className="panel"><div className="pb row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'nowrap', background: '#f6f8fa' }}>
      <div className="kv grow"><b>Criado em</b><span>{fmtDate(c.created_at)}</span><b>ID do curso</b><span className="code" style={{ padding: '1px 6px' }}>{c.id}</span><b>Padrão</b><span>{STD[c.standard]} {c.structure.schemaversion && <span className="muted">({c.structure.schemaversion})</span>}</span>
        <b>Tags</b><span>{c.tags.join(', ') || '—'} <button className="btn sm ghost" onClick={editTags}>✎</button></span>{c.description && <><b>Descrição</b><span>{c.description}</span></>}</div>
      <div style={{ display: 'grid', gap: 6 }}><Link className="btn ghost" to={`/app/reports?course=${id}`}>📌 Histórico de atividade</Link><Link className="btn brown" to={`/app/reports?course=${id}`}>📊 Relatório</Link></div></div></div>

    <Panel title="Sandbox do curso" right={<button className="btn green" onClick={() => sandbox()}>▶ Iniciar</button>}>
      <p className="small muted" style={{ marginTop: 0 }}>*Teste o curso como aluno. Última versão: {c.version}. O sandbox não entra nos relatórios.</p>
      <div className="grid4"><div className="stat"><div className="k">Conclusão</div><div className="v"><St v={sb.completion} /></div></div><div className="stat"><div className="k">Aprovação</div><div className="v"><St v={sb.success} /></div></div>
        <div className="stat"><div className="k">Nota</div><div className="v">{sb.score != null ? Math.round(sb.score) + '%' : 'desconhecida'}</div></div><div className="stat"><div className="k">Tempo total</div><div className="v">{fmtTime(sb.total_seconds)}</div></div></div>
      <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}><button className="btn ghost" onClick={() => sandbox({ reset: true })}>Reiniciar progresso</button><button className="btn ghost" onClick={() => sandbox({ resetGlobals: true })}>Reiniciar globais</button>
        {c.sandbox && <Link className="btn ghost" to={`/app/registrations/${c.sandbox.id}`}>Ver estado da matrícula</Link>}<button className="btn ghost" onClick={s.reload}>↻ Atualizar</button></div>
      {sb.launches.length > 0 && <><h2 style={{ marginTop: 16, fontSize: 14 }}>Logs de depuração</h2><ul className="small">{sb.launches.map((l) => <li key={l.id}><Link to={`/app/registrations/${c.sandbox.id}`}>Sessão iniciada em {fmtDate(l.launched_at)}{l.exited_at ? ` · encerrada em ${fmtDate(l.exited_at)}` : ''} · {fmtTime(l.seconds)}</Link></li>)}</ul></>}
    </Panel>

    <Panel title="Versões e estrutura do curso" color="var(--c-library)">
      <div className="grid2"><div><h2 style={{ fontSize: 14 }}>Estrutura ({c.structure.scos.length} SCO/AU)</h2><Tree nodes={c.structure.tree.children} /></div>
        <div><h2 style={{ fontSize: 14 }}>Enviar nova versão</h2><input type="file" accept=".zip" onChange={(e) => e.target.files[0] && upVersion(e.target.files[0])} />
          <h2 style={{ fontSize: 14, marginTop: 16 }}>Versões</h2><table><tbody>{c.versions.map((v) => <tr key={v.version}><td>Versão {v.version}</td><td className="muted">{fmtDate(v.created_at)}</td><td><a href={`/preview/${id}?version=${v.version}`} target="_blank">Revisar</a></td></tr>)}</tbody></table>
          <Field label="Mover matrículas existentes para a nova versão"><div className="row"><select defaultValue={c.move_regs} id="mv"><option value="always">Sempre</option><option value="never">Nunca</option></select><button className="btn green sm" onClick={async () => { await api('/api/courses/' + id, { method: 'PUT', body: { move_regs: document.getElementById('mv').value } }); toast('Salvo'); }}>salvar</button></div></Field></div></div>
      <div className="row" style={{ justifyContent: 'space-between', marginTop: 12 }}><div className="small">{c.warnings.length ? <><b>Avisos do parser:</b><ul>{c.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></> : <span className="st-completed">✔ Parabéns, seu manifesto está ótimo!</span>}<div><a href={`/api/courses/${id}/manifest`} target="_blank">{c.structure.manifestFile}</a></div></div>
        <button className="btn ghost" onClick={() => { location.href = `/api/courses/${id}/export`; }}>Exportar curso</button></div>
    </Panel>

    {props && <Panel title="Propriedades do curso (player)" color="var(--c-home)">
      <div className="tabs"><div className="tl">{[['nav', 'Controles de navegação'], ['launch', 'Comportamento de lançamento'], ['compat', 'Compatibilidade'], ['comm', 'Comunicação'], ['debug', 'Depuração']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
        <div className="tc">
          {tab === 'nav' && <div className="grid2"><div><label className="check"><input type="checkbox" {...p('showNavBar')} />Mostrar barra de navegação</label><label className="check"><input type="checkbox" {...p('showFinish')} />Mostrar botão Concluir</label><label className="check"><input type="checkbox" {...p('showPrevNext')} />Habilitar Anterior/Próximo</label></div>
            <div><label className="check"><input type="checkbox" {...p('showTree')} />Mostrar estrutura do curso</label><label className="check"><input type="checkbox" {...p('choiceNav')} />Permitir navegação livre (choice)</label><label className="check"><input type="checkbox" {...p('autoAdvance')} />Avançar automaticamente ao concluir SCO</label></div></div>}
          {tab === 'launch' && <Field label="Modo de lançamento do SCO"><select value={props.launchMode} onChange={(e) => setProps({ ...props, launchMode: e.target.value })}><option value="frameset">No player (frameset)</option><option value="newWindow">Nova janela + player</option></select></Field>}
          {tab === 'compat' && <label className="check"><input type="checkbox" {...p('relaxLimits')} />Relaxar limites do SCORM 1.2 (suspend_data acima de 4096 caracteres)</label>}
          {tab === 'comm' && <Field label="Commit automático a cada (segundos)"><input type="number" min="10" value={props.autoCommitSeconds} onChange={(e) => setProps({ ...props, autoCommitSeconds: Number(e.target.value) })} /></Field>}
          {tab === 'debug' && <label className="check"><input type="checkbox" {...p('debug')} />Registrar todas as chamadas da API no log de depuração</label>}
          <div style={{ textAlign: 'right', marginTop: 10 }}><button className="btn green" onClick={saveProps}>Salvar</button></div></div></div>
    </Panel>}

    <Panel title="Matrículas deste curso" right={<span>{c.registrations.length} matrícula(s) ativa(s)</span>}>
      <div className="toolbar"><label className="grow">Buscar matrículas<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="E-mail ou nome" /></label><button className="btn blue" onClick={() => modal('enroll', { courseId: id, onDone: s.reload })}>＋ Matricular alunos</button><button className="btn ghost" onClick={() => download(`/api/courses/${id}/registrations.csv`, null, 'matriculas.csv')}>⬇ Exportar CSV</button></div>
      <RegTable regs={regs} onChange={s.reload} />
    </Panel>
    <Panel title="Dispatches deste curso" color="var(--c-dispatch)" right={<button className="btn sm ghost" onClick={() => modal('dispatch', { courseId: id, onDone: s.reload })}>＋ Criar</button>}>
      {c.dispatches.length ? <DispatchTable rows={c.dispatches} onChange={s.reload} /> : <p>Ainda não há dispatches para este curso. <a href="#" onClick={(e) => { e.preventDefault(); modal('dispatch', { courseId: id, onDone: s.reload }); }}>Clique aqui para criar um.</a></p>}</Panel>
    <Panel title="Convites deste curso" color="var(--c-invite)" right={<button className="btn sm ghost" onClick={() => modal('invite', { courseId: id, onDone: s.reload })}>＋ Criar</button>}>
      {c.invitations.length ? <ul>{c.invitations.map((i) => <li key={i.id}><b>{i.subject}</b> · {i.is_public ? 'público' : 'privado'} · {i.is_open ? 'aberto' : 'fechado'} {i.is_public ? <button className="btn sm ghost" onClick={() => copy(location.origin + '/i/' + i.id, toast)}>Copiar link</button> : null}</li>)}</ul> : <p>Nenhum convite.</p>}</Panel>
  </>;
}
function Tree({ nodes }) { return <ul style={{ margin: 0, paddingLeft: 18 }}>{nodes.map((n) => <li key={n.id}>{n.href ? '📄 ' : '📁 '}{n.title}{n.href && <span className="muted small"> — {n.href}</span>}{n.children?.length ? <Tree nodes={n.children} /> : null}</li>)}</ul>; }
function RegTable({ regs, onChange, showCourse }) {
  const { toast } = useApp();
  if (!regs.length) return <div className="empty">Nenhuma matrícula.</div>;
  return <table><thead><tr>{showCourse ? <th>Curso</th> : <><th>ID do aluno</th><th>Nome</th></>}<th>Conclusão</th><th>Aprovação</th><th>Nota</th><th>Tempo total</th><th>Último acesso</th><th /></tr></thead>
    <tbody>{regs.map((r) => <tr key={r.id}>{showCourse ? <td><Link to={`/app/library/${r.course_id}`}>{r.title}</Link></td> : <><td>{r.email}</td><td>{name(r)}</td></>}<td><St v={r.completion} /></td><td><St v={r.success} /></td><td>{r.score != null ? r.score.toFixed(1) : '—'}</td><td>{fmtTime(r.total_seconds)}</td><td className="small">{fmtDate(r.last_access)}</td>
      <td style={{ whiteSpace: 'nowrap' }}><Link to={`/app/registrations/${r.id}`}>detalhes</Link> · <a href="#" onClick={async (e) => { e.preventDefault(); const d = await api('/api/registrations/' + r.id); copy(d.launchUrl, toast); }}>link</a></td></tr>)}</tbody></table>;
}

// ---------------- Matrícula (estado de runtime) ----------------
function Registration({ id }) {
  const s = useLoad(() => api('/api/registrations/' + id), [id]); const { toast } = useApp(); const [open, setOpen] = useState(null);
  if (!s.data) return <Loading s={s} />;
  const r = s.data;
  const reset = async () => { if (confirm('Apagar todo o progresso desta matrícula?')) { await api(`/api/registrations/${id}/reset`, { method: 'POST' }); s.reload(); toast('Matrícula reiniciada'); } };
  const del = async () => { if (confirm('Excluir esta matrícula?')) { await api('/api/registrations/' + id, { method: 'DELETE' }); history.back(); } };
  return <>
    <h1>Matrícula · {r.course.title}</h1>
    <Panel title={`${r.learner.first_name} ${r.learner.last_name} — ${r.learner.email}`} right={<div className="row"><a className="btn green sm" href={r.launchUrl} target="_blank">▶ Lançar</a><button className="btn sm ghost" onClick={() => copy(r.launchUrl, toast)}>Copiar link</button><button className="btn sm ghost" onClick={reset}>Reiniciar</button><button className="btn sm red" onClick={del}>Excluir</button></div>}>
      <div className="grid4"><div className="stat"><div className="k">Conclusão</div><div className="v"><St v={r.completion} /></div></div><div className="stat"><div className="k">Aprovação</div><div className="v"><St v={r.success} /></div></div><div className="stat"><div className="k">Nota</div><div className="v">{r.score != null ? Math.round(r.score) + '%' : '—'}</div></div><div className="stat"><div className="k">Tempo</div><div className="v">{fmtTime(r.total_seconds)}</div></div></div>
      <div className="kv" style={{ marginTop: 16 }}><b>ID</b><span className="code">{r.id}</span><b>Origem</b><span>{r.source}</span><b>Versão</b><span>{r.version}</span><b>Acessos</b><span>{r.attempts}</span><b>Primeiro acesso</b><span>{fmtDate(r.first_access)}</span><b>Último acesso</b><span>{fmtDate(r.last_access)}</span><b>Concluído em</b><span>{fmtDate(r.completed_at)}</span></div>
    </Panel>
    <Panel title="Estado por atividade (SCO)">
      <table><thead><tr><th>Atividade</th><th>Conclusão</th><th>Aprovação</th><th>Nota</th><th>Tempo</th><th /></tr></thead><tbody>{r.course.scos.map((sco) => { const st = r.rollup.perSco[sco.id] || {}; const d = r.runtime[sco.id]; return <React.Fragment key={sco.id}>
        <tr><td>{sco.title}<div className="small muted">{sco.id}</div></td><td><St v={st.completion || (d?.attempted ? 'incomplete' : 'unknown')} /></td><td><St v={st.success || 'unknown'} /></td><td>{st.score != null ? st.score + '%' : '—'}</td><td>{fmtTime(d?.totalSeconds)}</td><td>{d && <button className="btn sm ghost" onClick={() => setOpen(open === sco.id ? null : sco.id)}>dados CMI</button>}</td></tr>
        {open === sco.id && <tr><td colSpan="6"><pre className="code">{Object.entries(d.cmi || {}).map(([k, v]) => `${k} = ${v}`).join('\n') || '(vazio)'}</pre></td></tr>}</React.Fragment>; })}</tbody></table>
    </Panel>
    <Panel title="Histórico de lançamentos" color="var(--c-history)">
      {r.launches.length ? r.launches.map((l) => <details key={l.id} style={{ marginBottom: 8 }}><summary>{fmtDate(l.launched_at)} · {fmtTime(l.seconds)} {l.exited_at ? '· encerrada' : '· sem encerramento registrado'} <span className="muted small">{l.user_agent?.slice(0, 70)}</span></summary><pre className="code">{l.log.join('\n') || '(sem log — ative a depuração nas propriedades do curso para registrar todas as chamadas)'}</pre></details>) : <p>Nenhum lançamento.</p>}
    </Panel>
  </>;
}

// ---------------- Pessoas ----------------
function People() {
  const [q, setQ] = useState(''); const [archived, setArchived] = useState('0'); const [sel, setSel] = useState([]); const { modal, toast } = useApp();
  const s = useLoad(() => api(`/api/learners?q=${encodeURIComponent(q)}&archived=${archived}`), [q, archived]);
  const archive = async () => { for (const id of sel) await api('/api/learners/' + id, { method: 'PUT', body: { archived: archived === '0' ? 1 : 0 } }); setSel([]); s.reload(); toast('Atualizado'); };
  const tag = async () => { const t = prompt('Tag'); if (!t) return; for (const id of sel) { const l = s.data.find((x) => x.id === id); await api('/api/learners/' + id, { method: 'PUT', body: { tags: [...new Set([...l.tags, t])] } }); } s.reload(); };
  return <>
    <div className="row" style={{ justifyContent: 'space-between' }}><h1><span style={{ color: 'var(--c-people)' }}>👤</span> Pessoas no seu ambiente</h1><button className="btn" style={{ background: 'var(--c-people)', color: '#fff' }} onClick={() => modal('learner', { onDone: s.reload })}>＋ Adicionar pessoa</button></div>
    <div className="toolbar"><label className="grow">Busca<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome ou e-mail" /></label><label>Exibir<select value={archived} onChange={(e) => setArchived(e.target.value)}><option value="0">Ativos</option><option value="1">Arquivados</option></select></label></div>
    <Loading s={s} />
    {s.data && <table><thead><tr><th style={{ width: 30 }} /><th>Nome</th><th>E-mail</th><th>Tags</th><th>Matrículas</th><th>Último acesso</th><th>Desde</th></tr></thead><tbody>
      {s.data.map((l) => <tr key={l.id}><td><input type="checkbox" checked={sel.includes(l.id)} onChange={(e) => setSel(e.target.checked ? [...sel, l.id] : sel.filter((x) => x !== l.id))} /></td><td><Link to={`/app/people/${l.id}`}><b>{name(l)}</b></Link></td><td>{l.email}</td><td>{l.tags.map((t) => <span className="tag" key={t}>{t}</span>)}</td><td>{l.regs}</td><td className="small">{fmtDate(l.last_access)}</td><td className="small">{fmtDate(l.created_at)}</td></tr>)}</tbody></table>}
    <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}><button className="btn teal" disabled={!sel.length} onClick={() => modal('invite', { learnerIds: sel })}>✉ Convidar selecionados</button><button className="btn blue" disabled={!sel.length} onClick={tag}>🏷 Adicionar tag</button><button className="btn" style={{ background: 'var(--c-people)', color: '#fff' }} disabled={!sel.length} onClick={archive}>{archived === '0' ? 'Arquivar' : 'Reativar'}</button></div>
  </>;
}
function Learner({ id }) {
  const s = useLoad(() => api('/api/learners/' + id), [id]); const { toast, modal } = useApp();
  if (!s.data) return <Loading s={s} />;
  const l = s.data;
  const edit = async () => { const f = prompt('Nome', l.first_name); if (f == null) return; const la = prompt('Sobrenome', l.last_name); await api('/api/learners/' + id, { method: 'PUT', body: { firstName: f, lastName: la ?? l.last_name } }); s.reload(); };
  return <>
    <h1>{name(l)} <button className="btn sm ghost" onClick={edit}>✎</button></h1>
    <Panel title="Dados do aluno" color="var(--c-people)"><div className="kv"><b>E-mail</b><span>{l.email}</span><b>Tags</b><span>{l.tags.join(', ') || '—'}</span><b>Portal do aluno</b><span><span className="code">{l.portalUrl}</span> <button className="btn sm ghost" onClick={() => copy(l.portalUrl, toast)}>Copiar</button></span><b>Cadastrado em</b><span>{fmtDate(l.created_at)}</span></div></Panel>
    <Panel title="Matrículas" right={<button className="btn sm ghost" onClick={() => modal('enrollLearner', { learnerId: id, onDone: s.reload })}>＋ Matricular em curso</button>}><RegTable regs={l.registrations} showCourse onChange={s.reload} /></Panel>
  </>;
}

// ---------------- Dispatch ----------------
function DispatchTable({ rows, onChange }) {
  const { toast } = useApp();
  const toggle = async (d) => { await api('/api/dispatches/' + d.id, { method: 'PUT', body: { enabled: !d.enabled } }); onChange(); };
  const del = async (d) => { if (confirm('Excluir dispatch? O pacote já distribuído deixará de funcionar.')) { await api('/api/dispatches/' + d.id, { method: 'DELETE' }); onChange(); } };
  const cap = async (d) => { const v = prompt('Limite de matrículas (0 = ilimitado)', d.reg_cap); if (v != null) { await api('/api/dispatches/' + d.id, { method: 'PUT', body: { regCap: Number(v) } }); onChange(); } };
  return <table><thead><tr><th>Nome</th><th>Curso</th><th>Destino</th><th>Matrículas</th><th>Status</th><th>Expira</th><th /></tr></thead><tbody>{rows.map((d) => <tr key={d.id}>
    <td><b>{d.name}</b></td><td>{d.course_title || ''}</td><td>{d.destination || '—'}</td><td>{d.regs ?? '—'} / {d.reg_cap || '∞'} <button className="btn sm ghost" onClick={() => cap(d)}>✎</button></td><td>{d.enabled ? <span className="tag green">ativo</span> : <span className="tag red">desativado</span>}</td><td className="small">{d.expires_at ? fmtDate(d.expires_at) : 'nunca'}</td>
    <td style={{ whiteSpace: 'nowrap' }}><button className="btn sm purple" onClick={() => download(`/api/dispatches/${d.id}/package`, null, 'dispatch.zip').then(() => toast('Pacote baixado'))}>⬇ Pacote SCORM</button> <button className="btn sm ghost" onClick={() => toggle(d)}>{d.enabled ? 'Desativar' : 'Ativar'}</button> <button className="btn sm red" onClick={() => del(d)}>✕</button></td></tr>)}</tbody></table>;
}
function Dispatches() {
  const s = useLoad(() => api('/api/dispatches')); const { modal } = useApp();
  return <>
    <div className="row" style={{ justifyContent: 'space-between' }}><h1><span style={{ color: 'var(--c-dispatch)' }}>⇪</span> Dispatch</h1><button className="btn purple" onClick={() => modal('dispatch', { onDone: s.reload })}>＋ Criar dispatch</button></div>
    <p className="muted" style={{ marginTop: -8 }}>Distribua seus cursos para LMSs de clientes com um pacote SCORM leve. O conteúdo continua hospedado aqui: você controla acesso, limite de matrículas, validade e vê todos os relatórios.</p>
    <Loading s={s} />{s.data && (s.data.length ? <div className="panel"><DispatchTable rows={s.data} onChange={s.reload} /></div> : <div className="empty">Nenhum dispatch criado.</div>)}
  </>;
}

// ---------------- Convites ----------------
function Invitations() {
  const s = useLoad(() => api('/api/invitations')); const { modal, toast } = useApp();
  const toggle = async (i) => { await api('/api/invitations/' + i.id, { method: 'PUT', body: { isOpen: !i.is_open } }); s.reload(); };
  const del = async (i) => { if (confirm('Excluir convite?')) { await api('/api/invitations/' + i.id, { method: 'DELETE' }); s.reload(); } };
  return <>
    <div className="row" style={{ justifyContent: 'space-between' }}><h1><span style={{ color: 'var(--c-invite)' }}>✉</span> Convites</h1><button className="btn teal" onClick={() => modal('invite', { onDone: s.reload })}>＋ Criar convites</button></div>
    <Loading s={s} />{s.data && (s.data.length ? <table><thead><tr><th>Assunto</th><th>Curso</th><th>Público</th><th>Aberto</th><th>Inscrições</th><th>Criado</th><th /></tr></thead><tbody>{s.data.map((i) => <tr key={i.id}>
      <td><b>{i.subject}</b></td><td><Link to={`/app/library/${i.course_id}`}>{i.course_title}</Link></td><td>{i.is_public ? <span className="tag green">público</span> : <span className="tag gray">privado</span>}</td><td>{i.is_open ? <span className="tag green">sim</span> : <span className="tag red">não</span>}</td><td>{i.reg_count} / {i.reg_cap || '∞'}</td><td className="small">{fmtDate(i.created_at)}</td>
      <td style={{ whiteSpace: 'nowrap' }}>{i.is_public ? <button className="btn sm teal" onClick={() => copy(i.url, toast)}>Copiar link</button> : null} <button className="btn sm ghost" onClick={() => toggle(i)}>{i.is_open ? 'Fechar' : 'Abrir'}</button> <button className="btn sm red" onClick={() => del(i)}>✕</button></td></tr>)}</tbody></table> : <div className="empty">Nenhum convite. Convites públicos geram um link de auto-inscrição; privados matriculam alunos específicos.</div>)}
  </>;
}

// ---------------- Relatórios ----------------
function LineChart({ series, days = 60 }) {
  const end = new Date(); const pts = Array.from({ length: days }, (_, i) => { const d = new Date(end); d.setDate(d.getDate() - (days - 1 - i)); return d.toISOString().slice(0, 10); });
  const W = 600, H = 200, P = 28; const max = Math.max(1, ...series.flatMap((s) => s.data.map((d) => d.v)));
  const x = (i) => P + (i * (W - P - 10)) / (days - 1), y = (v) => H - P - (v * (H - P - 10)) / max;
  return <svg className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none"><line x1={P} x2={W - 10} y1={H - P} y2={H - P} stroke="#ccd" /><text x={4} y={14} fontSize="10" fill="#889">{max}</text>
    {[0, 15, 30, 45, 59].map((i) => <text key={i} x={x(i)} y={H - 8} fontSize="10" fill="#889" textAnchor="middle">{pts[i].slice(5).split('-').reverse().join('/')}</text>)}
    {series.map((s) => { const m = Object.fromEntries(s.data.map((d) => [d.k, d.v])); return <polyline key={s.name} fill="none" stroke={s.color} strokeWidth="2" points={pts.map((p, i) => `${x(i)},${y(m[p] || 0)}`).join(' ')} />; })}
    {series.map((s, i) => <g key={s.name}><rect x={W - 150} y={10 + i * 14} width="10" height="3" fill={s.color} /><text x={W - 136} y={14 + i * 14} fontSize="10" fill="#556">{s.name}</text></g>)}</svg>;
}
function Reports() {
  const qp = new URLSearchParams(location.search); const [f, set] = useState({ courseId: qp.get('course') || '', from: '', to: '' });
  const courses = useLoad(() => api('/api/courses'));
  const s = useLoad(() => api('/api/reports?' + new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, v]) => v)))), [f.courseId, f.from, f.to]);
  const ev = useLoad(() => api('/api/events?limit=60'));
  const d = s.data; const sm = d?.summary || {}; const pct = (a) => (sm.regs ? Math.round(((a || 0) / sm.regs) * 100) : 0);
  return <>
    <h1><span style={{ color: 'var(--c-history)' }}>📊</span> Relatórios e histórico</h1>
    <div className="toolbar"><label>Curso<select value={f.courseId} onChange={(e) => set({ ...f, courseId: e.target.value })}><option value="">Todos os cursos</option>{courses.data?.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
      <label>De<input type="date" value={f.from} onChange={(e) => set({ ...f, from: e.target.value })} /></label><label>Até<input type="date" value={f.to} onChange={(e) => set({ ...f, to: e.target.value })} /></label><div className="grow" />
      <button className="btn brown" onClick={() => download('/api/reports/registrations.csv', null, 'relatorio.csv')}>⬇ Exportar matrículas (CSV)</button></div>
    <Loading s={s} />
    {d && <>
      <Panel title="Dados de desempenho" color="var(--c-history)">
        <div className="big" style={{ marginBottom: 14 }}>{sm.learners || 0} alunos, {sm.courses || 0} cursos e {sm.regs || 0} matrículas</div>
        <div className="grid2"><div className="grid2" style={{ gap: 14 }}>
          <div><div className="big">{sm.started || 0}<small>iniciaram</small></div><div className="muted small">{sm.learners ? (sm.started / sm.learners).toFixed(1) : 0} por aluno</div></div>
          <div><div className="big">{((sm.seconds || 0) / 3600 / Math.max(1, sm.learners)).toFixed(1)}<small>horas por aluno</small></div><div className="muted small">{((sm.seconds || 0) / 3600).toFixed(1)} horas no total</div></div>
          <div><div className="big">{pct(sm.completed)}%<small>concluíram</small></div><div className="muted small">{sm.completed || 0} de {sm.regs || 0}</div></div>
          <div><div className="big">{Math.round(sm.avg_score || 0)}%<small>nota média</small></div></div>
          <div><div className="big">{pct(sm.passed)}%<small>aprovados</small></div><div className="muted small">{sm.passed || 0} de {sm.regs || 0}</div></div>
          <div><div className="big">{pct(sm.failed)}%<small>reprovados</small></div></div></div>
          <div style={{ background: '#e8eef6', borderRadius: 6, padding: 10 }}><b>Quando os alunos estão treinando?</b><LineChart series={[{ name: 'Acessos', color: '#d9342b', data: d.days.map((x) => ({ k: x.day, v: x.launches })) }, { name: 'Conclusões', color: '#2e9d57', data: d.completions.map((x) => ({ k: x.day, v: x.n })) }]} /></div></div>
      </Panel>
      <div className="grid2">
        <Panel title="Por curso" color="var(--c-library)" pad={false}><table><thead><tr><th>Curso</th><th>Matr.</th><th>Concl.</th><th>Nota</th><th>Horas</th></tr></thead><tbody>{d.byCourse.map((c) => <tr key={c.id}><td><Link to={`/app/library/${c.id}`}>{c.title}</Link><div className="bar-h"><i style={{ width: (c.regs ? (c.completed / c.regs) * 100 : 0) + '%' }} /></div></td><td>{c.regs}</td><td>{c.completed || 0}</td><td>{c.avg_score != null ? Math.round(c.avg_score) + '%' : '—'}</td><td>{((c.seconds || 0) / 3600).toFixed(1)}</td></tr>)}</tbody></table></Panel>
        <Panel title="Alunos" color="var(--c-people)" pad={false}><table><thead><tr><th>Aluno</th><th>Matr.</th><th>Concl.</th><th>Nota</th><th>Tempo</th></tr></thead><tbody>{d.learners.map((l) => <tr key={l.id}><td><Link to={`/app/people/${l.id}`}>{name(l)}</Link></td><td>{l.regs}</td><td>{l.completed}</td><td>{l.avg_score != null ? Math.round(l.avg_score) + '%' : '—'}</td><td>{fmtTime(l.seconds)}</td></tr>)}</tbody></table></Panel>
      </div>
      {d.interactions.length > 0 && <Panel title="Análise de questões (interações SCORM) — mais difíceis primeiro" color="var(--c-home)" pad={false}><table><thead><tr><th>Questão</th><th>Respostas</th><th>% acerto</th></tr></thead><tbody>{d.interactions.map((i) => <tr key={i.id}><td>{i.id}</td><td>{i.total}</td><td style={{ width: 240 }}><div className="row"><div className="bar-h grow"><i style={{ width: (i.correct / i.total) * 100 + '%', background: i.correct / i.total < 0.5 ? '#d0453a' : 'var(--accent)' }} /></div>{Math.round((i.correct / i.total) * 100)}%</div></td></tr>)}</tbody></table></Panel>}
    </>}
    <Panel title="Histórico de eventos" color="var(--c-history)">{ev.data?.map((e) => <div key={e.id} style={{ padding: '6px 0', borderBottom: '1px solid #eef1f4' }}><span className="tag" style={{ marginRight: 8 }}>{e.type}</span>{e.message} <span className="muted small">· {fmtDate(e.created_at)}{e.user_name ? ' · ' + e.user_name : ''}</span></div>)}</Panel>
  </>;
}

// ---------------- Estúdio de IA ----------------
function AIStudio({ jobId }) {
  const jobs = useLoad(() => api('/api/ai/jobs')); const settings = useLoad(() => api('/api/settings'));
  const [f, set] = useState({ topic: '', client: '', audience: '', level: 'intermediário', modules: 4, sectionsPerModule: 3, quizPerModule: 3, finalQuestions: 5, language: 'Português (Brasil)', tone: 'profissional, direto e prático', objectives: '', sourceText: '' });
  const [busy, setBusy] = useState(false); const { toast } = useApp(); const prov = useLoad(() => api('/api/ai/providers'));
  const gen = async (e) => { e.preventDefault(); setBusy(true); try { const r = await api('/api/ai/generate', { method: 'POST', body: f }); toast(r.engine === 'demo' ? 'Roteiro de demonstração gerado (configure um provedor de IA em Conta)' : `Roteiro gerado com ${r.model || r.engine}`); navigate('/app/ai/' + r.id); } catch (x) { toast(x.message, true); } finally { setBusy(false); } };
  const loadFile = async (file) => { const t = await file.text(); set({ ...f, sourceText: t.slice(0, 60000) }); toast(`Material carregado (${t.length} caracteres)`); };
  if (jobId) return <OutlineEditor id={jobId} onBack={() => { navigate('/app/ai'); jobs.reload(); }} />;
  const v = (k) => ({ value: f[k], onChange: (e) => set({ ...f, [k]: e.target.value }) });
  return <>
    <h1><span style={{ color: 'var(--c-ai)' }}>✨</span> Estúdio de criação com IA</h1>
    <p className="muted" style={{ marginTop: -8 }}>Descreva o treinamento pedido pelo cliente. A IA gera o roteiro instrucional completo (módulos, conteúdo, exemplos e avaliações); você revisa, ajusta e publica como pacote SCORM pronto para rodar aqui ou em qualquer LMS. Motor padrão: <b>{settings.data?.ai === 'demo' ? 'demonstração — configure em Conta › Motor de IA' : settings.data?.ai || '…'}</b></p>
    <div className="grid2" style={{ gridTemplateColumns: '1.3fr 1fr', alignItems: 'start' }}>
      <Panel title="Novo treinamento" color="var(--c-ai)"><form onSubmit={gen}>
        <Field label="Tema do treinamento *"><input required {...v('topic')} placeholder="Ex.: Liderança ágil para gestores de tecnologia" /></Field>
        <div className="grid2" style={{ gap: 12 }}><Field label="Cliente / empresa"><input {...v('client')} placeholder="Ex.: Grupo Moura" /></Field><Field label="Público-alvo"><input {...v('audience')} placeholder="Ex.: líderes de primeira linha" /></Field>
          <Field label="Nível"><select {...v('level')}><option>introdutório</option><option>intermediário</option><option>avançado</option><option>executivo</option></select></Field><Field label="Idioma"><input {...v('language')} /></Field>
          <Field label="Módulos"><input type="number" min="1" max="12" {...v('modules')} /></Field><Field label="Seções por módulo"><input type="number" min="1" max="8" {...v('sectionsPerModule')} /></Field>
          <Field label="Questões por módulo"><input type="number" min="0" max="10" {...v('quizPerModule')} /></Field><Field label="Questões na avaliação final"><input type="number" min="0" max="30" {...v('finalQuestions')} /></Field></div>
        <div className="grid2" style={{ gap: 12 }}><Field label="Motor de IA"><select value={f.provider || ''} onChange={(e) => set({ ...f, provider: e.target.value, model: '' })}><option value="">Padrão ({prov.data?.providers.find((p) => p.id === prov.data?.active)?.label || 'demonstração'})</option>{(prov.data?.providers || []).filter((p) => p.configured).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></Field>
          <Field label="Modelo (opcional)"><input value={f.model || ''} onChange={(e) => set({ ...f, model: e.target.value })} placeholder={(prov.data?.providers.find((p) => p.id === (f.provider || prov.data?.active)) || {}).model || 'modelo padrão do provedor'} /></Field></div>
        <Field label="Tom de voz"><input {...v('tone')} /></Field>
        <Field label="Objetivos pedidos pelo cliente"><textarea {...v('objectives')} placeholder="O que os participantes devem ser capazes de fazer ao final?" /></Field>
        <Field label="Material de referência (opcional)"><textarea {...v('sourceText')} placeholder="Cole aqui ementa, apostila, política interna, transcrição…" style={{ minHeight: 120 }} /><input type="file" accept=".txt,.md,.csv,.html,.json" onChange={(e) => e.target.files[0] && loadFile(e.target.files[0])} /></Field>
        <button className="btn gold" disabled={busy} style={{ padding: '10px 18px' }}>{busy ? <><span className="spinner" style={{ borderTopColor: '#fff' }} /> Gerando roteiro… (pode levar até 2 min)</> : '✨ Gerar roteiro com IA'}</button>
      </form></Panel>
      <Panel title="Rascunhos e cursos gerados" color="var(--c-ai)" pad={false}>{jobs.data?.length ? <table><tbody>{jobs.data.map((j) => <tr key={j.id}><td><Link to={'/app/ai/' + j.id}><b>{j.prompt.topic}</b></Link><div className="small muted">{j.prompt.client} · {fmtDate(j.created_at)}</div></td><td>{j.status === 'published' ? <Link to={`/app/library/${j.course_id}`} className="tag green">publicado</Link> : <span className="tag">{j.status === 'draft' ? 'rascunho' : j.status}</span>}</td></tr>)}</tbody></table> : <div className="empty">Nenhum rascunho ainda.</div>}</Panel>
    </div>
  </>;
}
function OutlineEditor({ id, onBack }) {
  const s = useLoad(() => api('/api/ai/jobs/' + id), [id]); const { toast } = useApp();
  const [o, setO] = useState(null); const [pub, setPub] = useState({ standard: 'scorm12', mastery: 70, primary: '#1f3a52', accent: '#5cb85c' }); const [busy, setBusy] = useState('');
  useEffect(() => { if (s.data) setO(s.data.outline); }, [s.data]);
  if (!o) return <Loading s={s} />;
  const up = (fn) => { const n = JSON.parse(JSON.stringify(o)); fn(n); setO(n); };
  const save = async () => { await api('/api/ai/jobs/' + id, { method: 'PUT', body: { outline: o } }); toast('Rascunho salvo'); };
  const refine = async (mi, si) => { const ins = prompt('Como a IA deve reescrever esta seção? (ex.: "mais exemplos do varejo", "linguagem mais simples")'); if (!ins) return; setBusy(`r${mi}-${si}`);
    try { const n = await api('/api/ai/refine', { method: 'POST', body: { section: o.modules[mi].sections[si], instruction: ins, context: o.title, provider: s.data.prompt?.provider || undefined, model: s.data.prompt?.model || undefined } }); up((x) => { x.modules[mi].sections[si] = { ...x.modules[mi].sections[si], ...n }; }); } catch (e) { toast(e.message, true); } setBusy(''); };
  const publish = async () => { setBusy('pub'); try { await api('/api/ai/jobs/' + id, { method: 'PUT', body: { outline: o } }); const r = await api(`/api/ai/jobs/${id}/publish`, { method: 'POST', body: pub }); toast('Curso publicado na biblioteca'); navigate('/app/library/' + r.courseId); } catch (e) { toast(e.message, true); } setBusy(''); };
  const dl = async () => { await api('/api/ai/jobs/' + id, { method: 'PUT', body: { outline: o } }); download(`/api/ai/jobs/${id}/download`, pub, 'curso.zip'); };
  const Q = ({ list, path }) => <div style={{ marginTop: 8 }}>{list.map((q, qi) => <div key={qi} style={{ background: '#f7f9fb', padding: 10, borderRadius: 6, marginBottom: 8 }}>
    <input style={{ width: '100%', fontWeight: 600 }} value={q.question} onChange={(e) => up((x) => { path(x)[qi].question = e.target.value; })} />
    {q.options.map((op, oi) => <div className="row" key={oi} style={{ marginTop: 4 }}><input type="radio" checked={q.correct === oi} onChange={() => up((x) => { path(x)[qi].correct = oi; })} title="Resposta correta" /><input className="grow" value={op} onChange={(e) => up((x) => { path(x)[qi].options[oi] = e.target.value; })} /></div>)}
    <div className="row" style={{ marginTop: 4 }}><input className="grow small" value={q.explanation || ''} placeholder="Explicação (feedback)" onChange={(e) => up((x) => { path(x)[qi].explanation = e.target.value; })} /><button className="btn sm ghost" onClick={() => up((x) => { path(x).splice(qi, 1); })}>remover</button></div></div>)}
    <button className="btn sm ghost" onClick={() => up((x) => { path(x).push({ question: 'Nova questão', options: ['A', 'B', 'C', 'D'], correct: 0, explanation: '' }); })}>＋ Questão</button></div>;
  return <>
    <div className="row" style={{ justifyContent: 'space-between' }}><h1 style={{ margin: 0 }}><button className="btn ghost" onClick={onBack}>←</button> Revisar roteiro</h1><div className="row"><button className="btn ghost" onClick={save}>💾 Salvar rascunho</button><button className="btn ghost" onClick={dl}>⬇ Baixar SCORM</button><button className="btn green" onClick={publish} disabled={busy === 'pub'}>{busy === 'pub' ? 'Publicando…' : '🚀 Publicar na biblioteca'}</button></div></div>
    <Panel title="Publicação" color="var(--c-ai)"><div className="row"><Field label="Padrão"><select value={pub.standard} onChange={(e) => setPub({ ...pub, standard: e.target.value })}><option value="scorm12">SCORM 1.2 (máxima compatibilidade)</option><option value="scorm2004">SCORM 2004 4ª edição</option></select></Field>
      <Field label="Nota mínima (%)"><input type="number" value={pub.mastery} onChange={(e) => setPub({ ...pub, mastery: Number(e.target.value) })} /></Field><Field label="Cor principal (marca do cliente)"><input type="color" value={pub.primary} onChange={(e) => setPub({ ...pub, primary: e.target.value })} /></Field><Field label="Cor de destaque"><input type="color" value={pub.accent} onChange={(e) => setPub({ ...pub, accent: e.target.value })} /></Field>
      {s.data.course_id && <Link className="btn ghost" to={`/app/library/${s.data.course_id}`}>Ver curso publicado (republicar cria nova versão)</Link>}</div></Panel>
    <Panel title="Dados gerais" color="var(--c-ai)">
      <Field label="Título"><input value={o.title} onChange={(e) => up((x) => { x.title = e.target.value; })} /></Field>
      <Field label="Descrição"><textarea value={o.description} onChange={(e) => up((x) => { x.description = e.target.value; })} /></Field>
      <Field label="Objetivos (um por linha)"><textarea value={(o.objectives || []).join('\n')} onChange={(e) => up((x) => { x.objectives = e.target.value.split('\n'); })} /></Field>
    </Panel>
    {o.modules.map((m, mi) => <div className="outline-mod" key={mi}><header><b>{mi + 1}.</b><input className="grow" style={{ fontWeight: 600 }} value={m.title} onChange={(e) => up((x) => { x.modules[mi].title = e.target.value; })} />
      <button className="btn sm ghost" disabled={mi === 0} onClick={() => up((x) => { [x.modules[mi - 1], x.modules[mi]] = [x.modules[mi], x.modules[mi - 1]]; })}>↑</button><button className="btn sm ghost" onClick={() => up((x) => { x.modules.splice(mi, 1); })}>✕</button></header>
      <div className="sec"><Field label="Resumo"><textarea style={{ minHeight: 50 }} value={m.summary} onChange={(e) => up((x) => { x.modules[mi].summary = e.target.value; })} /></Field></div>
      {m.sections.map((sec, si) => <div className="sec" key={si}><div className="row"><input className="grow" style={{ fontWeight: 600 }} value={sec.heading} onChange={(e) => up((x) => { x.modules[mi].sections[si].heading = e.target.value; })} />
        <button className="btn sm gold" onClick={() => refine(mi, si)} disabled={!!busy}>{busy === `r${mi}-${si}` ? '…' : '✨ Reescrever com IA'}</button><button className="btn sm ghost" onClick={() => up((x) => { x.modules[mi].sections.splice(si, 1); })}>✕</button></div>
        <textarea style={{ marginTop: 6, minHeight: 110 }} value={sec.body} onChange={(e) => up((x) => { x.modules[mi].sections[si].body = e.target.value; })} />
        <div className="grid2" style={{ gap: 10, marginTop: 6 }}><Field label="Pontos-chave (um por linha)"><textarea style={{ minHeight: 60 }} value={(sec.keyPoints || []).join('\n')} onChange={(e) => up((x) => { x.modules[mi].sections[si].keyPoints = e.target.value.split('\n'); })} /></Field><Field label="Exemplo prático"><textarea style={{ minHeight: 60 }} value={sec.example || ''} onChange={(e) => up((x) => { x.modules[mi].sections[si].example = e.target.value; })} /></Field></div></div>)}
      <div className="sec"><button className="btn sm ghost" onClick={() => up((x) => { x.modules[mi].sections.push({ heading: 'Nova seção', body: '', keyPoints: [], example: '' }); })}>＋ Seção</button><h4 style={{ margin: '12px 0 0' }}>Verificação de aprendizagem</h4><Q list={m.quiz || []} path={(x) => (x.modules[mi].quiz = x.modules[mi].quiz || [])} /></div></div>)}
    <button className="btn ghost" onClick={() => up((x) => { x.modules.push({ title: 'Novo módulo', summary: '', sections: [{ heading: 'Introdução', body: '', keyPoints: [] }], quiz: [] }); })}>＋ Módulo</button>
    <Panel title="Avaliação final" color="var(--c-ai)"><Q list={o.finalAssessment || []} path={(x) => (x.finalAssessment = x.finalAssessment || [])} /></Panel>
  </>;
}

// ---------------- LRS / Apps / Conta ----------------
function LRS() {
  const s = useLoad(() => api('/api/statements?limit=200')); const apps = useLoad(() => api('/api/apps')); const [open, setOpen] = useState(null);
  return <>
    <h1><span style={{ color: 'var(--c-xapi)' }}>⇄</span> xAPI LRS</h1>
    <Panel title="Endpoint" color="var(--c-xapi)"><p>Endpoint xAPI: <span className="code">{location.origin}/xapi/</span> · autenticação Basic com <b>App ID</b> e <b>chave secreta</b> (veja Apps / API). Cursos SCORM também geram statements automaticamente (conversão SCORM → xAPI).</p>
      {apps.data?.[0] && <p className="small muted">Ex.: curl -u {apps.data[0].id}:&lt;secret&gt; {location.origin}/xapi/statements</p>}</Panel>
    <Panel title="Statements recentes" color="var(--c-xapi)" pad={false}><Loading s={s} />{s.data && (s.data.length ? <table><thead><tr><th>Quando</th><th>Ator</th><th>Verbo</th><th>Objeto</th></tr></thead><tbody>{s.data.map((st) => <React.Fragment key={st.id}><tr onClick={() => setOpen(open === st.id ? null : st.id)} style={{ cursor: 'pointer' }}><td className="small">{fmtDate(st.timestamp)}</td><td>{st.actor?.name || st.actor?.mbox}</td><td><span className="tag">{st.verb?.display?.['en-US'] || st.verb?.id?.split('/').pop()}</span></td><td>{st.object?.definition?.name?.['pt-BR'] || st.object?.definition?.name?.['en-US'] || st.object?.id}</td></tr>
      {open === st.id && <tr><td colSpan="4"><pre className="code">{JSON.stringify(st, null, 2)}</pre></td></tr>}</React.Fragment>)}</tbody></table> : <div className="empty">Nenhum statement recebido.</div>)}</Panel>
  </>;
}
function Apps() {
  const s = useLoad(() => api('/api/apps')); const { toast } = useApp(); const [show, setShow] = useState({});
  const add = async () => { const n = prompt('Nome da aplicação'); if (n) { await api('/api/apps', { method: 'POST', body: { name: n } }); s.reload(); } };
  const rotate = async (a) => { if (confirm('Gerar nova chave secreta? Integrações com a chave antiga deixarão de funcionar.')) { await api('/api/apps/' + a.id, { method: 'PUT', body: { rotate: true } }); s.reload(); } };
  const del = async (a) => { if (confirm('Excluir aplicação?')) { try { await api('/api/apps/' + a.id, { method: 'DELETE' }); s.reload(); } catch (e) { toast(e.message, true); } } };
  return <>
    <div className="row" style={{ justifyContent: 'space-between' }}><h1><span style={{ color: 'var(--c-apps)' }}>🔗</span> Apps / API</h1><button className="btn blue" onClick={add}>＋ Adicionar aplicação</button></div>
    <div className="grid2" style={{ gridTemplateColumns: '1.4fr 1fr', alignItems: 'start' }}>
      <Panel title="Aplicações" color="var(--c-apps)">{s.data?.map((a) => <div key={a.id} style={{ borderBottom: '1px solid #eef1f4', padding: '12px 0' }}><div className="row"><b className="grow">{a.name}</b><button className="btn sm ghost" onClick={() => setShow({ ...show, [a.id]: !show[a.id] })}>{show[a.id] ? 'Ocultar' : 'Detalhes'}</button><button className="btn sm ghost" onClick={() => rotate(a)}>Nova chave</button><button className="btn sm red" onClick={() => del(a)}>✕</button></div>
        <div className="small muted">App ID: <b>{a.id}</b> · {a.regs} matrículas · {a.courses} cursos · criado {fmtDate(a.created_at)}</div>
        {show[a.id] && <div className="kv" style={{ marginTop: 8 }}><b>Chave secreta</b><span className="code">{a.secret} <button className="btn sm ghost" onClick={() => copy(a.secret, toast)}>copiar</button></span><b>Conversão SCORM→xAPI</b><span><input type="checkbox" defaultChecked={!!a.xapi_conversion} onChange={async (e) => { await api('/api/apps/' + a.id, { method: 'PUT', body: { xapi_conversion: e.target.checked ? 1 : 0 } }); toast('Salvo'); }} /></span></div>}</div>)}</Panel>
      <Panel title="Pontos de acesso" color="var(--c-apps)"><div className="kv" style={{ gridTemplateColumns: '1fr' }}><b>API REST</b><span className="code">{location.origin}/api/v2</span><b>xAPI endpoint</b><span className="code">{location.origin}/xapi/</span></div>
        <pre className="code" style={{ marginTop: 12 }}>{`# Listar cursos
curl -u APP_ID:SECRET ${location.origin}/api/v2/courses
# Importar pacote
curl -u APP_ID:SECRET -F file=@curso.zip ${location.origin}/api/v2/courses/importJobs/upload
# Criar matrícula e obter link
curl -u APP_ID:SECRET -H 'Content-Type: application/json' \\
 -d '{"courseId":"C...","learner":{"id":"ana@empresa.com","firstName":"Ana","lastName":"Lima"}}' \\
 ${location.origin}/api/v2/registrations
# Progresso
curl -u APP_ID:SECRET ${location.origin}/api/v2/registrations/R...`}</pre></Panel></div>
  </>;
}

// ---------------- Motor de IA (provedores) ----------------
function AIEngines() {
  const s = useLoad(() => api('/api/ai/providers')); const { toast } = useApp();
  const [edit, setEdit] = useState({}); const [models, setModels] = useState({}); const [busy, setBusy] = useState('');
  if (!s.data) return <Loading s={s} />;
  const d = s.data; const f = (id, k) => edit[id]?.[k];
  const set = (id, k, v) => setEdit({ ...edit, [id]: { ...edit[id], [k]: v } });
  const save = async (p, extra = {}) => { setBusy('save' + p.id); try { const e = edit[p.id] || {}; await api('/api/ai/providers/' + p.id, { method: 'PUT', body: { ...(e.apiKey ? { apiKey: e.apiKey } : {}), ...(e.model !== undefined ? { model: e.model } : {}), ...(e.baseUrl !== undefined ? { baseUrl: e.baseUrl } : {}), ...extra } }); setEdit({ ...edit, [p.id]: {} }); toast(`${p.label} salvo`); s.reload(); } catch (x) { toast(x.message, true); } setBusy(''); };
  const test = async (p) => { setBusy('test' + p.id); try { const r = await api(`/api/ai/providers/${p.id}/test`, { method: 'POST', body: {} }); toast(r.ok ? `✔ ${p.label} respondeu em ${(r.ms / 1000).toFixed(1)}s (${r.model})` : r.error, !r.ok); s.reload(); } catch (x) { toast(x.message, true); } setBusy(''); };
  const list = async (p) => { setBusy('list' + p.id); try { const r = await api(`/api/ai/providers/${p.id}/models`); setModels({ ...models, [p.id]: r }); toast(`${r.length} modelos disponíveis em ${p.label}`); } catch (x) { toast(x.message, true); } setBusy(''); };
  const activate = async (id) => { await api('/api/ai/active', { method: 'PUT', body: { provider: id } }); toast('Provedor padrão atualizado'); s.reload(); };
  return <Panel title="Motor de IA" color="var(--c-ai)" right={<span className="small">Padrão em uso: <b>{d.providers.find((p) => p.id === d.active)?.label || 'demonstração'}</b></span>}>
    <p className="small muted" style={{ marginTop: 0 }}>Cadastre a chave de um ou mais provedores. As chaves ficam criptografadas no banco e nunca voltam para o navegador. O provedor padrão é usado no Estúdio IA, que também permite escolher outro a cada geração.</p>
    <div style={{ display: 'grid', gap: 12 }}>{d.providers.map((p) => { const lt = p.lastTest; return <div key={p.id} style={{ border: '1px solid var(--line)', borderRadius: 8, padding: 14, background: d.active === p.id ? '#fffaf0' : '#fff' }}>
      <div className="row" style={{ marginBottom: 10 }}><b className="grow">{p.label}</b>
        {p.configured ? <span className="tag green">configurado</span> : <span className="tag gray">sem chave</span>}
        {p.keySource && <span className="small muted">{p.keySource} {p.keyHint}</span>}
        {lt && <span className={'small ' + (lt.ok ? 'st-completed' : 'st-failed')} title={lt.error || lt.reply}>{lt.ok ? '✔ testado' : '✖ falhou'}</span>}
        <label className="check small" style={{ margin: 0 }}><input type="radio" name="aiActive" checked={d.chosen === p.id} disabled={!p.configured} onChange={() => activate(p.id)} />padrão</label></div>
      <div className="grid2" style={{ gridTemplateColumns: p.editableBaseUrl ? '1.2fr 1fr 1.2fr' : '1.2fr 1fr', gap: 10 }}>
        <Field label={<>Chave de API · <a href={p.keyUrl} target="_blank" rel="noreferrer">obter chave</a></>}><input type="password" autoComplete="new-password" placeholder={p.configured ? 'Manter a chave atual' : 'Cole a chave aqui'} value={f(p.id, 'apiKey') || ''} onChange={(e) => set(p.id, 'apiKey', e.target.value)} /></Field>
        <Field label="Modelo"><input list={'models-' + p.id} value={f(p.id, 'model') ?? p.model} onChange={(e) => set(p.id, 'model', e.target.value)} /><datalist id={'models-' + p.id}>{(models[p.id] || []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</datalist></Field>
        {p.editableBaseUrl && <Field label="Endpoint (compatível com OpenAI)"><input placeholder={p.defaultBaseUrl} value={f(p.id, 'baseUrl') ?? p.baseUrl} onChange={(e) => set(p.id, 'baseUrl', e.target.value)} /></Field>}
      </div>
      {p.id === 'llama' && <p className="small muted" style={{ margin: '0 0 8px' }}>Use a Llama API da Meta (padrão), ou um endpoint compatível: Groq <code>https://api.groq.com/openai/v1</code>, Together <code>https://api.together.xyz/v1</code> ou Ollama.</p>}
      <div className="row"><button className="btn sm green" disabled={busy === 'save' + p.id} onClick={() => save(p)}>Salvar</button>
        <button className="btn sm ghost" disabled={!p.configured || !!busy} onClick={() => test(p)}>{busy === 'test' + p.id ? 'Testando…' : 'Testar conexão'}</button>
        <button className="btn sm ghost" disabled={!p.configured || !!busy} onClick={() => list(p)}>{busy === 'list' + p.id ? 'Buscando…' : 'Listar modelos'}</button>
        {p.keySource === 'plataforma' && <button className="btn sm ghost" onClick={() => confirm(`Remover a chave do ${p.label}?`) && save(p, { clearKey: true })}>Remover chave</button>}
        {lt && !lt.ok && <span className="small st-failed">{lt.error}</span>}</div>
    </div>; })}</div>
  </Panel>;
}
function Account() {
  const s = useLoad(() => api('/api/settings')); const { toast, refreshUser } = useApp(); const [b, setB] = useState(null); const [pw, setPw] = useState({ current: '', password: '' }); const [nu, setNu] = useState({ name: '', email: '', password: '' });
  useEffect(() => { if (s.data) setB(s.data.brand); }, [s.data]);
  if (!b) return <Loading s={s} />;
  const saveBrand = async () => { await api('/api/settings', { method: 'PUT', body: { brand: b } }); toast('Marca atualizada'); refreshUser(); };
  return <>
    <h1>⚙ Conta e configurações</h1>
    <div className="grid2" style={{ alignItems: 'start' }}>
      <Panel title="Marca da plataforma (white label)" color="var(--c-account)"><Field label="Nome da plataforma"><input value={b.name} onChange={(e) => setB({ ...b, name: e.target.value })} /></Field><Field label="Texto do logotipo"><input value={b.logoText} onChange={(e) => setB({ ...b, logoText: e.target.value })} /></Field>
        <div className="row"><Field label="Cor principal"><input type="color" value={b.color} onChange={(e) => setB({ ...b, color: e.target.value })} /></Field><Field label="Cor de destaque"><input type="color" value={b.accent} onChange={(e) => setB({ ...b, accent: e.target.value })} /></Field></div><button className="btn green" onClick={saveBrand}>Salvar</button></Panel>
      <Panel title="Usuários administradores" color="var(--c-account)">{s.data.users.map((u) => <div key={u.id} className="row" style={{ padding: '6px 0', borderBottom: '1px solid #eef1f4' }}><span className="grow"><b>{u.name}</b> <span className="muted">{u.email}</span></span><button className="btn sm ghost" onClick={async () => { if (confirm('Remover usuário?')) { try { await api('/api/users/' + u.id, { method: 'DELETE' }); s.reload(); } catch (e) { toast(e.message, true); } } }}>✕</button></div>)}
        <h4>Novo usuário</h4><div className="row"><input placeholder="Nome" value={nu.name} onChange={(e) => setNu({ ...nu, name: e.target.value })} /><input placeholder="E-mail" value={nu.email} onChange={(e) => setNu({ ...nu, email: e.target.value })} /><input type="password" placeholder="Senha" value={nu.password} onChange={(e) => setNu({ ...nu, password: e.target.value })} /><button className="btn blue" onClick={async () => { try { await api('/api/users', { method: 'POST', body: nu }); setNu({ name: '', email: '', password: '' }); s.reload(); toast('Usuário criado'); } catch (e) { toast(e.message, true); } }}>Adicionar</button></div></Panel>
      <Panel title="Alterar minha senha" color="var(--c-account)"><div className="row"><input type="password" placeholder="Senha atual" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /><input type="password" placeholder="Nova senha" value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} /><button className="btn blue" onClick={async () => { try { await api('/api/users/me/password', { method: 'PUT', body: pw }); setPw({ current: '', password: '' }); toast('Senha alterada'); } catch (e) { toast(e.message, true); } }}>Salvar</button></div></Panel>
      <div style={{ gridColumn: "1 / -1" }}><AIEngines /></div>
      <Panel title="Ambiente" color="var(--c-account)"><div className="kv"><b>URL base</b><span>{s.data.baseUrl}</span><b>Armazenamento</b><span>{s.data.storage}</span><b>Motor de IA</b><span>{s.data.ai === 'demo' ? 'demonstração (configure um provedor abaixo)' : s.data.ai}</span></div></Panel>
    </div>
  </>;
}

// ---------------- Modais globais ----------------
const MAX_FILES = 10;
function ImportModal({ onClose, url }) {
  const [items, setItems] = useState([]); const [over, setOver] = useState(false); const [busy, setBusy] = useState(false); const [u, setU] = useState(''); const [title, setTitle] = useState(''); const { toast, user } = useApp();
  const add = (list) => {
    const zips = [...list].filter((f) => /\.zip$/i.test(f.name));
    if (zips.length < list.length) toast('Somente arquivos .zip são aceitos', true);
    setItems((cur) => { const next = [...cur.filter((x) => x.status !== 'ok'), ...zips.map((f) => ({ file: f, status: 'aguardando', pct: 0 }))]; if (next.length > MAX_FILES) toast(`Máximo de ${MAX_FILES} arquivos por vez`, true); return next.slice(0, MAX_FILES); });
  };
  const upd = (i, patch) => setItems((cur) => cur.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const go = async () => {
    setBusy(true);
    if (url) { try { const c = await api('/api/courses/import-url', { method: 'POST', body: { url: u } }); toast(`Curso importado: ${c.title}`); window.dispatchEvent(new Event('courses-changed')); onClose(); navigate('/app/library/' + c.id); } catch (e) { toast(e.message, true); } setBusy(false); return; }
    const done = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].status === 'ok') continue;
      upd(i, { status: 'enviando', pct: 0, error: null });
      try {
        const c = await uploadZip(items[i].file, { title: items.length === 1 ? title : '' }, user.uploads, (p) => upd(i, { pct: Math.round(p), status: p >= 100 ? 'processando' : 'enviando' }));
        upd(i, { status: 'ok', course: c }); done.push(c);
      } catch (e) { upd(i, { status: 'erro', error: e.message }); }
    }
    setBusy(false);
    if (done.length) window.dispatchEvent(new Event('courses-changed'));
    const failed = items.length - done.length;
    if (!failed && done.length === 1) { toast(`Curso importado: ${done[0].title}`); onClose(); navigate('/app/library/' + done[0].id); }
    else toast(`${done.length} importado(s)${failed ? `, ${failed} com erro` : ''}`, !!failed);
  };
  const label = { aguardando: 'aguardando', enviando: 'enviando', processando: 'processando pacote…', ok: 'importado', erro: 'erro' };
  const pending = items.filter((x) => x.status !== 'ok').length;
  return <Modal wide={!url} title={url ? 'Importar de URL' : 'Importar pacotes SCORM, xAPI ou cmi5'} onClose={busy ? () => {} : onClose} footer={<><button className="btn ghost" disabled={busy} onClick={onClose}>{items.some((x) => x.status === 'ok') ? 'Fechar' : 'Cancelar'}</button><button className="btn green" disabled={busy || (url ? !u : !pending)} onClick={go}>{busy ? 'Importando…' : url ? 'Importar curso' : `Importar ${pending || ''} pacote${pending === 1 ? '' : 's'}`}</button></>}>
    {url ? <Field label="URL do arquivo .zip"><input value={u} onChange={(e) => setU(e.target.value)} placeholder="https://…/curso.zip" /></Field> : <>
      <div className={'dz' + (over ? ' on' : '')} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) add(e.dataTransfer.files); }} onClick={() => !busy && document.getElementById('zipIn').click()}>
        Arraste até {MAX_FILES} arquivos .zip aqui ou clique para escolher<div className="small muted">SCORM 1.2 · SCORM 2004 (2ª, 3ª, 4ª ed.) · xAPI (tincan.xml) · cmi5 · cada pacote vira um curso</div></div>
      <input id="zipIn" type="file" accept=".zip" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      {items.length > 0 && <table style={{ marginTop: 12 }}><tbody>{items.map((x, i) => <tr key={i}>
        <td style={{ width: '45%' }}><b>📦 {x.file.name}</b><div className="small muted">{(x.file.size / 1048576).toFixed(1)} MB</div></td>
        <td style={{ width: '35%' }}>{x.status === 'enviando' ? <><div className="bar-h"><i style={{ width: x.pct + '%' }} /></div><span className="small">enviando {x.pct}%</span></> : x.status === 'erro' ? <span className="small st-failed">✖ {x.error}</span> : x.status === 'ok' ? <Link to={`/app/library/${x.course.id}`} onClick={onClose} className="small st-completed">✔ {x.course.title}</Link> : <span className="small muted">{x.status === 'processando' ? <><span className="spinner" style={{ width: 12, height: 12, borderWidth: 2 }} /> {label[x.status]}</> : label[x.status]}</span>}</td>
        <td style={{ textAlign: 'right' }}>{!busy && x.status !== 'ok' && <button className="btn sm ghost" onClick={() => setItems(items.filter((_, k) => k !== i))}>remover</button>}</td></tr>)}</tbody></table>}
      {items.length === 1 && <Field label="Título (opcional — padrão: título do manifesto)"><input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>}
      {items.some((x) => x.status === 'erro') && !busy && <p className="small muted">Os arquivos com erro continuam na lista: clique em Importar para tentar de novo.</p>}</>}
  </Modal>;
}
function LearnerModal({ onClose, onDone }) {
  const [f, set] = useState({ firstName: '', lastName: '', email: '' }); const [bulk, setBulk] = useState(''); const { toast } = useApp();
  const go = async () => { try { await api('/api/learners', { method: 'POST', body: bulk ? { bulk } : f }); toast('Aluno(s) adicionado(s)'); onDone?.(); onClose(); } catch (e) { toast(e.message, true); } };
  return <Modal title="Adicionar pessoa" onClose={onClose} footer={<button className="btn green" onClick={go}>Salvar</button>}>
    <div className="grid2" style={{ gap: 12 }}><Field label="Nome"><input value={f.firstName} onChange={(e) => set({ ...f, firstName: e.target.value })} /></Field><Field label="Sobrenome"><input value={f.lastName} onChange={(e) => set({ ...f, lastName: e.target.value })} /></Field></div>
    <Field label="E-mail (ID do aluno)"><input type="email" value={f.email} onChange={(e) => set({ ...f, email: e.target.value })} /></Field>
    <Field label="…ou importação em lote (email;nome;sobrenome por linha)"><textarea value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={'ana@empresa.com;Ana;Lima\nbruno@empresa.com;Bruno;Souza'} /></Field>
  </Modal>;
}
function CoursePicker({ value, onChange }) { const s = useLoad(() => api('/api/courses')); return <select value={value} onChange={(e) => onChange(e.target.value)}><option value="">— Selecione um curso —</option>{s.data?.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select>; }
function LearnerPicker({ value, onChange }) {
  const s = useLoad(() => api('/api/learners')); const [q, setQ] = useState('');
  return <div><input placeholder="Filtrar…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: '100%', marginBottom: 6 }} /><div style={{ maxHeight: 200, overflow: 'auto', border: '1px solid var(--line)', borderRadius: 6, padding: 6 }}>
    {s.data?.filter((l) => (l.email + name(l)).toLowerCase().includes(q.toLowerCase())).map((l) => <label key={l.id} className="check"><input type="checkbox" checked={value.includes(l.id)} onChange={(e) => onChange(e.target.checked ? [...value, l.id] : value.filter((x) => x !== l.id))} />{name(l)} <span className="muted small">{l.email}</span></label>)}</div></div>;
}
function EnrollModal({ onClose, courseId: c0, learnerId, onDone }) {
  const [courseId, setC] = useState(c0 || ''); const [ids, setIds] = useState(learnerId ? [learnerId] : []); const [nl, setNl] = useState({ email: '', firstName: '', lastName: '' }); const [links, setLinks] = useState(null); const { toast } = useApp();
  const go = async () => { try { const r = await api('/api/registrations', { method: 'POST', body: ids.length ? { courseId, learnerIds: ids } : { courseId, learner: nl } }); setLinks(r); onDone?.(); } catch (e) { toast(e.message, true); } };
  return <Modal title="Matricular alunos" onClose={onClose} wide footer={!links && <button className="btn green" disabled={!courseId} onClick={go}>Matricular</button>}>
    {links ? <><p>Matrículas criadas. Envie os links de acesso:</p>{links.map((l) => <div key={l.id} className="row" style={{ marginBottom: 6 }}><b style={{ minWidth: 200 }}>{l.learner}</b><span className="code grow">{l.launchUrl}</span><button className="btn sm ghost" onClick={() => copy(l.launchUrl, toast)}>copiar</button></div>)}</> : <>
      {!c0 && <Field label="Curso"><CoursePicker value={courseId} onChange={setC} /></Field>}
      {!learnerId && <><Field label="Alunos existentes"><LearnerPicker value={ids} onChange={setIds} /></Field>{!ids.length && <div className="grid2" style={{ gridTemplateColumns: '2fr 1fr 1fr', gap: 8 }}><Field label="…ou novo aluno: e-mail"><input value={nl.email} onChange={(e) => setNl({ ...nl, email: e.target.value })} /></Field><Field label="Nome"><input value={nl.firstName} onChange={(e) => setNl({ ...nl, firstName: e.target.value })} /></Field><Field label="Sobrenome"><input value={nl.lastName} onChange={(e) => setNl({ ...nl, lastName: e.target.value })} /></Field></div>}</>}</>}
  </Modal>;
}
function DispatchModal({ onClose, courseId: c0, onDone }) {
  const [f, set] = useState({ courseId: c0 || '', name: '', destination: '', regCap: 0, expiresAt: '' }); const { toast } = useApp();
  const go = async () => { try { const d = await api('/api/dispatches', { method: 'POST', body: f }); toast('Dispatch criado — baixando pacote'); await download(`/api/dispatches/${d.id}/package`, null, 'dispatch.zip'); onDone?.(); onClose(); } catch (e) { toast(e.message, true); } };
  return <Modal title="Criar dispatch" onClose={onClose} footer={<button className="btn purple" disabled={!f.courseId} onClick={go}>Criar e baixar pacote</button>}>
    {!c0 && <Field label="Curso"><CoursePicker value={f.courseId} onChange={(v) => set({ ...f, courseId: v })} /></Field>}
    <Field label="Nome do dispatch"><input value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} placeholder="Ex.: Curso X — LMS do Cliente Y" /></Field>
    <Field label="Destino (cliente / LMS)"><input value={f.destination} onChange={(e) => set({ ...f, destination: e.target.value })} /></Field>
    <div className="grid2" style={{ gap: 12 }}><Field label="Limite de matrículas (0 = ilimitado)"><input type="number" value={f.regCap} onChange={(e) => set({ ...f, regCap: e.target.value })} /></Field><Field label="Expira em"><input type="date" value={f.expiresAt} onChange={(e) => set({ ...f, expiresAt: e.target.value })} /></Field></div>
    <p className="small muted">O pacote é um SCORM 1.2 leve que o cliente importa no LMS dele. O curso roda a partir desta plataforma e o status/nota é repassado ao LMS do cliente.</p>
  </Modal>;
}
function InviteModal({ onClose, courseId: c0, learnerIds: l0, onDone }) {
  const [f, set] = useState({ courseId: c0 || '', subject: '', message: '', isPublic: !l0, regCap: 0, expiresAt: '', learnerIds: l0 || [] }); const [res, setRes] = useState(null); const { toast } = useApp();
  const go = async () => { try { const r = await api('/api/invitations', { method: 'POST', body: f }); setRes(r); onDone?.(); } catch (e) { toast(e.message, true); } };
  return <Modal title="Criar convite" onClose={onClose} wide footer={!res && <button className="btn teal" disabled={!f.courseId} onClick={go}>Criar convite</button>}>
    {res ? <>{f.isPublic && <><p>Link público de inscrição:</p><div className="row"><span className="code grow">{res.url}</span><button className="btn sm teal" onClick={() => copy(res.url, toast)}>Copiar</button></div></>}
      {res.links.length > 0 && <><p>Links individuais:</p>{res.links.map((l) => <div key={l.email} className="row" style={{ marginBottom: 6 }}><b style={{ minWidth: 200 }}>{l.name}</b><span className="code grow">{l.launchUrl}</span><a className="btn sm ghost" href={`mailto:${l.email}?subject=${encodeURIComponent(f.subject)}&body=${encodeURIComponent((f.message ? f.message + '\n\n' : '') + 'Acesse: ' + l.launchUrl)}`}>✉ e-mail</a></div>)}</>}</> : <>
      {!c0 && <Field label="Curso"><CoursePicker value={f.courseId} onChange={(v) => set({ ...f, courseId: v })} /></Field>}
      <Field label="Assunto"><input value={f.subject} onChange={(e) => set({ ...f, subject: e.target.value })} placeholder="Convite para o treinamento…" /></Field>
      <Field label="Mensagem"><textarea value={f.message} onChange={(e) => set({ ...f, message: e.target.value })} /></Field>
      <div className="row"><label className="check"><input type="radio" checked={f.isPublic} onChange={() => set({ ...f, isPublic: true })} />Público (link de auto-inscrição)</label><label className="check"><input type="radio" checked={!f.isPublic} onChange={() => set({ ...f, isPublic: false })} />Privado (alunos selecionados)</label></div>
      {f.isPublic ? <div className="grid2" style={{ gap: 12 }}><Field label="Limite de inscrições (0 = ilimitado)"><input type="number" value={f.regCap} onChange={(e) => set({ ...f, regCap: e.target.value })} /></Field><Field label="Expira em"><input type="date" value={f.expiresAt} onChange={(e) => set({ ...f, expiresAt: e.target.value })} /></Field></div>
        : <Field label="Alunos"><LearnerPicker value={f.learnerIds} onChange={(v) => set({ ...f, learnerIds: v })} /></Field>}</>}
  </Modal>;
}

// ---------------- App ----------------
function App() {
  const [user, setUser] = useState(undefined); const [path, setPath] = useState(location.pathname); const [m, setM] = useState(null); const [t, setT] = useState(null); const tt = useRef();
  const refreshUser = useCallback(() => api('/api/auth/me').then((u) => { setUser(u); document.documentElement.style.setProperty('--bar', u.brand.color); document.documentElement.style.setProperty('--accent', u.brand.accent); document.title = u.brand.name; }).catch(() => setUser(null)), []);
  useEffect(() => { refreshUser(); const h = () => setPath(location.pathname); window.addEventListener('popstate', h); return () => window.removeEventListener('popstate', h); }, [refreshUser]);
  useEffect(() => { window.scrollTo(0, 0); }, [path]);
  const toast = (msg, err) => { setT({ msg, err }); clearTimeout(tt.current); tt.current = setTimeout(() => setT(null), 4000); };
  const modal = (type, props = {}) => setM({ type, props });
  if (user === undefined) return null;
  if (!user) return <Login onLogin={refreshUser} />;
  const seg = path.replace(/^\/app\/?/, '').split('/');
  let page;
  switch (seg[0]) {
    case '': page = <Home />; break;
    case 'library': page = seg[1] ? <CourseDetail id={seg[1]} key={seg[1]} /> : <Library />; break;
    case 'people': page = seg[1] ? <Learner id={seg[1]} /> : <People />; break;
    case 'registrations': page = <Registration id={seg[1]} />; break;
    case 'dispatch': page = <Dispatches />; break;
    case 'invitations': page = <Invitations />; break;
    case 'reports': page = <Reports key={location.search} />; break;
    case 'ai': page = <AIStudio jobId={seg[1]} key={seg[1] || 'new'} />; break;
    case 'lrs': page = <LRS />; break;
    case 'apps': page = <Apps />; break;
    case 'account': page = <Account />; break;
    default: page = <div className="empty">Página não encontrada</div>;
  }
  const close = () => setM(null);
  const MOD = { import: ImportModal, importUrl: (p) => <ImportModal {...p} url />, learner: LearnerModal, enroll: EnrollModal, enrollLearner: EnrollModal, dispatch: DispatchModal, invite: InviteModal };
  const MC = m && MOD[m.type];
  return <Ctx.Provider value={{ user, toast, modal, refreshUser }}>
    <Shell user={user} path={path}>{page}</Shell>
    {MC && <MC {...m.props} onClose={close} />}
    {t && <div className={'toast' + (t.err ? ' err' : '')}>{t.msg}</div>}
  </Ctx.Provider>;
}
createRoot(document.getElementById('root')).render(<App />);
