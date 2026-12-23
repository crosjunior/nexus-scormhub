// Avaliação das atividades: fila de correção, revisão de tentativas, Grade Pills, feedback e decisão.
import React, { useEffect, useState } from 'react';
import { api, useApp, useLoad, qs, Card, PageHeader, Badge, GradePill, Empty, Loading, Field, Tabs, Select, fmtDate, fullName, TypeTag } from '../lib';

export function Assessments() {
  const [status, setStatus] = useState('pending'); const [q, setQ] = useState(''); const [courseId, setCourseId] = useState('');
  const s = useLoad(() => api('/api/assessments?' + qs({ status, q, courseId })), [status, q, courseId]);
  const courses = useLoad(() => api('/api/courses?sort=title'));
  const [sel, setSel] = useState(null);
  const items = s.data?.items || []; const n = s.data?.counts || {};
  useEffect(() => { if (items.length && !items.find((i) => i.id === sel)) setSel(items[0].id); if (!items.length) setSel(null); }, [s.data]); // eslint-disable-line
  return <>
    <PageHeader eyebrow="Gestão & Pessoas" title="Avaliações" subtitle="Corrija testes dissertativos e tarefas, revise tentativas e lance notas. Cada decisão fica registrada na auditoria." />
    <Tabs value={status} onChange={setStatus} tabs={[['pending', 'Fila de correção', n.pending || 0], ['review', 'Em revisão', n.review || 0], ['approved', 'Aprovadas', n.approved || 0], ['failed', 'Reprovadas', n.failed || 0], ['all', 'Todas']]} />
    <div className="grid gap-6 xl:grid-cols-12">
      <Card className="flex max-h-[720px] flex-col p-4 xl:col-span-4">
        <div className="space-y-2"><input className="input" placeholder="Buscar participante" value={q} onChange={(e) => setQ(e.target.value)} /><Select value={courseId} onChange={setCourseId} placeholder="Todos os cursos" options={(courses.data || []).map((c) => [c.id, c.title])} /></div>
        <div className="mt-3 min-h-0 flex-1 space-y-1 overflow-y-auto"><Loading s={s} />
          {s.data && !items.length && <Empty title={status === 'pending' ? 'Nada para corrigir' : 'Nenhuma avaliação'} icon="check" />}
          {items.map((a) => <button key={a.id} onClick={() => setSel(a.id)} className={'flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition ' + (sel === a.id ? 'bg-brand-50 ring-1 ring-brand-500/30 dark:bg-brand-600/20' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50')}>
            <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{fullName(a)}</span><span className="block truncate text-xs text-slate-500">{a.lesson_title || a.kind} · {a.course_title}</span><span className="block text-[11px] text-slate-400">{fmtDate(a.created_at)}{a.attempt > 1 ? ` · tentativa ${a.attempt}` : ''}</span></span>
            <span className="flex flex-col items-end gap-1"><Badge v={a.status} /><GradePill score={a.score} /></span></button>)}
        </div></Card>
      <div className="xl:col-span-8">{sel ? <Grader key={sel} id={sel} onSaved={s.reload} /> : <Card><Empty title="Selecione uma avaliação" icon="check" /></Card>}</div>
    </div></>;
}

function Grader({ id, onSaved }) {
  const s = useLoad(() => api('/api/assessments/' + id), [id]); const { toast, can } = useApp();
  const [f, set] = useState(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (s.data) set({ score: s.data.score ?? autoScore(s.data) ?? '', feedback: s.data.feedback || '' }); }, [s.data]);
  if (!s.data || !f) return <Loading s={s} />;
  const a = s.data; const sub = a.submission || {}; const qs_ = a.lesson_content?.questions || [];
  const save = async (status) => { setBusy(true); try { const r = await api('/api/assessments/' + id, { method: 'PUT', body: { score: f.score === '' ? null : Number(f.score), feedback: f.feedback, status } }); toast('Avaliação registrada: ' + ({ approved: 'Aprovado', failed: 'Reprovado', review: 'Em revisão' }[r.status])); s.reload(); onSaved(); } catch (x) { toast(x.message, true); } setBusy(false); };
  const passing = a.passing_score ?? 80;
  return <Card className="flex flex-col overflow-hidden">
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800"><div><p className="eyebrow">{a.course_title}</p><h2 className="text-lg font-bold">{a.lesson_title || 'Avaliação'}</h2><p className="text-xs text-slate-500">{fullName(a)} · {a.email} · enviado {fmtDate(a.created_at)}</p></div><div className="flex items-center gap-2">{a.lesson_type && <TypeTag t={a.lesson_type} />}<Badge v={a.status} /></div></div>
    <div className="space-y-4 px-6 py-5">
      {a.kind === 'quiz' && qs_.map((q, i) => { const d = sub.detail?.find((x) => x.i === i) || {}; const ans = sub.answers?.[i]; return <div key={i} className="rounded-xl border border-slate-200 p-4 text-sm dark:border-slate-700">
        <div className="flex items-start justify-between gap-3"><p className="font-semibold"><span className="text-slate-400">{i + 1}.</span> {q.text}</p>{q.type === 'open' ? <span className="chip bg-amber-100 text-amber-800">dissertativa · {q.points || 1} pt</span> : <span className={'chip ' + (d.correct ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700')}>{d.correct ? 'correta' : 'incorreta'}</span>}</div>
        {q.type === 'open' ? <p className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">{ans || <em className="text-slate-400">sem resposta</em>}</p>
          : <ul className="mt-2 space-y-1 text-xs">{(q.type === 'truefalse' ? ['Verdadeiro', 'Falso'] : q.options || []).map((o, j) => { const chosen = Array.isArray(ans) ? ans.includes(j) : Number(ans) === j; const right = Array.isArray(q.correct) ? q.correct.includes(j) : q.correct === j; return <li key={j} className={'flex items-center gap-2 rounded px-2 py-1 ' + (right ? 'bg-emerald-50 dark:bg-emerald-900/20' : chosen ? 'bg-rose-50 dark:bg-rose-900/20' : '')}><span className="w-4">{chosen ? '●' : '○'}</span>{o}{right && <span className="ml-auto font-semibold text-emerald-600">gabarito</span>}</li>; })}</ul>}
      </div>; })}
      {a.kind === 'task' && <div className="space-y-3 text-sm"><div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60"><p className="eyebrow">Instruções</p><p className="mt-1 whitespace-pre-wrap text-slate-600 dark:text-slate-300">{a.lesson_content?.instructions}</p></div><div><p className="eyebrow">Entrega</p><p className="mt-1 whitespace-pre-wrap rounded-xl border border-slate-200 p-4 dark:border-slate-700">{sub.text}</p>{sub.link && <a className="mt-2 inline-block text-xs font-semibold text-brand-600 hover:underline" href={sub.link} target="_blank" rel="noreferrer noopener">{sub.link}</a>}</div></div>}
      {a.interactions?.length > 0 && <div><p className="eyebrow mb-2">Interações registradas pelo conteúdo SCORM</p><div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700"><table className="w-full text-xs"><thead><tr><th className="th">ID</th><th className="th">Resposta</th><th className="th">Esperado</th><th className="th">Resultado</th></tr></thead><tbody className="divide-y divide-slate-200 dark:divide-slate-800">{a.interactions.map((it, i) => <tr key={i}><td className="td font-mono">{it.id}</td><td className="td">{it.learner_response || it.student_response}</td><td className="td">{it['correct_responses.0.pattern']}</td><td className="td">{it.result}</td></tr>)}</tbody></table></div></div>}
      {a.kind === 'manual' && !a.interactions?.length && <p className="text-xs text-slate-500">Nota lançada manualmente para a aula.</p>}
      {a.history?.length > 0 && <details className="text-xs"><summary className="cursor-pointer font-semibold text-slate-500">Histórico de decisões ({a.history.length})</summary><ul className="mt-2 space-y-1">{a.history.map((h, i) => <li key={i}>{fmtDate(h.at)} · {h.by}: {h.from} → {h.to}{h.newScore != null ? ` (${h.newScore}%)` : ''}</li>)}</ul></details>}
    </div>
    {can('assessments') && <div className="space-y-4 border-t border-slate-200 bg-slate-50 px-6 py-5 dark:border-slate-800 dark:bg-slate-800/30">
      <div className="grid gap-4 sm:grid-cols-4"><Field label="Nota (%)" hint={`Nota mínima ${passing}%`}><div className="flex items-center gap-2"><input className="input" type="number" min="0" max="100" value={f.score} onChange={(e) => set({ ...f, score: e.target.value })} /><GradePill score={f.score === '' ? null : f.score} /></div></Field>
        <Field label="Feedback para o participante" className="sm:col-span-3"><textarea className="input" rows="2" value={f.feedback} onChange={(e) => set({ ...f, feedback: e.target.value })} /></Field></div>
      <div className="flex flex-wrap justify-end gap-2"><button className="btn-secondary" disabled={busy} onClick={() => save('review')}>Em revisão</button><button className="btn border border-rose-200 bg-rose-600 text-white hover:bg-rose-700" disabled={busy} onClick={() => save('failed')}>Reprovado</button><button className="btn bg-emerald-600 text-white hover:bg-emerald-700" disabled={busy} onClick={() => save('approved')}>Aprovado</button></div>
    </div>}
  </Card>;
}
// Sugestão de nota: pontos automáticos + 0 para as abertas (o instrutor ajusta)
function autoScore(a) { const s = a.submission; if (a.kind !== 'quiz' || !s?.total) return null; return Math.round((s.got / s.total) * 100); }
