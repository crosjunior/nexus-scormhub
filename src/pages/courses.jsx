// Cursos: catálogo, cadastro, estrutura (módulos e aulas), configurações, matrículas, pacotes e importação.
import React, { useEffect, useState, useRef } from 'react';
import { api, download, importZip, uploadMedia, useApp, navigate, Link, useLoad, qs, Icon, Spinner, Card, PageHeader, Badge, TypeTag, GradePill, Progress, Empty, Loading, Field, Toggle, Tabs, Modal, Table, Select, ValidationList, fmtDate, fmtTime, fullName, copy, LESSON_TYPES, VISIBILITY } from '../lib';

const SCORM = ['scorm12', 'scorm2004', 'cmi5', 'xapi'];
const LAUNCH = [['iframe', 'Na própria página (iframe)'], ['popup', 'Janela pop-up'], ['new_tab', 'Nova aba']];

// ---------- catálogo ----------
export function Courses() {
  const [f, setF] = useState({ q: '', category: '', standard: '', status: '', sort: 'updated' });
  const s = useLoad(() => api('/api/courses?' + qs(f)), [JSON.stringify(f)]);
  const meta = useLoad(() => api('/api/courses/meta'));
  const [view, setView] = useState(() => localStorage.getItem('sh_cview') || 'grid');
  const { can } = useApp();
  const setV = (v) => { setView(v); localStorage.setItem('sh_cview', v); };
  return <>
    <PageHeader eyebrow="Cursos & Conteúdo" title="Cursos" subtitle="Cada curso tem módulos (opcionais) e aulas: SCORM 1.2, SCORM 2004, cmi5, vídeo, PDF, teste ou tarefa."
      actions={can('courses') && <><Link className="btn-secondary" to="/app/authoring/import"><Icon n="upload" />Importar SCORM ZIP</Link><Link className="btn-primary" to="/app/courses/new"><Icon n="plus" />Novo Curso</Link></>} />
    <Card className="mb-5 p-4"><div className="grid gap-3 md:grid-cols-12">
      <input className="input md:col-span-4" placeholder="Buscar por título, código ou categoria" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Buscar cursos" />
      <Select className="input md:col-span-2" value={f.category} onChange={(v) => setF({ ...f, category: v })} placeholder="Todas as categorias" options={meta.data?.categories || []} />
      <Select className="input md:col-span-2" value={f.standard} onChange={(v) => setF({ ...f, standard: v })} placeholder="Todos os tipos" options={[...Object.entries(LESSON_TYPES), ['mixed', 'Misto']]} />
      <Select className="input md:col-span-2" value={f.status} onChange={(v) => setF({ ...f, status: v })} placeholder="Todos os status" options={[['draft', 'Rascunho'], ['published', 'Publicado'], ['archived', 'Arquivado']]} />
      <div className="flex gap-2 md:col-span-2"><Select className="input" value={f.sort} onChange={(v) => setF({ ...f, sort: v })} options={[['updated', 'Atualizados'], ['created', 'Mais novos'], ['title', 'A–Z']]} />
        <button className="btn-secondary px-2.5" onClick={() => setV(view === 'grid' ? 'list' : 'grid')} title="Alternar visualização" aria-label="Alternar visualização"><Icon n={view === 'grid' ? 'menu' : 'layers'} /></button></div>
    </div></Card>
    <Loading s={s} />
    {s.data && (s.data.length === 0 ? <Card><Empty title="Nenhum curso encontrado">Ajuste os filtros, crie um curso ou importe um pacote SCORM.</Empty></Card>
      : view === 'grid' ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{s.data.map((c) => <Link key={c.id} to={'/app/courses/' + c.id} className="card hc-surface group flex flex-col p-5 transition hover:border-brand-300 hover:shadow-md">
        <div className="flex items-start justify-between gap-3"><p className="text-[11px] font-semibold uppercase tracking-wider text-brand-600 dark:text-brand-200">{[c.code, c.category].filter(Boolean).join(' · ') || 'Curso'}</p><Badge v={c.status} /></div>
        <h3 className="mt-1 line-clamp-2 font-bold group-hover:text-brand-700 dark:group-hover:text-brand-100">{c.title}</h3>
        <div className="mt-3 flex flex-wrap gap-1.5">{c.types.slice(0, 3).map((t) => <TypeTag key={t} t={t} />)}{!c.types.length && <span className="text-xs text-slate-400">Sem aulas</span>}</div>
        <dl className="mt-4 grid grid-cols-3 gap-2 text-center text-xs"><div className="rounded-lg bg-slate-50 py-2 dark:bg-slate-800/60"><dt className="text-slate-500">{c.use_modules ? 'Módulos' : 'Estrutura'}</dt><dd className="font-bold">{c.use_modules ? c.modules : 'Simples'}</dd></div><div className="rounded-lg bg-slate-50 py-2 dark:bg-slate-800/60"><dt className="text-slate-500">Aulas</dt><dd className="font-bold">{c.lessons}</dd></div><div className="rounded-lg bg-slate-50 py-2 dark:bg-slate-800/60"><dt className="text-slate-500">Matrículas</dt><dd className="font-bold">{c.regs}</dd></div></dl>
        <div className="mt-4 flex items-center gap-3"><Progress className="flex-1" value={c.regs ? Math.round((c.completed / c.regs) * 100) : 0} /><GradePill score={c.avg_score} /></div>
      </Link>)}</div>
      : <Card className="overflow-hidden"><Table head={['Curso', 'Tipo', 'Aulas', 'Matrículas', 'Conclusão', 'Média', 'Status']}>{s.data.map((c) => <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40"><td className="td"><Link to={'/app/courses/' + c.id} className="font-semibold hover:text-brand-600">{c.title}</Link><div className="text-xs text-slate-500">{[c.code, c.category].filter(Boolean).join(' · ')}</div></td><td className="td"><span className="text-xs">{c.standardLabel}</span></td><td className="td tabular-nums">{c.lessons}</td><td className="td tabular-nums">{c.regs}</td><td className="td w-36"><Progress value={c.regs ? Math.round((c.completed / c.regs) * 100) : 0} /></td><td className="td"><GradePill score={c.avg_score} /></td><td className="td"><Badge v={c.status} /></td></tr>)}</Table></Card>)}
  </>;
}

// ---------- cadastro ----------
const EMPTY_COURSE = { title: '', code: '', category: '', description: '', workload_hours: '', passing_score: 80, visibility: 'private', certificate: false, cert_validity_months: 0, use_modules: true, firstModule: 'Módulo 1' };
function CourseFields({ f, set, meta }) {
  const v = (k) => ({ value: f[k] ?? '', onChange: (e) => set({ ...f, [k]: e.target.value }) });
  return <div className="space-y-5">
    <div className="grid gap-4 sm:grid-cols-6">
      <Field label="Título do curso *" className="sm:col-span-4"><input className="input" required maxLength={250} {...v('title')} placeholder="Ex.: Segurança da Informação para Líderes" /></Field>
      <Field label="Código" className="sm:col-span-2" hint="Identificador interno"><input className="input font-mono" {...v('code')} placeholder="SEG-101" /></Field>
      <Field label="Categoria" className="sm:col-span-3"><input className="input" list="cat-list" {...v('category')} placeholder="Ex.: Compliance" /><datalist id="cat-list">{(meta?.categories || []).map((c) => <option key={c} value={c} />)}</datalist></Field>
      <Field label="Carga horária (horas)" className="sm:col-span-3"><input className="input" type="number" min="0" step="0.5" {...v('workload_hours')} /></Field>
    </div>
    <Field label="Descrição"><textarea className="input min-h-[96px]" {...v('description')} placeholder="O que o participante vai aprender, para quem é o curso…" /></Field>
    <div className="grid gap-4 sm:grid-cols-6">
      <Field label="Nota mínima para aprovação (%)" className="sm:col-span-2" hint="Concluído com nota abaixo disso = Reprovado"><input className="input" type="number" min="0" max="100" {...v('passing_score')} /></Field>
      <Field label="Visibilidade" className="sm:col-span-4"><Select value={f.visibility} onChange={(x) => set({ ...f, visibility: x })} options={Object.entries(VISIBILITY)} /></Field>
    </div>
    <div className="rounded-xl border border-slate-200 px-4 py-2 dark:border-slate-700">
      <Toggle checked={!!f.certificate} onChange={(x) => set({ ...f, certificate: x })} label="Emitir certificado" hint="Emitido automaticamente quando o participante conclui e é aprovado." />
      {!!f.certificate && <Field label="Validade do certificado (meses)" hint="0 = sem validade. Com validade, o certificado vence e o participante precisa se recertificar." className="pb-3"><input className="input max-w-[160px]" type="number" min="0" {...v('cert_validity_months')} /></Field>}
    </div>
  </div>;
}
export function CourseNew() {
  const [f, set] = useState(EMPTY_COURSE); const [busy, setBusy] = useState(false); const { toast } = useApp(); const meta = useLoad(() => api('/api/courses/meta'));
  const save = async (e) => { e.preventDefault(); setBusy(true); try { const c = await api('/api/courses', { method: 'POST', body: { ...f, workload_hours: Number(f.workload_hours || 0), passing_score: Number(f.passing_score), cert_validity_months: Number(f.cert_validity_months || 0), firstModule: f.use_modules ? f.firstModule : null } }); toast('Curso criado'); navigate('/app/courses/' + c.id); } catch (x) { toast(x.message, true); } setBusy(false); };
  return <>
    <PageHeader eyebrow="Cursos & Conteúdo" title="Novo Curso" subtitle="Cadastre o curso e depois adicione as aulas — ou importe um pacote SCORM direto para ele." />
    <form onSubmit={save} className="grid gap-6 lg:grid-cols-12">
      <Card className="p-6 lg:col-span-8"><CourseFields f={f} set={set} meta={meta.data} /></Card>
      <aside className="space-y-4 lg:col-span-4"><Card className="p-5">
        <h2 className="text-sm font-semibold">Estrutura</h2>
        <Toggle checked={f.use_modules} onChange={(x) => set({ ...f, use_modules: x })} label="Organizar o curso em módulos (opcional)" hint="Desligado: as aulas ficam numa lista única. Você pode mudar isso depois." />
        {f.use_modules && <Field label="Nome do primeiro módulo"><input className="input" value={f.firstModule} onChange={(e) => set({ ...f, firstModule: e.target.value })} /></Field>}
        <div className="mt-4 rounded-xl bg-slate-50 p-4 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300"><p className="font-semibold">Curso → {f.use_modules ? 'Módulos → ' : ''}Aulas</p><p className="mt-1">Cada aula pode ser SCORM 1.2, SCORM 2004, cmi5, vídeo, PDF, teste ou tarefa.</p></div>
      </Card><button className="btn-primary w-full py-2.5" disabled={busy}>{busy ? <Spinner /> : 'Criar curso'}</button><Link to="/app/courses" className="btn-ghost w-full">Cancelar</Link></aside>
    </form>
  </>;
}

// ---------- detalhe ----------
export function CourseDetail({ id }) {
  const s = useLoad(() => api('/api/courses/' + id), [id]);
  const { toast, can, query } = useApp(); const [tab, setTab] = useState(query.get('tab') || 'structure');
  const [lessonModal, setLessonModal] = useState(null); const [importOpen, setImportOpen] = useState(null);
  const meta = useLoad(() => api('/api/courses/meta'));
  if (!s.data) return <Loading s={s} />;
  const c = s.data; const st = c.stats || {};
  const put = async (body, msg) => { try { await api('/api/courses/' + id, { method: 'PUT', body }); if (msg) toast(msg); s.reload(); } catch (x) { toast(x.message, true); } };
  const sandbox = async (reset) => { try { const r = await api(`/api/courses/${id}/sandbox`, { method: 'POST', body: { reset } }); window.open(r.launchUrl, '_blank'); s.reload(); } catch (x) { toast(x.message, true); } };
  const dup = async () => { const r = await api(`/api/courses/${id}/duplicate`, { method: 'POST' }); toast('Curso duplicado'); navigate('/app/courses/' + r.id); };
  const del = async () => { if (!confirm(`Excluir o curso “${c.title}” com todas as aulas, matrículas e históricos? Esta ação não pode ser desfeita.`)) return; await api('/api/courses/' + id, { method: 'DELETE' }); toast('Curso excluído'); navigate('/app/courses'); };
  return <>
    <div className="mb-2 text-xs text-slate-500"><Link to="/app/courses" className="hover:underline">Cursos</Link> › <span>{c.title}</span></div>
    <PageHeader eyebrow={[c.code, c.category].filter(Boolean).join(' · ') || 'Curso'} title={<span className="flex flex-wrap items-center gap-3">{c.title}<Badge v={c.status} /></span>}
      subtitle={`${c.use_modules ? c.modules.length + ' módulo(s) · ' : ''}${c.lessons.length} aula(s) · ${c.standardLabel} · nota mínima ${c.passing_score}%${c.workload_hours ? ' · ' + c.workload_hours + 'h' : ''}`}
      actions={<>
        <a className="btn-secondary" href={'/preview/' + id} target="_blank" rel="noreferrer"><Icon n="eye" />Pré-visualizar</a>
        <button className="btn-secondary" onClick={() => sandbox(false)}><Icon n="play" />Testar</button>
        {can('courses') && (c.status === 'published' ? <button className="btn-secondary" onClick={() => put({ status: 'draft' }, 'Curso voltou para rascunho')}>Despublicar</button> : <button className="btn-primary" disabled={!c.lessons.length} onClick={() => put({ status: 'published' }, 'Curso publicado')}>Publicar</button>)}
      </>} />
    <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">{[['Matrículas', st.regs || 0], ['Iniciaram', st.started || 0], ['Concluíram', st.completed || 0], ['Média', st.avg_score != null ? Math.round(st.avg_score) + '%' : '—']].map(([l, v]) => <Card key={l} className="px-4 py-3"><p className="eyebrow">{l}</p><p className="mt-1 text-xl font-bold tabular-nums">{v}</p></Card>)}</div>
    <Tabs value={tab} onChange={setTab} tabs={[['structure', 'Estrutura', c.lessons.length], ['settings', 'Configurações'], ['regs', 'Matrículas', c.registrations.length], ['packages', 'Pacotes', c.packages.length], ['test', 'Teste (sandbox)']]} />
    {tab === 'structure' && <Structure c={c} reload={s.reload} onAdd={(module_id) => setLessonModal({ module_id })} onEdit={(l) => setLessonModal(l)} onImport={(moduleId) => setImportOpen({ moduleId })} />}
    {tab === 'settings' && <CourseSettings c={c} meta={meta.data} onSave={(b) => put(b, 'Configurações salvas')} onDup={dup} onDel={del} />}
    {tab === 'regs' && <CourseRegs c={c} reload={s.reload} />}
    {tab === 'packages' && <Packages c={c} reload={s.reload} onImport={() => setImportOpen({ version: true })} />}
    {tab === 'test' && <Card className="p-6"><h2 className="text-base font-semibold">Teste do curso (sandbox)</h2><p className="mt-1 text-sm text-slate-500">Rode o curso como participante sem afetar relatórios. O console de diagnóstico SCORM fica disponível no player.</p>
      <div className="mt-4 flex gap-2"><button className="btn-primary" onClick={() => sandbox(false)}><Icon n="play" />Abrir sandbox</button><button className="btn-secondary" onClick={() => sandbox(true)}>Reiniciar progresso e abrir</button></div>
      {c.sandbox && <div className="mt-5 grid gap-3 sm:grid-cols-4 text-sm"><div><p className="eyebrow">Conclusão</p><Badge v={c.sandbox.completion} /></div><div><p className="eyebrow">Aprovação</p><Badge v={c.sandbox.success} /></div><div><p className="eyebrow">Nota</p><GradePill score={c.sandbox.score} /></div><div><p className="eyebrow">Tempo</p>{fmtTime(c.sandbox.total_seconds)}</div></div>}</Card>}
    {lessonModal && <LessonModal course={c} lesson={lessonModal.id ? lessonModal : null} defaults={lessonModal} onClose={() => setLessonModal(null)} onDone={() => { setLessonModal(null); s.reload(); }} />}
    {importOpen && <Modal size="max-w-2xl" title={importOpen.version ? 'Nova versão de pacote' : 'Importar pacote SCORM neste curso'} subtitle={importOpen.version ? 'As aulas que usam o pacote passam a abrir a nova versão.' : 'Cada SCO do pacote vira uma aula.'} onClose={() => setImportOpen(null)}>
      <Importer fixedDest={importOpen.version ? { mode: 'version', packageId: c.packages[0]?.id } : { mode: 'existing', courseId: c.id, moduleId: importOpen.moduleId }} course={c} onDone={() => { setImportOpen(null); s.reload(); }} />
    </Modal>}
  </>;
}

function Structure({ c, reload, onAdd, onEdit, onImport }) {
  const { toast, can } = useApp(); const edit = can('courses');
  const groups = c.use_modules ? c.modules.map((m) => ({ m, lessons: c.lessons.filter((l) => l.module_id === m.id) })) : [{ m: null, lessons: c.lessons }];
  const loose = c.use_modules ? c.lessons.filter((l) => !l.module_id || !c.modules.find((m) => m.id === l.module_id)) : [];
  if (loose.length) groups.push({ m: { id: null, title: 'Sem módulo' }, lessons: loose });
  const order = async (mods) => { try { await api(`/api/courses/${c.id}/order`, { method: 'PUT', body: c.use_modules ? { modules: mods.filter((g) => g.m?.id).map((g) => ({ id: g.m.id, lessons: g.lessons.map((l) => l.id) })) } : { root: mods[0].lessons.map((l) => l.id) } }); reload(); } catch (x) { toast(x.message, true); } };
  const moveLesson = (gi, li, d) => { const g = groups.map((x) => ({ ...x, lessons: [...x.lessons] })); const arr = g[gi].lessons; const j = li + d; if (j < 0 || j >= arr.length) { const ng = gi + d; if (!c.use_modules || ng < 0 || ng >= g.length || !g[ng].m?.id) return; const [l] = arr.splice(li, 1); d > 0 ? g[ng].lessons.unshift(l) : g[ng].lessons.push(l); return order(g); } [arr[li], arr[j]] = [arr[j], arr[li]]; order(g); };
  const moveModule = (gi, d) => { const g = [...groups]; const j = gi + d; if (j < 0 || j >= g.length || !g[j].m?.id) return; [g[gi], g[j]] = [g[j], g[gi]]; order(g); };
  const addModule = async () => { const t = prompt('Nome do módulo', `Módulo ${c.modules.length + 1}`); if (!t) return; await api(`/api/courses/${c.id}/modules`, { method: 'POST', body: { title: t } }); reload(); };
  const renameModule = async (m) => { const t = prompt('Novo nome do módulo', m.title); if (!t) return; await api('/api/modules/' + m.id, { method: 'PUT', body: { title: t } }); reload(); };
  const delModule = async (m, n) => { if (!confirm(n ? `Excluir o módulo “${m.title}”? As ${n} aula(s) dele serão movidas para outro módulo.` : `Excluir o módulo “${m.title}”?`)) return; await api('/api/modules/' + m.id, { method: 'DELETE' }); reload(); };
  const delLesson = async (l) => { if (!confirm(`Excluir a aula “${l.title}”? O progresso dos participantes nesta aula deixa de contar.`)) return; await api('/api/lessons/' + l.id, { method: 'DELETE' }); reload(); };
  const toggleModules = async (on) => { if (!on && !confirm('Desligar os módulos? As aulas passam a ficar numa lista única (os módulos são mantidos vazios).')) return; await api('/api/courses/' + c.id, { method: 'PUT', body: { use_modules: on } }); reload(); };
  return <div className="grid gap-6 xl:grid-cols-12">
    <div className="space-y-4 xl:col-span-9">
      {groups.map((g, gi) => <Card key={g.m?.id || 'root' + gi} className="overflow-hidden">
        {!!c.use_modules && <div className="flex items-center gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-800/40"><span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-600 text-xs font-bold text-white">{gi + 1}</span><h3 className="min-w-0 flex-1 truncate font-semibold">{g.m.title}</h3><span className="text-xs text-slate-500">{g.lessons.length} aula(s)</span>
          {edit && g.m.id && <span className="flex gap-1"><button className="btn-ghost px-1.5" title="Subir módulo" onClick={() => moveModule(gi, -1)}><Icon n="up" /></button><button className="btn-ghost px-1.5" title="Descer módulo" onClick={() => moveModule(gi, 1)}><Icon n="down" /></button><button className="btn-ghost px-1.5" title="Renomear" onClick={() => renameModule(g.m)}><Icon n="edit" /></button><button className="btn-ghost px-1.5 text-rose-600" title="Excluir módulo" onClick={() => delModule(g.m, g.lessons.length)}><Icon n="trash" /></button></span>}</div>}
        {g.lessons.length ? <ul className="divide-y divide-slate-200 dark:divide-slate-800">{g.lessons.map((l, li) => <li key={l.id} className="flex items-center gap-3 px-5 py-3 text-sm">
          <span className="w-6 text-center text-xs font-semibold text-slate-400">{li + 1}</span>
          <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{l.title}</span><span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500"><TypeTag t={l.type} />{l.duration_min ? <span>{l.duration_min} min</span> : null}{!l.required && <span className="chip bg-slate-100 text-slate-500 dark:bg-slate-800">opcional</span>}{l.packageTitle && <span className="truncate">pacote {l.packageTitle} · v{l.packageVersion}</span>}{SCORM.includes(l.type) && l.content?.layout === 'platform' && l.hasLayoutData && <span className="chip bg-brand-50 text-brand-700 dark:bg-brand-600/20 dark:text-brand-100">layout da plataforma</span>}{l.type === 'quiz' && <span>{(l.content.questions || []).length} questão(ões)</span>}{l.max_attempts ? <span>{l.max_attempts} tentativa(s)</span> : null}</span></span>
          {edit && <span className="flex gap-1"><button className="btn-ghost px-1.5" title="Subir" onClick={() => moveLesson(gi, li, -1)}><Icon n="up" /></button><button className="btn-ghost px-1.5" title="Descer" onClick={() => moveLesson(gi, li, 1)}><Icon n="down" /></button><button className="btn-ghost px-1.5" title="Editar aula" onClick={() => onEdit(l)}><Icon n="edit" /></button><button className="btn-ghost px-1.5 text-rose-600" title="Excluir aula" onClick={() => delLesson(l)}><Icon n="trash" /></button></span>}
        </li>)}</ul> : <p className="px-5 py-6 text-center text-xs text-slate-400">Nenhuma aula {c.use_modules ? 'neste módulo' : 'ainda'}.</p>}
        {edit && (g.m?.id || !c.use_modules) && <div className="flex flex-wrap gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800"><button className="btn-secondary" onClick={() => onAdd(g.m?.id || null)}><Icon n="plus" />Adicionar aula</button><button className="btn-ghost" onClick={() => onImport(g.m?.id || null)}><Icon n="upload" />Importar SCORM ZIP aqui</button></div>}
      </Card>)}
      {edit && !!c.use_modules && <button className="btn-secondary w-full border-dashed py-3" onClick={addModule}><Icon n="plus" />Adicionar módulo</button>}
    </div>
    <aside className="space-y-4 xl:col-span-3"><Card className="p-5"><h3 className="text-sm font-semibold">Organização</h3>
      {edit && <Toggle checked={!!c.use_modules} onChange={toggleModules} label="Organizar em módulos" hint="Opcional: agrupa aulas por tema." />}
      <ul className="mt-3 space-y-1.5 text-xs text-slate-500">{Object.entries(c.lessons.reduce((a, l) => ({ ...a, [l.type]: (a[l.type] || 0) + 1 }), {})).map(([t, n]) => <li key={t} className="flex justify-between"><span>{LESSON_TYPES[t]}</span><span className="font-semibold">{n}</span></li>)}</ul></Card>
      <Card className="p-5 text-xs text-slate-500"><p className="font-semibold text-slate-700 dark:text-slate-200">Regras de conclusão</p><p className="mt-1">O curso é concluído quando todas as aulas obrigatórias são concluídas. Com nota abaixo de {c.passing_score}%, fica “Concluído · Reprovado” e não gera certificado.</p></Card></aside>
  </div>;
}

function CourseSettings({ c, meta, onSave, onDup, onDel }) {
  const [f, set] = useState({ ...c, certificate: !!c.certificate }); const [p, setP] = useState(c.properties); const { can } = useApp();
  const save = (e) => { e.preventDefault(); onSave({ title: f.title, code: f.code, category: f.category, description: f.description, workload_hours: Number(f.workload_hours || 0), passing_score: Number(f.passing_score), visibility: f.visibility, certificate: f.certificate, cert_validity_months: Number(f.cert_validity_months || 0), completion_source: f.completion_source, launch_mode: f.launch_mode, max_attempts: Number(f.max_attempts || 0), properties: p }); };
  const pp = (k) => (v) => setP({ ...p, [k]: v });
  return <form onSubmit={save} className="grid gap-6 lg:grid-cols-12">
    <Card className="p-6 lg:col-span-8"><CourseFields f={f} set={set} meta={meta} /></Card>
    <aside className="space-y-4 lg:col-span-4">
      <Card className="space-y-4 p-5"><h3 className="text-sm font-semibold">Execução e regras</h3>
        <Field label="Modo de abertura do conteúdo"><Select value={f.launch_mode} onChange={(v) => set({ ...f, launch_mode: v })} options={LAUNCH} /></Field>
        <Field label="Origem da conclusão" hint="Conteúdo: vale o status enviado pelo pacote. Plataforma: abrir a aula já conta como concluída (testes e tarefas exigem envio)."><Select value={f.completion_source} onChange={(v) => set({ ...f, completion_source: v })} options={[['content', 'Conteúdo (pacote SCORM)'], ['lms', 'Plataforma (ao abrir a aula)']]} /></Field>
        <Field label="Tentativas permitidas no curso" hint="0 = ilimitadas. Nova tentativa reinicia o progresso e guarda o histórico."><input className="input" type="number" min="0" value={f.max_attempts || 0} onChange={(e) => set({ ...f, max_attempts: e.target.value })} /></Field>
      </Card>
      <Card className="p-5"><h3 className="text-sm font-semibold">Player</h3>
        <Toggle checked={p.showTree !== false} onChange={pp('showTree')} label="Lista de aulas" />
        <Toggle checked={p.showPrevNext !== false} onChange={pp('showPrevNext')} label="Botões Anterior/Próxima" />
        <Toggle checked={p.choiceNav !== false} onChange={pp('choiceNav')} label="Navegação livre entre aulas" />
        <Toggle checked={!!p.autoAdvance} onChange={pp('autoAdvance')} label="Avançar ao concluir uma aula" />
        <Toggle checked={!!p.strictSuspendData} onChange={pp('strictSuspendData')} label="Limite estrito de suspend_data" hint="Recusa gravações acima de 4.096 (1.2) / 64.000 (2004) caracteres." />
        <Toggle checked={!!p.showConsole} onChange={pp('showConsole')} label="Console de diagnóstico para participantes" />
      </Card>
      {can('courses') && <><button className="btn-primary w-full py-2.5">Salvar configurações</button>
        <div className="flex gap-2"><button type="button" className="btn-secondary flex-1" onClick={onDup}><Icon n="copy" />Duplicar</button><button type="button" className="btn-danger flex-1" onClick={onDel}><Icon n="trash" />Excluir</button></div>
        <button type="button" className="btn-ghost w-full" onClick={() => onSave({ status: c.status === 'archived' ? 'draft' : 'archived' })}>{c.status === 'archived' ? 'Desarquivar curso' : 'Arquivar curso'}</button></>}
    </aside></form>;
}

function CourseRegs({ c, reload }) {
  const { toast, can } = useApp(); const [enroll, setEnroll] = useState(false);
  return <Card className="overflow-hidden">
    <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4"><h2 className="text-base font-semibold">Matrículas</h2><div className="flex gap-2"><button className="btn-secondary" onClick={() => download(`/api/courses/${c.id}/registrations.csv`, null, 'matriculas.csv')}><Icon n="dl" />CSV</button>{can('invites') && <><Link className="btn-secondary" to={'/app/invites?course=' + c.id}><Icon n="mail" />Convidar</Link><button className="btn-primary" onClick={() => setEnroll(true)}><Icon n="plus" />Matricular</button></>}</div></div>
    <Table head={['Participante', 'Progresso', 'Situação', 'Nota', 'Tempo', 'Tentativa', 'Prazo', 'Último acesso']} empty={!c.registrations.length && <Empty title="Sem matrículas" icon="users">Convide participantes ou matricule diretamente.</Empty>}>
      {c.registrations.map((r) => <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40"><td className="td"><Link to={'/app/registrations/' + r.id} className="font-semibold hover:text-brand-600">{fullName(r)}</Link><div className="text-xs text-slate-500">{r.email}</div></td><td className="td w-36"><Progress value={r.progress} /></td>
        <td className="td"><div className="flex flex-wrap gap-1"><Badge v={r.completion} />{r.success !== 'unknown' && <Badge v={r.success} />}</div></td><td className="td"><GradePill score={r.score} /></td><td className="td text-xs">{fmtTime(r.total_seconds)}</td><td className="td text-xs">#{r.attempt_number || 1}</td><td className="td text-xs">{r.due_at ? fmtDate(r.due_at, false) : '—'}</td><td className="td text-xs">{fmtDate(r.last_access)}</td></tr>)}
    </Table>
    {enroll && <EnrollModal course={c} onClose={() => setEnroll(false)} onDone={() => { setEnroll(false); reload(); toast('Matrícula criada'); }} />}
  </Card>;
}
function EnrollModal({ course, onClose, onDone }) {
  const [f, set] = useState({ email: '', fullName: '', dueAt: '' }); const { toast } = useApp(); const [links, setLinks] = useState(null);
  const go = async () => { try { const r = await api('/api/registrations', { method: 'POST', body: { courseId: course.id, learner: { email: f.email, fullName: f.fullName }, dueAt: f.dueAt ? new Date(f.dueAt + 'T23:59:59').toISOString() : null } }); setLinks(r); } catch (x) { toast(x.message, true); } };
  return <Modal title="Matricular participante" onClose={links ? onDone : onClose} footer={links ? <button className="btn-primary" onClick={onDone}>Concluir</button> : <><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={go}>Matricular</button></>}>
    {links ? <div className="space-y-3 text-sm"><p>Matrícula criada. Envie o link de acesso:</p>{links.map((l) => <div key={l.id} className="flex items-center gap-2 rounded-lg bg-slate-50 p-2 dark:bg-slate-800"><code className="min-w-0 flex-1 truncate text-xs">{l.launchUrl}</code><button className="btn-secondary" onClick={() => copy(l.launchUrl, toast)}>Copiar</button></div>)}</div>
      : <div className="space-y-4"><Field label="E-mail *"><input className="input" type="email" value={f.email} onChange={(e) => set({ ...f, email: e.target.value })} /></Field><Field label="Nome completo"><input className="input" value={f.fullName} onChange={(e) => set({ ...f, fullName: e.target.value })} /></Field><Field label="Prazo (opcional)"><input className="input" type="date" value={f.dueAt} onChange={(e) => set({ ...f, dueAt: e.target.value })} /></Field></div>}
  </Modal>;
}

function Packages({ c, reload, onImport }) {
  const { toast, can } = useApp();
  const relayout = async (p, apply) => { try { const r = await api(`/api/packages/${p.id}/detect-layout`, { method: 'POST', body: { apply } }); toast(apply ? (r.layoutSupported ? 'Layout aplicado às aulas do pacote' : 'Pacote sem dados para o layout da plataforma') : r.layoutSupported ? 'Pacote compatível com o layout da plataforma' : 'Pacote sem dados para o layout da plataforma', !r.layoutSupported && !!apply); reload(); } catch (x) { toast(x.message, true); } };
  const setMove = async (p, v) => { await api('/api/packages/' + p.id, { method: 'PUT', body: { move_regs: v } }); toast('Política de versões salva'); reload(); };
  if (!c.packages.length) return <Card><Empty title="Este curso não usa pacotes SCORM" icon="layers">Aulas em vídeo, PDF, teste e tarefa não precisam de pacote.</Empty></Card>;
  return <div className="space-y-4">{c.packages.map((p) => <Card key={p.id} className="p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold">{p.title}</h3><p className="mt-0.5 text-xs text-slate-500">{LESSON_TYPES[p.standard] || p.standard} · versão {p.version} · {p.fileCount || '?'} arquivos · manifesto {p.manifestFile}</p></div>
      <div className="flex flex-wrap gap-2"><a className="btn-secondary" href={`/api/packages/${p.id}/manifest`} target="_blank" rel="noreferrer">Ver manifesto</a><button className="btn-secondary" onClick={() => download(`/api/packages/${p.id}/export`, null, 'pacote.zip').catch((e) => toast(e.message, true))}><Icon n="dl" />Exportar ZIP</button>{can('import') && <button className="btn-primary" onClick={onImport}><Icon n="upload" />Nova versão</button>}</div></div>
    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">{p.layoutSupported ? <span className="chip bg-emerald-100 text-emerald-700">Compatível com o layout da plataforma</span> : <span className="chip bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">Só layout original</span>}
      {can('courses') && <><button className="btn-ghost text-xs" onClick={() => relayout(p)}>Reanalisar pacote</button>{p.layoutSupported && <><button className="btn-secondary text-xs" onClick={() => relayout(p, 'platform')}>Usar layout da plataforma em todas as aulas</button><button className="btn-ghost text-xs" onClick={() => relayout(p, 'package')}>Voltar ao layout original</button></>}</>}</div>
    {p.warnings?.length > 0 && <ul className="mt-3 list-disc pl-5 text-xs text-amber-700">{p.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
    <Field label="Ao publicar nova versão, matrículas existentes…" className="mt-4 max-w-md"><Select value={p.move_regs} onChange={(v) => setMove(p, v)} options={[['always', 'Passam para a nova versão (padrão)'], ['never', 'Continuam na versão em que começaram']]} /></Field>
  </Card>)}</div>;
}

// ---------- aula (criar/editar) ----------
function LessonModal({ course, lesson, defaults, onClose, onDone }) {
  const { toast, user } = useApp();
  const [f, set] = useState(() => lesson ? { ...lesson } : { type: 'video', title: '', module_id: defaults.module_id || course.modules[0]?.id || '', duration_min: '', required: true, url: '', content: {}, max_attempts: 0 });
  const pk = useLoad(() => api('/api/packages'));
  const [busy, setBusy] = useState(''); const fileRef = useRef();
  const c = f.content || {}; const setC = (patch) => set({ ...f, content: { ...c, ...patch } });
  const save = async () => {
    setBusy('save');
    try {
      const body = { title: f.title, type: f.type, module_id: course.use_modules ? f.module_id : null, duration_min: Number(f.duration_min || 0), required: !!f.required, url: f.url, content: f.content, max_attempts: Number(f.max_attempts || 0), package_id: f.package_id, sco_id: f.sco_id };
      if (lesson) await api('/api/lessons/' + lesson.id, { method: 'PUT', body }); else await api(`/api/courses/${course.id}/lessons`, { method: 'POST', body });
      toast(lesson ? 'Aula atualizada' : 'Aula adicionada'); onDone();
    } catch (x) { toast(x.message, true); } setBusy('');
  };
  const up = async (file) => { setBusy('up'); try { const url = await uploadMedia(file, user.uploads, () => {}); set({ ...f, url }); toast('Arquivo enviado'); } catch (x) { toast(x.message, true); } setBusy(''); };
  const pkg = pk.data?.find((p) => p.id === f.package_id);
  const types = lesson ? [[f.type, LESSON_TYPES[f.type]]] : [['video', 'Vídeo'], ['pdf', 'PDF'], ['quiz', 'Teste / Quiz'], ['task', 'Tarefa'], ['scorm12', 'SCORM 1.2 (pacote já importado)'], ['scorm2004', 'SCORM 2004 (pacote já importado)'], ['cmi5', 'cmi5 (pacote já importado)']];
  return <Modal size="max-w-3xl" title={lesson ? 'Editar aula' : 'Adicionar aula'} subtitle={course.title} onClose={onClose} footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={!!busy || !f.title} onClick={save}>{busy === 'save' ? <Spinner /> : 'Salvar aula'}</button></>}>
    <div className="space-y-4">
      {!lesson && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{types.slice(0, 4).map(([k, l]) => <button key={k} type="button" onClick={() => set({ ...f, type: k })} className={'rounded-xl border px-3 py-3 text-left text-sm font-semibold transition ' + (f.type === k ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-600/20 dark:text-brand-100' : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800')}>{l}</button>)}</div>}
      {!lesson && <Field label="…ou aula de pacote"><Select value={SCORM.includes(f.type) ? f.type : ''} onChange={(v) => v && set({ ...f, type: v })} placeholder="Escolher tipo SCORM / cmi5" options={types.slice(4)} /></Field>}
      <div className="grid gap-4 sm:grid-cols-6">
        <Field label="Título da aula *" className="sm:col-span-4"><input className="input" value={f.title} onChange={(e) => set({ ...f, title: e.target.value })} /></Field>
        <Field label="Duração (min)" className="sm:col-span-2"><input className="input" type="number" min="0" value={f.duration_min || ''} onChange={(e) => set({ ...f, duration_min: e.target.value })} /></Field>
        {!!course.use_modules && <Field label="Módulo" className="sm:col-span-4"><Select value={f.module_id} onChange={(v) => set({ ...f, module_id: v })} options={course.modules.map((m) => [m.id, m.title])} /></Field>}
        <div className="flex items-end sm:col-span-2"><Toggle checked={!!f.required} onChange={(v) => set({ ...f, required: v })} label="Obrigatória" /></div>
      </div>
      {(f.type === 'video' || f.type === 'pdf') && <div className="space-y-2"><Field label={f.type === 'video' ? 'Link do vídeo (YouTube, Vimeo ou arquivo .mp4)' : 'Link do PDF'}><input className="input" value={f.url || ''} onChange={(e) => set({ ...f, url: e.target.value })} placeholder="https://" /></Field>
        <div className="flex items-center gap-2 text-xs text-slate-500"><span>ou</span><input ref={fileRef} type="file" hidden accept={f.type === 'video' ? 'video/*' : 'application/pdf'} onChange={(e) => e.target.files[0] && up(e.target.files[0])} /><button type="button" className="btn-secondary" onClick={() => fileRef.current.click()} disabled={busy === 'up'}>{busy === 'up' ? <Spinner /> : <Icon n="upload" />}Enviar arquivo</button></div>
        {f.type === 'video' && <Field label="Descrição (opcional)"><textarea className="input" value={c.description || ''} onChange={(e) => setC({ description: e.target.value })} /></Field>}</div>}
      {f.type === 'task' && <Field label="Instruções da tarefa" hint="O participante envia texto e/ou link; a entrega vai para a fila de correção."><textarea className="input min-h-[140px]" value={c.instructions || ''} onChange={(e) => setC({ instructions: e.target.value })} /></Field>}
      {f.type === 'quiz' && <QuizEditor content={c} setContent={(x) => set({ ...f, content: x })} passingDefault={course.passing_score} attempts={f.max_attempts} setAttempts={(v) => set({ ...f, max_attempts: v })} />}
      {SCORM.includes(f.type) && (pkg?.scos.find((x) => x.id === f.sco_id)?.layout ? <Field label="Layout de visualização"><Select value={c.layout || 'package'} onChange={(v) => setC({ layout: v })} options={[['platform', 'Layout padrão da plataforma'], ['package', 'Layout original do pacote']]} /></Field>
        : f.sco_id && pkg && <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-slate-800/60">Este pacote não traz os dados da aula num formato que a plataforma lê; a aula usa o layout original. Se o pacote foi importado antes desta versão, use Pacotes › Reanalisar.</p>)}
      {SCORM.includes(f.type) && <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Pacote"><Select value={f.package_id || ''} onChange={(v) => set({ ...f, package_id: v, sco_id: '' })} placeholder={pk.data?.length ? 'Escolha um pacote importado' : 'Nenhum pacote — use “Importar SCORM ZIP aqui”'} options={(pk.data || []).filter((p) => p.standard === f.type || (f.type.startsWith('scorm') && p.standard.startsWith('scorm'))).map((p) => [p.id, `${p.title} (v${p.version})`])} /></Field>
        <Field label="Atividade (SCO)"><Select value={f.sco_id || ''} onChange={(v) => set({ ...f, sco_id: v, title: f.title || pkg?.scos.find((s) => s.id === v)?.title || '' })} placeholder="Escolha" options={(pkg?.scos || []).map((s) => [s.id, s.title])} /></Field>
      </div>}
    </div>
  </Modal>;
}
function QuizEditor({ content, setContent, passingDefault, attempts, setAttempts }) {
  const qs = content.questions || [];
  const setQs = (n) => setContent({ ...content, questions: n });
  const upQ = (i, patch) => setQs(qs.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const add = (type) => setQs([...qs, type === 'open' ? { type, text: '', points: 1 } : type === 'truefalse' ? { type, text: '', correct: 0, points: 1 } : { type, text: '', options: ['', '', '', ''], correct: type === 'multiple' ? [0] : 0, points: 1, explanation: '' }]);
  return <div className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-3"><Field label="Nota mínima (%)"><input className="input" type="number" min="0" max="100" value={content.passing ?? passingDefault} onChange={(e) => setContent({ ...content, passing: Number(e.target.value) })} /></Field>
      <Field label="Tentativas (0 = ilimitadas)"><input className="input" type="number" min="0" value={attempts || 0} onChange={(e) => setAttempts(e.target.value)} /></Field>
      <div className="flex items-end"><Toggle checked={content.showFeedback !== false} onChange={(v) => setContent({ ...content, showFeedback: v })} label="Mostrar gabarito" /></div></div>
    <Field label="Instruções (opcional)"><input className="input" value={content.instructions || ''} onChange={(e) => setContent({ ...content, instructions: e.target.value })} /></Field>
    {qs.map((q, i) => <div key={i} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
      <div className="flex items-center gap-2"><span className="text-xs font-bold text-slate-400">{i + 1}.</span><span className="chip bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">{{ single: 'Escolha única', multiple: 'Múltipla escolha', truefalse: 'Verdadeiro/Falso', open: 'Dissertativa' }[q.type]}</span><span className="flex-1" />
        <label className="flex items-center gap-1 text-xs">Pontos <input className="input w-16 py-1" type="number" min="0" value={q.points ?? 1} onChange={(e) => upQ(i, { points: Number(e.target.value) })} /></label>
        <button type="button" className="btn-ghost px-1.5" onClick={() => i > 0 && setQs(qs.map((x, j) => (j === i - 1 ? qs[i] : j === i ? qs[i - 1] : x)))} title="Subir"><Icon n="up" /></button><button type="button" className="btn-ghost px-1.5 text-rose-600" onClick={() => setQs(qs.filter((_, j) => j !== i))} title="Remover"><Icon n="trash" /></button></div>
      <textarea className="input mt-2" rows="2" placeholder="Enunciado" value={q.text} onChange={(e) => upQ(i, { text: e.target.value })} />
      {(q.type === 'single' || q.type === 'multiple') && <div className="mt-2 space-y-1.5">{q.options.map((o, j) => <div key={j} className="flex items-center gap-2">
        <input type={q.type === 'multiple' ? 'checkbox' : 'radio'} name={'c' + i} title="Resposta correta" checked={q.type === 'multiple' ? (q.correct || []).includes(j) : q.correct === j} onChange={(e) => upQ(i, { correct: q.type === 'multiple' ? (e.target.checked ? [...(q.correct || []), j] : (q.correct || []).filter((x) => x !== j)) : j })} />
        <input className="input py-1.5" placeholder={`Alternativa ${j + 1}`} value={o} onChange={(e) => upQ(i, { options: q.options.map((x, k) => (k === j ? e.target.value : x)) })} />
        <button type="button" className="btn-ghost px-1.5" onClick={() => upQ(i, { options: q.options.filter((_, k) => k !== j), correct: q.type === 'multiple' ? (q.correct || []).filter((x) => x !== j).map((x) => (x > j ? x - 1 : x)) : q.correct > j ? q.correct - 1 : q.correct === j ? 0 : q.correct })}><Icon n="x" /></button></div>)}
        <button type="button" className="text-xs font-semibold text-brand-600" onClick={() => upQ(i, { options: [...q.options, ''] })}>+ alternativa</button></div>}
      {q.type === 'truefalse' && <div className="mt-2 flex gap-4 text-sm">{['Verdadeiro', 'Falso'].map((o, j) => <label key={j} className="flex items-center gap-2"><input type="radio" name={'c' + i} checked={q.correct === j} onChange={() => upQ(i, { correct: j })} />{o}</label>)}</div>}
      {q.type === 'open' ? <p className="mt-2 text-xs text-slate-500">Correção manual pelo instrutor (fila de Avaliações).</p> : <input className="input mt-2 py-1.5 text-xs" placeholder="Explicação exibida após a resposta (opcional)" value={q.explanation || ''} onChange={(e) => upQ(i, { explanation: e.target.value })} />}
    </div>)}
    <div className="flex flex-wrap gap-2"><span className="text-xs font-semibold text-slate-500">Adicionar questão:</span>{[['single', 'Escolha única'], ['multiple', 'Múltipla escolha'], ['truefalse', 'V/F'], ['open', 'Dissertativa']].map(([t, l]) => <button key={t} type="button" className="btn-secondary py-1.5" onClick={() => add(t)}>{l}</button>)}</div>
  </div>;
}

// ---------- importação (destino obrigatório, até 10 arquivos) ----------
const MAX_FILES = 10;
function Importer({ fixedDest, course, onDone }) {
  const { user, toast } = useApp();
  const courses = useLoad(() => (fixedDest ? Promise.resolve([]) : api('/api/courses?sort=title')));
  const [dest, setDest] = useState({ ...(fixedDest || { mode: 'new', useModules: true, title: '', category: '', passing_score: 80 }), layout: '' });
  const [target, setTarget] = useState(null);
  const [items, setItems] = useState([]); const [running, setRunning] = useState(false); const inp = useRef(); const [drag, setDrag] = useState(false);
  useEffect(() => { if (dest.mode === 'existing' && dest.courseId && !fixedDest) api('/api/courses/' + dest.courseId).then(setTarget).catch(() => setTarget(null)); else if (!fixedDest) setTarget(null); }, [dest.mode, dest.courseId]); // eslint-disable-line
  const tc = fixedDest ? course : target;
  const addFiles = (list) => {
    const fs = [...list].filter((f) => /\.zip$/i.test(f.name));
    if (fs.length < list.length) toast('Somente arquivos .zip são aceitos', true);
    setItems((cur) => { const n = [...cur, ...fs.map((file) => ({ file, status: 'pending', progress: 0 }))]; if (n.length > MAX_FILES) toast(`Máximo de ${MAX_FILES} arquivos por vez`, true); return n.slice(0, MAX_FILES); });
  };
  const ready = (dest.mode === 'version' || dest.layout) && (dest.mode === 'new' || (dest.mode === 'existing' && dest.courseId && (!tc?.use_modules || dest.moduleId || dest.newModuleTitle || items.length > 1 || true)) || (dest.mode === 'version' && dest.packageId));
  const run = async () => {
    if (!items.length) return; setRunning(true);
    const out = [...items];
    for (let i = 0; i < out.length; i++) {
      if (out[i].status === 'done') continue;
      out[i] = { ...out[i], status: 'uploading', progress: 0, error: null, validation: null }; setItems([...out]);
      try {
        const d = { ...dest }; if (d.mode === 'new' && out.length > 1) d.title = ''; // vários arquivos → um curso por pacote
        if (d.mode === 'existing' && tc?.use_modules && !d.moduleId && !d.newModuleTitle) d.newModuleTitle = out[i].file.name.replace(/\.zip$/i, '').replace(/[_-]+/g, ' ');
        const r = await importZip(out[i].file, d, user.uploads, (p) => { out[i] = { ...out[i], progress: p, status: p >= 100 ? 'processing' : 'uploading' }; setItems([...out]); });
        out[i] = { ...out[i], status: 'done', result: r, validation: r.validation };
      } catch (x) { out[i] = { ...out[i], status: 'error', error: x.message, validation: x.validation }; }
      setItems([...out]);
    }
    setRunning(false);
    const ok = out.filter((x) => x.status === 'done');
    if (ok.length) toast(`${ok.length} pacote(s) importado(s)`); if (ok.length && onDone && ok.length === out.length) setTimeout(onDone, 600);
  };
  const destCard = (mode, title, text) => <button type="button" onClick={() => setDest({ ...dest, mode })} className={'rounded-xl border p-4 text-left transition ' + (dest.mode === mode ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500/30 dark:bg-brand-600/20' : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800')}><span className="block text-sm font-semibold">{title}</span><span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{text}</span></button>;
  return <div className="space-y-5">
    {!fixedDest && <div><p className="label">Destino do pacote *</p><div className="grid gap-3 sm:grid-cols-2">{destCard('new', 'Novo curso', 'Cria um curso a partir do pacote: cada SCO vira uma aula.')}{destCard('existing', 'Curso existente', 'Adiciona as aulas do pacote a um curso que você já tem.')}</div></div>}
    {dest.mode === 'new' && !fixedDest && <div className="grid gap-4 sm:grid-cols-6">
      <Field label="Título do curso" className="sm:col-span-4" hint={items.length > 1 ? 'Com vários arquivos, cada pacote vira um curso com o título do próprio pacote.' : 'Em branco = título do manifesto'}><input className="input" disabled={items.length > 1} value={dest.title} onChange={(e) => setDest({ ...dest, title: e.target.value })} /></Field>
      <Field label="Nota mínima (%)" className="sm:col-span-2"><input className="input" type="number" min="0" max="100" value={dest.passing_score} onChange={(e) => setDest({ ...dest, passing_score: Number(e.target.value) })} /></Field>
      <Field label="Categoria" className="sm:col-span-3"><input className="input" value={dest.category} onChange={(e) => setDest({ ...dest, category: e.target.value })} /></Field>
      <div className="sm:col-span-3"><Toggle checked={dest.useModules} onChange={(v) => setDest({ ...dest, useModules: v })} label="Organizar em módulos" hint="Usa as pastas do manifesto como módulos." /></div>
    </div>}
    {dest.mode === 'existing' && !fixedDest && <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Curso *"><Select value={dest.courseId || ''} onChange={(v) => setDest({ ...dest, courseId: v, moduleId: '', newModuleTitle: '' })} placeholder="Escolha o curso" options={(courses.data || []).map((c) => [c.id, c.title])} /></Field>
      {tc?.use_modules ? <Field label="Módulo" hint="Em branco = um módulo novo por pacote"><Select value={dest.moduleId || ''} onChange={(v) => setDest({ ...dest, moduleId: v })} placeholder="+ Criar módulo novo" options={tc.modules.map((m) => [m.id, m.title])} /></Field> : tc && <p className="self-end text-xs text-slate-500">Curso sem módulos: as aulas entram no fim da lista.</p>}
      {!!tc?.use_modules && !dest.moduleId && items.length <= 1 && <Field label="Nome do novo módulo" className="sm:col-span-2"><input className="input" value={dest.newModuleTitle || ''} onChange={(e) => setDest({ ...dest, newModuleTitle: e.target.value })} placeholder="Em branco = título do pacote" /></Field>}
    </div>}
    {fixedDest?.mode === 'existing' && !!course?.use_modules && <Field label="Módulo"><Select value={dest.moduleId || ''} onChange={(v) => setDest({ ...dest, moduleId: v })} placeholder="+ Criar módulo novo" options={course.modules.map((m) => [m.id, m.title])} /></Field>}
    {fixedDest?.mode === 'version' && course?.packages?.length > 1 && <Field label="Pacote"><Select value={dest.packageId} onChange={(v) => setDest({ ...dest, packageId: v })} options={course.packages.map((p) => [p.id, `${p.title} (v${p.version})`])} /></Field>}
    {dest.mode !== 'version' && <div><p className="label">Layout de visualização das aulas *</p><div className="grid gap-3 sm:grid-cols-2">
      {[['platform', 'Layout padrão da plataforma', 'Recomendado. Aplica a identidade da plataforma (logo, banner, cores, vídeo em palco, comemoração e feedback em destaque) usando os dados da aula que vêm no pacote.'], ['package', 'Layout original do pacote', 'Mantém exatamente o visual e o comportamento que vieram nos arquivos importados.']].map(([k, t, d]) =>
        <button key={k} type="button" onClick={() => setDest({ ...dest, layout: k })} className={'rounded-xl border p-4 text-left transition ' + (dest.layout === k ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500/30 dark:bg-brand-600/20' : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800')}><span className="block text-sm font-semibold">{t}</span><span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{d}</span></button>)}
      </div><p className="mt-1.5 text-[11px] text-slate-500">Se o pacote não trouxer os dados da aula num formato que a plataforma lê, o layout original é mantido e você é avisado. Dá para trocar depois em cada aula.</p></div>}
    <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }} onClick={() => inp.current.click()}
      className={'cursor-pointer rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ' + (drag ? 'border-brand-500 bg-brand-50 dark:bg-brand-600/10' : 'border-slate-300 hover:border-brand-400 dark:border-slate-700')}>
      <Icon n="upload" className="mx-auto h-8 w-8 text-slate-400" /><p className="mt-2 text-sm font-semibold">Arraste os arquivos .zip ou clique para escolher</p><p className="mt-1 text-xs text-slate-500">SCORM 1.2, SCORM 2004 (2ª–4ª ed.), cmi5 ou xAPI · até {MAX_FILES} arquivos{fixedDest?.mode === 'version' ? '' : ' por vez'}</p>
      <input ref={inp} type="file" accept=".zip,application/zip" multiple={fixedDest?.mode !== 'version'} hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
    </div>
    {items.length > 0 && <ul className="space-y-2">{items.map((it, i) => <li key={i} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <div className="flex items-center gap-3"><Icon n="layers" className="h-5 w-5 text-slate-400" /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{it.file.name}</span><span className="block text-xs text-slate-500">{(it.file.size / 1048576).toFixed(1)} MB · {{ pending: 'Aguardando', uploading: `Enviando ${Math.round(it.progress)}%`, processing: 'Validando e publicando…', done: 'Importado', error: 'Falhou' }[it.status]}</span></span>
        {it.status === 'done' && it.result && <Link className="btn-secondary" to={'/app/courses/' + it.result.courseId}>Abrir curso</Link>}{it.status === 'error' && !running && <button className="btn-secondary" onClick={() => { const n = [...items]; n[i] = { ...n[i], status: 'pending' }; setItems(n); }}>Tentar de novo</button>}
        {!running && it.status !== 'done' && <button className="btn-ghost px-1.5" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label="Remover"><Icon n="x" /></button>}{(it.status === 'uploading' || it.status === 'processing') && <Spinner />}</div>
      {it.status === 'uploading' && <div className="mt-2 h-1 overflow-hidden rounded bg-slate-100 dark:bg-slate-800"><div className="h-full bg-brand-500" style={{ width: it.progress + '%' }} /></div>}
      {it.error && <p className="mt-2 text-xs font-semibold text-rose-600">{it.error}</p>}
      {it.validation && <div className="mt-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60"><p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Validação do pacote</p><ValidationList items={it.validation} />{it.result && <p className="mt-2 text-xs text-slate-500">{it.result.lessonsCreated} aula(s) criada(s){it.result.isNewVersion ? ` · versão ${it.result.version}` : ''}{!it.result.isNewVersion && ` · layout ${it.result.layoutApplied === 'platform' ? 'da plataforma' : 'original do pacote'}`}</p>}
      {it.result && dest.layout === 'platform' && !it.result.layoutSupported && !it.result.isNewVersion && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">Este pacote não traz os dados da aula num formato que a plataforma lê (window.AULA). Mantivemos o layout original.</p>}</div>}
    </li>)}</ul>}
    <div className="flex justify-end gap-2"><button className="btn-primary px-5 py-2.5" disabled={running || !items.some((x) => x.status !== 'done') || !ready} title={!dest.layout && dest.mode !== 'version' ? 'Escolha o layout de visualização' : undefined} onClick={run}>{running ? <><Spinner />Importando…</> : `Importar ${items.filter((x) => x.status !== 'done').length || ''} pacote(s)`}</button></div>
  </div>;
}
export function ImportPage() {
  return <>
    <PageHeader eyebrow="Cursos & Conteúdo" title="Importar SCORM ZIP" subtitle="Escolha o destino, envie os pacotes e confira a validação: manifesto na raiz, XML bem formado, referências e arquivos." />
    <div className="grid gap-6 lg:grid-cols-12"><Card className="p-6 lg:col-span-8"><Importer /></Card>
      <aside className="space-y-4 lg:col-span-4"><Card className="p-5 text-sm"><h2 className="font-semibold">O que é validado</h2><ul className="mt-3 space-y-2 text-xs text-slate-600 dark:text-slate-300">
        {['imsmanifest.xml (ou cmi5.xml) na raiz do ZIP', 'XML bem formado', 'Todo identifierref aponta para um recurso existente', 'Arquivos de lançamento existem (com diferença de maiúsculas/minúsculas)', 'Sem conteúdo Flash (não roda em navegadores atuais)', 'Organização e SCOs mapeados em aulas'].map((t) => <li key={t} className="flex gap-2"><span className="text-emerald-500">✓</span>{t}</li>)}</ul></Card>
        <Card className="p-5 text-xs text-slate-500"><p className="font-semibold text-slate-700 dark:text-slate-200">Dica</p><p className="mt-1">Para atualizar um pacote sem perder o histórico dos participantes, abra o curso › Pacotes › <b>Nova versão</b>.</p></Card></aside></div>
  </>;
}
