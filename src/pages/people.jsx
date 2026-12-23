// Participantes, ficha do participante e detalhe da matrícula (tentativas, aulas, revisão, nota manual).
import React, { useState } from 'react';
import { api, download, useApp, navigate, Link, useLoad, qs, Icon, Card, PageHeader, Badge, TypeTag, GradePill, Progress, Empty, Loading, Field, Modal, Table, Select, fmtDate, fmtTime, fullName, copy } from '../lib';

export function People() {
  const [q, setQ] = useState(''); const [arch, setArch] = useState('0');
  const s = useLoad(() => api('/api/learners?' + qs({ q, archived: arch })), [q, arch]);
  const [add, setAdd] = useState(false); const { can } = useApp();
  return <>
    <PageHeader eyebrow="Gestão & Pessoas" title="Participantes" subtitle="Todas as pessoas com acesso a cursos, com progresso e certificados." actions={can('people') && <button className="btn-primary" onClick={() => setAdd(true)}><Icon n="plus" />Adicionar participantes</button>} />
    <Card className="mb-5 flex flex-wrap gap-3 p-4"><input className="input max-w-md" placeholder="Buscar por nome, e-mail ou departamento" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar participantes" /><Select className="input w-auto" value={arch} onChange={setArch} options={[['0', 'Ativos'], ['1', 'Arquivados']]} /></Card>
    <Card className="overflow-hidden"><Loading s={s} />{s.data && <Table head={['Participante', 'Departamento', 'Matrículas', 'Concluídos', 'Último acesso']} empty={!s.data.length && <Empty title="Nenhum participante" icon="users" />}>
      {s.data.map((l) => <tr key={l.id} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40" onClick={() => navigate('/app/people/' + l.id)}><td className="td"><span className="font-semibold">{fullName(l)}</span><div className="text-xs text-slate-500">{l.email}</div></td><td className="td text-xs">{[l.department, l.job_title].filter(Boolean).join(' · ') || '—'}</td><td className="td tabular-nums">{l.regs}</td><td className="td tabular-nums">{l.completed}</td><td className="td text-xs">{fmtDate(l.last_access)}</td></tr>)}</Table>}</Card>
    {add && <AddPeople onClose={() => setAdd(false)} onDone={() => { setAdd(false); s.reload(); }} />}
  </>;
}
function AddPeople({ onClose, onDone }) {
  const [f, set] = useState({ email: '', fullName: '', department: '', job_title: '' }); const [bulk, setBulk] = useState(''); const [mode, setMode] = useState('one'); const { toast } = useApp();
  const go = async () => { try { if (mode === 'one') await api('/api/learners', { method: 'POST', body: f }); else { const r = await api('/api/learners', { method: 'POST', body: { bulk } }); toast(`${r.length} participante(s) cadastrados`); } onDone(); } catch (x) { toast(x.message, true); } };
  return <Modal title="Adicionar participantes" onClose={onClose} footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={go}>Salvar</button></>}>
    <div className="mb-4 flex gap-2"><button className={mode === 'one' ? 'btn-primary' : 'btn-secondary'} onClick={() => setMode('one')}>Um participante</button><button className={mode === 'bulk' ? 'btn-primary' : 'btn-secondary'} onClick={() => setMode('bulk')}>Vários (colar lista)</button></div>
    {mode === 'one' ? <div className="grid gap-4 sm:grid-cols-2"><Field label="E-mail *" className="sm:col-span-2"><input className="input" type="email" value={f.email} onChange={(e) => set({ ...f, email: e.target.value })} /></Field><Field label="Nome completo" className="sm:col-span-2"><input className="input" value={f.fullName} onChange={(e) => set({ ...f, fullName: e.target.value })} /></Field><Field label="Departamento"><input className="input" value={f.department} onChange={(e) => set({ ...f, department: e.target.value })} /></Field><Field label="Cargo"><input className="input" value={f.job_title} onChange={(e) => set({ ...f, job_title: e.target.value })} /></Field></div>
      : <Field label="Uma pessoa por linha" hint="Formato: email;nome;sobrenome;departamento (separador ; , ou tab)"><textarea className="input min-h-[180px] font-mono text-xs" value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={'ana@empresa.com;Ana;Lima;Comercial\nbruno@empresa.com;Bruno;Souza;TI'} /></Field>}
  </Modal>;
}

export function Learner({ id }) {
  const s = useLoad(() => api('/api/learners/' + id), [id]); const { toast, can } = useApp(); const [edit, setEdit] = useState(null);
  if (!s.data) return <Loading s={s} />;
  const l = s.data;
  const save = async () => { await api('/api/learners/' + id, { method: 'PUT', body: { firstName: edit.first_name, lastName: edit.last_name, department: edit.department, job_title: edit.job_title } }); setEdit(null); s.reload(); toast('Dados salvos'); };
  const archive = async () => { await api('/api/learners/' + id, { method: 'PUT', body: { archived: l.archived ? 0 : 1 } }); s.reload(); };
  const del = async () => { if (!confirm(`Excluir ${fullName(l)} e todas as matrículas e certificados? Esta ação não pode ser desfeita.`)) return; await api('/api/learners/' + id, { method: 'DELETE' }); navigate('/app/people'); };
  return <>
    <div className="mb-2 text-xs text-slate-500"><Link to="/app/people" className="hover:underline">Participantes</Link> › {fullName(l)}</div>
    <PageHeader title={fullName(l)} subtitle={[l.email, l.department, l.job_title].filter(Boolean).join(' · ')} actions={<><button className="btn-secondary" onClick={() => copy(l.portalUrl, toast)}><Icon n="link" />Link do portal</button>{can('people') && <><button className="btn-secondary" onClick={() => setEdit({ ...l })}><Icon n="edit" />Editar</button><button className="btn-secondary" onClick={archive}>{l.archived ? 'Reativar' : 'Arquivar'}</button><button className="btn-danger" onClick={del}><Icon n="trash" /></button></>}</>} />
    <div className="grid gap-6 lg:grid-cols-12">
      <Card className="overflow-hidden lg:col-span-8"><h2 className="px-5 py-4 text-base font-semibold">Cursos</h2><Table head={['Curso', 'Situação', 'Nota', 'Tempo', 'Prazo', '']} empty={!l.registrations.length && <Empty title="Sem matrículas" />}>
        {l.registrations.map((r) => <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40"><td className="td"><Link className="font-semibold hover:text-brand-600" to={'/app/courses/' + r.course_id}>{r.title}</Link><div className="text-xs text-slate-500">tentativa #{r.attempt_number || 1} · {r.source}</div></td><td className="td"><div className="flex flex-wrap gap-1"><Badge v={r.completion} />{r.success !== 'unknown' && <Badge v={r.success} />}</div></td><td className="td"><GradePill score={r.score} /></td><td className="td text-xs">{fmtTime(r.total_seconds)}</td><td className="td text-xs">{r.due_at ? fmtDate(r.due_at, false) : '—'}</td><td className="td text-right"><Link className="text-xs font-semibold text-brand-600 hover:underline" to={'/app/registrations/' + r.id}>Detalhes</Link></td></tr>)}</Table></Card>
      <Card className="p-5 lg:col-span-4"><h2 className="text-base font-semibold">Certificados</h2>{l.certificates.length ? <ul className="mt-3 space-y-2">{l.certificates.map((z) => { const exp = z.expires_at && new Date(z.expires_at) < new Date(); return <li key={z.code} className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700"><a href={'/cert/' + z.code} target="_blank" rel="noreferrer" className="font-semibold hover:text-brand-600">{z.title}</a><div className="mt-1 flex items-center gap-2 text-xs text-slate-500"><span className="font-mono">{z.code}</span>·<span>{fmtDate(z.issued_at, false)}</span>{z.expires_at && <span className={exp ? 'font-semibold text-rose-600' : ''}>{exp ? 'vencido' : 'vence'} {fmtDate(z.expires_at, false)}</span>}</div></li>; })}</ul> : <p className="mt-2 text-xs text-slate-500">Nenhum certificado emitido.</p>}</Card>
    </div>
    {edit && <Modal title="Editar participante" onClose={() => setEdit(null)} footer={<><button className="btn-ghost" onClick={() => setEdit(null)}>Cancelar</button><button className="btn-primary" onClick={save}>Salvar</button></>}><div className="grid gap-4 sm:grid-cols-2">{[['first_name', 'Nome'], ['last_name', 'Sobrenome'], ['department', 'Departamento'], ['job_title', 'Cargo']].map(([k, lb]) => <Field key={k} label={lb}><input className="input" value={edit[k] || ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /></Field>)}</div></Modal>}
  </>;
}

export function Registration({ id }) {
  const s = useLoad(() => api('/api/registrations/' + id), [id]); const { toast, can } = useApp(); const [grade, setGrade] = useState(null); const [log, setLog] = useState(null);
  if (!s.data) return <Loading s={s} />;
  const r = s.data; const ro = r.rollup; const c = r.course;
  const newAttempt = async () => { if (!confirm('Abrir uma nova tentativa? O progresso atual vai para o histórico e o participante recomeça do início.')) return; try { await api(`/api/registrations/${id}/attempt`, { method: 'POST' }); toast('Nova tentativa criada'); s.reload(); } catch (x) { toast(x.message, true); } };
  const setDue = async () => { const v = prompt('Novo prazo (AAAA-MM-DD) — em branco remove o prazo', r.due_at ? r.due_at.slice(0, 10) : ''); if (v === null) return; await api('/api/registrations/' + id, { method: 'PUT', body: { dueAt: v ? new Date(v + 'T23:59:59').toISOString() : '' } }); s.reload(); };
  const del = async () => { if (!confirm('Excluir esta matrícula e todo o histórico?')) return; await api('/api/registrations/' + id, { method: 'DELETE' }); navigate('/app/courses/' + c.id); };
  return <>
    <div className="mb-2 text-xs text-slate-500"><Link to={'/app/courses/' + c.id} className="hover:underline">{c.title}</Link> › Matrícula</div>
    <PageHeader title={fullName(r.learner)} subtitle={`${r.learner.email} · ${c.title}`} actions={<><button className="btn-secondary" onClick={() => copy(r.launchUrl, toast)}><Icon n="link" />Link de acesso</button>{can('invites') && <button className="btn-secondary" onClick={setDue}><Icon n="clock" />Prazo</button>}{can('assessments') && <button className="btn-secondary" onClick={newAttempt}>Nova tentativa</button>}{can('invites') && <button className="btn-danger" onClick={del}><Icon n="trash" /></button>}</>} />
    <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-6">{[['Conclusão', <Badge v={ro.completion} />], ['Aprovação', <Badge v={ro.success} />], ['Nota', <GradePill score={ro.score} />], ['Progresso', ro.progress + '%'], ['Tempo', fmtTime(ro.totalSeconds)], ['Tentativa', '#' + (r.attempt_number || 1)]].map(([l, v]) => <Card key={l} className="px-4 py-3"><p className="eyebrow">{l}</p><div className="mt-1 text-lg font-bold">{v}</div></Card>)}</div>
    <div className="grid gap-6 lg:grid-cols-12">
      <Card className="overflow-hidden lg:col-span-8"><h2 className="px-5 py-4 text-base font-semibold">Aulas</h2><Table head={['Aula', 'Situação', 'Nota', 'Tempo', '']}>
        {c.lessons.map((l) => { const st = ro.perLesson[l.id] || {}; const d = r.runtime[l.id] || {}; return <tr key={l.id}><td className="td"><span className="font-semibold">{l.title}</span><div className="mt-0.5 flex flex-wrap gap-1.5 text-xs text-slate-500">{!!c.use_modules && <span>{l.moduleTitle}</span>}<TypeTag t={l.type} />{d.suspended && <span className="chip bg-sky-100 text-sky-700">suspensa (resume)</span>}{d.override && <span className="chip bg-violet-100 text-violet-700">nota lançada por {d.override.by}</span>}</div></td>
          <td className="td"><div className="flex flex-wrap gap-1">{st.pending ? <Badge v="pending" label="Aguardando correção" /> : <Badge v={st.completion || 'unknown'} />}{st.success && st.success !== 'unknown' && <Badge v={st.success} />}</div></td><td className="td"><GradePill score={st.score} /></td><td className="td text-xs">{fmtTime(d.totalSeconds)}</td>
          <td className="td text-right">{can('assessments') && <button className="text-xs font-semibold text-brand-600 hover:underline" onClick={() => setGrade(l)}>Lançar nota</button>}</td></tr>; })}</Table></Card>
      <div className="space-y-6 lg:col-span-4">
        <Card className="p-5 text-sm"><h2 className="text-base font-semibold">Registro</h2><dl className="mt-3 space-y-2 text-xs">{[['ID de registro (UUID)', <code className="break-all">{r.registration_uuid}</code>], ['Origem', r.source], ['Primeiro acesso', fmtDate(r.first_access)], ['Último acesso', fmtDate(r.last_access)], ['Concluído em', fmtDate(r.completed_at)], ['Prazo', r.due_at ? fmtDate(r.due_at, false) : '—']].map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-slate-500">{k}</dt><dd className="text-right font-semibold">{v}</dd></div>)}</dl>
          {r.certificates.length > 0 && <a className="btn-secondary mt-4 w-full" href={'/cert/' + r.certificates[0].code} target="_blank" rel="noreferrer"><Icon n="award" />Ver certificado</a>}</Card>
        <Card className="p-5"><h2 className="text-base font-semibold">Tentativas anteriores</h2>{r.attempts.length ? <ul className="mt-3 space-y-2 text-xs">{r.attempts.map((a) => <li key={a.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60"><span>#{a.attempt_number} · {fmtDate(a.finished_at, false)}</span><span className="flex gap-1"><Badge v={a.completion || 'unknown'} /><GradePill score={a.score} /></span></li>)}</ul> : <p className="mt-2 text-xs text-slate-500">Esta é a primeira tentativa.</p>}</Card>
        <Card className="p-5"><h2 className="text-base font-semibold">Avaliações</h2>{r.assessments.length ? <ul className="mt-3 space-y-2 text-xs">{r.assessments.map((a) => <li key={a.id} className="flex items-center justify-between gap-2"><span>{c.lessons.find((l) => l.id === a.lesson_id)?.title || a.kind} · {fmtDate(a.created_at, false)}</span><span className="flex gap-1"><Badge v={a.status} /><GradePill score={a.score} /></span></li>)}</ul> : <p className="mt-2 text-xs text-slate-500">Nenhuma.</p>}</Card>
        <Card className="p-5"><h2 className="text-base font-semibold">Acessos</h2><ul className="mt-3 space-y-1.5 text-xs">{r.launches.slice(0, 12).map((l) => <li key={l.id} className="flex justify-between gap-2"><span>{fmtDate(l.launched_at)}</span><span>{fmtTime(l.seconds)}{l.log.length > 0 && <button className="ml-2 font-semibold text-brand-600" onClick={() => setLog(l)}>log</button>}</span></li>)}{!r.launches.length && <li className="text-slate-500">Nenhum acesso ainda.</li>}</ul></Card>
      </div></div>
    {grade && <GradeModal reg={r} lesson={grade} onClose={() => setGrade(null)} onDone={() => { setGrade(null); s.reload(); }} />}
    {log && <Modal size="max-w-3xl" title="Log de runtime SCORM" subtitle={fmtDate(log.launched_at)} onClose={() => setLog(null)}><pre className="max-h-[60vh] overflow-auto rounded-lg bg-slate-950 p-4 font-mono text-[11px] text-slate-200">{log.log.join('\n')}</pre></Modal>}
  </>;
}
export function GradeModal({ reg, lesson, onClose, onDone }) {
  const [f, set] = useState({ score: '', status: '', feedback: '' }); const { toast } = useApp();
  const go = async () => { try { await api(`/api/registrations/${reg.id}/grade`, { method: 'POST', body: { lessonId: lesson.id, ...f } }); toast('Nota lançada'); onDone(); } catch (x) { toast(x.message, true); } };
  return <Modal title="Lançar nota" subtitle={lesson.title} onClose={onClose} footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={go}>Lançar</button></>}>
    <div className="space-y-4"><p className="text-xs text-slate-500">A nota lançada substitui a do conteúdo nesta aula e recalcula o curso. Fica registrada na auditoria.</p>
      <Field label="Nota (0–100)"><input className="input" type="number" min="0" max="100" value={f.score} onChange={(e) => set({ ...f, score: e.target.value })} /></Field>
      <Field label="Resultado" hint="Em branco: calculado pela nota mínima do curso"><Select value={f.status} onChange={(v) => set({ ...f, status: v })} placeholder="Automático pela nota" options={[['approved', 'Aprovado'], ['failed', 'Reprovado'], ['review', 'Em revisão']]} /></Field>
      <Field label="Feedback"><textarea className="input" value={f.feedback} onChange={(e) => set({ ...f, feedback: e.target.value })} /></Field></div>
  </Modal>;
}
