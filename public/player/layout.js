/* Layout padrão da plataforma para aulas SCORM.
   Lê os dados da aula que vêm no pacote (window.AULA, window.EXTRAS, window.MODULO) e renderiza com a
   identidade da plataforma: capa, vídeos em palco, interações com comemoração/erro, desafios e conclusão.
   Conversa com o LMS pela API SCORM 1.2 ou 2004 do player (janela pai). */
(function () {
  'use strict';
  var NX = window.__NX__ || {};
  var A = window.AULA || (window.AULAS && window.AULAS[0]);
  var root = document.getElementById('nx');
  if (!A || !A.etapas) { root.innerHTML = '<div class="card hc-surface m-6 p-6 text-sm">Os dados desta aula não foram encontrados no pacote. Use o layout original do pacote.</div>'; return; }
  var X = (window.EXTRAS && window.EXTRAS[A.id]) || {};
  var E = A.etapas;
  var FX = window.NexusFX;
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return [].slice.call((c || document).querySelectorAll(s)); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
var ACT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4h6l1 2h3v14H5V6h3z"/><path d="M9 13l2 2 4-4"/></svg>';
  var GRADED = { escolha: 1, ordenar: 1, desafio: 1, lacunas: 1, tour: 1 };
  var graded = E.filter(function (s) { return GRADED[s.tipo]; });
  var totalPeso = graded.reduce(function (a, s) { return a + (Number(s.peso) || 0); }, 0) || graded.length;
  var pesoOf = function (s) { return Number(s.peso) || (totalPeso === graded.length ? 1 : 0); };
  var passing = Number(A.notaAprovacao != null ? A.notaAprovacao : NX.passing || 70);
  var videos = E.filter(function (s) { return s.tipo === 'video'; }).length;

  // ---------- API SCORM (1.2 ou 2004) ----------
  function findApi(w, key) { for (var i = 0; w && i < 12; i++) { try { if (w[key]) return w[key]; } catch (e) { return null; } if (w.parent === w) break; w = w.parent; } return null; }
  var is12 = NX.std !== 'scorm2004';
  var api = findApi(window, is12 ? 'API' : 'API_1484_11') || (window.opener && findApi(window.opener, is12 ? 'API' : 'API_1484_11'));
  var S = {
    init: function () { return api && (is12 ? api.LMSInitialize('') : api.Initialize('')); },
    get: function (k) { return api ? (is12 ? api.LMSGetValue(k) : api.GetValue(k)) : ''; },
    set: function (k, v) { if (api) is12 ? api.LMSSetValue(k, String(v)) : api.SetValue(k, String(v)); },
    commit: function () { if (api) is12 ? api.LMSCommit('') : api.Commit(''); },
    finish: function () { if (api) is12 ? api.LMSFinish('') : api.Terminate(''); },
  };
  var t0 = Date.now(), finished = false;
  S.init();
  var st = { nx: 1, i: 0, max: 0, steps: {} };
  try { var sd = S.get('cmi.suspend_data'); if (sd && sd.indexOf('"nx":1') > -1) st = JSON.parse(sd); } catch (e) {}
  var review = (S.get(is12 ? 'cmi.core.lesson_mode' : 'cmi.mode') === 'review');
  var status0 = S.get(is12 ? 'cmi.core.lesson_status' : 'cmi.completion_status');
  if (!status0 || status0 === 'not attempted' || status0 === 'unknown') { S.set(is12 ? 'cmi.core.lesson_status' : 'cmi.completion_status', 'incomplete'); S.commit(); }
  function rec(id) { return st.steps[id] || (st.steps[id] = { done: 0, sc: 0, tr: 0 }); }
  function score() { if (!graded.length) return null; var n = 0; graded.forEach(function (s) { n += Math.min(pesoOf(s), rec(s.id).sc || 0); }); return Math.round((n / (graded.reduce(function (a, s) { return a + pesoOf(s); }, 0) || 1)) * 100); }
  function allDone() { return E.every(function (s) { return rec(s.id).done; }); }
  function save() {
    if (review) return;
    S.set('cmi.suspend_data', JSON.stringify(st));
    S.set(is12 ? 'cmi.core.lesson_location' : 'cmi.location', String(st.i));
    var sc = score();
    if (sc != null) { if (is12) { S.set('cmi.core.score.min', '0'); S.set('cmi.core.score.max', '100'); S.set('cmi.core.score.raw', sc); } else { S.set('cmi.score.min', '0'); S.set('cmi.score.max', '100'); S.set('cmi.score.raw', sc); S.set('cmi.score.scaled', (sc / 100).toFixed(2)); } }
    if (allDone()) {
      var ok = sc == null || sc >= passing;
      if (is12) S.set('cmi.core.lesson_status', sc == null ? 'completed' : ok ? 'passed' : 'failed');
      else { S.set('cmi.completion_status', 'completed'); if (sc != null) S.set('cmi.success_status', ok ? 'passed' : 'failed'); }
    }
    S.commit(); progress();
  }
  function interaction(id, type, correct, resp, ok) {
    if (!api || review) return;
    var n = parseInt(S.get('cmi.interactions._count'), 10) || 0, p = 'cmi.interactions.' + n + '.';
    S.set(p + 'id', String(id).replace(/[^\w\-.]/g, '_')); S.set(p + 'type', type);
    S.set(p + 'correct_responses.0.pattern', String(correct).slice(0, 250));
    S.set(p + (is12 ? 'student_response' : 'learner_response'), String(resp).slice(0, 250));
    S.set(p + 'result', ok ? 'correct' : is12 ? 'wrong' : 'incorrect');
    if (is12) S.set(p + 'time', new Date().toTimeString().slice(0, 8)); else S.set(p + 'timestamp', new Date().toISOString().slice(0, 19));
  }
  function end() {
    if (finished || !api) return; finished = true;
    var sec = (Date.now() - t0) / 1000;
    if (is12) { var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = (sec % 60).toFixed(2); S.set('cmi.core.session_time', String(h).padStart(4, '0') + ':' + String(m).padStart(2, '0') + ':' + s.padStart(5, '0')); S.set('cmi.core.exit', allDone() ? '' : 'suspend'); }
    else { S.set('cmi.session_time', 'PT' + Math.round(sec) + 'S'); S.set('cmi.exit', allDone() ? 'normal' : 'suspend'); }
    save(); S.finish();
  }
  addEventListener('pagehide', end); addEventListener('beforeunload', end);

  // ---------- moldura ----------
  var crumbCourse = NX.course || '', crumbModule = NX.module || A.subtitulo || '';
  var logo = NX.logoUrl ? '<img src="' + esc(NX.logoUrl) + '" alt="" class="h-11 w-11 shrink-0 rounded-xl bg-white/90 object-contain p-1">' : '';
  var banner = NX.bannerUrl ? 'background-image:linear-gradient(100deg,rgb(var(--brand-900)/.94) 0%,rgb(var(--brand-800)/.82) 45%,rgb(var(--brand-600)/.35) 100%),url(' + JSON.stringify(NX.bannerUrl) + ');background-size:cover;background-position:center' : '';
  root.innerHTML =
    '<div class="mx-auto max-w-6xl px-3 py-4 sm:px-6">' +
    '<nav class="mb-3 flex min-w-0 items-center gap-2 text-sm text-slate-500 dark:text-slate-400" aria-label="Você está em"><span class="truncate">' + esc(crumbCourse) + '</span>' + (crumbModule ? '<span>›</span><span class="truncate">' + esc(crumbModule) + '</span>' : '') + '<span>›</span><b id="crumbStep" class="truncate text-slate-800 dark:text-slate-100"></b>' +
    '<button id="nxDark" class="ml-auto grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white shadow-sm ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700" aria-label="Alternar modo escuro"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10"/></svg></button></nav>' +
    '<header class="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-900 via-brand-700 to-brand-500 p-5 text-white shadow-lg sm:p-7" style="' + banner + '">' +
    '<div class="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full border-[40px] border-white/5"></div>' +
    '<div class="relative flex items-center gap-4">' + logo + '<div class="min-w-0 flex-1"><p class="text-[11px] font-bold uppercase tracking-[.18em] text-white/75">' + esc([crumbCourse, A.subtitulo || '', A.numero || ''].filter(Boolean).join(' · ')) + '</p>' +
    '<h1 class="mt-1 text-2xl font-extrabold tracking-tight sm:text-4xl">' + esc(NX.lessonTitle || A.titulo) + '</h1>' +
    '<div class="mt-3 flex flex-wrap gap-2 text-xs font-semibold">' + (videos ? '<span class="rounded-full bg-white/15 px-3 py-1 ring-1 ring-white/25">▶ ' + videos + ' vídeo' + (videos > 1 ? 's' : '') + '</span>' : '') + (graded.length ? '<span class="rounded-full bg-white/15 px-3 py-1 ring-1 ring-white/25">◎ ' + graded.length + ' atividade' + (graded.length > 1 ? 's' : '') + '</span>' : '') + '<span class="rounded-full bg-white/15 px-3 py-1 ring-1 ring-white/25">Nota mínima ' + passing + '%</span></div></div>' +
    '<div class="relative hidden h-20 w-20 shrink-0 sm:block"><svg viewBox="0 0 36 36" class="h-full w-full -rotate-90"><circle cx="18" cy="18" r="15.5" fill="none" stroke="rgb(255 255 255 / .18)" stroke-width="3.5"/><circle id="ring" cx="18" cy="18" r="15.5" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="0 100" pathLength="100"/></svg><span id="ringTxt" class="absolute inset-0 grid place-items-center text-sm font-bold">0%</span></div></div></header>' +
    '<div id="steps" class="no-scrollbar mt-4 flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Etapas da aula"></div>' +
    '<main id="stage" class="mt-3"></main>' +
    '<div class="mt-4 flex flex-wrap items-center justify-between gap-2"><button id="bPrev" class="btn-secondary px-5 py-2.5 text-sm">‹ Anterior</button><div class="flex gap-2"><button id="bAction" class="btn-primary hidden px-5 py-2.5 text-sm"></button><button id="bNext" class="btn-primary px-6 py-2.5 text-sm">Continuar ›</button></div></div>' +
    '</div>' +
    '<div id="gloss" class="fixed inset-0 z-50 hidden items-end justify-center bg-slate-900/50 p-4 sm:items-center"><div class="card hc-surface max-h-[80vh] w-full max-w-xl overflow-y-auto p-6"><div class="flex items-center justify-between"><h2 class="text-lg font-bold">Palavras desta aula</h2><button id="glossX" class="btn-secondary">Fechar</button></div><dl id="glossBody" class="mt-4 space-y-4 text-sm"></dl></div></div>';

  var stage = $('#stage');
  function progress() {
    var n = E.filter(function (s) { return rec(s.id).done; }).length, p = Math.round(n / E.length * 100);
    $('#ring').setAttribute('stroke-dasharray', p + ' 100'); $('#ringTxt').textContent = p + '%';
  }
  // páginas: 0 = capa, 1..E.length = etapas, E.length+1 = conclusão
  var view = Math.min(st.i || 0, E.length + 1);
  function canGo(i) { return i <= (st.max || 0) + 1 || review; }
  function renderSteps() {
    var items = ['Início'].concat(E.map(function (s, i) { return s.tipo === 'video' ? 'Vídeo ' + (E.slice(0, i + 1).filter(function (x) { return x.tipo === 'video'; }).length) : 'Atividade ' + (graded.indexOf(s) + 1); })).concat(['Conclusão']);
    $('#steps').innerHTML = items.map(function (t, i) {
      var done = i === 0 ? st.max > 0 : i <= E.length ? rec(E[i - 1].id).done : allDone();
      var cur = i === view;
      return '<button role="tab" aria-selected="' + cur + '" data-i="' + i + '" ' + (canGo(i) ? '' : 'disabled') + ' class="flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ' +
        (cur ? 'bg-brand-600 text-white shadow' : done ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:ring-emerald-800' : 'bg-white text-slate-500 ring-1 ring-slate-200 disabled:opacity-50 dark:bg-slate-900 dark:ring-slate-700') + '">' + (done && !cur ? '✓ ' : '') + esc(t) + '</button>';
    }).join('');
    $$('#steps button').forEach(function (b) { b.onclick = function () { go(+b.dataset.i); }; });
  }
  function go(i) {
    if (i < 0 || i > E.length + 1 || !canGo(i)) return;
    if (curVideo) { try { curVideo.pause(); } catch (e) {} curVideo = null; }
    view = i; st.i = i; st.max = Math.max(st.max || 0, i); save(); render();
    stage.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  var curVideo = null;
  function nav(opts) {
    $('#bPrev').disabled = view === 0;
    var n = $('#bNext'); n.textContent = opts.nextLabel || 'Continuar ›'; n.disabled = !!opts.lockNext; n.onclick = opts.onNext || function () { go(view + 1); };
    n.classList.toggle('hidden', !!opts.hideNext);
    var a = $('#bAction'); a.classList.toggle('hidden', !opts.action); if (opts.action) { a.textContent = opts.action; a.disabled = !!opts.actionDisabled; a.onclick = opts.onAction; }
  }
  $('#bPrev').onclick = function () { go(view - 1); };
  function card(inner, extra) { return '<section class="card hc-surface overflow-hidden ' + (extra || '') + '">' + inner + '</section>'; }
  function feedback(html, ok) { return '<div class="nx-feedback ' + (ok ? 'ok' : '') + '" role="status">' + '<div>' + html + '</div></div>'; }
  function setFb(html, ok) { var f = $('#fb'); if (!f) return; f.innerHTML = html ? feedback(html, ok) : ''; if (html) f.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }

  function render() {
    renderSteps(); progress();
    var s = E[view - 1];
    $('#crumbStep').textContent = view === 0 ? 'Início' : view > E.length ? 'Conclusão' : s.tipo === 'video' ? (s.titulo || 'Vídeo') : (s.titulo || 'Atividade');
    if (view === 0) return renderCover();
    if (view > E.length) return renderEnd();
    ({ video: renderVideo, escolha: renderEsc, ordenar: renderOrd, desafio: renderDes, lacunas: renderLac, tour: renderTour }[s.tipo] || renderUnknown)(s);
  }

  // ---------- capa ----------
  function renderCover() {
    var img = (window.SHARED || '../shared/') + 'img/capa_' + A.id + '.jpg';
    stage.innerHTML = card('<div class="grid items-center gap-6 p-6 md:grid-cols-5 md:p-8"><div class="md:col-span-2"><img src="' + img + '" alt="" class="w-full rounded-2xl object-cover shadow-md" onerror="this.parentNode.style.display=\'none\'"></div><div class="md:col-span-3">' +
      (A.numero ? '<span class="chip bg-yellow-300 text-yellow-950">' + esc(A.numero) + '</span>' : '') +
      '<h2 class="mt-3 text-2xl font-extrabold tracking-tight sm:text-3xl">' + esc(A.titulo) + '</h2>' + (A.subtitulo ? '<p class="mt-1 text-slate-500 dark:text-slate-400">' + esc(A.subtitulo) + '</p>' : '') +
      (X.objetivo ? '<p class="mt-4 text-[15px] leading-relaxed"><b class="text-brand-700 dark:text-brand-200">Ao final você vai:</b> ' + esc(X.objetivo) + '</p>' : '') +
      (graded.length ? '<div class="mt-4 flex flex-wrap gap-2">' + graded.map(function (g) { return '<span class="chip bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">' + (g.peso ? '<b>' + g.peso + ' pts</b> · ' : '') + esc(g.titulo || g.rotulo || 'Atividade') + '</span>'; }).join('') + '</div>' : '') +
      '<div class="mt-6 flex flex-wrap gap-2"><button id="cStart" class="btn-primary px-6 py-3 text-sm">▶ ' + (st.max > 0 ? 'Continuar aula' : 'Iniciar aula') + '</button>' + (X.palavras && X.palavras.length ? '<button id="cGloss" class="btn-secondary px-5 py-3 text-sm">Palavras desta aula</button>' : '') + '</div></div></div>');
    $('#cStart').onclick = function () { go(st.max > 0 ? Math.min(st.max, E.length + 1) : 1); };
    var g = $('#cGloss'); if (g) g.onclick = openGloss;
    nav({ hideNext: true });
  }
  function openGloss() {
    $('#glossBody').innerHTML = (X.palavras || []).map(function (p) { return '<div><dt class="font-bold text-brand-700 dark:text-brand-200">' + esc(p[0]) + '</dt><dd class="mt-0.5 text-slate-600 dark:text-slate-300">' + esc(p[1]) + (p[2] ? '<code class="mt-1 block rounded bg-slate-100 px-2 py-1 text-xs dark:bg-slate-800">' + esc(p[2]) + '</code>' : '') + '</dd></div>'; }).join('');
    var g = $('#gloss'); g.classList.remove('hidden'); g.classList.add('flex'); $('#glossX').focus();
  }
  $('#glossX').onclick = function () { $('#gloss').classList.add('hidden'); $('#gloss').classList.remove('flex'); };

  // ---------- vídeo ----------
  function renderVideo(s) {
    var r = rec(s.id);
    stage.innerHTML = '<div id="vhost"></div><p class="mt-3 text-sm font-semibold text-slate-600 dark:text-slate-300">' + esc(s.titulo || '') + '</p>';
    var v = FX.videoStage($('#vhost'), { src: s.src, poster: s.poster || 'media/poster.jpg', title: s.titulo });
    curVideo = v;
    if (r.pos) v.addEventListener('loadedmetadata', function () { if (r.pos < v.duration - 3) v.currentTime = r.pos; }, { once: true });
    var lastSave = 0;
    v.addEventListener('timeupdate', function () {
      if (!v.duration) return; r.pos = v.currentTime;
      if (!r.done && v.currentTime / v.duration >= 0.9) { r.done = 1; save(); renderSteps(); nav(videoNav()); }
      if (Date.now() - lastSave > 15000) { lastSave = Date.now(); save(); }
    });
    v.addEventListener('ended', function () { r.done = 1; save(); renderSteps(); nav(videoNav()); });
    function videoNav() { return { lockNext: !r.done && !review, nextLabel: r.done ? 'Continuar ›' : 'Assista para continuar' }; }
    nav(videoNav());
  }

  // ---------- questões ----------
  function actNumber(s) { return graded.indexOf(s) + 1; }
  function header(s, hint) {
    return '<div class="border-b border-slate-200 px-6 py-5 dark:border-slate-800"><div class="flex flex-wrap items-center gap-2"><span class="nx-act-badge">Atividade ' + actNumber(s) + '</span>' +
      (s.rotulo ? '<span class="text-[11px] font-bold uppercase tracking-[.14em] text-slate-500 dark:text-slate-400">' + esc(s.rotulo) + '</span>' : '') + (s.peso ? '<span class="chip bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">' + s.peso + ' pts</span>' : '') + '</div>' +
      '<div class="mt-3 flex items-start gap-3"><span class="nx-act-icon">' + ACT_ICON + '</span><div class="min-w-0"><h2 class="text-xl font-bold">' + (s.titulo || '') + '</h2>' + (s.enunciado ? '<div class="mt-1.5 text-[15px] leading-relaxed text-slate-700 dark:text-slate-200">' + s.enunciado + '</div>' : '') + '</div></div>' +
      (hint || s.dica ? '<p class="mt-3 text-xs text-slate-500 dark:text-slate-400">' + (s.dica || hint) + '</p>' : '') + '<p id="tent" class="mt-2 hidden text-xs font-semibold text-amber-600"></p></div>';
  }
  function award(s, factor) { var r = rec(s.id); if (review) return; r.sc = Math.max(r.sc || 0, Math.round(pesoOf(s) * factor * 10) / 10); r.done = 1; save(); renderSteps(); }
  function tentInfo(s) { var r = rec(s.id), t = $('#tent'); if (!t || !s.tentativas) return; t.classList.remove('hidden'); t.textContent = r.dr ? 'Tentativas encerradas' : 'Tentativa ' + Math.min(r.tr + 1, s.tentativas) + ' de ' + s.tentativas; }
  function lockedNav(s, verify, label) {
    var r = rec(s.id);
    nav({ action: r.done ? null : (label || 'Verificar'), actionDisabled: true, onAction: verify, lockNext: !r.done && !review, nextLabel: r.done ? 'Continuar ›' : 'Responda para continuar' });
  }
  function enableVerify(on) { var a = $('#bAction'); if (a) a.disabled = !on; }
  function doneNav() { nav({ nextLabel: 'Continuar ›' }); }

  function renderEsc(s) {
    var r = rec(s.id), pick = null;
    stage.innerHTML = card(header(s, 'Escolha uma alternativa e verifique.') + '<div class="space-y-2.5 p-6" role="radiogroup">' + s.opcoes.map(function (o) {
      return '<button role="radio" aria-checked="false" data-k="' + esc(o.k) + '" class="opt nx-opt flex w-full items-start gap-3 rounded-xl border-2 border-slate-200 bg-white px-4 py-3 text-left text-[15px] transition dark:border-slate-700 dark:bg-slate-900"><span class="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-slate-100 text-xs font-bold uppercase dark:bg-slate-800">' + esc(o.k) + '</span><span class="pt-0.5">' + o.texto + '</span></button>';
    }).join('') + '<div id="fb" class="pt-2"></div></div>');
    function mark(k, cls) { var b = $('.opt[data-k="' + k + '"]'); if (!b) return; b.classList.remove('border-slate-200', 'border-brand-500'); b.classList.add(cls === 'ok' ? 'border-emerald-500' : 'border-rose-400', cls === 'ok' ? 'bg-emerald-50' : 'bg-rose-50'); }
    if (r.done) { mark(s.gabarito, 'ok'); setFb(s.acerto || 'Resposta correta.', true); $$('.opt').forEach(function (b) { b.disabled = true; }); return doneNav(); }
    $$('.opt').forEach(function (b) { b.onclick = function () { pick = b.dataset.k; $$('.opt').forEach(function (x) { var on = x === b; x.setAttribute('aria-checked', on); x.classList.toggle('border-brand-500', on); x.classList.toggle('border-slate-200', !on); x.classList.toggle('ring-2', on); x.classList.toggle('ring-brand-500/20', on); x.classList.remove('border-rose-400', 'bg-rose-50'); }); enableVerify(true); }; });
    lockedNav(s, function () {
      r.tr++; var ok = pick === s.gabarito; interaction(s.id, 'choice', s.gabarito, pick, ok);
      if (ok) { mark(pick, 'ok'); FX.celebrate(); award(s, 1 / r.tr); setFb(s.acerto || 'Resposta correta!', true); $$('.opt').forEach(function (b) { b.disabled = true; }); doneNav(); }
      else { mark(pick, 'bad'); FX.miss(); setFb((s.erro || 'Ainda não. Releia o enunciado e tente outra alternativa.') + '<br><b>Tente de novo:</b> escolha outra alternativa.'); enableVerify(false); save(); }
    });
  }

  function renderOrd(s) {
    var r = rec(s.id), groups = [], seen = {};
    s.itens.forEach(function (it) { if (!seen[it.g]) { seen[it.g] = 1; groups.push(it); } });
    var ans = r.ans || {};
    stage.innerHTML = card(header(s) + '<div class="p-6"><p class="eyebrow">' + esc(s.tituloPosicoes || 'Situações') + '</p><ol class="mt-3 space-y-2.5">' + s.posicoes.map(function (p, i) {
      return '<li class="pos rounded-xl border-2 border-slate-200 p-3 dark:border-slate-700" data-i="' + i + '"><p class="text-[15px]"><b class="text-slate-400">' + (i + 1) + '.</b> ' + p + '</p><div class="mt-2 flex flex-wrap gap-2">' + groups.map(function (g) {
        return '<button type="button" data-g="' + esc(g.g) + '" class="grp nx-opt inline-flex items-center gap-2 rounded-full border-2 border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"><span class="inline-block h-5 w-5 [&>svg]:h-5 [&>svg]:w-5">' + (g.icone || '') + '</span>' + esc(g.texto) + '</button>';
      }).join('') + '</div></li>';
    }).join('') + '</ol><div id="fb" class="pt-4"></div></div>');
    function paint() {
      $$('.pos').forEach(function (li) { var i = li.dataset.i; $$('.grp', li).forEach(function (b) { var on = ans[i] === b.dataset.g; b.classList.toggle('border-brand-500', on); b.classList.toggle('border-slate-200', !on); b.classList.toggle('ring-2', on); b.classList.toggle('ring-brand-500/20', on); b.classList.toggle('bg-brand-50', on); b.classList.toggle('text-brand-700', on); b.setAttribute('aria-pressed', on); }); });
      enableVerify(Object.keys(ans).length === s.posicoes.length);
    }
    function verdict(final) {
      var hits = 0; $$('.pos').forEach(function (li) { var i = +li.dataset.i, ok = ans[i] === s.gabarito[i]; if (ok) hits++; li.classList.remove('border-slate-200', 'border-emerald-400', 'border-rose-400'); li.classList.add(ok ? 'border-emerald-400' : 'border-rose-400'); });
      return hits;
    }
    if (r.done) { ans = r.ans || {}; paint(); verdict(); $$('.grp').forEach(function (b) { b.disabled = true; }); setFb(s.acerto || 'Concluído.', true); return doneNav(); }
    $$('.grp').forEach(function (b) { b.onclick = function () { ans[b.closest('.pos').dataset.i] = b.dataset.g; $$('.pos').forEach(function (li) { li.classList.remove('border-rose-400', 'border-emerald-400'); li.classList.add('border-slate-200'); }); paint(); }; });
    lockedNav(s, function () {
      r.tr++; r.ans = ans; var hits = verdict(), all = hits === s.posicoes.length;
      interaction(s.id, 'matching', s.gabarito.join(','), s.posicoes.map(function (_, i) { return ans[i]; }).join(','), all);
      if (r.tr === 1 && !review) r.sc = Math.round(pesoOf(s) * hits / s.posicoes.length * 10) / 10;
      if (all) { FX.celebrate(); r.done = 1; save(); renderSteps(); setFb(s.acerto || 'Tudo certo!', true); $$('.grp').forEach(function (b) { b.disabled = true; }); doneNav(); }
      else { FX.miss(); save(); setFb((s.erro || 'Algumas respostas não conferem.') + '<br><b>' + hits + ' de ' + s.posicoes.length + ' corretas.</b> Ajuste as marcadas em vermelho e verifique de novo.'); }
    });
    paint();
  }

  function codeBlock(code) { return '<pre class="overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-[12.5px] leading-relaxed text-slate-100">' + esc(code) + '</pre>'; }
  function simBox() { return '<div id="sim" class="hidden"><p class="eyebrow mt-4">Execução simulada</p><pre id="simout" class="mt-2 overflow-x-auto rounded-xl bg-slate-900 p-4 font-mono text-[12.5px] leading-relaxed text-emerald-300"></pre></div>'; }
  function showSim(lines, cmd) { $('#sim').classList.remove('hidden'); $('#simout').innerHTML = '<span class="text-yellow-300">PS&gt;</span> python ' + esc(cmd || 'script.py') + '\n' + lines.map(function (l) { return l.charAt(0) === '!' ? '<b class="text-white">' + esc(l.slice(1)) + '</b>' : esc(l); }).join('\n'); }
  function hintsUI(s) {
    if (!s.dicas || !s.dicas.length) return '';
    return '<div class="mt-4"><div id="dicas" class="space-y-2"></div><button id="bDica" type="button" class="mt-2 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-200">Ver dica (1 de ' + s.dicas.length + ')</button>' + (s.ajuda ? ' <button id="bAjuda" type="button" class="ml-3 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-200">Como ler este código</button><div id="ajuda" class="prose-sm mt-3 hidden rounded-xl bg-slate-50 p-4 text-sm dark:bg-slate-800/60 [&_code]:rounded [&_code]:bg-slate-200 [&_code]:px-1 [&_code]:dark:bg-slate-700 [&_td]:py-1 [&_td]:pr-4 [&_td]:align-top">' + s.ajuda + '</div>' : '') + '</div>';
  }
  function bindHints(s) {
    var shown = 0, b = $('#bDica'); if (b) b.onclick = function () { if (shown >= s.dicas.length) return; var d = document.createElement('div'); d.className = 'rounded-lg border-l-4 border-yellow-400 bg-yellow-50 px-3 py-2 text-sm text-yellow-900 dark:bg-yellow-900/20 dark:text-yellow-100'; d.innerHTML = '<b>Dica ' + (shown + 1) + ':</b> ' + s.dicas[shown]; $('#dicas').appendChild(d); shown++; b.textContent = shown >= s.dicas.length ? '' : 'Ver dica (' + (shown + 1) + ' de ' + s.dicas.length + ')'; };
    var a = $('#bAjuda'); if (a) a.onclick = function () { $('#ajuda').classList.toggle('hidden'); };
  }
  function attemptsResult(s, ok, onOk) {
    var r = rec(s.id), max = s.tentativas || 2;
    if (ok) { r.dr = 1; FX.celebrate(); award(s, r.tr === 1 ? 1 : 0.5); setFb(s.acerto || 'Correto!', true); onOk && onOk(); tentInfo(s); doneNav(); return; }
    if (r.tr < max) { FX.miss(); save(); setFb((s.erro1 || s.erro || 'Ainda não.') + '<br><b>Para continuar:</b> ajuste e verifique de novo.'); tentInfo(s); return false; }
    r.dr = -1; FX.miss('Tudo bem! Veja a explicação: entender o erro também é aprender.'); award(s, 0); setFb(s.erroFinal || s.erro || 'Tentativas encerradas.'); tentInfo(s); doneNav(); return true;
  }

  function renderDes(s) {
    var r = rec(s.id), pick = null;
    stage.innerHTML = card(header(s, 'Escolha uma opção e verifique. O código é executado em simulação.') + '<div class="p-6"><div class="grid gap-3 ' + (s.opcoes.length > 2 ? 'lg:grid-cols-3' : 'md:grid-cols-2') + '" role="radiogroup">' + s.opcoes.map(function (o) {
      return '<button role="radio" aria-checked="false" data-k="' + esc(o.k) + '" class="copt nx-opt overflow-hidden rounded-xl border-2 border-slate-200 text-left dark:border-slate-700"><div class="flex items-center gap-2 bg-slate-100 px-3 py-2 text-xs font-bold dark:bg-slate-800">' + esc(o.nome) + '</div>' + codeBlock(o.codigo).replace('rounded-xl', 'rounded-none') + '</button>';
    }).join('') + '</div>' + simBox() + hintsUI(s) + '<div id="fb" class="pt-4"></div></div>');
    bindHints(s);
    function mark(k, ok) { var b = $('.copt[data-k="' + k + '"]'); if (b) { b.classList.remove('border-brand-500', 'border-slate-200'); b.classList.add(ok ? 'border-emerald-500' : 'border-rose-400'); } }
    if (r.done) { mark(s.gabarito, true); $$('.copt').forEach(function (b) { b.disabled = true; }); setFb(r.dr === 1 ? s.acerto : (s.erroFinal || s.erro || ''), r.dr === 1); tentInfo(s); return doneNav(); }
    $$('.copt').forEach(function (b) { b.onclick = function () { pick = b.dataset.k; $$('.copt').forEach(function (x) { var on = x === b; x.setAttribute('aria-checked', on); x.classList.toggle('border-brand-500', on); if (!x.classList.contains('border-rose-400')) x.classList.toggle('border-slate-200', !on); }); enableVerify(true); }; });
    tentInfo(s);
    lockedNav(s, function () {
      r.tr++; var o = s.opcoes.filter(function (x) { return x.k === pick; })[0], ok = pick === s.gabarito;
      interaction(s.id, 'choice', s.gabarito, pick, ok); if (o && o.simulacao) showSim(o.simulacao, s.comando);
      mark(pick, ok); enableVerify(false);
      var fin = attemptsResult(s, ok);
      if (!ok && fin) { mark(s.gabarito, true); $$('.copt').forEach(function (b) { b.disabled = true; }); }
    }, 'Verificar');
  }

  function renderLac(s) {
    var r = rec(s.id);
    var html = (s.html || s.codigo || '').split(/(\[\[\w+\]\])/).map(function (p) {
      var m = p.match(/^\[\[(\w+)\]\]$/); if (!m) return s.html ? p : esc(p);
      var L = s.lacunas.filter(function (x) { return x.k === m[1]; })[0];
      return '<select class="gap mx-0.5 rounded-md border-2 border-yellow-400 bg-yellow-50 px-1.5 py-0.5 font-mono text-[12.5px] text-slate-900" data-k="' + L.k + '" aria-label="Lacuna ' + L.k + '"><option value="">lacuna ' + L.k + ' ▾</option>' + L.opcoes.map(function (o) { return '<option value="' + esc(o) + '">' + esc(o) + '</option>'; }).join('') + '</select>';
    }).join('');
    stage.innerHTML = card(header(s, s.html ? 'Escolha cada destino e execute.' : 'Complete as lacunas e execute. O código roda em simulação.') + '<div class="p-6">' +
      (s.html ? '<div class="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60">' + html + '</div>' : '<pre class="overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-[12.5px] leading-loose text-slate-100">' + html + '</pre>') + simBox() + hintsUI(s) + '<div id="fb" class="pt-4"></div></div>');
    bindHints(s);
    function vals() { var R = {}; $$('.gap').forEach(function (g) { R[g.dataset.k] = g.value; }); return R; }
    function lock() { $$('.gap').forEach(function (g) { g.disabled = true; }); }
    if (r.done) { s.lacunas.forEach(function (L) { var g = $('.gap[data-k="' + L.k + '"]'); g.value = L.certa; g.classList.replace('border-yellow-400', 'border-emerald-500'); }); lock(); setFb(r.dr === 1 ? s.acerto : (s.erroFinal || ''), r.dr === 1); return doneNav(); }
    $$('.gap').forEach(function (g) { g.onchange = function () { g.classList.remove('border-rose-500'); g.classList.add('border-yellow-400'); enableVerify(!$$('.gap').some(function (x) { return !x.value; })); }; });
    tentInfo(s);
    lockedNav(s, function () {
      r.tr++; var R = vals(), ok = s.lacunas.every(function (L) { return R[L.k] === L.certa; });
      interaction(s.id, 'fill-in', s.lacunas.map(function (L) { return L.certa; }).join(','), s.lacunas.map(function (L) { return R[L.k]; }).join(','), ok);
      if (typeof s.simular === 'function') { try { showSim(s.simular(R), s.comando); } catch (e) {} }
      s.lacunas.forEach(function (L) { var g = $('.gap[data-k="' + L.k + '"]'); var good = R[L.k] === L.certa; g.classList.remove('border-yellow-400'); g.classList.add(good ? 'border-emerald-500' : 'border-rose-500'); });
      enableVerify(false);
      var fin = attemptsResult(s, ok, lock);
      if (!ok && fin) { s.lacunas.forEach(function (L) { var g = $('.gap[data-k="' + L.k + '"]'); g.value = L.certa; g.classList.remove('border-rose-500'); g.classList.add('border-emerald-500'); }); lock(); }
    }, 'Executar ▶');
  }

  // Simulador clicável (missões: clicar na área certa da tela)
  function renderTour(s) {
    var r = rec(s.id), M = s.missoes || [], m = 0, tries = 0, pts = 0, max = s.tentativas || 2;
    var H = function (k, inner, cls) { return '<button type="button" class="hs ' + (cls || '') + '" data-k="' + k + '" title="' + k.replace(/_/g, ' ') + '">' + inner + '</button>'; };
    stage.innerHTML = card(header(s) + '<div class="p-6"><p id="mis" class="rounded-xl bg-brand-50 px-4 py-3 text-sm font-semibold text-brand-800 dark:bg-brand-600/20 dark:text-brand-100"></p>' +
      '<div class="nx-vs mt-4 overflow-hidden rounded-xl border border-slate-700 bg-[#1e1e1e] text-[12px] text-slate-200">' +
      '<div class="flex flex-wrap gap-1 border-b border-black/40 bg-[#2d2d2d] px-2 py-1">' + ['Arquivo', 'Editar', 'Seleção', 'Exibir', 'Ir', 'Executar', 'Terminal', 'Ajuda'].map(function (x) { return H('menu_' + x, x, 'px-2 py-0.5 rounded hover:bg-white/10'); }).join('') + '</div>' +
      '<div class="grid grid-cols-[44px_190px_1fr] max-sm:grid-cols-[44px_1fr]"><div class="flex flex-col items-center gap-2 bg-[#333] py-2">' + [['act_explorador', '📄'], ['act_busca', '🔍'], ['act_extensoes', '🧩'], ['act_copilot', '✨']].map(function (x) { return H(x[0], x[1], 'grid h-9 w-9 place-items-center rounded hover:bg-white/10 text-base'); }).join('') + '</div>' +
      '<div class="bg-[#252526] p-2 max-sm:hidden"><p class="text-[10px] font-bold tracking-wider text-slate-400">EXPLORADOR</p><div class="mt-1 flex items-center justify-between"><span>▾ MEU_PRIMEIRO_ROBO</span><span>' + H('exp_novo_arquivo', '＋📄', 'px-1 hover:bg-white/10 rounded') + H('exp_nova_pasta', '＋📁', 'px-1 hover:bg-white/10 rounded') + H('exp_atualizar', '↻', 'px-1 hover:bg-white/10 rounded') + '</span></div><div class="mt-1 pl-3">' + H('exp_arquivo', 'robo.py', 'rounded px-1 hover:bg-white/10') + '</div></div>' +
      '<div class="min-h-[140px] bg-[#1e1e1e] p-3 font-mono">' + H('editor', '<span class="text-slate-500">1</span>  <span class="text-sky-300">print</span>(<span class="text-yellow-200">"Olá!"</span>)', 'block w-full text-left rounded px-1 hover:bg-white/5') + '</div></div>' +
      '<div class="bg-brand-700 px-2 py-0.5 text-white">' + H('status', 'Python · Ln 1, Col 1 · UTF-8', 'hover:bg-white/10 rounded px-1') + '</div></div>' +
      '<div id="fb" class="pt-4"></div></div>');
    function show() { $('#mis').innerHTML = 'Missão ' + (m + 1) + ' de ' + M.length + ': ' + M[m].pedido; }
    if (r.done || !M.length) { $('#mis').textContent = 'Simulador concluído.'; $$('.hs').forEach(function (b) { b.disabled = true; }); setFb(s.acerto || 'Concluído.', true); return doneNav(); }
    show(); nav({ lockNext: !review, nextLabel: 'Complete as missões' });
    $$('.hs').forEach(function (b) {
      b.onclick = function () {
        var mi = M[m], ok = b.dataset.k === mi.alvo; tries++; interaction(s.id + 'm' + (m + 1), 'choice', mi.alvo, b.dataset.k, ok);
        if (ok) { pts += pesoOf(s) / M.length; FX.celebrate(); setFb(mi.acerto || 'Isso!', true); next(); }
        else if (tries < max) { FX.miss(mi.dica); setFb(mi.dica || 'Não é aí. Tente outra área.'); }
        else { var t = $('.hs[data-k="' + mi.alvo + '"]'); if (t) t.classList.add('ring-2', 'ring-yellow-400'); setFb(mi.resposta || 'Veja a área destacada.'); next(); }
      };
    });
    function next() { tries = 0; $$('.hs').forEach(function (x) { x.disabled = true; }); setTimeout(function () { $$('.hs').forEach(function (x) { x.disabled = false; x.classList.remove('ring-2', 'ring-yellow-400'); }); m++; if (m < M.length) show(); else { r.sc = Math.round(pts * 10) / 10; r.done = 1; save(); renderSteps(); $$('.hs').forEach(function (x) { x.disabled = true; }); setFb((pts >= pesoOf(s) - 0.5 ? s.acerto : s.parcial) || 'Missões concluídas.', true); doneNav(); } }, 1600); }
  }
  function renderUnknown(s) { var r = rec(s.id); stage.innerHTML = card('<div class="p-6 text-sm text-slate-500">Esta etapa (' + esc(s.tipo) + ') não tem visualização no layout da plataforma.</div>'); r.done = 1; save(); doneNav(); }

  // ---------- conclusão ----------
  function renderEnd() {
    var sc = score(), ok = sc == null || sc >= passing, done = allDone();
    stage.innerHTML = card('<div class="p-6 text-center sm:p-10"><p class="eyebrow">Conclusão</p><h2 class="mt-2 text-3xl font-extrabold tracking-tight">' + (done ? (ok ? 'Aula concluída!' : 'Aula concluída') : 'Quase lá') + '</h2>' +
      (sc != null ? '<p class="mt-4 text-5xl font-extrabold tabular-nums ' + (ok ? 'text-emerald-600' : 'text-rose-600') + '">' + sc + '<span class="text-2xl"> / 100</span></p><p class="mt-1 text-sm text-slate-500">Nota mínima ' + passing + ' · ' + (done ? (ok ? 'Aprovado' : 'Abaixo da nota mínima') : 'Conclua todas as etapas') + '</p>' : '') +
      (A.conclusao ? '<p class="mx-auto mt-5 max-w-2xl text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">' + esc(A.conclusao) + '</p>' : '') +
      (X.levou && X.levou.length ? '<div class="mx-auto mt-6 max-w-2xl text-left"><p class="eyebrow">O que você leva desta aula</p><ul class="mt-2 space-y-2">' + X.levou.map(function (t) { return '<li class="flex gap-2 rounded-xl bg-slate-50 px-4 py-3 text-sm dark:bg-slate-800/60"><span class="text-emerald-500">✓</span>' + esc(t) + '</li>'; }).join('') + '</ul></div>' : '') +
      (X.proxima ? '<p class="mt-6 text-sm text-slate-500">Próxima: <b class="text-slate-800 dark:text-slate-100">' + esc(X.proxima) + '</b></p>' : '') +
      (!done ? '<p class="mt-4 text-sm font-semibold text-amber-600">Faltam etapas: volte pelos marcadores acima.</p>' : '') + '</div>');
    if (done && ok && !st.cel && !review) { st.cel = 1; FX.celebrate('Parabéns!'); }
    nav({ nextLabel: 'Concluir', onNext: function () { save(); end(); try { var p = window.parent; if (p && p !== window) p.postMessage({ type: 'scormhub:lesson', next: false }, location.origin); } catch (e) {} $('#bNext').disabled = true; $('#bNext').textContent = 'Concluída ✓'; } });
    save();
  }

  $('#nxDark').onclick = function () { var h = document.documentElement, on = !h.classList.contains('dark'); h.classList.toggle('dark', on); try { var p = JSON.parse(localStorage.getItem('sh_a11y') || '{}'); p.dark = on; localStorage.setItem('sh_a11y', JSON.stringify(p)); } catch (e) {} };
  render();
})();
