/* ScormHub Player v2 — adaptador SCORM 1.2 (window.API) e SCORM 2004 (window.API_1484_11), ambos expostos;
   cmi5/xAPI por parâmetros de lançamento; aulas nativas (vídeo, PDF, teste, tarefa) em páginas próprias.
   Navegação por aula, persistência no servidor, medidor de suspend_data, console de diagnóstico e dispatch. */
(function () {
  'use strict';
  const CFG = window.__PLAYER__;
  const $ = (s) => document.querySelector(s);
  const frame = $('#content');
  const lessons = CFG.lessons;
  const runtime = CFG.runtime || {};
  const P = CFG.properties || {};
  let current = null, session = null, exiting = false, switching = false, popup = null;
  const logBuf = [], consoleLines = [];
  const LABEL = { scorm12: 'SCORM 1.2', scorm2004: 'SCORM 2004', cmi5: 'cmi5', xapi: 'xAPI', video: 'Vídeo', pdf: 'PDF', quiz: 'Teste', task: 'Tarefa' };
  const std = () => (current ? current.type : 'scorm12');
  const isScorm = (l) => l && (l.type === 'scorm12' || l.type === 'scorm2004');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function dbg(msg, kind) {
    const line = new Date().toISOString().substr(11, 12) + ' ' + msg;
    logBuf.push(line); if (logBuf.length > 500) logBuf.shift();
    consoleLines.push({ line, kind }); if (consoleLines.length > 800) consoleLines.shift();
    if (!$('#console').classList.contains('hidden')) renderConsole();
    if (P.debug) console.log('[SCORM]', line);
  }

  // ---------------- Modelo de dados ----------------
  const RO12 = ['cmi.core._children', 'cmi.core.student_id', 'cmi.core.student_name', 'cmi.core.credit', 'cmi.core.entry', 'cmi.core.total_time', 'cmi.core.lesson_mode', 'cmi.launch_data', 'cmi.comments_from_lms', 'cmi.student_data.mastery_score', 'cmi.student_data.max_time_allowed', 'cmi.student_data.time_limit_action', 'cmi.core.score._children', 'cmi._version', 'cmi.interactions._children', 'cmi.objectives._children', 'cmi.student_data._children', 'cmi.student_preference._children'];
  const WO12 = ['cmi.core.exit', 'cmi.core.session_time'];
  const RO04 = ['cmi._version', 'cmi.learner_id', 'cmi.learner_name', 'cmi.credit', 'cmi.entry', 'cmi.total_time', 'cmi.mode', 'cmi.launch_data', 'cmi.completion_threshold', 'cmi.scaled_passing_score', 'cmi.max_time_allowed', 'cmi.time_limit_action', 'cmi.comments_from_lms._count', 'cmi.interactions._children', 'cmi.objectives._children', 'cmi.score._children', 'cmi.learner_preference._children'];
  const WO04 = ['cmi.exit', 'cmi.session_time'];
  const VOCAB = {
    'cmi.core.lesson_status': ['passed', 'completed', 'failed', 'incomplete', 'browsed', 'not attempted'],
    'cmi.core.exit': ['time-out', 'suspend', 'logout', ''],
    'cmi.completion_status': ['completed', 'incomplete', 'not attempted', 'unknown'],
    'cmi.success_status': ['passed', 'failed', 'unknown'],
    'cmi.exit': ['time-out', 'suspend', 'logout', 'normal', ''],
  };
  const children = (is12) => ({
    'cmi.core._children': 'student_id,student_name,lesson_location,credit,lesson_status,entry,score,total_time,lesson_mode,exit,session_time',
    'cmi.core.score._children': 'raw,min,max', 'cmi.score._children': 'scaled,raw,min,max',
    'cmi.objectives._children': is12 ? 'id,score,status' : 'id,score,success_status,completion_status,progress_measure,description',
    'cmi.interactions._children': is12 ? 'id,objectives,time,type,correct_responses,weighting,student_response,result,latency' : 'id,type,objectives,timestamp,correct_responses,weighting,learner_response,result,latency,description',
    'cmi.student_data._children': 'mastery_score,max_time_allowed,time_limit_action', 'cmi.student_preference._children': 'audio,language,speed,text',
    'cmi.learner_preference._children': 'audio_level,language,delivery_speed,audio_captioning',
  });
  const SUSPEND_LIMIT = () => (std() === 'scorm12' ? 4096 : 64000);
  function fmt12(sec) { const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60; return String(h).padStart(4, '0') + ':' + String(m).padStart(2, '0') + ':' + s.toFixed(2).padStart(5, '0'); }
  function fmtIso(sec) { const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round((sec % 60) * 100) / 100; return 'PT' + h + 'H' + m + 'M' + s + 'S'; }
  // cmi.entry: ab-initio na primeira vez; resume quando a sessão anterior saiu com suspend; vazio nos demais casos
  function entryOf(data) { return data.suspended ? 'resume' : data.attempted ? '' : 'ab-initio'; }
  function defaults(l, data) {
    const sco = l.sco || {}; const cmi = data.cmi || {}; const total = data.totalSeconds || 0; const review = CFG.mode === 'review';
    if (l.type === 'scorm12') return {
      'cmi._version': '3.4', 'cmi.core.student_id': CFG.learner.id, 'cmi.core.student_name': (CFG.learner.lastName || '') + ', ' + (CFG.learner.firstName || ''),
      'cmi.core.credit': review ? 'no-credit' : 'credit', 'cmi.core.entry': entryOf(data), 'cmi.core.total_time': fmt12(total), 'cmi.core.lesson_mode': review ? 'review' : 'normal',
      'cmi.core.lesson_status': cmi['cmi.core.lesson_status'] || 'not attempted', 'cmi.launch_data': sco.launchData || '',
      'cmi.student_data.mastery_score': sco.masteryScore != null ? String(sco.masteryScore) : '', 'cmi.student_data.max_time_allowed': sco.maxTimeAllowed || '', 'cmi.student_data.time_limit_action': '', 'cmi.comments_from_lms': '',
    };
    return {
      'cmi._version': '1.0', 'cmi.learner_id': CFG.learner.id, 'cmi.learner_name': ((CFG.learner.firstName || '') + ' ' + (CFG.learner.lastName || '')).trim(),
      'cmi.credit': review ? 'no-credit' : 'credit', 'cmi.entry': entryOf(data), 'cmi.total_time': fmtIso(total), 'cmi.mode': review ? 'review' : 'normal',
      'cmi.completion_status': cmi['cmi.completion_status'] || 'unknown', 'cmi.success_status': cmi['cmi.success_status'] || 'unknown',
      'cmi.launch_data': sco.launchData || '', 'cmi.completion_threshold': sco.completionThreshold != null ? String(sco.completionThreshold) : '',
      'cmi.scaled_passing_score': sco.scaledPassingScore != null ? String(sco.scaledPassingScore) : '', 'cmi.max_time_allowed': sco.maxTimeAllowed || '',
      'cmi.time_limit_action': 'continue,no message', 'cmi.comments_from_lms._count': '0',
    };
  }
  function countOf(cmi, prefix) { let max = -1; const re = new RegExp('^' + prefix.replace(/\./g, '\\.') + '\\.(\\d+)\\.'); for (const k in cmi) { const m = re.exec(k); if (m) max = Math.max(max, Number(m[1])); } return max + 1; }

  // ---------------- Núcleo da API (um núcleo; cada fachada responde no seu padrão) ----------------
  const ERR12 = { 0: 'No error', 101: 'General exception', 201: 'Invalid argument error', 202: 'Element cannot have children', 203: 'Element not an array. Cannot have count', 301: 'Not initialized', 401: 'Not implemented error', 402: 'Invalid set value, element is a keyword', 403: 'Element is read only', 404: 'Element is write only', 405: 'Incorrect Data Type' };
  const ERR04 = { 0: 'No Error', 101: 'General Exception', 102: 'General Initialization Failure', 103: 'Already Initialized', 104: 'Content Instance Terminated', 111: 'General Termination Failure', 112: 'Termination Before Initialization', 113: 'Termination After Termination', 122: 'Retrieve Data Before Initialization', 123: 'Retrieve Data After Termination', 132: 'Store Data Before Initialization', 133: 'Store Data After Termination', 142: 'Commit Before Initialization', 143: 'Commit After Termination', 201: 'General Argument Error', 301: 'General Get Failure', 351: 'General Set Failure', 391: 'General Commit Failure', 401: 'Undefined Data Model Element', 402: 'Unimplemented Data Model Element', 403: 'Data Model Element Value Not Initialized', 404: 'Data Model Element Is Read Only', 405: 'Data Model Element Is Write Only', 406: 'Data Model Element Type Mismatch', 407: 'Data Model Element Value Out Of Range', 408: 'Data Model Dependency Not Established' };
  function makeApi(is12) {
    let err = 0; const set = (c) => { err = c; return c; }; const tag = is12 ? 'API' : 'API_1484_11';
    const call = (name, args, res) => { dbg(tag + '.' + name + '(' + args.map((a) => JSON.stringify(String(a).slice(0, 140))).join(', ') + ') → ' + JSON.stringify(String(res).slice(0, 140)) + (err ? '  [erro ' + err + ']' : ''), err ? 'err' : name === 'SetValue' || name === 'LMSSetValue' ? 'set' : ''); return res; };
    function init() {
      if (!session) { set(101); return 'false'; }
      if (session.state === 'running') { set(is12 ? 101 : 103); return 'false'; }
      if (session.state === 'terminated') { set(is12 ? 101 : 104); return 'false'; }
      session.state = 'running'; session.startedAt = Date.now(); session.std = is12 ? 'scorm12' : 'scorm2004'; set(0); markAttempted(); return 'true';
    }
    function term() {
      if (!session || session.state === 'notInit') { set(is12 ? 301 : 112); return 'false'; }
      if (session.state === 'terminated') { set(is12 ? 101 : 113); return 'false'; }
      session.state = 'terminated'; set(0); persist(true); setTimeout(afterTerminate, 0); return 'true';
    }
    function getValue(k) {
      k = String(k || '');
      if (!session || session.state === 'notInit') { set(is12 ? 301 : 122); return ''; }
      if (session.state === 'terminated' && !is12) { set(123); return ''; }
      if (!k) { set(is12 ? 201 : 301); return ''; }
      const CH = children(is12);
      if (CH[k]) { set(0); return CH[k]; }
      if (/\._count$/.test(k)) { set(0); return String(countOf(session.cmi, k.replace(/\._count$/, ''))); }
      if ((is12 ? WO12 : WO04).includes(k)) { set(is12 ? 404 : 405); return ''; }
      if (k in session.defaults && !(k in session.cmi)) { set(0); return session.defaults[k]; }
      if (k in session.cmi) { set(0); return session.cmi[k]; }
      if (!k.startsWith('cmi.') && !k.startsWith('adl.')) { set(401); return ''; }
      set(is12 ? 0 : /(location|suspend_data|score\.|progress_measure)/.test(k) ? 403 : 0); return '';
    }
    function setValue(k, v) {
      k = String(k || ''); v = v == null ? '' : String(v);
      if (!session || session.state === 'notInit') { set(is12 ? 301 : 132); return 'false'; }
      if (session.state === 'terminated') { set(is12 ? 101 : 133); return 'false'; }
      if (/\._(children|count)$/.test(k)) { set(is12 ? 402 : 404); return 'false'; }
      if ((is12 ? RO12 : RO04).includes(k)) { set(is12 ? 403 : 404); return 'false'; }
      if (VOCAB[k] && !VOCAB[k].includes(v)) { set(is12 ? 405 : 406); return 'false'; }
      if (/score\.(raw|min|max)$/.test(k) && v !== '' && isNaN(Number(v))) { set(is12 ? 405 : 406); return 'false'; }
      if (k === 'cmi.score.scaled' && (isNaN(Number(v)) || Number(v) < -1 || Number(v) > 1)) { set(407); return 'false'; }
      if (k === 'cmi.progress_measure' && (isNaN(Number(v)) || Number(v) < 0 || Number(v) > 1)) { set(407); return 'false'; }
      if (k === 'cmi.suspend_data') {
        const lim = is12 ? 4096 : 64000;
        if (v.length > lim) { dbg('suspend_data com ' + v.length + ' caracteres excede o limite de ' + lim + ' do ' + (is12 ? 'SCORM 1.2' : 'SCORM 2004'), 'err'); if (P.strictSuspendData) { set(is12 ? 405 : 407); return 'false'; } }
      }
      if (!k.startsWith('cmi.') && !k.startsWith('adl.')) { set(401); return 'false'; }
      session.cmi[k] = v; session.dirty = true; set(0);
      if (k === 'cmi.suspend_data') renderSuspend();
      if (/lesson_status|completion_status|success_status|score\./.test(k)) updateLocalStatus();
      return 'true';
    }
    function commit() {
      if (!session || session.state === 'notInit') { set(is12 ? 301 : 142); return 'false'; }
      if (session.state === 'terminated' && !is12) { set(143); return 'false'; }
      set(0); persist(false); return 'true';
    }
    const gl = () => String(err); const ges = (c) => (is12 ? ERR12 : ERR04)[Number(c)] || ''; const gd = (c) => ges(c || err);
    if (is12) return {
      LMSInitialize: (a = '') => call('LMSInitialize', [a], init()), LMSFinish: (a = '') => call('LMSFinish', [a], term()),
      LMSGetValue: (k) => call('LMSGetValue', [k], getValue(k)), LMSSetValue: (k, v) => call('LMSSetValue', [k, v], setValue(k, v)),
      LMSCommit: (a = '') => call('LMSCommit', [a], commit()), LMSGetLastError: gl, LMSGetErrorString: ges, LMSGetDiagnostic: gd,
    };
    return {
      Initialize: (a = '') => call('Initialize', [a], init()), Terminate: (a = '') => call('Terminate', [a], term()),
      GetValue: (k) => call('GetValue', [k], getValue(k)), SetValue: (k, v) => call('SetValue', [k, v], setValue(k, v)),
      Commit: (a = '') => call('Commit', [a], commit()), GetLastError: gl, GetErrorString: ges, GetDiagnostic: gd,
    };
  }
  window.API = makeApi(true);
  window.API_1484_11 = makeApi(false);

  // ---------------- Persistência ----------------
  function payload(terminated) {
    const elapsed = session.startedAt ? (Date.now() - session.startedAt) / 1000 : 0;
    return JSON.stringify({ lessonId: current.id, sessionKey: session.key, cmi: session.cmi, terminated, wallSeconds: elapsed, launchId: CFG.launchId, log: logBuf.splice(0) });
  }
  async function persist(terminated) {
    if (CFG.mode === 'preview' || !session || !isScorm(current)) return;
    session.dirty = false;
    try {
      const r = await fetch(CFG.runtimeUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload(terminated), keepalive: true });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status);
      applyRollup(j.rollup); if (terminated) setStatus('Progresso salvo');
    } catch (e) { dbg('Falha ao salvar: ' + e.message, 'err'); setStatus('Falha de rede ao salvar o progresso — tentaremos de novo', true); session && (session.dirty = true); }
  }
  function beacon(terminated) {
    if (CFG.mode === 'preview' || !session || !isScorm(current)) return;
    navigator.sendBeacon(CFG.runtimeUrl, new Blob([payload(terminated)], { type: 'application/json' }));
  }
  function applyRollup(r) {
    if (!r) return; CFG.rollup = r; renderList(); renderProgress();
    if (CFG.mode === 'dispatch' && window.parent !== window) window.parent.postMessage({ type: 'scormhub:rollup', rollup: r }, '*');
  }
  function markAttempted() { runtime[current.id] = runtime[current.id] || { cmi: {} }; runtime[current.id].attempted = true; }
  // Aulas nativas avisam o player por postMessage
  const STEPS = {};
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || !e.data) return;
    const d = e.data;
    if (d.type === 'scormhub:lesson') { if (d.rollup) applyRollup(d.rollup); if (d.next) go(1); }
    // Etapas da aula (layout da plataforma) aparecem no menu lateral, sob a aula atual
    if (d.type === 'scormhub:steps' && d.lessonId) { STEPS[d.lessonId] = d.steps; renderList(); setStep(d.lessonId === (current && current.id) ? d.current : ''); }
    // Tela cheia do vídeo: o quadro da aula cobre a janela toda (inclusive o menu)
    if (d.type === 'scormhub:fullscreen') $('#stageMain').classList.toggle('nxs-full', !!d.on);
    if (d.type === 'scormhub:theme') { document.documentElement.classList.toggle('dark', !!d.dark); }
  });
  function setStep(label) { const has = !!label; $('#crumbStep').textContent = label || ''; $('#crumbStep').classList.toggle('hidden', !has); $('#crumbStepSep').classList.toggle('hidden', !has); }

  // ---------------- Navegação ----------------
  function urlFor(l) {
    let url = l.href;
    if (l.type === 'xapi' || l.type === 'cmi5') {
      const q = new URLSearchParams();
      if (l.type === 'cmi5') { const c = CFG.xapi.cmi5; q.set('endpoint', c.endpoint); q.set('fetch', c.fetch); q.set('registration', c.registration); q.set('actor', c.actor); q.set('activityId', l.sco.id); }
      else { const c = CFG.xapi.xapi; q.set('endpoint', c.endpoint); q.set('auth', c.auth); q.set('actor', c.actor); q.set('registration', c.registration); q.set('activity_id', l.sco.id); }
      url += (url.includes('?') ? '&' : '?') + q.toString();
    }
    return url;
  }
  function launch(l) {
    hideOverlay();
    current = l;
    const data = runtime[l.id] || { cmi: {} };
    session = { state: 'notInit', cmi: Object.assign({}, data.cmi || {}), defaults: isScorm(l) ? defaults(l, data) : {}, dirty: false, key: Math.random().toString(36).slice(2) + Date.now().toString(36), entry: isScorm(l) ? entryOf(data) || 'normal' : null };
    delete session.cmi['adl.nav.request'];
    const url = urlFor(l);
    dbg('▶ ' + LABEL[l.type] + ' · ' + l.title + ' → ' + url.slice(0, 200));
    $('#lessonTitle').textContent = l.title;
    $('#consoleStd').textContent = LABEL[l.type] || '';
    const showMod = CFG.course.useModules && l.moduleTitle;
    $('#crumbModule').textContent = l.moduleTitle || ''; $('#crumbModule').classList.toggle('hidden', !showMod); $('#crumbModuleSep').classList.toggle('hidden', !showMod);
    document.title = l.title + ' — ' + CFG.course.title;
    setStep(''); renderList(); renderNav(); renderEntry(); renderSuspend();
    const mode = CFG.course.launchMode || 'iframe';
    if (mode !== 'iframe' && (isScorm(l) || l.type === 'cmi5' || l.type === 'xapi')) {
      frame.src = 'about:blank';
      popup = window.open(url, 'scormhub_lesson', mode === 'popup' ? 'width=1100,height=760,resizable=yes,scrollbars=yes' : '');
      showOverlay('<div class="card hc-surface max-w-md p-6 text-center"><h2 class="text-lg font-bold">Aula aberta em ' + (mode === 'popup' ? 'janela pop-up' : 'nova aba') + '</h2><p class="mt-2 text-sm text-slate-500">Conclua a aula na outra janela. Seu progresso é salvo automaticamente.</p>' +
        (popup ? '' : '<p class="mt-3 text-sm font-semibold text-rose-600">O navegador bloqueou a janela. Permita pop-ups para este site.</p>') + '<div class="mt-5 flex justify-center gap-2"><button class="btn-primary" id="ovReopen">Abrir novamente</button></div></div>');
      $('#ovReopen').onclick = () => { popup = window.open(url, 'scormhub_lesson', mode === 'popup' ? 'width=1100,height=760' : ''); };
    } else frame.src = url;
    if (l.sco && l.sco.scormType === 'asset') { session.state = 'running'; session.startedAt = Date.now(); markAttempted(); persist(false); }
    if (l.type === 'cmi5' || l.type === 'xapi') { session.state = 'running'; session.startedAt = Date.now(); markAttempted(); }
    if (window.innerWidth < 1024) $('#side').classList.add('hidden');
  }
  const idx = () => lessons.findIndex((x) => x.id === (current && current.id));
  function go(delta) { const i = idx() + delta; if (i >= 0 && i < lessons.length) switchTo(lessons[i]); }
  function switchTo(l) {
    if (session && session.state === 'running' && isScorm(current)) {
      switching = true; frame.src = 'about:blank'; const s0 = session;
      setTimeout(() => { if (s0.state === 'running') { s0.state = 'terminated'; persist(true); } setTimeout(() => { switching = false; launch(l); }, 50); }, 250);
    } else launch(l);
  }
  function afterTerminate() {
    if (exiting || switching) return;
    const nav = session.cmi['adl.nav.request'] || '';
    if (nav === 'continue') return go(1);
    if (nav === 'previous') return go(-1);
    const m = /\{target=([^}]+)\}choice/.exec(nav);
    if (m) { const l = lessons.find((x) => x.sco && x.sco.id === m[1]); if (l) return switchTo(l); }
    if (/exitAll|suspendAll|exit/.test(nav)) return exitPlayer();
    const st = CFG.rollup && CFG.rollup.perLesson && CFG.rollup.perLesson[current.id];
    if (P.autoAdvance && st && st.completion === 'completed' && idx() < lessons.length - 1) return go(1);
    showDone();
  }
  function showOverlay(html) { const o = $('#overlay'); o.innerHTML = html; o.classList.remove('hidden'); o.classList.add('flex'); }
  function hideOverlay() { const o = $('#overlay'); o.classList.add('hidden'); o.classList.remove('flex'); }
  function showDone() {
    const last = idx() >= lessons.length - 1; const r = CFG.rollup || {};
    const finished = r.completion === 'completed';
    const result = finished ? (r.success === 'passed' ? '<p class="mt-2 text-sm font-semibold text-emerald-600">Curso concluído · Aprovado' + (r.score != null ? ' (' + Math.round(r.score) + '%)' : '') + '</p>' : r.success === 'failed' ? '<p class="mt-2 text-sm font-semibold text-rose-600">Curso concluído · Reprovado' + (r.score != null ? ' (' + Math.round(r.score) + '%, mínimo ' + CFG.course.passing + '%)' : '') + '</p>' : '<p class="mt-2 text-sm font-semibold text-emerald-600">Curso concluído</p>') : '';
    showOverlay('<div class="card hc-surface w-full max-w-md p-6 text-center"><h2 class="text-lg font-bold">' + (finished ? 'Parabéns!' : 'Aula finalizada') + '</h2><p class="mt-1 text-sm text-slate-500">Seu progresso foi salvo.</p>' + result +
      '<div class="mt-5 flex flex-wrap justify-center gap-2">' + (!last ? '<button class="btn-primary" id="ovNext">Próxima aula ›</button>' : '') +
      (CFG.canRetry || (finished && CFG.mode !== 'preview' && r.success === 'failed') ? '<button class="btn-secondary" id="ovRetry">Nova tentativa</button>' : '') +
      '<button class="btn-secondary" id="ovExit">Guardar e Sair</button></div></div>');
    const n = $('#ovNext'); if (n) n.onclick = () => { hideOverlay(); go(1); };
    const rt = $('#ovRetry'); if (rt) rt.onclick = retry;
    $('#ovExit').onclick = exitPlayer;
  }
  async function retry() {
    if (!confirmBox('Iniciar uma nova tentativa? O progresso atual fica guardado no histórico e o curso recomeça do início.')) return;
    const r = await fetch(CFG.retryUrl, { method: 'POST' }); const j = await r.json().catch(() => ({}));
    if (!r.ok) return setStatus(j.error || 'Não foi possível iniciar nova tentativa', true);
    location.reload();
  }
  function confirmBox(msg) { return window.confirm(msg); }
  function exitPlayer() {
    if (exiting) return; exiting = true;
    const finish = () => {
      beacon(true);
      setTimeout(() => {
        if (popup && !popup.closed) popup.close();
        if (CFG.exitUrl) location.href = CFG.exitUrl;
        else { showOverlay('<div class="card hc-surface p-6 text-center"><h2 class="text-lg font-bold">Progresso guardado</h2><p class="mt-1 text-sm text-slate-500">Você pode fechar esta janela.</p></div>'); window.close(); }
      }, 300);
    };
    if (session && session.state === 'running' && isScorm(current)) { frame.src = 'about:blank'; setTimeout(() => { if (session.state === 'running') session.state = 'terminated'; finish(); }, 300); }
    else finish();
  }

  // ---------------- Interface ----------------
  function statusOf(id) {
    const st = CFG.rollup && CFG.rollup.perLesson && CFG.rollup.perLesson[id];
    if (st && st.pending) return { icon: '⏳', cls: 'text-amber-500', label: 'Aguardando correção' };
    if (st && st.success === 'passed') return { icon: '✔', cls: 'text-emerald-500', label: 'Aprovado' };
    if (st && st.success === 'failed') return { icon: '✖', cls: 'text-rose-500', label: 'Reprovado' };
    if (st && st.completion === 'completed') return { icon: '✔', cls: 'text-emerald-500', label: 'Concluída' };
    if ((st && st.attempted) || (runtime[id] && runtime[id].attempted)) return { icon: '◐', cls: 'text-amber-500', label: 'Em andamento' };
    return { icon: '○', cls: 'text-slate-300 dark:text-slate-600', label: 'Não iniciada' };
  }
  function renderList() {
    const el = $('#lessonList'); let html = ''; let lastMod; let modN = 0;
    const done = lessons.filter((l) => statusOf(l.id).label === 'Concluída' || statusOf(l.id).label === 'Aprovado').length;
    lessons.forEach((l, i) => {
      if (CFG.course.useModules && l.moduleId !== lastMod) { lastMod = l.moduleId; modN++; html += '<div class="nxs-mh"><span class="nxs-mn">' + String(modN).padStart(2, '0') + '</span><span class="nxs-mt">' + esc(l.moduleTitle || 'Sem módulo') + '</span></div>'; }
      const s = statusOf(l.id), on = current && current.id === l.id;
      html += '<button data-i="' + i + '" ' + (on ? 'aria-current="true"' : '') + ' ' + (P.choiceNav === false && !on ? 'disabled' : '') + ' class="nxs-aul' + (on ? ' on' : '') + '">' +
        '<span class="an">Aula ' + (i + 1) + ' · ' + LABEL[l.type] + (l.duration ? ' · ' + l.duration + ' min' : '') + '</span><span class="flex items-start gap-2"><b class="flex-1">' + esc(l.title) + '</b><span class="text-xs ' + s.cls + '" title="' + s.label + '">' + s.icon + '</span></span></button>';
      const st = on && STEPS[l.id];
      if (st) html += '<div class="nxs-steps" role="list">' + st.map((x) => '<button role="listitem" class="nxs-stp' + (x.done ? ' done' : '') + (x.cur ? ' cur' : '') + '" data-step="' + x.i + '" ' + (x.lock && !x.cur ? 'disabled title="Conclua as etapas anteriores"' : '') + ' aria-current="' + (x.cur ? 'step' : 'false') + '">' +
        '<i>' + (x.done && !x.cur ? '✓' : x.kind === 'video' ? '▶' : x.kind === 'atividade' ? '◎' : x.kind === 'fim' ? '★' : '•') + '</i><span class="sl">' + esc(x.label) + '</span>' + (x.dur ? '<em>' + Math.floor(x.dur / 60) + ':' + String(x.dur % 60).padStart(2, '0') + '</em>' : '') + '</button>').join('') + '</div>';
    });
    el.innerHTML = html || '<p class="px-3 py-6 text-center text-xs opacity-60">Este curso ainda não tem aulas.</p>';
    el.querySelectorAll('button[data-i]').forEach((b) => b.onclick = () => { const l = lessons[Number(b.dataset.i)]; if (l && l !== current) switchTo(l); });
    el.querySelectorAll('button[data-step]').forEach((b) => b.onclick = () => { try { frame.contentWindow.postMessage({ type: 'scormhub:goto', lessonId: current.id, i: Number(b.dataset.step) }, location.origin); } catch (e) {} if (window.innerWidth < 1024) $('#side').classList.add('hidden'); });
    $('#lessonCount').textContent = lessons.length + (lessons.length === 1 ? ' aula' : ' aulas');
    const sp = $('#sideProg'); if (sp) sp.textContent = ((CFG.rollup && CFG.rollup.progress) || 0) + '% concluído';
  }
  function updateLocalStatus() {
    if (!session || !current) return;
    const c = session.cmi; const r = (CFG.rollup = CFG.rollup || { perLesson: {} }); r.perLesson = r.perLesson || {};
    const prev = r.perLesson[current.id] || {};
    const ls = c['cmi.core.lesson_status'], cs = c['cmi.completion_status'], ss = c['cmi.success_status'];
    r.perLesson[current.id] = Object.assign({}, prev, { attempted: true,
      completion: ls ? (['passed', 'failed', 'completed'].includes(ls) ? 'completed' : 'incomplete') : cs ? (cs === 'completed' ? 'completed' : 'incomplete') : prev.completion,
      success: ls ? (ls === 'passed' || ls === 'failed' ? ls : 'unknown') : ss || prev.success });
    renderList();
  }
  function renderProgress() { const p = (CFG.rollup && CFG.rollup.progress) || 0; $('#progressBar').style.width = p + '%'; $('#progressText').textContent = p + '%'; }
  function renderNav() {
    const i = idx(); $('#prevBtn').disabled = i <= 0; $('#nextBtn').disabled = i >= lessons.length - 1;
    const hide = P.showPrevNext === false || lessons.length < 2;
    ['#prevBtn', '#nextBtn'].forEach((s) => { $(s).classList.remove('hidden'); $(s).style.display = hide ? 'none' : ''; });
  }
  function renderEntry() {
    const e = session && session.entry; const el = $('#entryInfo');
    el.textContent = !e ? '—' : e === 'ab-initio' ? 'Início (ab-initio)' : e === 'resume' ? 'Retomada (resume)' : 'Continuação';
    el.className = 'nxs-chip';
    $('#attemptInfo').textContent = '#' + (CFG.attempt || 1) + (CFG.dueAt ? ' · prazo ' + new Date(CFG.dueAt).toLocaleDateString('pt-BR') : '');
  }
  function renderSuspend() {
    const box = $('#suspendBox'); if (!isScorm(current)) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    const len = (session.cmi['cmi.suspend_data'] || '').length; const lim = SUSPEND_LIMIT(); const pct = Math.min(100, Math.round((len / lim) * 100));
    $('#suspendText').textContent = len.toLocaleString('pt-BR') + ' / ' + lim.toLocaleString('pt-BR');
    const bar = $('#suspendBar'); bar.style.width = pct + '%'; bar.className = 'h-full rounded-full ' + (pct > 85 ? 'bg-amber-500' : 'bg-brand-500');
    $('#suspendWarn').classList.toggle('hidden', pct <= 85);
  }
  function renderConsole() {
    $('#consoleLog').innerHTML = consoleLines.slice(-400).map((x) => '<span class="' + (x.kind === 'err' ? 'text-rose-400' : x.kind === 'set' ? 'text-emerald-300' : 'text-slate-300') + '">' + esc(x.line) + '</span>').join('\n');
    const el = $('#consoleLog'); el.scrollTop = el.scrollHeight;
  }
  let toast;
  function setStatus(t, bad) { const s = $('#status'); s.textContent = t; s.classList.toggle('bg-rose-600', !!bad); s.classList.toggle('bg-slate-900', !bad); s.style.opacity = t ? '1' : '0'; clearTimeout(toast); toast = setTimeout(() => (s.style.opacity = '0'), 3500); }

  $('#prevBtn').onclick = () => go(-1);
  $('#nextBtn').onclick = () => go(1);
  $('#exitBtn').onclick = exitPlayer;
  $('#toggleSide').onclick = () => $('#side').classList.toggle('hidden');
  $('#consoleBtn').onclick = () => { const c = $('#console'); c.classList.toggle('hidden'); c.classList.toggle('flex'); renderConsole(); };
  $('#consoleClose').onclick = () => { $('#console').classList.add('hidden'); $('#console').classList.remove('flex'); };
  $('#consoleDump').onclick = () => { if (!session) return; dbg('— Dados CMI da aula atual —'); Object.keys(session.cmi).sort().forEach((k) => dbg('  ' + k + ' = ' + String(session.cmi[k]).slice(0, 300))); };
  window.addEventListener('keydown', (e) => { if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd') $('#consoleBtn').click(); });
  window.addEventListener('beforeunload', () => { if (session && session.state === 'running') beacon(true); });
  setInterval(() => { if (session && session.state === 'running' && session.dirty) persist(false); }, (P.autoCommitSeconds || 60) * 1000);

  if (P.showTree === false) $('#side').classList.add('hidden');
  if (window.innerWidth < 1024) $('#side').classList.add('hidden');
  if (CFG.mode !== 'normal') $('#consoleBtn').classList.remove('hidden');
  renderList(); renderProgress();
  const resume = lessons.find((l) => l.id === CFG.lastLessonId) || lessons.find((l) => !(CFG.rollup && CFG.rollup.perLesson && CFG.rollup.perLesson[l.id] && CFG.rollup.perLesson[l.id].completion === 'completed')) || lessons[0];
  if (resume) launch(resume);
  else showOverlay('<div class="card hc-surface p-6 text-center"><h2 class="text-lg font-bold">Nenhuma aula disponível</h2><p class="mt-1 text-sm text-slate-500">Este curso ainda não tem conteúdo publicado.</p></div>');
})();
