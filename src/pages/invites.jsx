// Convites: Participante (curso), Teste (avaliação com código, prazo e tentativas) e link público.
import React, { useState } from 'react';
import { api, download, useApp, useLoad, qs, Icon, Spinner, Card, PageHeader, Badge, GradePill, Empty, Loading, Field, Tabs, Table, Select, Modal, fmtDate, copy } from '../lib';

const iso = (d) => (d ? new Date(d + 'T23:59:59').toISOString() : null);
function InviteForm({ type, courses, onDone }) {
  const { toast, query } = useApp();
  const [f, set] = useState({ courseId: query.get('course') || '', lessonId: '', emails: '', dueAt: '', maxAttempts: type === 'test' ? 1 : 0, subject: '', message: '', send: true });
  const [busy, setBusy] = useState(false); const [result, setResult] = useState(null);
  const course = useLoad(() => (f.courseId && type === 'test' ? api('/api/courses/' + f.courseId) : Promise.resolve(null)), [f.courseId, type]);
  const evals = (course.data?.lessons || []).filter((l) => l.type === 'quiz' || l.type === 'task' || l.type.startsWith('scorm') || l.type === 'cmi5');
  const go = async (e) => { e.preventDefault(); setBusy(true); try { const r = await api('/api/invitations', { method: 'POST', body: { ...f, type, dueAt: iso(f.dueAt), maxAttempts: Number(f.maxAttempts || 0) } }); setResult(r); onDone(); const sent = r.filter((x) => x.sent).length; toast(`${r.length} convite(s) criado(s)${sent ? ` · ${sent} e-mail(s) enviado(s)` : ''}`); set({ ...f, emails: '' }); } catch (x) { toast(x.message, true); } setBusy(false); };
  return <form onSubmit={go} className="card hc-surface space-y-4 p-5">
    <div><h2 className="text-base font-semibold">{type === 'test' ? 'Convite de Teste' : 'Convite de Participante'}</h2><p className="mt-0.5 text-xs text-slate-500">{type === 'test' ? 'Libera uma avaliação com código de acesso, prazo e limite de tentativas.' : 'Matricula a pessoa no curso e envia o link de acesso.'}</p></div>
    <Field label="Curso *"><Select value={f.courseId} onChange={(v) => set({ ...f, courseId: v, lessonId: '' })} placeholder="Escolha o curso" options={courses.map((c) => [c.id, c.title])} /></Field>
    {type === 'test' && <Field label="Avaliação *"><Select value={f.lessonId} onChange={(v) => set({ ...f, lessonId: v })} placeholder={f.courseId ? (evals.length ? 'Escolha a aula avaliativa' : 'O curso não tem testes') : 'Escolha o curso primeiro'} options={evals.map((l) => [l.id, `${l.title}${l.moduleTitle ? ' · ' + l.moduleTitle : ''}`])} /></Field>}
    <Field label="Destinatários *" hint="Um por linha: email, “Nome <email>” ou email;Nome"><textarea className="input min-h-[96px] font-mono text-xs" required value={f.emails} onChange={(e) => set({ ...f, emails: e.target.value })} placeholder={'ana@empresa.com;Ana Lima\nBruno Souza <bruno@empresa.com>'} /></Field>
    <div className="grid grid-cols-2 gap-3"><Field label="Prazo"><input className="input" type="date" value={f.dueAt} onChange={(e) => set({ ...f, dueAt: e.target.value })} /></Field>{type === 'test' && <Field label="Tentativas"><input className="input" type="number" min="0" value={f.maxAttempts} onChange={(e) => set({ ...f, maxAttempts: e.target.value })} /></Field>}</div>
    <details className="text-xs"><summary className="cursor-pointer font-semibold text-slate-600 dark:text-slate-300">Personalizar mensagem</summary><div className="mt-3 space-y-3"><Field label="Assunto do e-mail"><input className="input" value={f.subject} onChange={(e) => set({ ...f, subject: e.target.value })} /></Field><Field label="Mensagem"><textarea className="input" value={f.message} onChange={(e) => set({ ...f, message: e.target.value })} /></Field></div></details>
    <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={f.send} onChange={(e) => set({ ...f, send: e.target.checked })} />Enviar por e-mail agora (sem e-mail configurado, copie os links)</label>
    <button className="btn-primary w-full py-2.5" disabled={busy || !f.courseId || (type === 'test' && !f.lessonId)}>{busy ? <Spinner /> : type === 'test' ? 'Criar convite de teste' : 'Convidar participantes'}</button>
    {result && <div className="space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">{result.map((r) => <div key={r.id} className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate">{r.email || 'Link público'}{r.code && <span className="ml-2 font-mono font-semibold">{r.code}</span>}</span>{r.sent ? <span className="text-emerald-600">e-mail enviado</span> : r.reason && <span className="text-slate-400" title={r.reason}>não enviado</span>}<button type="button" className="font-semibold text-brand-600" onClick={() => copy(r.url + (r.code ? `\nCódigo: ${r.code}` : ''), toast)}>copiar</button></div>)}</div>}
  </form>;
}

export function Invites() {
  const [f, setF] = useState({ type: '', status: '', q: '' }); const { toast } = useApp();
  const s = useLoad(() => api('/api/invitations?' + qs(f)), [JSON.stringify(f)]);
  const courses = useLoad(() => api('/api/courses?sort=title'));
  const [pub, setPub] = useState(false);
  const act = async (fn, msg) => { try { const r = await fn(); if (msg) toast(typeof msg === 'function' ? msg(r) : msg); s.reload(); } catch (x) { toast(x.message, true); } };
  const resend = (i) => act(() => api(`/api/invitations/${i.id}/resend`, { method: 'POST', body: {} }), (r) => (r.sent ? 'Convite reenviado por e-mail' : `Não enviado: ${r.reason}. Copie o link.`));
  const extend = (i) => { const v = prompt('Novo prazo (AAAA-MM-DD)', i.due_at ? i.due_at.slice(0, 10) : ''); if (v) act(() => api(`/api/invitations/${i.id}/resend`, { method: 'POST', body: { dueAt: iso(v) } }), 'Prazo atualizado e convite reenviado'); };
  const rows = s.data || [];
  const count = (st) => rows.filter((i) => i.computed_status === st).length;
  return <>
    <PageHeader eyebrow="Gestão & Pessoas" title="Convites" subtitle="Convide participantes para cursos ou libere testes com código de acesso. Acompanhe quem aceitou, quem está pendente e o que expirou."
      actions={<><button className="btn-secondary" onClick={() => download('/api/invitations.csv', null, 'convites.csv')}><Icon n="dl" />CSV</button><button className="btn-secondary" onClick={() => setPub(true)}><Icon n="link" />Link público</button></>} />
    <div className="grid gap-6 xl:grid-cols-12">
      <div className="space-y-6 xl:col-span-4"><InviteForm type="participant" courses={courses.data || []} onDone={s.reload} /><InviteForm type="test" courses={courses.data || []} onDone={s.reload} /></div>
      <div className="xl:col-span-8">
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{[['pending', 'Pendentes'], ['accepted', 'Aceitos'], ['expired', 'Expirados'], ['revoked', 'Revogados']].map(([k, l]) => <button key={k} onClick={() => setF({ ...f, status: f.status === k ? '' : k })} className={'card hc-surface px-4 py-3 text-left transition ' + (f.status === k ? 'ring-2 ring-brand-500' : '')}><p className="eyebrow">{l}</p><p className="mt-1 text-xl font-bold tabular-nums">{count(k)}</p></button>)}</div>
        <Card className="overflow-hidden">
          <div className="flex flex-wrap gap-2 p-4"><input className="input max-w-xs" placeholder="Buscar e-mail, nome ou curso" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /><Select className="input w-auto" value={f.type} onChange={(v) => setF({ ...f, type: v })} placeholder="Todos os tipos" options={[['participant', 'Participante'], ['test', 'Teste'], ['public', 'Link público']]} /></div>
          <Loading s={s} />
          {s.data && <Table head={['Convidado', 'Tipo', 'Prazo', 'Status', 'Resultado', '']} empty={!rows.length && <Empty title="Nenhum convite" icon="mail" />}>
            {rows.map((i) => <tr key={i.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
              <td className="td"><span className="font-semibold">{i.type === 'public' ? i.subject : i.recipient_name || i.email}</span><div className="text-xs text-slate-500">{i.type === 'public' ? `${i.regs} inscrição(ões)${i.reg_cap ? ' de ' + i.reg_cap : ''}` : i.email} · {i.course_title}</div>{i.lesson_title && <div className="text-xs text-slate-500">Teste: {i.lesson_title}</div>}</td>
              <td className="td"><span className="chip bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">{{ participant: 'Participante', test: 'Teste', public: 'Público' }[i.type]}</span>{i.access_code && <div className="mt-1 font-mono text-xs font-semibold">{i.access_code}</div>}</td>
              <td className="td text-xs">{i.due_at || i.expires_at ? fmtDate(i.due_at || i.expires_at, false) : '—'}{i.max_attempts ? <div className="text-slate-500">{i.max_attempts} tentativa(s)</div> : null}</td>
              <td className="td"><Badge v={i.computed_status} />{i.sent_count > 0 && <div className="mt-1 text-[11px] text-slate-400">{i.sent_count} envio(s)</div>}</td>
              <td className="td">{i.completion ? <div className="flex flex-wrap gap-1"><Badge v={i.completion} /><GradePill score={i.score} /></div> : '—'}</td>
              <td className="td"><div className="flex justify-end gap-1">
                <button className="btn-ghost px-1.5" title="Copiar link" onClick={() => copy(i.url + (i.access_code ? `\nCódigo: ${i.access_code}` : ''), toast)}><Icon n="copy" /></button>
                {i.type !== 'public' && i.computed_status !== 'revoked' && <button className="btn-ghost px-1.5" title="Reenviar" onClick={() => resend(i)}><Icon n="send" /></button>}
                {i.type !== 'public' && i.computed_status === 'expired' && <button className="btn-ghost px-1.5" title="Prorrogar prazo" onClick={() => extend(i)}><Icon n="clock" /></button>}
                {i.type === 'public' ? <button className="btn-ghost px-1.5 text-xs" onClick={() => act(() => api('/api/invitations/' + i.id, { method: 'PUT', body: { isOpen: i.is_open ? 0 : 1 } }))}>{i.is_open ? 'Fechar' : 'Abrir'}</button>
                  : i.computed_status === 'revoked' ? <button className="btn-ghost px-1.5 text-xs" onClick={() => act(() => api(`/api/invitations/${i.id}/revoke`, { method: 'POST', body: { restore: true } }), 'Convite reativado')}>Reativar</button>
                  : <button className="btn-ghost px-1.5 text-rose-600" title="Revogar" onClick={() => confirm('Revogar este convite? O link deixa de funcionar.') && act(() => api(`/api/invitations/${i.id}/revoke`, { method: 'POST', body: {} }), 'Convite revogado')}><Icon n="x" /></button>}
              </div></td></tr>)}
          </Table>}
        </Card></div></div>
    {pub && <PublicLink courses={courses.data || []} onClose={() => setPub(false)} onDone={() => { setPub(false); s.reload(); }} />}
  </>;
}
function PublicLink({ courses, onClose, onDone }) {
  const [f, set] = useState({ courseId: '', subject: '', regCap: 0, dueAt: '' }); const { toast } = useApp();
  const go = async () => { try { const r = await api('/api/invitations', { method: 'POST', body: { ...f, type: 'public', dueAt: iso(f.dueAt) } }); copy(r[0].url, toast); onDone(); } catch (x) { toast(x.message, true); } };
  return <Modal title="Link público de inscrição" subtitle="Qualquer pessoa com o link informa nome e e-mail e acessa o curso." onClose={onClose} footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={go}>Criar e copiar link</button></>}>
    <div className="space-y-4"><Field label="Curso *"><Select value={f.courseId} onChange={(v) => set({ ...f, courseId: v })} placeholder="Escolha" options={courses.map((c) => [c.id, c.title])} /></Field><Field label="Título da página"><input className="input" value={f.subject} onChange={(e) => set({ ...f, subject: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="Limite de inscrições (0 = sem limite)"><input className="input" type="number" min="0" value={f.regCap} onChange={(e) => set({ ...f, regCap: Number(e.target.value) })} /></Field><Field label="Expira em"><input className="input" type="date" value={f.dueAt} onChange={(e) => set({ ...f, dueAt: e.target.value })} /></Field></div></div>
  </Modal>;
}
