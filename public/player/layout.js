/* Layout padrão da plataforma (visual Nexus) para aulas SCORM.
   Lê os dados que vêm no pacote (window.AULA e, se houver, window.EXTRAS) e renderiza: título de destaque,
   vídeos em palco, atividades e conclusão. A navegação entre etapas fica no menu lateral do player
   (enviada por postMessage). Fala com o LMS pela API SCORM 1.2 ou 2004 do player.
   Formatos aceitos: etapas video, atividade (itens), desafio (itens/etapas com tentativas) e os tipos antigos
   escolha, ordenar, desafio (opções de código), lacunas e tour. */
(function () {
  'use strict';
  var NX = window.__NX__ || {};
  var A = window.AULA || (window.AULAS && window.AULAS[0]);
  var root = document.getElementById('nx');
  var FX = window.NexusFX;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return [].slice.call((c || document).querySelectorAll(s)); };
  if (!A || !A.etapas) { root.innerHTML = '<div class="nxp"><div class="cartao"><p class="enun">Os dados desta aula não foram encontrados no pacote. Use o layout original do pacote.</p></div></div>'; return; }
  var X = (window.EXTRAS && window.EXTRAS[A.id]) || {};
  var C = A.curso || {};
  var E = A.etapas;
  var semNota = !!A.semNota;
  var passing = Number(A.notaAprovacao != null ? A.notaAprovacao : NX.passing || 70);
  var IC = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10"/></svg>',
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    act: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4h6l1 2h3v14H5V6h3z"/><path d="M9 13l2 2 4-4"/></svg>',
  };
  var isVideo = function (s) { return s.tipo === 'video'; };
  var isChallenge = function (s) { return s.tipo === 'desafio' && !!(s.itens || s.etapas); };
  var acts = E.filter(function (s) { return !isVideo(s); });
  var videos = E.length - acts.length;
  var vidSec = E.reduce(function (a, s) { return a + (isVideo(s) && s.dur ? s.dur : 0); }, 0);
  var actNo = function (s) { return acts.filter(function (x) { return !isChallenge(x); }).indexOf(s) + 1; };
  function stepLabel(s) {
    if (isVideo(s)) return s.titulo || 'Vídeo ' + (E.filter(isVideo).indexOf(s) + 1);
    var t = String(s.titulo || '').replace(/<[^>]+>/g, '');
    return (isChallenge(s) ? 'Desafio' : 'Atividade ' + actNo(s)) + (t && !/^(intera|ativid|desaf)/i.test(t) ? ' · ' + t : '');
  }
  var peso = function (s) { return Number(s.peso) || 0; };
  var totalPeso = acts.reduce(function (a, s) { return a + peso(s); }, 0);
  var graded = !semNota && acts.length > 0;

  // ---------- SCORM ----------
  function findApi(w, key) { for (var i = 0; w && i < 12; i++) { try { if (w[key]) return w[key]; } catch (e) { return null; } if (w.parent === w) break; w = w.parent; } return null; }
  var is12 = NX.std !== 'scorm2004';
  var api = findApi(window, is12 ? 'API' : 'API_1484_11') || (window.opener && findApi(window.opener, is12 ? 'API' : 'API_1484_11'));
  var S = {
    init: function () { return api && (is12 ? api.LMSInitialize('') : api.Initialize('')); },
    get: function (k) { return api ? String(is12 ? api.LMSGetValue(k) : api.GetValue(k)) : ''; },
    set: function (k, v) { if (api) is12 ? api.LMSSetValue(k, String(v)) : api.SetValue(k, String(v)); },
    commit: function () { if (api) is12 ? api.LMSCommit('') : api.Commit(''); },
    finish: function () { if (api) is12 ? api.LMSFinish('') : api.Terminate(''); },
  };
  var t0 = Date.now(), finished = false;
  S.init();
  var st = { nx: 2, i: 0, max: 0, steps: {} };
  try { var sd = S.get('cmi.suspend_data'); if (sd && /"nx":\d/.test(sd)) st = JSON.parse(sd); } catch (e) {}
  st.steps = st.steps || {};
  var review = S.get(is12 ? 'cmi.core.lesson_mode' : 'cmi.mode') === 'review';
  var s0 = S.get(is12 ? 'cmi.core.lesson_status' : 'cmi.completion_status');
  if (!s0 || s0 === 'not attempted' || s0 === 'unknown') { S.set(is12 ? 'cmi.core.lesson_status' : 'cmi.completion_status', 'incomplete'); S.commit(); }
  function rec(s) { return st.steps[s.id] || (st.steps[s.id] = { done: 0, sc: 0, tr: 0 }); }
  function allDone() { return E.every(function (s) { return rec(s).done; }); }
  function score() {
    if (!graded) return null;
    if (totalPeso > 0) { var n = 0; acts.forEach(function (s) { n += Math.min(peso(s), rec(s).sc || 0); }); return Math.round(n / totalPeso * 100); }
    var f = 0; acts.forEach(function (s) { f += Math.min(1, rec(s).fr || 0); }); return Math.round(f / acts.length * 100);
  }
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
    S.commit(); ring(); sendSteps();
  }
  function interaction(id, type, correct, resp, ok) {
    if (!api || review) return;
    var n = parseInt(S.get('cmi.interactions._count'), 10) || 0, p = 'cmi.interactions.' + n + '.';
    S.set(p + 'id', (A.id + '_' + id).replace(/[^\w\-.]/g, '_')); S.set(p + 'type', type);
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

  // ---------- moldura: título de destaque + palco + rodapé (cabe na janela) ----------
  var dark = function () { return document.documentElement.classList.contains('dark'); };
  var bannerCss = NX.bannerUrl ? ' style="background-image:linear-gradient(100deg,rgba(0,32,92,.94),rgba(37,76,175,.72) 55%,rgba(37,76,175,.35)),url(' + esc(JSON.stringify(NX.bannerUrl)) + ')"' : '';
  root.innerHTML = '<div class="aurora" aria-hidden="true"><i class="a"></i><i class="b"></i><i class="c"></i></div><div class="nxp">' +
    '<section class="hero"' + bannerCss + ' aria-label="Título da aula">' + (NX.logoUrl ? '<img class="logo" src="' + esc(NX.logoUrl) + '" alt="">' : '') +
    '<div class="hx"><span class="eyb">' + esc([NX.course || C.titulo, NX.module || A.numero].filter(Boolean).join(' · ')) + '</span><h1>' + esc(NX.lessonTitle || A.titulo) + '</h1>' +
    '<div class="hc">' + (videos ? '<span class="chipw">' + IC.play + videos + (videos > 1 ? ' vídeos' : ' vídeo') + '</span>' : '') + (acts.length ? '<span class="chipw">' + IC.target + acts.length + (acts.length > 1 ? ' atividades' : ' atividade') + '</span>' : '') +
    (vidSec ? '<span class="chipw">' + IC.clock + 'cerca de ' + Math.max(1, Math.round(vidSec / 60)) + ' min de vídeo</span>' : '') + (graded ? '<span class="chipw">Nota mínima ' + passing + '%</span>' : '') + '</div></div>' +
    '<div class="hp"><div class="ringw" aria-hidden="true"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="27" fill="none" stroke="rgba(255,255,255,.2)" stroke-width="6"/><circle class="ringp" id="ring" cx="32" cy="32" r="27" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-dasharray="169.6" stroke-dashoffset="169.6"/></svg><b id="ringTxt">0%</b></div>' +
    '<button class="themebtn" id="bTema" aria-label="Alternar tema claro e escuro"></button></div></section>' +
    '<div class="palco" id="palco"></div>' +
    '<div class="rodape"><span class="tit" id="rtit"></span><button class="btn sec" id="bPrev">‹ Anterior</button><button class="btn" id="bAct"></button><button class="btn" id="bNext">Continuar ›</button></div></div>';
  var palco = $('#palco');
  function setTheme() { $('#bTema').innerHTML = dark() ? IC.sun : IC.moon; }
  $('#bTema').onclick = function () { var on = !dark(); document.documentElement.classList.toggle('dark', on); try { var p = JSON.parse(localStorage.getItem('sh_a11y') || '{}'); p.dark = on; localStorage.setItem('sh_a11y', JSON.stringify(p)); } catch (e) {} try { window.parent.postMessage({ type: 'scormhub:theme', dark: on }, location.origin); } catch (e) {} setTheme(); };
  setTheme();
  function ring() {
    var n = E.filter(function (s) { return rec(s).done; }).length, p = Math.round(n / E.length * 100);
    $('#ring').setAttribute('stroke-dashoffset', String(169.6 * (1 - p / 100))); $('#ringTxt').textContent = p + '%';
  }

  // páginas: 0 = início, 1..E.length = etapas, E.length+1 = conclusão
  var view = Math.min(st.i || 0, E.length + 1);
  function canGo(i) { if (review || i <= (st.max || 0)) return true; for (var j = 0; j < i - 1; j++) if (!rec(E[j]).done) return false; return true; }
  // A navegação entre etapas fica no menu lateral do player
  function sendSteps() {
    var items = [{ i: 0, label: 'Início', kind: 'inicio', done: (st.max || 0) > 0 }].concat(E.map(function (s, j) {
      return { i: j + 1, label: stepLabel(s), kind: isVideo(s) ? 'video' : 'atividade', dur: s.dur ? Math.round(s.dur) : null, done: !!rec(s).done };
    })).concat([{ i: E.length + 1, label: 'Conclusão', kind: 'fim', done: allDone() }]);
    items.forEach(function (x) { x.cur = x.i === view; x.lock = !canGo(x.i); });
    try { if (window.parent !== window) window.parent.postMessage({ type: 'scormhub:steps', lessonId: NX.lessonId, steps: items, current: items[view] && items[view].label }, location.origin); } catch (e) {}
  }
  addEventListener('message', function (ev) {
    if (ev.origin !== location.origin || !ev.data) return;
    if (ev.data.type === 'scormhub:goto' && ev.data.lessonId === NX.lessonId) go(+ev.data.i);
    if (ev.data.type === 'scormhub:theme') { document.documentElement.classList.toggle('dark', !!ev.data.dark); setTheme(); }
  });
  var curVideo = null;
  function go(i) {
    if (i < 0 || i > E.length + 1 || !canGo(i)) return;
    if (curVideo) { try { curVideo.pause(); } catch (e) {} curVideo = null; }
    view = i; st.i = i; st.max = Math.max(st.max || 0, i); save(); render();
  }
  function nav(o) {
    $('#bPrev').disabled = view === 0; $('#bPrev').onclick = function () { go(view - 1); };
    $('#rtit').textContent = o.title || '';
    var n = $('#bNext'); n.textContent = o.next || 'Continuar ›'; n.disabled = !!o.lock; n.onclick = o.onNext || function () { go(view + 1); }; n.style.display = o.hideNext ? 'none' : '';
    var a = $('#bAct'); a.style.display = o.action ? '' : 'none'; if (o.action) { a.textContent = o.action; a.disabled = !!o.actionDisabled; a.onclick = o.onAction; }
  }
  function actionEnabled(on) { $('#bAct').disabled = !on; }
  function setFb(msg, ok) { var f = $('#fb'); if (!f) return; f.innerHTML = msg ? '<div class="nx-feedback' + (ok ? ' ok' : '') + '" role="status"><div>' + msg + '</div></div>' : ''; if (msg) f.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  function head(s, extra) {
    return '<div class="ah"><span class="nx-act-badge">' + (isChallenge(s) ? 'Desafio' : 'Atividade ' + actNo(s)) + '</span>' +
      (s.rotulo && !/^(intera|ativid|desaf)/i.test(s.rotulo) ? '<span class="rot">' + esc(s.rotulo) + '</span>' : '') + (peso(s) && !semNota ? '<span class="pts">' + peso(s) + ' pts</span>' : '') + (extra || '') + '</div>';
  }
  function question(text, sub) { return '<div class="aq"><span class="nx-act-icon">' + IC.act + '</span><div style="min-width:0;flex:1"><p class="enun">' + text + '</p>' + (sub ? '<p class="sub">' + sub + '</p>' : '') + '</div></div>'; }

  function render() {
    sendSteps(); ring();
    if (view === 0) return renderStart();
    if (view > E.length) return renderEnd();
    var s = E[view - 1];
    if (isVideo(s)) return renderVideo(s);
    if (s.tipo === 'atividade' || isChallenge(s)) return renderItems(s);
    ({ escolha: oldEscolha, ordenar: oldOrdenar, desafio: oldDesafio, lacunas: oldLacunas, tour: oldTour }[s.tipo] || renderUnknown)(s);
  }

  // ---------- início ----------
  function hms(t) { t = Math.round(t); return Math.floor(t / 60) + ':' + ('0' + t % 60).slice(-2); }
  function renderStart() {
    var lista = E.map(function (s) { return '<li><i>' + (isVideo(s) ? '▶' : '◎') + '</i><span>' + esc(stepLabel(s)) + '</span>' + (s.dur ? '<em>' + hms(s.dur) + '</em>' : '') + '</li>'; }).join('');
    palco.innerHTML = '<div class="cartao"><div class="inicio"><div><span class="rot">Nesta aula</span><ul class="plano">' + lista + '</ul></div><div style="display:grid;gap:14px;justify-items:start">' +
      (A.numero ? '<span class="nx-act-badge" style="letter-spacing:.1em">' + esc(A.numero) + '</span>' : '') + '<p class="lead">' + esc(X.objetivo || A.subtitulo || '') + '</p>' +
      '<p style="margin:0;display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="go1">' + (st.max > 0 ? 'Continuar de onde parei' : 'Iniciar aula') + '</button>' + (X.palavras && X.palavras.length ? '<button class="btn sec" id="gl">Palavras desta aula</button>' : '') + '</p>' +
      '<p class="sub">' + (semNota ? 'Atividades sem nota: errar faz parte do aprendizado.' : 'Nota mínima para aprovação: ' + passing + '%.') + '</p><div id="glos" style="width:100%"></div></div></div></div>';
    $('#go1').onclick = function () { go(st.max > 0 ? Math.min(st.max, E.length + 1) : 1); };
    var g = $('#gl'); if (g) g.onclick = function () { $('#glos').innerHTML = '<div class="col">' + X.palavras.map(function (p) { return '<div class="pos"><b>' + esc(p[0]) + '</b> — ' + esc(p[1]) + '</div>'; }).join('') + '</div>'; g.remove(); };
    nav({ title: 'Início', hideNext: true });
  }

  // ---------- vídeo (palco com fundo animado + vídeo suspenso ajustado à altura disponível) ----------
  function renderVideo(s) {
    var r = rec(s);
    palco.innerHTML = '<div class="vstage" id="vs"><div class="nx-stage-bg" aria-hidden="true"><i></i><i></i><i></i></div><div class="vframe" id="vf"><video id="v" controls playsinline preload="metadata" controlsList="nofullscreen" src="' + esc(s.src) + '"' + (s.poster ? ' poster="' + esc(s.poster) + '"' : '') + '></video></div>' +
      '<button class="nx-fs-btn" id="fs" type="button" aria-label="Ver vídeo em tela cheia"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg><span>Tela cheia</span></button></div>';
    var v = $('#v'), vs = $('#vs'), vf = $('#vf'); curVideo = v;
    function fit() {
      if (v.parentNode !== vf || !vs.isConnected) return;
      var cs = getComputedStyle(vs), w = vs.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), h = vs.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      var ratio = v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 16 / 9, W = Math.max(160, Math.min(w, h * ratio));
      vf.style.width = Math.floor(W) + 'px'; vf.style.height = Math.floor(W / ratio) + 'px';
    }
    if (window.ResizeObserver) new ResizeObserver(fit).observe(vs); else addEventListener('resize', fit);
    v.addEventListener('loadedmetadata', function () { fit(); if (r.pos && r.pos < v.duration - 3) v.currentTime = r.pos; });
    fit();
    $('#fs').onclick = function () { FX.openModal(v, vf, s.titulo); };
    var last = 0;
    function nv() { return { title: s.titulo || 'Vídeo', lock: !r.done && !review, next: r.done ? 'Continuar ›' : 'Assista para continuar' }; }
    function markDone() { if (r.done) return; r.done = 1; save(); nav(nv()); }
    v.addEventListener('timeupdate', function () { if (!v.duration) return; r.pos = v.currentTime; if (v.currentTime / v.duration >= 0.9) markDone(); if (Date.now() - last > 15000) { last = Date.now(); save(); } });
    v.addEventListener('ended', markDone);
    nav(nv());
  }

  // ---------- atividades em itens (escolha, verdadeiro/falso, código, completar, associar, ordenar, caça ao erro) ----------
  function shuffle(a) { var b = a.slice(); for (var i = b.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var x = b[i]; b[i] = b[j]; b[j] = x; } return b; }
  var R = {};
  R.escolha = R.codigo_simulado = R.verdadeiro_falso = function (it) {
    var ops = (it.opcoes || ['Verdadeiro', 'Falso']).map(function (o) { return typeof o === 'string' ? { texto: o } : o; }), sel = -1;
    return { html: question(it.enunciado) + (it.codigo ? '<div class="cod p">' + esc(it.codigo) + '</div>' : '') + '<div class="col" id="ops" role="radiogroup">' + ops.map(function (o, n) { return '<button class="op nx-opt" role="radio" aria-checked="false" data-n="' + n + '"><span class="k">' + String.fromCharCode(97 + n) + '</span>' + o.texto + '</button>'; }).join('') + '</div><div class="term" id="sai" style="display:none"></div>',
      bind: function (ch) { $$('#ops .op').forEach(function (b) { b.onclick = function () { sel = +b.dataset.n; $$('#ops .op').forEach(function (x) { x.classList.toggle('sel', x === b); x.classList.remove('no'); x.setAttribute('aria-checked', x === b); }); ch(); }; }); },
      ready: function () { return sel >= 0; }, answer: function () { return sel; },
      grade: function (r) { var ok = r === it.resposta; if (ops[r] && ops[r].saida != null) { var t = $('#sai'); t.style.display = 'block'; t.textContent = ops[r].saida; } $$('#ops .op').forEach(function (b) { b.classList.remove('ok', 'no'); if (+b.dataset.n === r) { b.classList.remove('sel'); b.classList.add(ok ? 'ok' : 'no'); } }); return { ok: ok, msg: ok ? it.feedback_certo : it.feedback_errado }; },
      lock: function () { $$('#ops .op').forEach(function (b) { b.disabled = true; }); }, pattern: function () { return it.resposta; } };
  };
  R.completar = function (it) {
    var parts = it.codigo.split(/\[\[(\d+)\]\]/), sel = {};
    var h = parts.map(function (p, n) { if (n % 2 === 0) return esc(p); var l = it.lacunas[+p - 1]; return '<select data-k="' + p + '" aria-label="Lacuna ' + p + '"><option value="-1">…</option>' + l.opcoes.map(function (o, q) { return '<option value="' + q + '">' + esc(o) + '</option>'; }).join('') + '</select>'; }).join('');
    return { html: question(it.enunciado) + '<div class="cod p" style="white-space:pre-wrap">' + h + '</div>',
      bind: function (ch) { $$('select[data-k]').forEach(function (s) { s.onchange = function () { sel[s.dataset.k] = +s.value; s.style.borderColor = ''; ch(); }; }); },
      ready: function () { return it.lacunas.every(function (l, n) { return sel[n + 1] >= 0; }); }, answer: function () { return it.lacunas.map(function (l, n) { return sel[n + 1]; }); },
      grade: function (r) { var ok = it.lacunas.every(function (l, n) { return r[n] === l.certa; }); $$('select[data-k]').forEach(function (s, n) { s.style.borderColor = r[n] === it.lacunas[n].certa ? 'var(--good)' : 'var(--bad)'; }); return { ok: ok, msg: ok ? it.feedback_certo : it.feedback_errado }; },
      lock: function () { $$('select[data-k]').forEach(function (s) { s.disabled = true; }); }, pattern: function () { return it.lacunas.map(function (l) { return l.opcoes[l.certa]; }).join(','); } };
  };
  R.associar = function (it) {
    var dir = shuffle(it.pares.map(function (p) { return p[1]; })), sel = {};
    return { html: question(it.enunciado) + '<div class="col">' + it.pares.map(function (p, n) { return '<div class="pos" style="display:flex;gap:10px;align-items:center"><span style="flex:1">' + p[0] + '</span><select data-n="' + n + '"><option value="">…</option>' + dir.map(function (d) { return '<option>' + esc(d) + '</option>'; }).join('') + '</select></div>'; }).join('') + '</div>',
      bind: function (ch) { $$('select[data-n]').forEach(function (s) { s.onchange = function () { sel[s.dataset.n] = s.value; s.style.borderColor = ''; ch(); }; }); },
      ready: function () { return it.pares.every(function (p, n) { return sel[n]; }); }, answer: function () { return it.pares.map(function (p, n) { return sel[n]; }); },
      grade: function (r) { var ok = it.pares.every(function (p, n) { return r[n] === p[1]; }); $$('select[data-n]').forEach(function (s, n) { s.style.borderColor = r[n] === it.pares[n][1] ? 'var(--good)' : 'var(--bad)'; }); return { ok: ok, msg: ok ? it.feedback_certo : it.feedback_errado }; },
      lock: function () { $$('select[data-n]').forEach(function (s) { s.disabled = true; }); }, pattern: function () { return it.pares.map(function (p) { return p[0] + '=' + p[1]; }).join(';'); } };
  };
  R.ordenar = function (it) {
    var pool = shuffle(it.itens), seq = [], ch0 = function () {};
    function paint() {
      $('#pool').innerHTML = pool.map(function (t, n) { return '<button class="it nx-opt" data-n="' + n + '">' + t + '</button>'; }).join('') || '<span class="sub">Todos os itens foram colocados.</span>';
      $('#seq').innerHTML = seq.length ? seq.map(function (t, n) { return '<button class="it sel nx-opt" data-s="' + n + '">' + (n + 1) + '. ' + t + '</button>'; }).join('') : '<span class="sub">Toque nos itens, na ordem certa.</span>';
      $$('#pool .it').forEach(function (b) { b.onclick = function () { seq.push(pool.splice(+b.dataset.n, 1)[0]); paint(); ch0(); }; });
      $$('#seq .it').forEach(function (b) { b.onclick = function () { pool.push(seq.splice(+b.dataset.s, 1)[0]); paint(); ch0(); }; });
    }
    return { html: question(it.enunciado) + '<div class="grade"><div class="col"><span class="rot">Itens</span><div class="col" id="pool"></div></div><div class="col"><span class="rot">Sua ordem</span><div class="col" id="seq"></div></div></div>',
      bind: function (ch) { ch0 = ch; paint(); }, ready: function () { return pool.length === 0; }, answer: function () { return seq.slice(); },
      grade: function (r) { var ok = r.join('|') === it.itens.join('|'); $$('#seq .it').forEach(function (b, n) { b.classList.remove('sel'); b.classList.add(r[n] === it.itens[n] ? 'ok' : 'no'); }); return { ok: ok, msg: ok ? it.feedback_certo : it.feedback_errado }; },
      lock: function () { $$('.it').forEach(function (b) { b.disabled = true; }); }, pattern: function () { return it.itens.join('>'); } };
  };
  R.caca_erro = function (it) {
    var lines = it.codigo.split('\n'), ln = 0, op = -1;
    return { html: question(it.enunciado || 'Clique na linha que tem o erro e escolha a correção.') + '<div class="grade"><div class="col"><div class="cod">' + lines.map(function (l, n) { return '<div class="lin" data-n="' + (n + 1) + '" tabindex="0"><b>' + (n + 1) + '</b><span>' + esc(l) + '</span></div>'; }).join('') + '</div><div class="term" id="sai" style="display:none"></div></div>' +
        '<div class="col"><span class="rot">Como corrigir essa linha?</span><div class="col" id="ops">' + it.opcoes_correcao.map(function (o, n) { return '<button class="op nx-opt" data-n="' + n + '"><code>' + esc(o) + '</code></button>'; }).join('') + '</div></div></div>',
      bind: function (ch) { $$('.lin').forEach(function (l) { var f = function () { ln = +l.dataset.n; $$('.lin').forEach(function (x) { x.classList.toggle('sel', x === l); x.classList.remove('no'); }); ch(); }; l.onclick = f; l.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); f(); } }; });
        $$('#ops .op').forEach(function (b) { b.onclick = function () { op = +b.dataset.n; $$('#ops .op').forEach(function (x) { x.classList.toggle('sel', x === b); x.classList.remove('no'); }); ch(); }; }); },
      ready: function () { return ln > 0 && op >= 0; }, answer: function () { return { l: ln, o: op }; },
      grade: function (r) { var ok = r.l === it.linha_com_erro && r.o === it.correta; var lc = $('.lin[data-n="' + r.l + '"]'); if (lc) { lc.classList.remove('sel'); lc.classList.add(r.l === it.linha_com_erro ? 'ok' : 'no'); } var oc = $('#ops .op[data-n="' + r.o + '"]'); if (oc) { oc.classList.remove('sel'); oc.classList.add(r.o === it.correta ? 'ok' : 'no'); }
        if (it.mensagem_real) { var t = $('#sai'); t.style.display = 'block'; t.innerHTML = '<span class="e">' + esc(it.mensagem_real) + '</span>'; }
        return { ok: ok, msg: ok ? it.feedback_certo : r.l !== it.linha_com_erro ? 'A linha com o erro não é essa. Releia o código com atenção.' : (it.feedback_errado || 'A linha está certa, mas essa correção não resolve.') }; },
      lock: function () { $$('#ops .op').forEach(function (b) { b.disabled = true; }); $$('.lin').forEach(function (l) { l.onclick = null; }); }, pattern: function () { return 'linha ' + it.linha_com_erro + ': ' + it.opcoes_correcao[it.correta]; } };
  };
  function typeOf(it) { return R[it.tipo] ? it.tipo : 'escolha'; }
  function flatItems(s) { if (s.etapas) { var L = []; s.etapas.forEach(function (g) { (g.itens || []).forEach(function (it) { var c = Object.assign({}, it); c._g = g; c.tipo = c.tipo || g.tipo; L.push(c); }); }); return L; } return (s.itens || []).map(function (it) { return Object.assign({}, it, { tipo: it.tipo || 'escolha' }); }); }
  function gradeDry(it, a) { var t = typeOf(it);
    if (t === 'completar') return it.lacunas.every(function (l, q) { return a[q] === l.certa; });
    if (t === 'associar') return it.pares.every(function (p, q) { return a[q] === p[1]; });
    if (t === 'ordenar') return a.join('|') === it.itens.join('|');
    if (t === 'caca_erro') return a.l === it.linha_com_erro && a.o === it.correta;
    return a === it.resposta; }

  // Atividade: uma questão por tela, tentativas livres. Desafio: tentativas limitadas e entrega no fim.
  function renderItems(s) {
    var r = rec(s), items = flatItems(s), desafio = isChallenge(s), max = s.tentativas || 2, n = 0, answers = [];
    if (!items.length) return renderUnknown(s);
    function screen() {
      if (n >= items.length) return desafio ? deliver() : finishAct();
      var it = items[n], q = R[typeOf(it)](it), solved = false;
      var extra = (items.length > 1 ? '<span class="pts">Questão ' + (n + 1) + ' de ' + items.length + '</span>' : '') + (desafio ? '<span class="tent">Tentativa ' + Math.min((r.tr || 0) + 1, max) + ' de ' + max + '</span>' : '') + (it._g && it._g.nome ? '<span class="rot">' + esc(it._g.nome) + '</span>' : '');
      palco.innerHTML = '<div class="cartao">' + head(s, extra) + q.html + '<div id="fb" aria-live="polite"></div></div>';
      function nv() {
        var last = n + 1 >= items.length;
        nav({ title: stepLabel(s), action: solved ? null : desafio ? (last ? 'Entregar desafio' : 'Próxima questão') : 'Verificar', actionDisabled: !q.ready(), onAction: verify,
          next: last ? (desafio ? 'Entregar ›' : 'Concluir atividade ›') : 'Próxima questão ›', onNext: function () { n++; screen(); }, hideNext: !solved });
      }
      q.bind(function () { if (!solved) actionEnabled(q.ready()); });
      function verify() {
        var ans = q.answer();
        if (desafio) { answers[n] = ans; n++; return screen(); }
        var res = q.grade(ans); r.tq = (r.tq || 0) + 1;
        interaction(s.id + '_q' + (n + 1) + '_t' + r.tq, 'choice', q.pattern(), JSON.stringify(ans), res.ok);
        if (res.ok) { solved = true; FX.celebrate(); q.lock(); setFb(res.msg || 'Resposta correta!', true); }
        else { FX.miss(); setFb((res.msg || 'Ainda não.') + '<br><b>Tente de novo:</b> ajuste sua resposta e verifique.'); actionEnabled(false); }
        save(); nv();
      }
      nv();
    }
    function finishAct() { r.done = 1; r.sc = peso(s); r.fr = 1; save(); go(view + 1); }
    function deliver() {
      r.tr = (r.tr || 0) + 1;
      var oks = items.map(function (it, q) { var ok = gradeDry(it, answers[q]); interaction(s.id + '_q' + (q + 1) + '_t' + r.tr, 'choice', R[typeOf(it)](it).pattern(), JSON.stringify(answers[q]), ok); return ok; });
      var hits = oks.filter(Boolean).length, all = hits === items.length, over = all || r.tr >= max, frac = hits / items.length;
      r.fr = Math.max(r.fr || 0, frac); r.sc = Math.max(r.sc || 0, Math.round(peso(s) * frac)); if (over) r.done = 1; save();
      if (all) FX.celebrate(); else FX.miss(over ? 'Tudo bem! Veja as respostas: entender o erro também é aprender.' : null);
      palco.innerHTML = '<div class="cartao">' + head(s, '<span class="tent">Resultado · tentativa ' + r.tr + ' de ' + max + '</span>') + '<h2 style="margin:0">' + (all ? 'Muito bem!' : 'Você acertou ' + hits + ' de ' + items.length) + '</h2><div class="col">' +
        items.map(function (it, q) { return '<div class="op ' + (oks[q] ? 'ok' : 'no') + '" style="cursor:default"><b>' + (oks[q] ? '✔' : '✘') + ' Questão ' + (q + 1) + '</b> ' + (oks[q] ? '' : over ? 'Resposta certa: <code>' + esc(R[typeOf(it)](it).pattern()) + '</code>' : (it.dica ? 'Dica: ' + it.dica : 'Revise esta questão.')) + '</div>'; }).join('') + '</div><div id="fb"></div></div>';
      setFb(all ? (s.feedback_certo || 'Desafio concluído com sucesso!') : over ? (s.feedback_errado || 'Tentativas encerradas. Revise as respostas acima.') : 'Revise as questões marcadas e faça uma nova tentativa.', all);
      nav({ title: stepLabel(s), next: over ? 'Continuar ›' : 'Nova tentativa', onNext: over ? function () { go(view + 1); } : function () { n = 0; answers = []; screen(); } });
    }
    if (r.done && !review) {
      palco.innerHTML = '<div class="cartao">' + head(s) + '<div class="col">' + items.map(function (it, q) { return '<div class="op ok" style="cursor:default">✔ ' + (items.length > 1 ? 'Questão ' + (q + 1) + ': ' : '') + it.enunciado + '</div>'; }).join('') + '</div><div id="fb"></div></div>';
      setFb(desafio ? 'Desafio encerrado' + (graded ? ' · ' + Math.round((r.fr || 0) * 100) + '% de acertos' : '') + '.' : 'Atividade concluída. Você pode refazer para revisar.', !desafio || (r.fr || 0) === 1);
      return nav({ title: stepLabel(s), action: desafio ? null : 'Refazer', onAction: function () { n = 0; screen(); }, next: 'Continuar ›' });
    }
    screen();
  }

  // ---------- formatos antigos (escolha, ordenar, desafio com código, lacunas, tour) ----------
  function award(s, factor) { var r = rec(s); if (review) return; r.fr = Math.max(r.fr || 0, factor); r.sc = Math.max(r.sc || 0, Math.round(peso(s) * factor * 10) / 10); r.done = 1; save(); }
  function lockedNav(s, verify, label) { var r = rec(s); nav({ title: stepLabel(s), action: r.done ? null : (label || 'Verificar'), actionDisabled: true, onAction: verify, next: 'Continuar ›', hideNext: !r.done }); }
  function doneNav(s) { nav({ title: stepLabel(s), next: 'Continuar ›' }); }
  function oldHead(s, hint) { return head(s, s.tentativas ? '<span class="tent" id="tent"></span>' : '') + question((s.titulo ? '<b>' + s.titulo + '</b><br>' : '') + (s.enunciado || ''), s.dica || hint); }
  function tentInfo(s) { var t = $('#tent'), r = rec(s); if (t && s.tentativas) t.textContent = r.dr ? 'Tentativas encerradas' : 'Tentativa ' + Math.min((r.tr || 0) + 1, s.tentativas) + ' de ' + s.tentativas; }
  function attempts(s, ok, onEnd) {
    var r = rec(s), max = s.tentativas || 2;
    if (ok) { r.dr = 1; FX.celebrate(); award(s, r.tr === 1 ? 1 : 0.5); setFb(s.acerto || 'Correto!', true); if (onEnd) onEnd(); tentInfo(s); doneNav(s); return; }
    if (r.tr < max) { FX.miss(); save(); setFb((s.erro1 || s.erro || 'Ainda não.') + '<br><b>Tente de novo:</b> ajuste e verifique.'); tentInfo(s); return false; }
    r.dr = -1; FX.miss('Tudo bem! Veja a explicação: entender o erro também é aprender.'); award(s, 0); setFb(s.erroFinal || s.erro || 'Tentativas encerradas.'); tentInfo(s); doneNav(s); return true;
  }
  function oldEscolha(s) {
    var r = rec(s), pick = null;
    palco.innerHTML = '<div class="cartao">' + oldHead(s, 'Escolha uma alternativa e verifique.') + '<div class="col" id="ops">' + s.opcoes.map(function (o) { return '<button class="op nx-opt" data-k="' + esc(o.k) + '"><span class="k">' + esc(o.k) + '</span>' + o.texto + '</button>'; }).join('') + '</div><div id="fb"></div></div>';
    if (r.done) { var b = $('.op[data-k="' + s.gabarito + '"]'); if (b) b.classList.add('ok'); $$('.op').forEach(function (x) { x.disabled = true; }); setFb(s.acerto || 'Resposta correta.', true); return doneNav(s); }
    $$('.op').forEach(function (b) { b.onclick = function () { pick = b.dataset.k; $$('.op').forEach(function (x) { x.classList.toggle('sel', x === b); x.classList.remove('no'); }); actionEnabled(true); }; });
    lockedNav(s, function () {
      r.tr = (r.tr || 0) + 1; var ok = pick === s.gabarito, b = $('.op[data-k="' + pick + '"]'); interaction(s.id, 'choice', s.gabarito, pick, ok); b.classList.remove('sel');
      if (ok) { b.classList.add('ok'); FX.celebrate(); award(s, 1 / r.tr); setFb(s.acerto || 'Resposta correta!', true); $$('.op').forEach(function (x) { x.disabled = true; }); doneNav(s); }
      else { b.classList.add('no'); FX.miss(); setFb((s.erro || 'Ainda não.') + '<br><b>Tente de novo:</b> escolha outra alternativa.'); actionEnabled(false); save(); }
    });
  }
  function oldOrdenar(s) {
    var r = rec(s), groups = [], seen = {}, ans = r.ans || {};
    s.itens.forEach(function (it) { if (!seen[it.g]) { seen[it.g] = 1; groups.push(it); } });
    palco.innerHTML = '<div class="cartao">' + oldHead(s) + '<span class="rot">' + esc(s.tituloPosicoes || 'Situações') + '</span><div class="col">' + s.posicoes.map(function (p, i) {
      return '<div class="pos" data-i="' + i + '"><div>' + (i + 1) + '. ' + p + '</div>' + groups.map(function (g) { return '<button type="button" class="grp nx-opt" data-g="' + esc(g.g) + '">' + (g.icone || '') + esc(g.texto) + '</button>'; }).join('') + '</div>';
    }).join('') + '</div><div id="fb"></div></div>';
    function paint() { $$('.pos').forEach(function (li) { $$('.grp', li).forEach(function (b) { b.classList.toggle('sel', ans[li.dataset.i] === b.dataset.g); }); }); actionEnabled(Object.keys(ans).length === s.posicoes.length); }
    function mark() { var hits = 0; $$('.pos').forEach(function (li) { var i = +li.dataset.i, ok = ans[i] === s.gabarito[i]; if (ok) hits++; li.style.borderColor = ok ? 'var(--good)' : 'var(--bad)'; }); return hits; }
    if (r.done) { paint(); mark(); $$('.grp').forEach(function (b) { b.disabled = true; }); setFb(s.acerto || 'Concluído.', true); return doneNav(s); }
    $$('.grp').forEach(function (b) { b.onclick = function () { ans[b.closest('.pos').dataset.i] = b.dataset.g; $$('.pos').forEach(function (li) { li.style.borderColor = ''; }); paint(); }; });
    lockedNav(s, function () {
      r.tr = (r.tr || 0) + 1; r.ans = ans; var hits = mark(), all = hits === s.posicoes.length;
      interaction(s.id, 'matching', s.gabarito.join(','), s.posicoes.map(function (_, i) { return ans[i]; }).join(','), all);
      if (r.tr === 1 && !review) { r.fr = hits / s.posicoes.length; r.sc = Math.round(peso(s) * r.fr * 10) / 10; }
      if (all) { FX.celebrate(); r.done = 1; save(); setFb(s.acerto || 'Tudo certo!', true); $$('.grp').forEach(function (b) { b.disabled = true; }); doneNav(s); }
      else { FX.miss(); save(); setFb((s.erro || 'Algumas respostas não conferem.') + '<br><b>' + hits + ' de ' + s.posicoes.length + ' corretas.</b> Ajuste as marcadas em vermelho e verifique de novo.'); }
    });
    paint();
  }
  function simBox() { return '<div id="sim" style="display:none"><span class="rot">Execução simulada</span><div class="term" id="simout"></div></div>'; }
  function showSim(lines, cmd) { $('#sim').style.display = ''; $('#simout').innerHTML = '<span style="color:#facc15">PS&gt;</span> python ' + esc(cmd || 'script.py') + '\n' + lines.map(function (l) { return l.charAt(0) === '!' ? '<b>' + esc(l.slice(1)) + '</b>' : esc(l); }).join('\n'); }
  function hints(s) { return s.dicas && s.dicas.length ? '<div class="dicas" id="dicas"></div><button type="button" class="link" id="bDica">Ver dica (1 de ' + s.dicas.length + ')</button>' : ''; }
  function bindHints(s) { var k = 0, b = $('#bDica'); if (b) b.onclick = function () { if (k >= s.dicas.length) return; $('#dicas').insertAdjacentHTML('beforeend', '<div class="d"><b>Dica ' + (k + 1) + ':</b> ' + s.dicas[k] + '</div>'); k++; b.textContent = k >= s.dicas.length ? '' : 'Ver dica (' + (k + 1) + ' de ' + s.dicas.length + ')'; }; }
  function oldDesafio(s) {
    var r = rec(s), pick = null;
    palco.innerHTML = '<div class="cartao">' + oldHead(s, 'Escolha uma opção e verifique. O código é executado em simulação.') + '<div class="grade" id="ops" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">' + s.opcoes.map(function (o) {
      return '<button class="op nx-opt" data-k="' + esc(o.k) + '" style="padding:0;overflow:hidden"><div style="padding:8px 12px;font-weight:700;font-size:.8rem">' + esc(o.nome) + '</div><div class="cod p" style="border-radius:0">' + esc(o.codigo) + '</div></button>'; }).join('') + '</div>' + simBox() + hints(s) + '<div id="fb"></div></div>';
    bindHints(s); tentInfo(s);
    if (r.done) { var g = $('.op[data-k="' + s.gabarito + '"]'); if (g) g.classList.add('ok'); $$('.op').forEach(function (b) { b.disabled = true; }); setFb(r.dr === 1 ? s.acerto : (s.erroFinal || s.erro || ''), r.dr === 1); return doneNav(s); }
    $$('.op').forEach(function (b) { b.onclick = function () { pick = b.dataset.k; $$('.op').forEach(function (x) { x.classList.toggle('sel', x === b); }); actionEnabled(true); }; });
    lockedNav(s, function () {
      r.tr = (r.tr || 0) + 1; var o = s.opcoes.filter(function (x) { return x.k === pick; })[0], ok = pick === s.gabarito; interaction(s.id, 'choice', s.gabarito, pick, ok);
      if (o && o.simulacao) showSim(o.simulacao, s.comando); var b = $('.op[data-k="' + pick + '"]'); b.classList.remove('sel'); b.classList.add(ok ? 'ok' : 'no'); actionEnabled(false);
      if (attempts(s, ok) === true) { $('.op[data-k="' + s.gabarito + '"]').classList.add('ok'); $$('.op').forEach(function (x) { x.disabled = true; }); }
    });
  }
  function oldLacunas(s) {
    var r = rec(s);
    var html = (s.html || s.codigo || '').split(/(\[\[\w+\]\])/).map(function (p) { var m = p.match(/^\[\[(\w+)\]\]$/); if (!m) return s.html ? p : esc(p); var L = s.lacunas.filter(function (x) { return x.k === m[1]; })[0];
      return '<select class="gap" data-k="' + L.k + '" aria-label="Lacuna ' + L.k + '"><option value="">lacuna ' + L.k + ' ▾</option>' + L.opcoes.map(function (o) { return '<option value="' + esc(o) + '">' + esc(o) + '</option>'; }).join('') + '</select>'; }).join('');
    palco.innerHTML = '<div class="cartao">' + oldHead(s, 'Complete as lacunas e execute. O código roda em simulação.') + (s.html ? '<div class="pos">' + html + '</div>' : '<div class="cod p" style="white-space:pre-wrap">' + html + '</div>') + simBox() + hints(s) + '<div id="fb"></div></div>';
    bindHints(s); tentInfo(s);
    var lock = function () { $$('.gap').forEach(function (g) { g.disabled = true; }); };
    if (r.done) { s.lacunas.forEach(function (L) { var g = $('.gap[data-k="' + L.k + '"]'); g.value = L.certa; g.style.borderColor = 'var(--good)'; }); lock(); setFb(r.dr === 1 ? s.acerto : (s.erroFinal || ''), r.dr === 1); return doneNav(s); }
    $$('.gap').forEach(function (g) { g.onchange = function () { g.style.borderColor = ''; actionEnabled(!$$('.gap').some(function (x) { return !x.value; })); }; });
    lockedNav(s, function () {
      r.tr = (r.tr || 0) + 1; var V = {}; $$('.gap').forEach(function (g) { V[g.dataset.k] = g.value; }); var ok = s.lacunas.every(function (L) { return V[L.k] === L.certa; });
      interaction(s.id, 'fill-in', s.lacunas.map(function (L) { return L.certa; }).join(','), s.lacunas.map(function (L) { return V[L.k]; }).join(','), ok);
      if (typeof s.simular === 'function') { try { showSim(s.simular(V), s.comando); } catch (e) {} }
      s.lacunas.forEach(function (L) { $('.gap[data-k="' + L.k + '"]').style.borderColor = V[L.k] === L.certa ? 'var(--good)' : 'var(--bad)'; }); actionEnabled(false);
      if (attempts(s, ok, lock) === true) { s.lacunas.forEach(function (L) { var g = $('.gap[data-k="' + L.k + '"]'); g.value = L.certa; g.style.borderColor = 'var(--good)'; }); lock(); }
    }, 'Executar ▶');
  }
  function oldTour(s) {
    var r = rec(s), M = s.missoes || [], m = 0, tries = 0, pts = 0, max = s.tentativas || 2, keys = {};
    M.forEach(function (x) { keys[x.alvo] = 1; });
    var opts = Object.keys(keys).concat(['editor', 'status', 'menu_Arquivo', 'act_explorador']).filter(function (k, i, a) { return a.indexOf(k) === i; });
    palco.innerHTML = '<div class="cartao">' + oldHead(s) + '<div class="pos" id="mis" style="font-weight:600"></div><div id="hs" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px">' +
      opts.map(function (k) { return '<button class="op nx-opt" data-k="' + esc(k) + '">' + esc(k.replace(/^(menu|act|exp)_/, '').replace(/_/g, ' ')) + '</button>'; }).join('') + '</div><div id="fb"></div></div>';
    function show() { $('#mis').innerHTML = 'Missão ' + (m + 1) + ' de ' + M.length + ': ' + M[m].pedido; }
    if (r.done || !M.length) { $('#mis').textContent = 'Simulador concluído.'; $$('#hs .op').forEach(function (b) { b.disabled = true; }); setFb(s.acerto || 'Concluído.', true); if (!r.done) { r.done = 1; save(); } return doneNav(s); }
    show(); nav({ title: stepLabel(s), hideNext: true });
    $$('#hs .op').forEach(function (b) { b.onclick = function () {
      var mi = M[m], ok = b.dataset.k === mi.alvo; tries++; interaction(s.id + 'm' + (m + 1), 'choice', mi.alvo, b.dataset.k, ok);
      if (ok) { pts += 1 / M.length; FX.celebrate(); setFb(mi.acerto || 'Isso!', true); next(); } else if (tries < max) { FX.miss(mi.dica); setFb(mi.dica || 'Não é aí.'); } else { setFb(mi.resposta || 'Veja a resposta destacada.'); $('.op[data-k="' + mi.alvo + '"]').classList.add('ok'); next(); } }; });
    function next() { tries = 0; $$('#hs .op').forEach(function (x) { x.disabled = true; }); setTimeout(function () { $$('#hs .op').forEach(function (x) { x.disabled = false; x.classList.remove('ok'); }); m++; if (m < M.length) show(); else { r.fr = pts; r.sc = Math.round(peso(s) * pts * 10) / 10; r.done = 1; save(); $$('#hs .op').forEach(function (x) { x.disabled = true; }); doneNav(s); } }, 1600); }
  }
  function renderUnknown(s) { var r = rec(s); palco.innerHTML = '<div class="cartao"><p class="enun">Esta etapa (' + esc(s.tipo) + ') usa um recurso que só o layout original do pacote executa.</p></div>'; if (!r.done) { r.done = 1; save(); } doneNav(s); }

  // ---------- conclusão ----------
  function renderEnd() {
    var sc = score(), done = allDone(), ok = sc == null || sc >= passing;
    palco.innerHTML = '<div class="cartao"><div class="centro"><span class="rot">' + (done ? (ok ? 'Aula concluída' : 'Aula não aprovada') : 'Quase lá') + '</span>' +
      '<div class="nota' + (ok ? '' : ' no') + '">' + (sc == null ? (done ? '✔' : '…') : sc) + '</div>' +
      '<h2>' + (done ? (ok ? 'Parabéns!' : 'Abaixo da nota mínima') : 'Faltam etapas') + '</h2>' +
      '<p class="lead">' + (done ? (ok ? esc(A.conclusao || 'Você concluiu a aula.') : 'A nota mínima é ' + passing + '. Revise as atividades e tente novamente quando a plataforma permitir.') : 'Conclua as etapas marcadas no menu lateral para finalizar a aula.') + '</p>' +
      (X.levou && X.levou.length ? '<ul class="leva">' + X.levou.map(function (t) { return '<li>✓ ' + esc(t) + '</li>'; }).join('') + '</ul>' : '') + (X.proxima ? '<p class="sub">Próxima: <b>' + esc(X.proxima) + '</b></p>' : '') + '</div></div>';
    if (done && ok && !st.cel && !review) { st.cel = 1; FX.celebrate('Parabéns!'); }
    save();
    nav({ title: 'Conclusão', next: 'Concluir aula', lock: !done, onNext: function () { end(); $('#bNext').disabled = true; $('#bNext').textContent = 'Aula concluída ✓'; } });
  }

  render();
})();
