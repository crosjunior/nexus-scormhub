// Relatórios (filtros, KPIs, tabela por participante, riscos, CSV) e Auditoria.
import React, { useState } from 'react';
import { api, download, useApp, Link, useLoad, qs, Icon, Card, PageHeader, Badge, GradePill, Progress, Empty, Loading, Field, Kpi, Table, Select, fmtDate, fmtTime, fullName } from '../lib';

export function Reports() {
  const { query } = useApp();
  const [f, setF] = useState({ courseId: query.get('course') || '', category: '', department: '', status: query.get('status') || '', from: '', to: '', q: '' });
  const s = useLoad(() => api('/api/reports?' + qs(f)), [JSON.stringify(f)]);
  const d = s.data; const k = d?.kpis || {};
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const maxC = Math.max(1, ...(d?.completions || []).map((x) => x.n));
  const days = [...Array(30)].map((_, i) => { const day = new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10); return { day, n: d?.completions.find((x) => x.day === day)?.n || 0 }; });
  return <>
    <PageHeader eyebrow="Visão Geral" title="Relatórios" subtitle="Progresso, notas e aprovações por participante. Use os filtros e exporte em CSV." actions={<button className="btn-primary" onClick={() => download('/api/reports.csv?' + qs(f), null, 'relatorio.csv')}><Icon n="dl" />Exportar CSV</button>} />
    <Card className="mb-6 p-4"><div className="grid gap-3 md:grid-cols-7">
      <Select className="input md:col-span-2" value={f.courseId} onChange={(v) => setF({ ...f, courseId: v })} placeholder="Todos os cursos" options={(d?.filters.courses || []).map((c) => [c.id, c.title])} />
      <Select value={f.category} onChange={(v) => setF({ ...f, category: v })} placeholder="Categoria" options={d?.filters.categories || []} />
      <Select value={f.department} onChange={(v) => setF({ ...f, department: v })} placeholder="Departamento" options={d?.filters.departments || []} />
      <Select value={f.status} onChange={(v) => setF({ ...f, status: v })} placeholder="Situação" options={[['completed', 'Concluídos'], ['in_progress', 'Em andamento'], ['not_started', 'Não iniciados'], ['passed', 'Aprovados'], ['failed', 'Reprovados'], ['overdue', 'Prazo vencido']]} />
      <input className="input" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} aria-label="Matrículas a partir de" title="Matrículas a partir de" />
      <input className="input" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} aria-label="Matrículas até" title="Matrículas até" />
    </div></Card>
    <Loading s={s} />
    {d && <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Média Geral de Notas" value={k.avg_score != null ? Math.round(k.avg_score) + '%' : '—'} hint={`${k.regs} matrículas · ${k.learners} participantes`} icon="award" />
        <Kpi label="Aprovações" value={k.passed} hint={`${pct(k.passed, k.passed + k.failed)}% dos avaliados · ${k.failed} reprovação(ões)`} tone="text-emerald-600 dark:text-emerald-400" icon="check" />
        <Kpi label="Conclusão" value={pct(k.completed, k.regs) + '%'} hint={`${k.completed} concluídas · ${k.in_progress} em andamento · ${k.not_started} não iniciadas`} icon="chart" />
        <Kpi label="Registos Auditáveis" value={k.audit_events} hint={`${fmtTime(k.seconds)} de estudo · ${k.overdue} com prazo vencido`} icon="shield" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-7"><h2 className="text-base font-semibold">Conclusões (30 dias)</h2><div className="mt-4 flex h-32 items-end gap-1">{days.map((x) => <div key={x.day} className="flex-1 rounded-t bg-emerald-500/80" style={{ height: Math.max(2, (x.n / maxC) * 100) + '%' }} title={`${x.day}: ${x.n}`} />)}</div></Card>
        <Card className="p-5 lg:col-span-5"><h2 className="text-base font-semibold">Por curso</h2><ul className="mt-3 space-y-3 text-sm">{d.byCourse.slice(0, 6).map((c) => <li key={c.id}><div className="flex justify-between gap-2"><span className="truncate font-semibold">{c.title}</span><GradePill score={c.avg_score} /></div><Progress className="mt-1" value={pct(c.completed, c.regs)} /><p className="text-[11px] text-slate-500">{c.regs} matrícula(s) · {c.passed} aprovação(ões)</p></li>)}{!d.byCourse.length && <li className="text-xs text-slate-500">Sem dados.</li>}</ul></Card>
      </div>
      <Card className="mt-6 overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"><h2 className="text-base font-semibold">Participantes ({d.rows.length})</h2><input className="input max-w-xs" placeholder="Filtrar por nome ou e-mail" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></div>
        <Table head={['Participante', 'Curso', 'Progresso', 'Situação', 'Nota', 'Tempo', 'Prazo', 'Atenção']} empty={!d.rows.length && <Empty title="Nenhum resultado para os filtros" icon="chart" />}>
          {d.rows.map((r) => <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40"><td className="td"><Link to={'/app/registrations/' + r.id} className="font-semibold hover:text-brand-600">{fullName(r)}</Link><div className="text-xs text-slate-500">{r.email}{r.department ? ' · ' + r.department : ''}</div></td><td className="td text-xs">{r.course}</td><td className="td w-36"><Progress value={r.progress} /><div className="text-[11px] text-slate-400">{r.lessonsDone}/{r.lessonsTotal} aulas</div></td>
            <td className="td"><div className="flex flex-wrap gap-1"><Badge v={r.completion} />{r.success !== 'unknown' && <Badge v={r.success} />}</div></td><td className="td"><GradePill score={r.score} /></td><td className="td text-xs">{fmtTime(r.total_seconds)}</td><td className="td text-xs">{r.due_at ? fmtDate(r.due_at, false) : '—'}</td>
            <td className="td">{r.risk && <span className="chip bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">{r.risk}</span>}</td></tr>)}
        </Table></Card>
    </>}
  </>;
}

const TYPES = { auth: 'Acesso', course: 'Curso', registration: 'Matrícula', launch: 'Abertura', completion: 'Conclusão', assessment: 'Avaliação', invite: 'Convite', certificate: 'Certificado', settings: 'Configuração', ai: 'IA', learner: 'Participante', dispatch: 'Dispatch', error: 'Erro' };
export function Audit() {
  const [f, setF] = useState({ type: '', q: '' }); const s = useLoad(() => api('/api/audit?' + qs({ ...f, limit: 500 })), [JSON.stringify(f)]);
  return <>
    <PageHeader eyebrow="Administração" title="Auditoria" subtitle="Registro imutável das ações: acessos, importações, notas lançadas, convites, certificados e configurações." actions={<button className="btn-secondary" onClick={() => download('/api/audit.csv', null, 'auditoria.csv')}><Icon n="dl" />Exportar CSV</button>} />
    <Card className="overflow-hidden"><div className="flex flex-wrap gap-2 p-4"><input className="input max-w-sm" placeholder="Buscar mensagem ou usuário" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /><Select className="input w-auto" value={f.type} onChange={(v) => setF({ ...f, type: v })} placeholder="Todos os tipos" options={Object.entries(TYPES)} /></div>
      <Loading s={s} />{s.data && <Table head={['Data', 'Tipo', 'Evento', 'Usuário']} empty={!s.data.length && <Empty title="Nenhum registro" icon="shield" />}>{s.data.map((e) => <tr key={e.id}><td className="td whitespace-nowrap text-xs text-slate-500">{fmtDate(e.created_at)}</td><td className="td"><span className={'chip ' + (e.type === 'error' ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300')}>{TYPES[e.type] || e.type}</span></td><td className="td">{e.message}</td><td className="td text-xs">{e.user_name || '—'}</td></tr>)}</Table>}</Card>
  </>;
}
