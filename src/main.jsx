// ScormHub — painel administrativo (React + Tailwind). Rotas sob /app.
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { api, Ctx, useApp, navigate, Link, useLoad, Icon, Spinner, brandCss, Card, Kpi, PageHeader, GradePill, Badge, TypeTag, Empty, Loading, fmtDate, fullName, Progress } from './lib';
import { Courses, CourseNew, CourseDetail, ImportPage } from './pages/courses';
import { People, Learner, Registration } from './pages/people';
import { Invites } from './pages/invites';
import { Assessments } from './pages/assessments';
import { Reports, Audit } from './pages/reports';
import { Integrations, Settings, Accessibility, Dispatches, applyA11y, loadA11y } from './pages/admin';
import { AIStudio } from './pages/ai';

// ---------- navegação lateral (grupos recolhíveis) ----------
const NAV = [
  ['Visão Geral', [['/app/dashboard', 'Painel', 'home'], ['/app/reports', 'Relatórios', 'chart', 'reports']]],
  ['Cursos & Conteúdo', [['/app/courses', 'Cursos', 'book', 'courses.read'], ['/app/authoring/import', 'Importar SCORM', 'upload', 'import'], ['/app/ai', 'Estúdio IA', 'spark', 'ai'], ['/app/dispatch', 'Dispatch', 'send', 'dispatch']]],
  ['Gestão & Pessoas', [['/app/people', 'Participantes', 'users', 'people.read'], ['/app/invites', 'Convites', 'mail', 'invites'], ['/app/assessments', 'Avaliações', 'check', 'assessments']]],
  ['Administração', [['/app/admin/integrations', 'Integrações', 'plug', 'settings'], ['/app/audit', 'Auditoria', 'shield', 'audit'], ['/app/settings', 'Configurações', 'cog', 'settings'], ['/app/settings/accessibility', 'Acessibilidade', 'eye']]],
];
const can = (u, perm) => { if (!perm) return true; const p = u.perms || []; if (p.includes('*') || p.includes(perm)) return true; return perm.endsWith('.read') && p.includes(perm.slice(0, -5)); };

function Login({ onLogin, brand }) {
  const [f, set] = useState({ email: '', password: '' }); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const go = async (e) => { e.preventDefault(); setBusy(true); setErr(''); try { await api('/api/auth/login', { method: 'POST', body: f }); onLogin(); } catch (x) { setErr(x.message); } setBusy(false); };
  return <div className="grid min-h-screen lg:grid-cols-2">
    <div className="hidden flex-col justify-between bg-brand-600 bg-cover bg-center p-12 text-white lg:flex" style={brand?.bannerUrl ? { backgroundImage: `linear-gradient(160deg,rgb(var(--brand-800)/.94),rgb(var(--brand-600)/.72)),url(${JSON.stringify(brand.bannerUrl)})` } : undefined}>
      <div className="flex items-center gap-3">{brand?.logoUrl ? <img src={brand.logoUrl} alt="" className="h-12 w-12 rounded-xl bg-white object-contain p-1" /> : <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/15 font-bold">{brand?.initials || 'SH'}</span>}<span><span className="block font-bold">{brand?.logoText || brand?.name || 'ScormHub'}</span><span className="block text-xs text-white/70">{brand?.subtitle}</span></span></div>
      <div><h2 className="text-3xl font-bold leading-tight">Cursos, módulos e aulas SCORM em um só lugar.</h2><p className="mt-3 max-w-md text-sm text-white/80">Importe pacotes SCORM 1.2, SCORM 2004 e cmi5, crie aulas em vídeo, PDF e testes, convide participantes e acompanhe notas e certificados.</p></div>
      <p className="text-xs text-white/60">{brand?.tagline}</p>
    </div>
    <div className="flex items-center justify-center p-6"><form onSubmit={go} className="w-full max-w-sm space-y-4">
      <div><h1 className="text-2xl font-bold tracking-tight">Entrar</h1><p className="mt-1 text-sm text-slate-500">Acesse o painel de gestão de treinamentos.</p></div>
      <label className="block"><span className="label">E-mail</span><input className="input" type="email" autoComplete="username" required value={f.email} onChange={(e) => set({ ...f, email: e.target.value })} /></label>
      <label className="block"><span className="label">Senha</span><input className="input" type="password" autoComplete="current-password" required value={f.password} onChange={(e) => set({ ...f, password: e.target.value })} /></label>
      {err && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{err}</p>}
      <button className="btn-primary w-full py-2.5 text-sm" disabled={busy}>{busy ? <Spinner /> : 'Entrar'}</button>
    </form></div></div>;
}

// ---------- busca global (Ctrl+K) ----------
function SearchPalette({ onClose }) {
  const [q, setQ] = useState(''); const [res, setRes] = useState([]); const [sel, setSel] = useState(0); const ref = useRef();
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => { if (q.trim().length < 2) { setRes([]); return; } const t = setTimeout(() => api('/api/search?q=' + encodeURIComponent(q)).then((r) => { setRes(r); setSel(0); }).catch(() => {}), 200); return () => clearTimeout(t); }, [q]);
  const go = (r) => { onClose(); navigate(r.to); };
  const key = (e) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, res.length - 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); } if (e.key === 'Enter' && res[sel]) go(res[sel]); };
  return <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 p-4 pt-[12vh] backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 hc-surface">
      <div className="flex items-center gap-3 border-b border-slate-200 px-4 dark:border-slate-800"><Icon n="search" className="h-5 w-5 text-slate-400" /><input ref={ref} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={key} placeholder="Buscar cursos, aulas, participantes, convites…" className="h-14 flex-1 bg-transparent text-sm outline-none" aria-label="Busca global" /><kbd className="rounded border border-slate-200 px-1.5 text-[10px] text-slate-400 dark:border-slate-700">Esc</kbd></div>
      <ul className="max-h-80 overflow-y-auto p-2">{res.map((r, i) => <li key={i}><button onMouseEnter={() => setSel(i)} onClick={() => go(r)} className={'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm ' + (i === sel ? 'bg-brand-50 dark:bg-brand-600/20' : '')}><span className="chip w-24 justify-center bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">{r.kind}</span><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{r.title}</span><span className="block truncate text-xs text-slate-500">{r.sub}</span></span></button></li>)}
        {q.trim().length >= 2 && !res.length && <li className="px-3 py-8 text-center text-xs text-slate-400">Nada encontrado para “{q}”.</li>}
        {q.trim().length < 2 && <li className="px-3 py-8 text-center text-xs text-slate-400">Digite ao menos 2 letras.</li>}</ul>
    </div></div>;
}

function Shell({ user, path, children, onLogout }) {
  const [open, setOpen] = useState(false); const [search, setSearch] = useState(false);
  const [closed, setClosed] = useState(() => { try { return JSON.parse(localStorage.getItem('sh_nav') || '{}'); } catch { return {}; } });
  const [a11y, setA11y] = useState(loadA11y);
  const toggleGroup = (g) => { const n = { ...closed, [g]: !closed[g] }; setClosed(n); localStorage.setItem('sh_nav', JSON.stringify(n)); };
  useEffect(() => { const k = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch(true); } }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  useEffect(() => setOpen(false), [path]);
  const dark = document.documentElement.classList.contains('dark');
  const toggleDark = () => { const n = { ...a11y, dark: !dark }; setA11y(n); applyA11y(n); api('/api/auth/prefs', { method: 'PUT', body: { a11y: n } }).catch(() => {}); };
  const b = user.brand;
  return <div className="flex min-h-screen">
    {open && <div className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" onClick={() => setOpen(false)} />}
    <aside className={'fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 dark:border-slate-800 dark:bg-slate-900 hc-surface ' + (open ? 'translate-x-0' : '-translate-x-full')}>
      <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5 dark:border-slate-800">{b.logoUrl ? <img src={b.logoUrl} alt="" className="h-9 w-9 shrink-0 rounded-xl object-contain" /> : <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-600 text-sm font-bold text-white">{b.initials}</span>}<span className="min-w-0 leading-tight"><span className="block truncate text-sm font-bold">{b.logoText || b.name}</span><span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">{b.subtitle}</span></span></div>
      <nav className="flex-1 overflow-y-auto px-3 pb-4 text-sm" aria-label="Navegação principal">{NAV.map(([g, items]) => { const vis = items.filter((i) => can(user, i[3])); if (!vis.length) return null; return <div key={g}>
        <button onClick={() => toggleGroup(g)} className="flex w-full items-center justify-between px-3 pb-1.5 pt-4 text-[11px] font-semibold uppercase tracking-wider text-slate-400" aria-expanded={!closed[g]}>{g}<Icon n="chevron" className={'h-3.5 w-3.5 transition ' + (closed[g] ? '-rotate-90' : '')} /></button>
        {!closed[g] && <div className="space-y-0.5">{vis.map(([to, label, icon]) => { const act = to === '/app/settings' ? path === to : path === to || path.startsWith(to + '/'); return <Link key={to} to={to} aria-current={act ? 'page' : undefined} className={'flex items-center gap-3 rounded-lg px-3 py-2 transition ' + (act ? 'bg-brand-50 font-semibold text-brand-700 ring-1 ring-brand-500/30 dark:bg-brand-600/20 dark:text-brand-100' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800')}><Icon n={icon} />{label}</Link>; })}</div>}
      </div>; })}</nav>
      <div className="flex items-center gap-3 border-t border-slate-200 p-4 dark:border-slate-800"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-bold dark:bg-slate-800">{(user.name || '?').split(' ').map((w) => w[0]).slice(0, 2).join('')}</span><span className="min-w-0 flex-1 leading-tight"><span className="block truncate text-sm font-semibold">{user.name}</span><span className="block truncate text-[11px] text-slate-500">{user.roleLabel}</span></span><button className="btn-ghost px-2" onClick={onLogout} title="Sair" aria-label="Sair"><Icon n="logout" /></button></div>
    </aside>
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:px-8 dark:border-slate-800 dark:bg-slate-900/90 hc-surface">
        <div className="flex min-w-0 flex-1 items-center gap-3"><button className="btn-ghost px-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Abrir menu"><Icon n="menu" className="h-5 w-5" /></button>
          <button onClick={() => setSearch(true)} className="flex h-10 w-full max-w-md items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-left text-sm text-slate-400 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800"><Icon n="search" /><span className="flex-1 truncate">Buscar cursos, aulas e pessoas…</span><kbd className="hidden rounded border border-slate-200 px-1.5 text-[10px] sm:inline dark:border-slate-600">Ctrl K</kbd></button></div>
        <div className="flex items-center gap-2">
          {can(user, 'courses') && <Link to="/app/courses/new" className="btn-secondary hidden md:inline-flex"><Icon n="plus" />Novo Curso</Link>}
          {can(user, 'import') && <Link to="/app/authoring/import" className="btn-primary hidden sm:inline-flex"><Icon n="upload" />Importar SCORM ZIP</Link>}
          <button className="btn-ghost px-2" onClick={toggleDark} title={dark ? 'Modo claro' : 'Modo escuro'} aria-label="Alternar modo escuro"><Icon n={dark ? 'sun' : 'moon'} /></button>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 lg:px-8 lg:py-8">{children}</main>
    </div>
    {search && <SearchPalette onClose={() => setSearch(false)} />}
  </div>;
}

// ---------- painel ----------
function Dashboard() {
  const s = useLoad(() => api('/api/dashboard')); const { user } = useApp();
  if (!s.data) return <Loading s={s} />;
  const { kpis: k, recentCourses, reviews, expiring, activity, events } = s.data;
  const rate = k.regs ? Math.round((k.completed / k.regs) * 100) : 0;
  const max = Math.max(1, ...activity.map((a) => a.n));
  const days = [...Array(14)].map((_, i) => { const d = new Date(Date.now() - (13 - i) * 864e5).toISOString().slice(0, 10); return { d, n: activity.find((a) => a.day === d)?.n || 0 }; });
  return <>
    <PageHeader eyebrow="Visão Geral" title={`Olá, ${user.name.split(' ')[0]}`} subtitle="Acompanhe cursos, participantes e o que precisa da sua atenção." />
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Kpi label="Cursos" value={k.courses} hint={`${k.published} publicados`} icon="book" />
      <Kpi label="Participantes" value={k.learners} hint={`${k.regs} matrículas`} icon="users" />
      <Kpi label="Taxa de conclusão" value={rate + '%'} hint={`${k.completed} concluídas`} tone="text-emerald-600 dark:text-emerald-400" icon="check" />
      <Kpi label="Média geral de notas" value={k.avg_score != null ? Math.round(k.avg_score) + '%' : '—'} hint="todas as matrículas com nota" icon="award" />
    </div>
    <div className="mt-6 grid gap-6 xl:grid-cols-12">
      <Card className="overflow-hidden xl:col-span-8"><div className="flex items-center justify-between px-5 py-4"><h2 className="text-base font-semibold">Cursos recentes</h2><Link to="/app/courses" className="text-xs font-semibold text-brand-600 hover:underline dark:text-brand-100">Ver todos</Link></div>
        {recentCourses.length ? <ul className="divide-y divide-slate-200 dark:divide-slate-800">{recentCourses.map((c) => <li key={c.id}><Link to={'/app/courses/' + c.id} className="flex items-center gap-4 px-5 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/40"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-600/20 dark:text-brand-100"><Icon n="book" /></span>
          <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{c.title}</span><span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">{c.code && <span className="font-mono">{c.code}</span>}<span>{c.lessons} aula(s)</span>{c.types.slice(0, 2).map((t) => <TypeTag key={t} t={t} />)}</span></span>
          <Badge v={c.status} /><span className="hidden w-28 sm:block"><Progress value={c.regs ? Math.round((c.completed / c.regs) * 100) : 0} /></span></Link></li>)}</ul>
          : <Empty title="Nenhum curso ainda">Crie um curso ou importe um pacote SCORM para começar.<div className="mt-4 flex justify-center gap-2"><Link className="btn-primary" to="/app/authoring/import">Importar SCORM ZIP</Link><Link className="btn-secondary" to="/app/courses/new">Novo Curso</Link></div></Empty>}</Card>
      <div className="space-y-6 xl:col-span-4">
        <Card className="p-5"><h2 className="text-base font-semibold">A fazer</h2><ul className="mt-3 space-y-2 text-sm">
          <Todo to="/app/assessments" n={k.pending_reviews} label="atividade(s) aguardando correção" tone="amber" />
          <Todo to="/app/invites" n={k.pending_invites} label="convite(s) pendente(s)" tone="sky" />
          <Todo to="/app/reports?status=overdue" n={k.overdue} label="matrícula(s) com prazo vencido" tone="rose" />
          <Todo to="/app/reports" n={expiring.length} label="certificado(s) vencendo em 30 dias" tone="violet" /></ul></Card>
        <Card className="p-5"><h2 className="text-base font-semibold">Acessos (14 dias)</h2><div className="mt-4 flex h-24 items-end gap-1">{days.map((d) => <div key={d.d} className="flex-1 rounded-t bg-brand-500/80" style={{ height: Math.max(3, (d.n / max) * 100) + '%' }} title={`${d.d}: ${d.n}`} />)}</div></Card>
      </div>
    </div>
    <div className="mt-6 grid gap-6 lg:grid-cols-2">
      <Card className="overflow-hidden"><div className="flex items-center justify-between px-5 py-4"><h2 className="text-base font-semibold">Fila de correção</h2><Link to="/app/assessments" className="text-xs font-semibold text-brand-600 hover:underline dark:text-brand-100">Abrir</Link></div>
        {reviews.length ? <ul className="divide-y divide-slate-200 dark:divide-slate-800">{reviews.map((r) => <li key={r.id} className="flex items-center gap-3 px-5 py-3 text-sm"><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{fullName(r)}</span><span className="block truncate text-xs text-slate-500">{r.lesson || r.kind} · {r.course}</span></span><span className="text-xs text-slate-400">{fmtDate(r.created_at)}</span></li>)}</ul> : <Empty title="Nada para corrigir" icon="check" />}</Card>
      <Card className="overflow-hidden"><div className="flex items-center justify-between px-5 py-4"><h2 className="text-base font-semibold">Atividade recente</h2>{can(user, 'audit') && <Link to="/app/audit" className="text-xs font-semibold text-brand-600 hover:underline dark:text-brand-100">Auditoria</Link>}</div>
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">{events.map((e) => <li key={e.id} className="flex gap-3 px-5 py-2.5 text-sm"><span className="w-24 shrink-0 text-xs text-slate-400">{fmtDate(e.created_at)}</span><span className="min-w-0 flex-1 truncate">{e.message}</span></li>)}</ul></Card>
    </div>
  </>;
}
function Todo({ to, n, label, tone }) {
  const c = { amber: 'bg-amber-100 text-amber-800', sky: 'bg-sky-100 text-sky-800', rose: 'bg-rose-100 text-rose-800', violet: 'bg-violet-100 text-violet-800' }[tone];
  return <li><Link to={to} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/50"><span className={'chip min-w-[2rem] justify-center ' + (n ? c : 'bg-slate-100 text-slate-400 dark:bg-slate-800')}>{n}</span><span className={n ? '' : 'text-slate-400'}>{label}</span></Link></li>;
}

// ---------- roteador ----------
function route(path, user) {
  const m = (re) => re.exec(path);
  let x;
  if (path === '/app' || path === '/app/' || path === '/app/dashboard') return <Dashboard />;
  if (path === '/app/courses') return <Courses />;
  if (path === '/app/courses/new') return <CourseNew />;
  if ((x = m(/^\/app\/courses\/([\w-]+)$/))) return <CourseDetail id={x[1]} />;
  if (path === '/app/authoring/import') return <ImportPage />;
  if (path === '/app/people') return <People />;
  if ((x = m(/^\/app\/people\/([\w-]+)$/))) return <Learner id={x[1]} />;
  if ((x = m(/^\/app\/registrations\/([\w-]+)$/))) return <Registration id={x[1]} />;
  if (path === '/app/invites') return <Invites />;
  if (path === '/app/assessments') return <Assessments />;
  if (path === '/app/reports') return <Reports />;
  if (path === '/app/audit') return <Audit />;
  if (path === '/app/dispatch') return <Dispatches />;
  if (path === '/app/ai') return <AIStudio />;
  if ((x = m(/^\/app\/ai\/([\w-]+)$/))) return <AIStudio jobId={x[1]} />;
  if (path === '/app/admin/integrations') return <Integrations />;
  if (path === '/app/settings') return <Settings />;
  if (path === '/app/settings/accessibility') return <Accessibility />;
  return <Empty title="Página não encontrada"><Link className="btn-primary mt-4" to="/app/dashboard">Ir para o painel</Link></Empty>;
}

function App() {
  const [user, setUser] = useState(undefined); const [brand, setBrand] = useState(null);
  const [path, setPath] = useState(location.pathname + location.search);
  const [toasts, setToasts] = useState([]);
  const toast = useCallback((msg, bad) => { const id = Math.random(); setToasts((t) => [...t, { id, msg, bad }]); setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), bad ? 7000 : 3500); }, []);
  const refreshUser = useCallback(() => api('/api/auth/me').then((u) => { setUser(u); setBrand(u.brand); if (u.prefs?.a11y) applyA11y({ ...loadA11y(), ...u.prefs.a11y }); }).catch(() => { setUser(null); api('/api/brand').then(setBrand).catch(() => {}); }), []);
  useEffect(() => { refreshUser(); const f = () => setPath(location.pathname + location.search); addEventListener('popstate', f); return () => removeEventListener('popstate', f); }, [refreshUser]);
  useEffect(() => { if (brand) { document.getElementById('brand-css').textContent = brandCss(brand.color); document.title = `${brand.name} — ${brand.subtitle || 'LMS'}`; } }, [brand]);
  const logout = async () => { await api('/api/auth/logout', { method: 'POST' }); setUser(null); navigate('/app'); };
  if (user === undefined) return <div className="flex min-h-screen items-center justify-center text-slate-400"><Spinner className="h-6 w-6" /></div>;
  const pathname = path.split('?')[0];
  return <Ctx.Provider value={{ user, toast, refreshUser, can: (p) => can(user || {}, p), query: new URLSearchParams(path.split('?')[1] || '') }}>
    {user ? <Shell user={user} path={pathname} onLogout={logout}>{route(pathname, user)}</Shell> : <Login brand={brand} onLogin={refreshUser} />}
    <div className="fixed bottom-4 right-4 z-[60] space-y-2" role="status" aria-live="polite">{toasts.map((t) => <div key={t.id} className={'max-w-sm rounded-xl px-4 py-3 text-sm font-semibold text-white shadow-lg ' + (t.bad ? 'bg-rose-600' : 'bg-slate-900 dark:bg-slate-700')}>{t.msg}</div>)}</div>
  </Ctx.Provider>;
}

applyA11y(loadA11y());
createRoot(document.getElementById('root')).render(<App />);
