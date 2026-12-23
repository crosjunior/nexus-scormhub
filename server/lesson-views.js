// Páginas das aulas nativas, abertas dentro do player: vídeo, PDF, teste/quiz e tarefa.
const { esc } = require('./core');
const { head } = require('./player');

function embedUrl(u) {
  const s = String(u || '');
  let m = /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{6,})/.exec(s);
  if (m) return { kind: 'iframe', src: `https://www.youtube-nocookie.com/embed/${m[1]}?rel=0` };
  m = /vimeo\.com\/(?:video\/)?(\d+)/.exec(s);
  if (m) return { kind: 'iframe', src: `https://player.vimeo.com/video/${m[1]}` };
  if (/\.(mp4|webm|ogg|m4v|mov)(\?|$)/i.test(s) || /blob\.vercel-storage\.com|\/media-file\//.test(s)) return { kind: 'video', src: s };
  return { kind: 'iframe', src: s };
}

const STATE = { completed: 'Concluída', incomplete: 'Em andamento', unknown: 'Não iniciada' };
function render({ brand, lesson, course, data, evUrl, maxAttempts, preview }) {
  const c = lesson.content || {};
  const done = data.completion === 'completed';
  let body = '', script = '';
  const doneBtn = (label) => `<button id="doneBtn" class="btn-primary" ${done ? 'disabled' : ''}>${done ? '✔ ' + STATE.completed : label}</button>`;
  if (lesson.type === 'video') {
    const e = embedUrl(lesson.url);
    body = `${e.kind === 'video'
      ? `<div id="vhost" data-src="${esc(e.src)}"></div>`
      : `<div class="nx-stage"><div class="nx-stage-bg" aria-hidden="true"><i></i><i></i><i></i></div><div class="nx-frame"><iframe class="aspect-video w-full" src="${esc(e.src)}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen title="${esc(lesson.title)}"></iframe></div></div>`}
      ${c.description ? `<p class="mt-4 text-sm text-slate-600 dark:text-slate-300">${esc(c.description)}</p>` : ''}
      <div class="mt-4 flex items-center justify-between gap-3"><p class="text-xs text-slate-500" id="vidInfo">${e.kind === 'video' ? 'A aula é concluída ao assistir 90% do vídeo.' : 'Ao terminar de assistir, marque a aula como concluída.'}</p>${e.kind === 'video' ? '' : doneBtn('Marcar como concluída')}</div>`;
    script = e.kind === 'video' ? `const v=NexusFX.videoStage(document.getElementById('vhost'),{src:document.getElementById('vhost').dataset.src,title:${JSON.stringify(lesson.title).replace(/</g, '\\u003c')}});let last=0,maxP=${Number(data.progress || 0)};
      if(${Number(data.position || 0)}>0)v.addEventListener('loadedmetadata',()=>{v.currentTime=${Number(data.position || 0)}},{once:true});
      v.addEventListener('timeupdate',()=>{if(!v.duration)return;const p=Math.round(v.currentTime/v.duration*100);if(p>maxP)maxP=p;document.getElementById('vidInfo').textContent='Assistido: '+maxP+'%'+(maxP>=90?' · aula concluída':' · conclui em 90%');if(Date.now()-last>15000||p>=90&&!sent90){last=Date.now();if(p>=90)sent90=true;ev({kind:'progress',progress:maxP,position:v.currentTime})}});
      let sent90=${done};v.addEventListener('ended',()=>ev({kind:'progress',progress:100}));` : '';
  } else if (lesson.type === 'pdf') {
    body = `<div class="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800"><iframe class="h-[70vh] w-full" src="${esc(lesson.url)}#view=FitH" title="${esc(lesson.title)}"></iframe></div>
      <div class="mt-4 flex items-center justify-between gap-3"><a class="text-xs font-semibold text-brand-600 hover:underline" href="${esc(lesson.url)}" target="_blank" rel="noopener">Abrir o PDF em nova aba</a>${doneBtn('Marcar como lida')}</div>`;
  } else if (lesson.type === 'quiz') {
    const qs = c.questions || [];
    const used = data.quizAttempts || 0;
    const left = maxAttempts ? maxAttempts - used : null;
    const blocked = left != null && left <= 0;
    body = `<div class="flex flex-wrap items-center gap-2 text-xs"><span class="chip bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">${qs.length} atividade${qs.length === 1 ? '' : 's'}</span>
      <span class="chip bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">Nota mínima ${Number(c.passing ?? course.passing_score ?? 80)}%</span>
      ${maxAttempts ? `<span class="chip ${blocked ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'}">${blocked ? 'Sem tentativas restantes' : `${left} de ${maxAttempts} tentativa(s) restante(s)`}</span>` : ''}
      ${data.score != null ? `<span class="chip bg-emerald-100 text-emerald-700">Última nota ${Math.round(data.score)}%</span>` : ''}${data.pending ? '<span class="chip bg-amber-100 text-amber-800">Aguardando correção</span>' : ''}</div>
      ${c.instructions ? `<p class="mt-3 text-sm text-slate-600 dark:text-slate-300">${esc(c.instructions)}</p>` : ''}
      <form id="quiz" class="mt-5 space-y-4">${qs.map((q, i) => `<fieldset class="card hc-surface p-5" data-q="${i}"><legend class="sr-only">Atividade ${i + 1}</legend>
        <span class="nx-act-badge">Atividade ${i + 1}</span>
        <div class="mt-3 flex items-start gap-3"><span class="nx-act-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4h6l1 2h3v14H5V6h3z"/><path d="M9 13l2 2 4-4"/></svg></span><p class="pt-2.5 text-[15px] font-semibold">${esc(q.text)}${q.points && q.points !== 1 ? ` <span class="text-xs font-normal text-slate-400">(${q.points} pts)</span>` : ''}</p></div>
        ${q.type === 'open' ? `<textarea name="q${i}" rows="4" class="input mt-3" placeholder="Sua resposta"></textarea>` : `<div class="mt-3 space-y-2">${(q.type === 'truefalse' ? ['Verdadeiro', 'Falso'] : q.options || []).map((o, j) => `<label class="nx-opt flex cursor-pointer items-start gap-3 rounded-xl border-2 border-slate-200 px-3 py-2.5 text-sm dark:border-slate-700" data-opt="${j}"><input class="mt-0.5 accent-[rgb(var(--brand-600))]" type="${q.type === 'multiple' ? 'checkbox' : 'radio'}" name="q${i}" value="${j}"><span>${esc(o)}</span></label>`).join('')}</div>`}
        <p class="fb mt-2 hidden text-xs"></p></fieldset>`).join('')}
        <div class="flex items-center justify-end gap-3"><p id="msg" class="text-xs text-slate-500"></p><button class="btn-primary" ${blocked || !qs.length ? 'disabled' : ''}>Enviar respostas</button></div></form>`;
    script = `const form=document.getElementById('quiz');const QN=${qs.length};const TYPES=${JSON.stringify(qs.map((q) => q.type || 'single'))};
      form.addEventListener('submit',async(e)=>{e.preventDefault();const answers={};
        for(let i=0;i<QN;i++){const t=TYPES[i];if(t==='open')answers[i]=form.elements['q'+i].value;else if(t==='multiple')answers[i]=[...form.querySelectorAll('[name=q'+i+']:checked')].map(x=>Number(x.value));else{const x=form.querySelector('[name=q'+i+']:checked');answers[i]=x?Number(x.value):null}}
        const miss=Object.entries(answers).filter(([i,a])=>a==null||a===''||(Array.isArray(a)&&!a.length)).length;
        if(miss&&!confirm(miss+' questão(ões) sem resposta. Enviar mesmo assim?'))return;
        form.querySelector('button').disabled=true;const j=await ev({kind:'quiz',answers});if(!j){form.querySelector('button').disabled=false;return}
        const r=j.result;if(!r)return;const m=document.getElementById('msg');
        m.innerHTML=r.status==='pending'?'<strong class="text-amber-600">Respostas enviadas. As questões abertas serão corrigidas pelo instrutor.</strong>':'<strong class="'+(r.status==='approved'?'text-emerald-600':'text-rose-600')+'">Nota '+r.scorePct+'% · '+(r.status==='approved'?'Aprovado':'Reprovado')+'</strong>'+(r.attemptsLeft!=null?' · '+r.attemptsLeft+' tentativa(s) restante(s)':'');
        if(r.status==='approved')NexusFX.celebrate();else if(r.status==='failed')NexusFX.miss();
        if(r.explanations)r.detail.forEach(d=>{const fs=form.querySelector('[data-q="'+d.i+'"]');const fb=fs.querySelector('.fb');if(d.type==='open'){fb.textContent='Aguardando correção';fb.className='fb mt-2 text-xs text-amber-600';return}
          fb.textContent=(d.correct?'Correta!':'Incorreta.')+(r.explanations[d.i]&&r.explanations[d.i].explanation?' '+r.explanations[d.i].explanation:'');fb.className='fb nx-feedback mt-3'+(d.correct?' ok':'');
          fs.classList.add(d.correct?'ring-2':'ring-2',d.correct?'ring-emerald-400':'ring-rose-300');});
        form.querySelectorAll('input,textarea').forEach(x=>x.disabled=true);
        if(r.attemptsLeft==null||r.attemptsLeft>0){const b=document.createElement('button');b.type='button';b.className='btn-secondary';b.textContent='Tentar novamente';b.onclick=()=>location.reload();m.after(b)}});`;
  } else if (lesson.type === 'task') {
    body = `<div class="card hc-surface p-5"><h2 class="eyebrow">Instruções</h2><div class="mt-2 whitespace-pre-wrap text-sm">${esc(c.instructions || 'Envie sua entrega abaixo.')}</div></div>
      ${data.pending ? '<p class="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">Entrega recebida — aguardando correção do instrutor.</p>' : ''}
      ${data.score != null && !data.pending ? `<p class="mt-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200">Nota: ${Math.round(data.score)}% · ${data.success === 'passed' ? 'Aprovado' : 'Reprovado'}</p>` : ''}
      <form id="task" class="card hc-surface mt-4 space-y-3 p-5"><div><label class="label" for="t">Sua resposta</label><textarea id="t" name="text" rows="8" class="input" required></textarea></div>
      <div><label class="label" for="lk">Link (opcional)</label><input id="lk" name="link" type="url" class="input" placeholder="https://"></div>
      <div class="flex items-center justify-end gap-3"><p id="msg" class="text-xs text-slate-500"></p><button class="btn-primary">${data.pending ? 'Reenviar entrega' : 'Enviar entrega'}</button></div></form>`;
    script = `const f=document.getElementById('task');f.addEventListener('submit',async(e)=>{e.preventDefault();f.querySelector('button').disabled=true;const j=await ev({kind:'task',text:f.text.value,link:f.link.value});if(j){document.getElementById('msg').innerHTML='<strong class="text-emerald-600">Entrega enviada para correção.</strong>'}else f.querySelector('button').disabled=false});`;
  }
  return `<!doctype html><html lang="pt-BR"><head>${head(brand, lesson.title)}</head><body class="min-h-screen">
<main class="mx-auto max-w-3xl px-4 py-6 sm:px-6"><p class="eyebrow">${esc({ video: 'Vídeo', pdf: 'PDF', quiz: 'Teste', task: 'Tarefa' }[lesson.type] || '')}${lesson.duration_min ? ' · ' + lesson.duration_min + ' min' : ''}</p>
<h1 class="mt-1 text-2xl font-bold tracking-tight">${esc(lesson.title)}</h1>${preview ? '<p class="mt-2 text-xs font-semibold text-amber-600">Pré-visualização — nada é registrado.</p>' : ''}<div class="mt-5">${body}</div></main>
<script src="/player/fx.js?v=4"></script><script>const EV=${JSON.stringify(evUrl)};const t0=Date.now();let tSent=t0;
async function ev(b){const now=Date.now();b.seconds=(now-tSent)/1000;tSent=now;try{const r=await fetch(EV,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});const j=await r.json();if(!r.ok)throw new Error(j.error||r.status);if(parent!==window)parent.postMessage({type:'scormhub:lesson',rollup:j.rollup},location.origin);return j}catch(e){alert(e.message);return null}}
const d=document.getElementById('doneBtn');if(d)d.onclick=async()=>{d.disabled=true;const j=await ev({kind:'complete'});if(j)d.textContent='✔ Concluída';else d.disabled=false};
${script}
addEventListener('pagehide',()=>{const s=(Date.now()-tSent)/1000;if(s>3)navigator.sendBeacon(EV,new Blob([JSON.stringify({kind:'time',seconds:s})],{type:'application/json'}))});
${lesson.type === 'pdf' || lesson.type === 'video' ? `if(!${done})setTimeout(()=>ev({kind:'progress',progress:${Number(data.progress || 0)}}),1500);` : ''}</script></body></html>`;
}
module.exports = { render, embedUrl };
