// Infraestrutura e componentes de interface compartilhados (Tailwind).
import React, { useEffect, useState, useCallback, createContext, useContext } from 'react';
import { upload as blobUpload } from '@vercel/blob/client';

// ---------- API ----------
export async function api(path, opts = {}) {
  const isForm = opts.body instanceof FormData;
  const r = await fetch(path, { credentials: 'same-origin', ...opts, headers: isForm ? {} : { 'Content-Type': 'application/json', ...(opts.headers || {}) }, body: isForm ? opts.body : opts.body ? JSON.stringify(opts.body) : undefined });
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : await r.text();
  if (!r.ok) { const e = new Error(data?.error || r.statusText); e.validation = data?.validation; e.status = r.status; throw e; }
  return data;
}
export async function download(path, body, fallbackName) {
  const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (r.redirected) { location.href = r.url; return; }
  if (!r.ok) throw new Error('Falha no download');
  const name = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '')?.[1] || fallbackName;
  const url = URL.createObjectURL(await r.blob()); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
// Envia um .zip com destino (novo curso, curso existente, nova versão): direto ao Blob em produção, multipart local
export async function importZip(file, dest, mode = 'multipart', onProgress) {
  if (mode === 'blob') {
    let b;
    try { b = await blobUpload(`uploads/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, '_')}`, file, { access: 'public', handleUploadUrl: '/api/blob/upload', contentType: 'application/zip', multipart: file.size > 50 * 1048576, onUploadProgress: (e) => onProgress?.(e.percentage) }); }
    catch (e) { throw new Error('Falha no envio do arquivo: ' + (e.message || e)); }
    onProgress?.(100);
    return api('/api/import/blob', { method: 'POST', body: { url: b.url, fileName: file.name, dest } });
  }
  const fd = new FormData(); fd.append('file', file); fd.append('dest', JSON.stringify(dest));
  return api('/api/import', { method: 'POST', body: fd });
}
export async function uploadMedia(file, mode, onProgress) {
  if (mode === 'blob') {
    const b = await blobUpload(`media/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, '_')}`, file, { access: 'public', handleUploadUrl: '/api/blob/upload', contentType: file.type || 'application/octet-stream', multipart: file.size > 50 * 1048576, onUploadProgress: (e) => onProgress?.(e.percentage) });
    return b.url;
  }
  const fd = new FormData(); fd.append('file', file);
  return (await api('/api/media', { method: 'POST', body: fd })).url;
}

// ---------- roteamento e estado ----------
export const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);
export function navigate(to) { history.pushState({}, '', to); window.dispatchEvent(new Event('popstate')); window.scrollTo(0, 0); }
export function Link({ to, children, ...p }) { return <a href={to} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.button) return; e.preventDefault(); navigate(to); }} {...p}>{children}</a>; }
export function useLoad(fn, deps = []) {
  const [s, setS] = useState({ loading: true, data: null, error: null });
  const load = useCallback(() => { setS((x) => ({ ...x, loading: true })); fn().then((data) => setS({ loading: false, data, error: null })).catch((error) => setS((x) => ({ loading: false, data: x.data, error }))); }, deps); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  return { ...s, reload: load };
}
export const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();

// ---------- formatação ----------
export const fmtTime = (s) => { s = Math.round(s || 0); if (!s) return '0 min'; const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}h ${m}min` : m ? `${m} min` : `${s}s`; };
export const fmtDate = (d, time = true) => (d ? new Date(d).toLocaleString('pt-BR', time ? { dateStyle: 'short', timeStyle: 'short' } : { dateStyle: 'short' }) : '—');
export const fullName = (l) => `${l.first_name || ''} ${l.last_name || ''}`.trim() || l.email;
export const initials = (s) => String(s || '?').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
export const LESSON_TYPES = { scorm12: 'SCORM 1.2', scorm2004: 'SCORM 2004', cmi5: 'cmi5', xapi: 'xAPI', video: 'Vídeo', pdf: 'PDF', quiz: 'Teste / Quiz', task: 'Tarefa' };
export const COURSE_STATUS = { draft: 'Rascunho', published: 'Publicado', archived: 'Arquivado' };
export const VISIBILITY = { private: 'Privado (por convite)', catalog: 'Catálogo (inscrição livre)' };
export function copy(t, toast) { navigator.clipboard?.writeText(t); toast('Copiado para a área de transferência'); }
export function brandCss(hex) {
  const n = parseInt(String(hex || '#4f46e5').slice(1), 16); const base = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const mix = (t, w) => base.map((v, i) => Math.round(v + (t[i] - v) * w)); const W = [255, 255, 255], K = [0, 0, 0];
  const t = { 50: mix(W, 0.92), 100: mix(W, 0.84), 200: mix(W, 0.7), 300: mix(W, 0.5), 400: mix(W, 0.25), 500: mix(W, 0.1), 600: base, 700: mix(K, 0.15), 800: mix(K, 0.3), 900: mix(K, 0.45), 950: mix(K, 0.65) };
  return ':root{' + Object.entries(t).map(([k, v]) => `--brand-${k}:${v.join(' ')}`).join(';') + '}';
}

// ---------- componentes ----------
const ICONS = {
  home: 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z', chart: 'M4 20V10m6 10V4m6 16v-7m4 7H2', book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zm0 0v16', upload: 'M12 16V4m0 0l-5 5m5-5l5 5M4 20h16',
  spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z', send: 'M4 12l16-8-6 16-2-7z', users: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6m13 9v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8',
  mail: 'M3 6h18v12H3zm0 0l9 7 9-7', check: 'M9 11l3 3 8-8M20 12v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h11', plug: 'M9 7V3m6 4V3M7 7h10v4a5 5 0 0 1-10 0zm5 9v5', cog: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6m7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2-1.2L14.5 2h-5L9 4.6a7.5 7.5 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1c.6.5 1.3.9 2 1.2L9.5 22h5l.4-2.6c.7-.3 1.4-.7 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14m10 3l-5-5', plus: 'M12 5v14M5 12h14', menu: 'M4 6h16M4 12h16M4 18h16', chevron: 'M6 9l6 6 6-6',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10M12 1v2m0 18v2M4.2 4.2l1.4 1.4m12.8 12.8l1.4 1.4M1 12h2m18 0h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4', moon: 'M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10', logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14l5-5-5-5m5 5H9',
  play: 'M7 4v16l13-8z', x: 'M6 6l12 12M18 6L6 18', up: 'M12 19V5m-6 6l6-6 6 6', down: 'M12 5v14m6-6l-6 6-6-6', trash: 'M4 7h16M9 7V4h6v3m-8 0l1 13h8l1-13', edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4', copy: 'M8 8h12v12H8zM4 16V4h12', link: 'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1m2 5a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1', dl: 'M12 4v12m0 0l-5-5m5 5l5-5M4 20h16', layers: 'M12 3l9 5-9 5-9-5zm-9 9l9 5 9-5m-18 4l9 5 9-5', clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18m0-14v5l3 3', award: 'M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12m-4 0l-1 7 5-3 5 3-1-7',
};
export const Icon = ({ n, className = 'h-4 w-4' }) => <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[n] || ''} /></svg>;
export const Spinner = ({ className = 'h-4 w-4' }) => <svg className={'animate-spin ' + className} viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".25" strokeWidth="3" /><path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>;
export function Card({ className = '', children, ...p }) { return <div className={'card hc-surface ' + className} {...p}>{children}</div>; }
export function PageHeader({ title, subtitle, eyebrow, actions }) {
  return <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div className="min-w-0">{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h1 className="text-2xl font-bold tracking-tight">{title}</h1>{subtitle && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}</div>{actions && <div className="flex flex-wrap gap-2">{actions}</div>}</div>;
}
export function Kpi({ label, value, hint, tone = '', icon }) {
  return <Card className="p-5"><div className="flex items-center justify-between"><p className="eyebrow">{label}</p>{icon && <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-600/20 dark:text-brand-100"><Icon n={icon} /></span>}</div><p className={'mt-2 text-3xl font-bold tabular-nums ' + tone}>{value}</p>{hint && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}</Card>;
}
// Grade Pills: ≥90 esmeralda · 80–89 lima · 70–79 âmbar · 60–69 laranja · ≤59 rosa
export function GradePill({ score }) {
  if (score == null || score === '') return <span className="text-xs text-slate-400">—</span>;
  const s = Number(score);
  const c = s >= 90 ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300' : s >= 80 ? 'bg-lime-100 text-lime-800 dark:bg-lime-900/40 dark:text-lime-300' : s >= 70 ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' : s >= 60 ? 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300' : 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300';
  return <span className={'chip tabular-nums ' + c}>{Math.round(s)}%</span>;
}
const BADGES = {
  completed: ['Concluído', 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'], incomplete: ['Em andamento', 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300'], unknown: ['Não iniciado', 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'],
  passed: ['Aprovado', 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'], failed: ['Reprovado', 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'],
  pending: ['Pendente', 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'], accepted: ['Aceito', 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'], expired: ['Expirado', 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'], revoked: ['Revogado', 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'],
  open: ['Aberto', 'bg-emerald-100 text-emerald-700'], closed: ['Fechado', 'bg-slate-200 text-slate-600'], approved: ['Aprovado', 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'], review: ['Em revisão', 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300'],
  draft: ['Rascunho', 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'], published: ['Publicado', 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'], archived: ['Arquivado', 'bg-slate-200 text-slate-500'],
};
export const Badge = ({ v, label }) => { const b = BADGES[v] || [v, 'bg-slate-100 text-slate-600']; return <span className={'chip ' + b[1]}>{label || b[0]}</span>; };
export const TypeTag = ({ t }) => <span className="chip bg-brand-50 text-brand-700 ring-1 ring-brand-500/20 dark:bg-brand-600/20 dark:text-brand-100">{LESSON_TYPES[t] || t}</span>;
export function Progress({ value, className = '' }) { return <div className={'flex items-center gap-2 ' + className}><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full bg-emerald-500" style={{ width: (value || 0) + '%' }} /></div><span className="w-9 text-right text-xs font-semibold tabular-nums">{value || 0}%</span></div>; }
export function Empty({ title, children, icon = 'layers' }) { return <div className="flex flex-col items-center justify-center px-6 py-14 text-center"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-slate-800"><Icon n={icon} className="h-6 w-6" /></span><p className="mt-3 text-sm font-semibold">{title}</p>{children && <div className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">{children}</div>}</div>; }
export function Loading({ s }) { if (s.loading && !s.data) return <div className="flex justify-center py-16 text-slate-400"><Spinner className="h-6 w-6" /></div>; if (s.error && !s.data) return <Card className="p-6 text-sm text-rose-600">Erro: {s.error.message}</Card>; return null; }
export function Field({ label, hint, children, className = '' }) { return <label className={'block ' + className}><span className="label">{label}</span>{children}{hint && <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">{hint}</span>}</label>; }
export function Toggle({ checked, onChange, label, hint }) {
  return <label className="flex cursor-pointer items-start justify-between gap-4 py-2"><span><span className="block text-sm font-semibold">{label}</span>{hint && <span className="block text-xs text-slate-500 dark:text-slate-400">{hint}</span>}</span>
    <button type="button" role="switch" aria-checked={!!checked} onClick={() => onChange(!checked)} className={'relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition ' + (checked ? 'bg-brand-600' : 'bg-slate-300 dark:bg-slate-700')}><span className={'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ' + (checked ? 'left-[22px]' : 'left-0.5')} /></button></label>;
}
export function Tabs({ tabs, value, onChange }) {
  return <div className="no-scrollbar mb-5 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-200 dark:border-slate-800" role="tablist">{tabs.map(([k, l, n]) => <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)} className={'-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold transition ' + (value === k ? 'border-brand-600 text-brand-700 dark:text-brand-100' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200')}>{l}{n != null && <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 text-[11px] dark:bg-slate-800">{n}</span>}</button>)}</div>;
}
export function Modal({ title, subtitle, onClose, children, footer, size = 'max-w-lg' }) {
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  return <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4 backdrop-blur-sm sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <div role="dialog" aria-modal="true" aria-label={title} className={'my-8 w-full rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 hc-surface ' + size}>
      <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800"><div><h2 className="text-base font-bold">{title}</h2>{subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}</div><button className="btn-ghost -mr-2 px-2" onClick={onClose} aria-label="Fechar"><Icon n="x" /></button></div>
      <div className="max-h-[70vh] overflow-y-auto px-6 py-5">{children}</div>
      {footer && <div className="flex justify-end gap-2 border-t border-slate-200 px-6 py-4 dark:border-slate-800">{footer}</div>}
    </div></div>;
}
export function Table({ head, children, empty }) {
  return <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{head.map((h, i) => <th key={i} className={'th ' + (typeof h === 'object' && h?.right ? 'text-right' : '')}>{typeof h === 'object' && h ? h.label : h}</th>)}</tr></thead><tbody className="divide-y divide-slate-200 dark:divide-slate-800">{children}</tbody></table>{empty}</div>;
}
export function Select({ value, onChange, options, className = 'input', placeholder }) {
  return <select className={className} value={value ?? ''} onChange={(e) => onChange(e.target.value)}>{placeholder != null && <option value="">{placeholder}</option>}{options.map((o) => Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o} value={o}>{o}</option>)}</select>;
}
export function ValidationList({ items }) {
  if (!items?.length) return null;
  return <ul className="space-y-1.5">{items.map((v) => <li key={v.key} className="flex items-start gap-2 text-xs"><span className={'mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full text-[10px] font-bold text-white ' + (v.ok ? 'bg-emerald-500' : v.level === 'error' ? 'bg-rose-500' : 'bg-amber-500')}>{v.ok ? '✓' : '!'}</span><span><span className="font-semibold">{v.label}</span>{v.detail && <span className="text-slate-500 dark:text-slate-400"> — {v.detail}</span>}</span></li>)}</ul>;
}
