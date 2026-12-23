// Administração: integrações (IA, e-mail, webhooks, API/LRS), configurações (marca, usuários e papéis, conta),
// acessibilidade e dispatch.
import React, { useEffect, useState } from 'react';
import { api, download, useApp, Link, useLoad, Icon, Spinner, Card, PageHeader, Badge, Empty, Loading, Field, Toggle, Tabs, Table, Select, Modal, fmtDate, copy, brandCss, uploadMedia } from '../lib';

// ---------- acessibilidade ----------
export function loadA11y() { try { return JSON.parse(localStorage.getItem('sh_a11y') || '{}'); } catch { return {}; } }
export function applyA11y(p) {
  const h = document.documentElement;
  const dark = p.dark ?? matchMedia('(prefers-color-scheme: dark)').matches;
  h.classList.toggle('dark', !!dark); h.classList.toggle('high-contrast', !!p.contrast); h.classList.toggle('font-dyslexic', !!p.dyslexic); h.classList.toggle('underline-links', !!p.underline);
  h.style.fontSize = p.fontScale ? p.fontScale + '%' : '';
  localStorage.setItem('sh_a11y', JSON.stringify(p));
}
export function Accessibility() {
  const [p, setP] = useState(loadA11y); const { toast } = useApp();
  const set = (k) => (v) => { const n = { ...p, [k]: v }; setP(n); applyA11y(n); api('/api/auth/prefs', { method: 'PUT', body: { a11y: n } }).catch(() => {}); };
  return <>
    <PageHeader eyebrow="Administração" title="Acessibilidade" subtitle="Preferências de leitura deste painel, do player e do portal do aluno neste navegador. Também ficam salvas no seu usuário." />
    <div className="grid gap-6 lg:grid-cols-12"><Card className="divide-y divide-slate-200 px-6 py-2 lg:col-span-7 dark:divide-slate-800">
      <Toggle checked={!!(p.dark ?? document.documentElement.classList.contains('dark'))} onChange={set('dark')} label="Modo escuro" hint="Fundo escuro com texto claro; reduz o brilho da tela." />
      <Toggle checked={!!p.contrast} onChange={set('contrast')} label="Alto contraste" hint="Preto, branco e amarelo, com bordas reforçadas (WCAG AAA)." />
      <Toggle checked={!!p.dyslexic} onChange={set('dyslexic')} label="Fonte para dislexia" hint="Usa a OpenDyslexic, com letras de base pesada que reduzem a troca de caracteres." />
      <Toggle checked={!!p.underline} onChange={set('underline')} label="Sublinhar links" hint="Links sempre sublinhados, sem depender só da cor." />
      <div className="py-3"><span className="block text-sm font-semibold">Tamanho do texto</span><div className="mt-2 flex gap-2">{[100, 112, 125].map((s) => <button key={s} className={(p.fontScale || 100) === s ? 'btn-primary' : 'btn-secondary'} onClick={() => set('fontScale')(s === 100 ? null : s)}>{s}%</button>)}</div></div>
    </Card>
      <Card className="p-6 lg:col-span-5"><p className="eyebrow">Pré-visualização</p><h2 className="mt-2 text-xl font-bold">Liderança para Resultados</h2><p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Os participantes podem ativar as mesmas opções no player. <a href="#" onClick={(e) => { e.preventDefault(); toast('Exemplo de link'); }} className="font-semibold text-brand-600">Exemplo de link</a>.</p>
        <div className="mt-4 flex gap-2"><button className="btn-primary">Botão principal</button><button className="btn-secondary">Secundário</button></div>
        <p className="mt-4 text-xs text-slate-500">Atalhos: <kbd className="rounded border px-1">Ctrl K</kbd> busca global · <kbd className="rounded border px-1">Tab</kbd> navega com foco visível · <kbd className="rounded border px-1">Ctrl Shift D</kbd> console no player.</p></Card></div>
  </>;
}

// ---------- integrações ----------
export function Integrations() {
  const [tab, setTab] = useState('ai');
  return <>
    <PageHeader eyebrow="Administração" title="Integrações" subtitle="Motores de IA, envio de e-mails, webhooks de eventos, API REST e LRS xAPI." />
    <Tabs value={tab} onChange={setTab} tabs={[['ai', 'Motores de IA'], ['email', 'E-mail'], ['webhooks', 'Webhooks'], ['api', 'API & LRS']]} />
    {tab === 'ai' && <AIEngines />}{tab === 'email' && <Email />}{tab === 'webhooks' && <Webhooks />}{tab === 'api' && <ApiLrs />}
  </>;
}
function AIEngines() {
  const s = useLoad(() => api('/api/ai/providers')); const { toast } = useApp();
  const [edit, setEdit] = useState({}); const [models, setModels] = useState({}); const [busy, setBusy] = useState('');
  if (!s.data) return <Loading s={s} />;
  const d = s.data; const f = (id, k) => edit[id]?.[k]; const set = (id, k, v) => setEdit({ ...edit, [id]: { ...edit[id], [k]: v } });
  const save = async (p, extra = {}) => { setBusy('save' + p.id); try { const e = edit[p.id] || {}; await api('/api/ai/providers/' + p.id, { method: 'PUT', body: { ...(e.apiKey ? { apiKey: e.apiKey } : {}), ...(e.model !== undefined ? { model: e.model } : {}), ...(e.baseUrl !== undefined ? { baseUrl: e.baseUrl } : {}), ...extra } }); setEdit({ ...edit, [p.id]: {} }); toast(`${p.label} salvo`); s.reload(); } catch (x) { toast(x.message, true); } setBusy(''); };
  const test = async (p) => { setBusy('test' + p.id); try { const r = await api(`/api/ai/providers/${p.id}/test`, { method: 'POST', body: {} }); toast(r.ok ? `${p.label} respondeu em ${(r.ms / 1000).toFixed(1)}s (${r.model})` : r.error, !r.ok); s.reload(); } catch (x) { toast(x.message, true); } setBusy(''); };
  const list = async (p) => { setBusy('list' + p.id); try { const r = await api(`/api/ai/providers/${p.id}/models`); setModels({ ...models, [p.id]: r }); toast(`${r.length} modelos disponíveis em ${p.label}`); } catch (x) { toast(x.message, true); } setBusy(''); };
  const activate = async (id) => { await api('/api/ai/active', { method: 'PUT', body: { provider: id } }); toast('Provedor padrão atualizado'); s.reload(); };
  return <div className="space-y-4">
    <Card className="p-5 text-sm"><p>Padrão em uso: <b>{d.providers.find((p) => p.id === d.active)?.label || 'demonstração (sem IA)'}</b>. As chaves ficam criptografadas no banco e nunca voltam ao navegador. O Estúdio IA permite escolher outro provedor a cada geração.</p></Card>
    <div className="grid gap-4 xl:grid-cols-2">{d.providers.map((p) => { const lt = p.lastTest; return <Card key={p.id} className={'p-5 ' + (d.active === p.id ? 'ring-2 ring-brand-500/40' : '')}>
      <div className="flex flex-wrap items-center gap-2"><h3 className="flex-1 font-semibold">{p.label}</h3>{p.configured ? <Badge v="published" label="configurado" /> : <Badge v="draft" label="sem chave" />}{lt && <span className={'text-xs font-semibold ' + (lt.ok ? 'text-emerald-600' : 'text-rose-600')} title={lt.error || ''}>{lt.ok ? '✔ testado' : '✖ falhou'}</span>}
        <label className="flex items-center gap-1 text-xs"><input type="radio" name="aiActive" checked={d.chosen === p.id} disabled={!p.configured} onChange={() => activate(p.id)} />padrão</label></div>
      {p.keySource && <p className="mt-1 text-xs text-slate-500">Chave: {p.keySource} {p.keyHint}</p>}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label={<>Chave de API · <a className="text-brand-600" href={p.keyUrl} target="_blank" rel="noreferrer">obter chave</a></>}><input className="input" type="password" autoComplete="new-password" placeholder={p.configured ? 'Manter a chave atual' : 'Cole a chave aqui'} value={f(p.id, 'apiKey') || ''} onChange={(e) => set(p.id, 'apiKey', e.target.value)} /></Field>
        <Field label="Modelo"><input className="input" list={'models-' + p.id} value={f(p.id, 'model') ?? p.model} onChange={(e) => set(p.id, 'model', e.target.value)} /><datalist id={'models-' + p.id}>{(models[p.id] || []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</datalist></Field>
        {p.editableBaseUrl && <Field label="Endpoint (compatível com OpenAI)" className="sm:col-span-2"><input className="input" placeholder={p.defaultBaseUrl} value={f(p.id, 'baseUrl') ?? p.baseUrl} onChange={(e) => set(p.id, 'baseUrl', e.target.value)} /></Field>}</div>
      {p.id === 'llama' && <p className="mt-2 text-xs text-slate-500">Llama API da Meta (padrão) ou endpoint compatível: Groq, Together ou Ollama.</p>}
      <div className="mt-4 flex flex-wrap gap-2"><button className="btn-primary" disabled={busy === 'save' + p.id} onClick={() => save(p)}>Salvar</button><button className="btn-secondary" disabled={!p.configured || !!busy} onClick={() => test(p)}>{busy === 'test' + p.id ? <Spinner /> : 'Testar conexão'}</button><button className="btn-secondary" disabled={!p.configured || !!busy} onClick={() => list(p)}>{busy === 'list' + p.id ? <Spinner /> : 'Listar modelos'}</button>
        {p.keySource === 'plataforma' && <button className="btn-ghost text-rose-600" onClick={() => confirm(`Remover a chave do ${p.label}?`) && save(p, { clearKey: true })}>Remover chave</button>}</div>
      {lt && !lt.ok && <p className="mt-2 text-xs text-rose-600">{lt.error}</p>}
    </Card>; })}</div></div>;
}
function Email() {
  const s = useLoad(() => api('/api/settings')); const { toast, user } = useApp(); const [f, set] = useState(null);
  useEffect(() => { if (s.data) set({ from: s.data.email.from, replyTo: s.data.email.replyTo, apiKey: '' }); }, [s.data]);
  if (!f) return <Loading s={s} />;
  const e = s.data.email;
  const save = async () => { try { await api('/api/settings', { method: 'PUT', body: { email: f } }); toast('Configuração de e-mail salva'); s.reload(); } catch (x) { toast(x.message, true); } };
  const test = async () => { const r = await api('/api/settings/email/test', { method: 'POST', body: { to: user.email } }); toast(r.sent ? `E-mail de teste enviado para ${user.email}` : r.reason, !r.sent); };
  return <div className="grid gap-6 lg:grid-cols-12"><Card className="space-y-4 p-6 lg:col-span-7">
    <div className="flex items-center justify-between"><h2 className="text-base font-semibold">Envio pelo Resend</h2>{e.enabled ? <Badge v="published" label="ativo" /> : <Badge v="draft" label="não configurado" />}</div>
    <Field label={<>Chave de API do Resend · <a className="text-brand-600" href="https://resend.com/api-keys" target="_blank" rel="noreferrer">obter chave</a></>} hint={e.keySource ? `Chave atual: ${e.keySource}` : 'Sem chave: os convites geram links para você copiar.'}><input className="input" type="password" autoComplete="new-password" placeholder={e.keySource ? 'Manter a chave atual' : 're_...'} value={f.apiKey} onChange={(x) => set({ ...f, apiKey: x.target.value })} /></Field>
    <Field label="Remetente" hint="Domínio verificado no Resend. Ex.: Treinamentos <treinamentos@suaempresa.com.br>"><input className="input" value={f.from} onChange={(x) => set({ ...f, from: x.target.value })} /></Field>
    <Field label="Responder para (opcional)"><input className="input" type="email" value={f.replyTo} onChange={(x) => set({ ...f, replyTo: x.target.value })} /></Field>
    <div className="flex gap-2"><button className="btn-primary" onClick={save}>Salvar</button><button className="btn-secondary" disabled={!e.enabled} onClick={test}>Enviar e-mail de teste</button>{e.keySource === 'plataforma' && <button className="btn-ghost text-rose-600" onClick={async () => { await api('/api/settings', { method: 'PUT', body: { email: { clearKey: true } } }); s.reload(); }}>Remover chave</button>}</div>
  </Card><Card className="p-5 text-xs text-slate-500 lg:col-span-5"><p className="font-semibold text-slate-700 dark:text-slate-200">Quando a plataforma envia e-mails</p><ul className="mt-2 list-disc space-y-1 pl-4"><li>Convites de participante e de teste (com código de acesso)</li><li>Reenvio e prorrogação de prazo de convites</li></ul></Card></div>;
}
function Webhooks() {
  const s = useLoad(() => api('/api/webhooks')); const { toast } = useApp(); const [add, setAdd] = useState(null); const [show, setShow] = useState({});
  if (!s.data) return <Loading s={s} />;
  const save = async () => { try { await api('/api/webhooks', { method: 'POST', body: add }); setAdd(null); s.reload(); toast('Webhook criado'); } catch (x) { toast(x.message, true); } };
  const test = async (h) => { const r = await api(`/api/webhooks/${h.id}/test`, { method: 'POST' }); toast(r.ok ? `Entregue (HTTP ${r.status_code})` : `Falhou: ${r.status_code || ''} ${r.response}`, !r.ok); s.reload(); };
  return <div className="space-y-4">
    <Card className="flex flex-wrap items-center justify-between gap-3 p-5 text-sm"><p className="max-w-2xl text-slate-600 dark:text-slate-300">Envie eventos (matrícula, conclusão, aprovação, certificado, nota lançada…) para outros sistemas. Cada entrega é um POST JSON assinado no cabeçalho <code className="text-xs">x-scormhub-signature</code> (HMAC-SHA256 com o segredo do webhook).</p><button className="btn-primary" onClick={() => setAdd({ url: '', events: [] })}><Icon n="plus" />Novo webhook</button></Card>
    {!s.data.hooks.length && <Card><Empty title="Nenhum webhook" icon="plug" /></Card>}
    {s.data.hooks.map((h) => <Card key={h.id} className="p-5"><div className="flex flex-wrap items-center gap-2"><code className="min-w-0 flex-1 truncate text-sm font-semibold">{h.url}</code>{h.enabled ? <Badge v="published" label="ativo" /> : <Badge v="draft" label="pausado" />}
      <button className="btn-secondary" onClick={() => test(h)}>Testar</button><button className="btn-secondary" onClick={async () => { await api('/api/webhooks/' + h.id, { method: 'PUT', body: { enabled: h.enabled ? 0 : 1 } }); s.reload(); }}>{h.enabled ? 'Pausar' : 'Ativar'}</button><button className="btn-ghost px-2 text-rose-600" onClick={async () => { if (confirm('Excluir webhook?')) { await api('/api/webhooks/' + h.id, { method: 'DELETE' }); s.reload(); } }}><Icon n="trash" /></button></div>
      <p className="mt-2 text-xs text-slate-500">Eventos: {h.events.includes('*') ? 'todos' : h.events.join(', ')}</p>
      <p className="mt-1 flex items-center gap-2 text-xs text-slate-500">Segredo: <code>{show[h.id] ? h.secret : '••••••••' + h.secret.slice(-4)}</code><button className="font-semibold text-brand-600" onClick={() => setShow({ ...show, [h.id]: !show[h.id] })}>{show[h.id] ? 'ocultar' : 'mostrar'}</button><button className="font-semibold text-brand-600" onClick={() => copy(h.secret, toast)}>copiar</button></p>
      {h.deliveries.length > 0 && <details className="mt-3 text-xs"><summary className="cursor-pointer font-semibold">Últimas entregas</summary><ul className="mt-2 space-y-1">{h.deliveries.map((d) => <li key={d.id} className="flex gap-3"><span className="w-28 text-slate-400">{fmtDate(d.created_at)}</span><span className="w-40 font-mono">{d.event}</span><span className={d.ok ? 'text-emerald-600' : 'text-rose-600'}>{d.status_code || 'erro'}</span><span className="truncate text-slate-400">{d.response}</span></li>)}</ul></details>}
    </Card>)}
    {add && <Modal title="Novo webhook" onClose={() => setAdd(null)} footer={<><button className="btn-ghost" onClick={() => setAdd(null)}>Cancelar</button><button className="btn-primary" onClick={save}>Criar</button></>}>
      <Field label="URL de destino *"><input className="input" value={add.url} onChange={(e) => setAdd({ ...add, url: e.target.value })} placeholder="https://" /></Field>
      <p className="label mt-4">Eventos (nenhum marcado = todos)</p><div className="grid grid-cols-2 gap-1.5">{s.data.events.map((ev) => <label key={ev} className="flex items-center gap-2 font-mono text-xs"><input type="checkbox" checked={add.events.includes(ev)} onChange={(e) => setAdd({ ...add, events: e.target.checked ? [...add.events, ev] : add.events.filter((x) => x !== ev) })} />{ev}</label>)}</div>
    </Modal>}
  </div>;
}
function ApiLrs() {
  const s = useLoad(() => api('/api/apps')); const st = useLoad(() => api('/api/statements?limit=50')); const { toast } = useApp(); const [show, setShow] = useState({}); const [open, setOpen] = useState(null);
  const add = async () => { const n = prompt('Nome da aplicação (ex.: Portal RH)'); if (n) { await api('/api/apps', { method: 'POST', body: { name: n } }); s.reload(); } };
  const rotate = async (a) => { if (confirm('Gerar nova chave secreta? Integrações com a chave antiga deixarão de funcionar.')) { await api('/api/apps/' + a.id, { method: 'PUT', body: { rotate: true } }); s.reload(); } };
  const del = async (a) => { if (confirm('Excluir aplicação?')) { try { await api('/api/apps/' + a.id, { method: 'DELETE' }); s.reload(); } catch (e) { toast(e.message, true); } } };
  const o = location.origin;
  return <div className="grid gap-6 lg:grid-cols-12">
    <div className="space-y-4 lg:col-span-7"><Card className="overflow-hidden"><div className="flex items-center justify-between px-5 py-4"><h2 className="text-base font-semibold">Aplicações (chaves de API)</h2><button className="btn-primary" onClick={add}><Icon n="plus" />Nova aplicação</button></div>
      <ul className="divide-y divide-slate-200 dark:divide-slate-800">{(s.data || []).map((a) => <li key={a.id} className="px-5 py-3 text-sm"><div className="flex flex-wrap items-center gap-2"><span className="flex-1 font-semibold">{a.name}</span><button className="btn-ghost text-xs" onClick={() => setShow({ ...show, [a.id]: !show[a.id] })}>{show[a.id] ? 'Ocultar' : 'Credenciais'}</button><button className="btn-ghost text-xs" onClick={() => rotate(a)}>Nova chave</button><button className="btn-ghost px-1.5 text-rose-600" onClick={() => del(a)}><Icon n="trash" /></button></div>
        <p className="text-xs text-slate-500">App ID <code>{a.id}</code> · {a.courses} curso(s) · {a.regs} matrícula(s)</p>
        {show[a.id] && <p className="mt-2 flex items-center gap-2 rounded-lg bg-slate-50 p-2 text-xs dark:bg-slate-800"><span className="text-slate-500">Secret</span><code className="min-w-0 flex-1 truncate">{a.secret}</code><button className="font-semibold text-brand-600" onClick={() => copy(a.secret, toast)}>copiar</button></p>}</li>)}</ul></Card>
      <Card className="overflow-hidden"><h2 className="px-5 py-4 text-base font-semibold">LRS · statements recentes</h2>{st.data?.length ? <ul className="divide-y divide-slate-200 text-xs dark:divide-slate-800">{st.data.map((x) => <li key={x.id}><button className="flex w-full gap-3 px-5 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40" onClick={() => setOpen(open === x.id ? null : x.id)}><span className="w-28 shrink-0 text-slate-400">{fmtDate(x.timestamp)}</span><span className="truncate">{x.actor?.name || x.actor?.mbox}</span><span className="chip bg-slate-100 dark:bg-slate-800">{x.verb?.display?.['en-US'] || x.verb?.id?.split('/').pop()}</span><span className="truncate text-slate-500">{x.object?.definition?.name?.['pt-BR'] || x.object?.id}</span></button>{open === x.id && <pre className="overflow-auto bg-slate-950 p-4 text-[11px] text-slate-200">{JSON.stringify(x, null, 2)}</pre>}</li>)}</ul> : <Empty title="Nenhum statement recebido" icon="layers" />}</Card></div>
    <Card className="p-5 lg:col-span-5"><h2 className="text-base font-semibold">Pontos de acesso</h2><dl className="mt-3 space-y-2 text-xs"><div><dt className="text-slate-500">API REST</dt><dd><code>{o}/api/v2</code></dd></div><div><dt className="text-slate-500">Endpoint xAPI (LRS)</dt><dd><code>{o}/xapi/</code></dd></div></dl>
      <pre className="mt-4 overflow-auto rounded-lg bg-slate-950 p-4 font-mono text-[11px] leading-relaxed text-slate-200">{`# Listar cursos
curl -u APP_ID:SECRET ${o}/api/v2/courses
# Importar pacote (novo curso)
curl -u APP_ID:SECRET -F file=@curso.zip \\
  ${o}/api/v2/courses/importJobs/upload
# Matricular e obter link
curl -u APP_ID:SECRET -H 'Content-Type: application/json' \\
  -d '{"courseId":"C...","learner":{"id":"ana@empresa.com","firstName":"Ana"}}' \\
  ${o}/api/v2/registrations`}</pre></Card>
  </div>;
}

// ---------- configurações ----------
export function Settings() {
  const [tab, setTab] = useState('brand');
  return <>
    <PageHeader eyebrow="Administração" title="Configurações" subtitle="Identidade visual da instituição, usuários e papéis, e sua conta." />
    <Tabs value={tab} onChange={setTab} tabs={[['brand', 'Identidade visual'], ['users', 'Usuários e papéis'], ['account', 'Minha conta']]} />
    {tab === 'brand' && <Brand />}{tab === 'users' && <Users />}{tab === 'account' && <Account />}
  </>;
}
function Brand() {
  const s = useLoad(() => api('/api/settings')); const { toast, refreshUser } = useApp(); const [b, setB] = useState(null);
  useEffect(() => { if (s.data) setB(s.data.brand); }, [s.data]);
  useEffect(() => { if (b?.color && /^#[0-9a-f]{6}$/i.test(b.color)) document.getElementById('brand-css').textContent = brandCss(b.color); }, [b?.color]);
  if (!b) return <Loading s={s} />;
  const v = (k) => ({ value: b[k] || '', onChange: (e) => setB({ ...b, [k]: e.target.value }) });
  const save = async () => { try { await api('/api/settings', { method: 'PUT', body: { brand: b } }); toast('Identidade visual salva'); refreshUser(); } catch (x) { toast(x.message, true); } };
  return <div className="grid gap-6 lg:grid-cols-12"><Card className="space-y-4 p-6 lg:col-span-7">
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Nome da instituição"><input className="input" {...v('name')} /></Field><Field label="Texto do logotipo"><input className="input" {...v('logoText')} /></Field>
      <Field label="Subtítulo"><input className="input" {...v('subtitle')} placeholder="LMS & SCORM Studio" /></Field><Field label="Iniciais (ícone)"><input className="input" maxLength={3} {...v('initials')} /></Field>
      <Field label="Cor da marca" hint="Gera toda a paleta (botões, destaques, player, certificado)"><div className="flex gap-2"><input type="color" className="h-10 w-14 cursor-pointer rounded-lg border border-slate-200 dark:border-slate-700" value={b.color} onChange={(e) => setB({ ...b, color: e.target.value })} /><input className="input font-mono" {...v('color')} /></div></Field>
      <Field label="Frase da tela de login"><input className="input" {...v('tagline')} /></Field></div>
    <ImageField label="Logo da empresa de EAD" hint="Quadrado 1:1 — 1080×1080 px, até 5 MB. Imagens maiores ou não quadradas abrem a ferramenta de corte e zoom." value={b.logoUrl} onChange={(x) => setB({ ...b, logoUrl: x })} kind="logo" />
    <ImageField label="Banner das aulas" hint="Exibido no topo das aulas e do portal do aluno. Recomendado 1920×480 px (4:1), até 5 MB — reduzimos automaticamente se for maior." value={b.bannerUrl} onChange={(x) => setB({ ...b, bannerUrl: x })} kind="banner" />
    <button className="btn-primary" onClick={save}>Salvar identidade</button></Card>
    <Card className="overflow-hidden lg:col-span-5"><div className="bg-brand-600 bg-cover bg-center p-6 text-white" style={b.bannerUrl ? { backgroundImage: `linear-gradient(100deg,rgb(var(--brand-900)/.92),rgb(var(--brand-600)/.4)),url(${JSON.stringify(b.bannerUrl)})` } : undefined}><div className="flex items-center gap-3">{b.logoUrl ? <img src={b.logoUrl} alt="" className="h-12 w-12 rounded-xl bg-white object-contain p-1" /> : <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/15 font-bold">{b.initials}</span>}<span><span className="block font-bold">{b.logoText || b.name}</span><span className="block text-xs text-white/70">{b.subtitle}</span></span></div></div>
      <div className="space-y-3 p-6"><div className="flex flex-wrap gap-1.5">{[50, 100, 200, 300, 400, 500, 600, 700, 800, 900].map((n) => <span key={n} className={`h-8 w-8 rounded-lg bg-brand-${n}`} title={'brand-' + n} />)}</div><div className="flex gap-2"><button className="btn-primary">Botão</button><span className="chip bg-brand-50 text-brand-700 ring-1 ring-brand-500/20">Etiqueta</span></div></div></Card></div>;
}
function Users() {
  const s = useLoad(() => api('/api/settings')); const { toast, user } = useApp(); const [nu, setNu] = useState(null);
  if (!s.data) return <Loading s={s} />;
  const roles = s.data.roles;
  const create = async () => { try { await api('/api/users', { method: 'POST', body: nu }); setNu(null); s.reload(); toast('Usuário criado'); } catch (x) { toast(x.message, true); } };
  const setRole = async (u, role) => { try { await api('/api/users/' + u.id, { method: 'PUT', body: { role } }); s.reload(); toast('Papel atualizado'); } catch (x) { toast(x.message, true); } };
  const reset = async (u) => { const p = prompt(`Nova senha para ${u.email} (mín. 8 caracteres)`); if (!p) return; try { await api('/api/users/' + u.id, { method: 'PUT', body: { password: p } }); toast('Senha redefinida'); } catch (x) { toast(x.message, true); } };
  const del = async (u) => { if (!confirm(`Excluir o usuário ${u.email}?`)) return; try { await api('/api/users/' + u.id, { method: 'DELETE' }); s.reload(); } catch (x) { toast(x.message, true); } };
  const DESC = { admin: 'Acesso total, inclusive configurações e integrações.', instructor: 'Cursos, importação, IA, convites, avaliações, relatórios e pessoas.', group_leader: 'Relatórios e convites da sua equipe; leitura de cursos e pessoas.', auditor: 'Somente leitura: relatórios, auditoria e LRS.' };
  return <div className="grid gap-6 lg:grid-cols-12"><Card className="overflow-hidden lg:col-span-8"><div className="flex items-center justify-between px-5 py-4"><h2 className="text-base font-semibold">Usuários do painel</h2><button className="btn-primary" onClick={() => setNu({ name: '', email: '', password: '', role: 'instructor' })}><Icon n="plus" />Novo usuário</button></div>
    <Table head={['Usuário', 'Papel', 'Criado em', '']}>{s.data.users.map((u) => <tr key={u.id}><td className="td"><span className="font-semibold">{u.name}</span><div className="text-xs text-slate-500">{u.email}</div></td><td className="td"><Select className="input py-1.5 text-xs" value={u.role} onChange={(v) => setRole(u, v)} options={Object.entries(roles)} /></td><td className="td text-xs">{fmtDate(u.created_at, false)}</td><td className="td text-right"><button className="btn-ghost text-xs" onClick={() => reset(u)}>Redefinir senha</button>{u.id !== user.id && <button className="btn-ghost px-1.5 text-rose-600" onClick={() => del(u)}><Icon n="trash" /></button>}</td></tr>)}</Table></Card>
    <Card className="p-5 lg:col-span-4"><h2 className="text-base font-semibold">Papéis</h2><ul className="mt-3 space-y-3 text-xs">{Object.entries(roles).map(([k, l]) => <li key={k}><p className="font-semibold">{l}</p><p className="text-slate-500">{DESC[k]}</p></li>)}</ul></Card>
    {nu && <Modal title="Novo usuário" onClose={() => setNu(null)} footer={<><button className="btn-ghost" onClick={() => setNu(null)}>Cancelar</button><button className="btn-primary" onClick={create}>Criar</button></>}><div className="space-y-4">
      <Field label="Nome"><input className="input" value={nu.name} onChange={(e) => setNu({ ...nu, name: e.target.value })} /></Field><Field label="E-mail *"><input className="input" type="email" value={nu.email} onChange={(e) => setNu({ ...nu, email: e.target.value })} /></Field>
      <Field label="Senha inicial *" hint="Mínimo de 8 caracteres. Peça para a pessoa trocar no primeiro acesso."><input className="input" type="password" autoComplete="new-password" value={nu.password} onChange={(e) => setNu({ ...nu, password: e.target.value })} /></Field><Field label="Papel"><Select value={nu.role} onChange={(v) => setNu({ ...nu, role: v })} options={Object.entries(roles)} /></Field></div></Modal>}
  </div>;
}
function Account() {
  const { toast, user } = useApp(); const [pw, setPw] = useState({ current: '', password: '' });
  const save = async (e) => { e.preventDefault(); try { await api('/api/users/me/password', { method: 'PUT', body: pw }); setPw({ current: '', password: '' }); toast('Senha alterada'); } catch (x) { toast(x.message, true); } };
  return <form onSubmit={save} className="card hc-surface max-w-lg space-y-4 p-6"><p className="text-sm"><b>{user.name}</b> · {user.email} · {user.roleLabel}</p><Field label="Senha atual"><input className="input" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field><Field label="Nova senha" hint="Mínimo de 8 caracteres"><input className="input" type="password" autoComplete="new-password" value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} /></Field><button className="btn-primary">Alterar senha</button></form>;
}

// ---------- dispatch ----------
export function Dispatches() {
  const s = useLoad(() => api('/api/dispatches')); const courses = useLoad(() => api('/api/courses?sort=title')); const { toast } = useApp(); const [nd, setNd] = useState(null);
  const create = async () => { try { await api('/api/dispatches', { method: 'POST', body: nd }); setNd(null); s.reload(); toast('Dispatch criado'); } catch (x) { toast(x.message, true); } };
  return <>
    <PageHeader eyebrow="Cursos & Conteúdo" title="Dispatch" subtitle="Distribua um curso para o LMS de um cliente: ele recebe um pacote SCORM leve que roda o conteúdo hospedado aqui, com controle de acesso e limite de matrículas." actions={<button className="btn-primary" onClick={() => setNd({ courseId: '', destination: '', regCap: 0, expiresAt: '' })}><Icon n="plus" />Novo dispatch</button>} />
    <Card className="overflow-hidden"><Loading s={s} />{s.data && <Table head={['Curso', 'Destino', 'Matrículas', 'Expira', 'Status', '']} empty={!s.data.length && <Empty title="Nenhum dispatch" icon="send" />}>
      {s.data.map((d) => <tr key={d.id}><td className="td"><Link className="font-semibold hover:text-brand-600" to={'/app/courses/' + d.course_id}>{d.course_title}</Link></td><td className="td text-xs">{d.destination || '—'}</td><td className="td tabular-nums">{d.regs}{d.reg_cap ? ` / ${d.reg_cap}` : ''}</td><td className="td text-xs">{d.expires_at ? fmtDate(d.expires_at, false) : '—'}</td><td className="td">{d.enabled ? <Badge v="published" label="ativo" /> : <Badge v="draft" label="desativado" />}</td>
        <td className="td"><div className="flex justify-end gap-1"><button className="btn-secondary" onClick={() => download(`/api/dispatches/${d.id}/package`, null, 'dispatch.zip')}><Icon n="dl" />Pacote</button><button className="btn-ghost text-xs" onClick={async () => { await api('/api/dispatches/' + d.id, { method: 'PUT', body: { enabled: d.enabled ? 0 : 1 } }); s.reload(); }}>{d.enabled ? 'Desativar' : 'Ativar'}</button><button className="btn-ghost px-1.5 text-rose-600" onClick={async () => { if (confirm('Excluir dispatch? O pacote distribuído deixa de funcionar.')) { await api('/api/dispatches/' + d.id, { method: 'DELETE' }); s.reload(); } }}><Icon n="trash" /></button></div></td></tr>)}</Table>}</Card>
    {nd && <Modal title="Novo dispatch" onClose={() => setNd(null)} footer={<><button className="btn-ghost" onClick={() => setNd(null)}>Cancelar</button><button className="btn-primary" disabled={!nd.courseId} onClick={create}>Criar</button></>}><div className="space-y-4">
      <Field label="Curso *"><Select value={nd.courseId} onChange={(v) => setNd({ ...nd, courseId: v })} placeholder="Escolha" options={(courses.data || []).map((c) => [c.id, c.title])} /></Field><Field label="Destino (cliente / LMS)"><input className="input" value={nd.destination} onChange={(e) => setNd({ ...nd, destination: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="Limite de matrículas (0 = sem limite)"><input className="input" type="number" min="0" value={nd.regCap} onChange={(e) => setNd({ ...nd, regCap: e.target.value })} /></Field><Field label="Expira em"><input className="input" type="date" value={nd.expiresAt} onChange={(e) => setNd({ ...nd, expiresAt: e.target.value })} /></Field></div></div></Modal>}
  </>;
}

// ---------- imagens da marca: upload (com corte/zoom para o logo) ou link ----------
const MAX_BYTES = 5 * 1024 * 1024;
const loadImg = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Não foi possível ler a imagem')); i.src = src; });
const toBlob = (canvas, type, q) => new Promise((ok) => canvas.toBlob(ok, type, q));
async function encodeUnder(canvas, preferPng) {
  if (preferPng) { const b = await toBlob(canvas, 'image/png'); if (b && b.size <= MAX_BYTES) return b; }
  for (const q of [0.92, 0.85, 0.75, 0.6]) { const b = await toBlob(canvas, 'image/webp', q) || await toBlob(canvas, 'image/jpeg', q); if (b && b.size <= MAX_BYTES) return b; }
  return toBlob(canvas, 'image/jpeg', 0.5);
}
function ImageField({ label, hint, value, onChange, kind }) {
  const { toast, user } = useApp(); const [busy, setBusy] = useState(false); const [crop, setCrop] = useState(null); const [link, setLink] = useState(''); const inp = React.useRef();
  const send = async (blob, name) => { setBusy(true); try { const f = new File([blob], name, { type: blob.type }); const url = await uploadMedia(f, user.uploads); onChange(url); toast('Imagem enviada — clique em Salvar identidade'); } catch (x) { toast(x.message, true); } setBusy(false); };
  const pick = async (file) => {
    if (!/^image\//.test(file.type)) return toast('Escolha um arquivo de imagem', true);
    const url = URL.createObjectURL(file); const img = await loadImg(url);
    if (kind === 'logo') {
      if (img.naturalWidth === 1080 && img.naturalHeight === 1080 && file.size <= MAX_BYTES) return send(file, file.name);
      return setCrop({ img, url, name: file.name, png: file.type === 'image/png' });
    }
    // banner: reduz para no máximo 1920 px de largura e 5 MB
    if (img.naturalWidth <= 1920 && file.size <= MAX_BYTES) return send(file, file.name);
    const sc = Math.min(1, 1920 / img.naturalWidth); const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * sc); c.height = Math.round(img.naturalHeight * sc);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); send(await encodeUnder(c, false), file.name.replace(/\.\w+$/, '') + '.webp');
  };
  return <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700"><p className="label">{label}</p>
    <div className="flex flex-wrap items-center gap-4">
      <div className={'grid shrink-0 place-items-center overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800 ' + (kind === 'logo' ? 'h-20 w-20' : 'h-20 w-56')}>{value ? <img src={value} alt="" className={'h-full w-full ' + (kind === 'logo' ? 'object-contain' : 'object-cover')} /> : <Icon n="layers" className="h-6 w-6 text-slate-400" />}</div>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap gap-2"><input ref={inp} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={(e) => { e.target.files[0] && pick(e.target.files[0]); e.target.value = ''; }} />
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => inp.current.click()}>{busy ? <Spinner /> : <Icon n="upload" />}Enviar imagem</button>{value && <button type="button" className="btn-ghost text-rose-600" onClick={() => onChange('')}>Remover</button>}</div>
        <div className="flex gap-2"><input className="input py-1.5 text-xs" placeholder="ou cole um link https://" value={link} onChange={(e) => setLink(e.target.value)} /><button type="button" className="btn-secondary" disabled={!/^https:\/\//.test(link)} onClick={async () => { try { await loadImg(link); onChange(link); setLink(''); } catch { toast('Não foi possível abrir a imagem desse link', true); } }}>Usar link</button></div>
      </div></div>
    <p className="mt-2 text-[11px] text-slate-500">{hint}</p>
    {crop && <Cropper data={crop} onClose={() => { URL.revokeObjectURL(crop.url); setCrop(null); }} onDone={async (blob) => { URL.revokeObjectURL(crop.url); setCrop(null); await send(blob, crop.name.replace(/\.\w+$/, '') + (blob.type === 'image/png' ? '.png' : '.webp')); }} />}
  </div>;
}
// Corte 1:1 com zoom e arraste; gera 1080×1080
function Cropper({ data, onClose, onDone }) {
  const VIEW = 320; const { img } = data;
  const minZ = Math.max(VIEW / img.naturalWidth, VIEW / img.naturalHeight);
  const [z, setZ] = useState(minZ); const [pos, setPos] = useState({ x: (VIEW - img.naturalWidth * minZ) / 2, y: (VIEW - img.naturalHeight * minZ) / 2 });
  const [busy, setBusy] = useState(false); const drag = React.useRef(null);
  const clamp = (p, zz) => ({ x: Math.min(0, Math.max(VIEW - img.naturalWidth * zz, p.x)), y: Math.min(0, Math.max(VIEW - img.naturalHeight * zz, p.y)) });
  const zoom = (nz) => { nz = Math.max(minZ, Math.min(minZ * 6, nz)); const cx = VIEW / 2, cy = VIEW / 2; setPos(clamp({ x: cx - (cx - pos.x) * nz / z, y: cy - (cy - pos.y) * nz / z }, nz)); setZ(nz); };
  const down = (e) => { drag.current = { x: e.clientX, y: e.clientY, p: pos }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e) => { if (!drag.current) return; setPos(clamp({ x: drag.current.p.x + e.clientX - drag.current.x, y: drag.current.p.y + e.clientY - drag.current.y }, z)); };
  const key = (e) => { const d = 10; const m = { ArrowLeft: [d, 0], ArrowRight: [-d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] }[e.key]; if (m) { e.preventDefault(); setPos(clamp({ x: pos.x + m[0], y: pos.y + m[1] }, z)); } if (e.key === '+') zoom(z * 1.1); if (e.key === '-') zoom(z / 1.1); };
  const done = async () => { setBusy(true); const c = document.createElement('canvas'); c.width = c.height = 1080; const k = 1080 / VIEW; const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img, pos.x * k, pos.y * k, img.naturalWidth * z * k, img.naturalHeight * z * k); onDone(await encodeUnder(c, data.png)); };
  return <Modal title="Ajustar logo" subtitle="Arraste para posicionar e use o zoom. Resultado: 1080×1080 px (1:1)." onClose={onClose} footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={busy} onClick={done}>{busy ? <Spinner /> : 'Aplicar corte'}</button></>}>
    <div className="flex flex-col items-center gap-4">
      <div tabIndex={0} onKeyDown={key} onPointerDown={down} onPointerMove={move} onPointerUp={() => (drag.current = null)} onWheel={(e) => zoom(z * (e.deltaY < 0 ? 1.06 : 0.94))} aria-label="Área de corte: arraste ou use as setas; + e - para zoom"
        className="relative cursor-move touch-none select-none overflow-hidden rounded-2xl bg-[conic-gradient(#e2e8f0_25%,#fff_0_50%,#e2e8f0_0_75%,#fff_0)] bg-[length:20px_20px] ring-2 ring-brand-500" style={{ width: VIEW, height: VIEW }}>
        <img src={data.url} alt="" draggable={false} className="pointer-events-none absolute max-w-none" style={{ left: pos.x, top: pos.y, width: img.naturalWidth * z, height: img.naturalHeight * z }} />
      </div>
      <label className="flex w-full max-w-xs items-center gap-3 text-xs font-semibold"><span>Zoom</span><input type="range" className="flex-1 accent-[rgb(var(--brand-600))]" min={minZ} max={minZ * 6} step={minZ / 100} value={z} onChange={(e) => zoom(Number(e.target.value))} /></label>
      <p className="text-[11px] text-slate-500">Original: {img.naturalWidth}×{img.naturalHeight} px</p>
    </div></Modal>;
}
