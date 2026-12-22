/* ScormHub Player — adaptador de runtime SCORM 1.2 (window.API) e SCORM 2004 (window.API_1484_11),
   navegação entre SCOs, persistência no servidor e ponte para dispatch (postMessage). */
(function () {
  'use strict';
  const CFG = window.__PLAYER__;
  const $ = (s) => document.querySelector(s);
  const frame = $('#content');
  const STD = CFG.standard;
  const scos = CFG.course.scos.filter((s) => s.href);
  const runtime = CFG.runtime || {};
  let current = null;            // SCO atual
  let session = null;            // estado da sessão do SCO atual
  let exiting = false;
  let switching = false;
  const logBuf = [];

  function dbg(msg) {
    const line = new Date().toISOString().substr(11, 12) + ' ' + msg;
    logBuf.push(line); if (logBuf.length > 500) logBuf.shift();
    if (CFG.properties.debug) console.log('[SCORM]', line);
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
  const CHILDREN = {
    'cmi.core._children': 'student_id,student_name,lesson_location,credit,lesson_status,entry,score,total_time,lesson_mode,exit,session_time',
    'cmi.core.score._children': 'raw,min,max',
    'cmi.score._children': 'scaled,raw,min,max',
    'cmi.objectives._children': STD === 'scorm12' ? 'id,score,status' : 'id,score,success_status,completion_status,progress_measure,description',
    'cmi.interactions._children': STD === 'scorm12' ? 'id,objectives,time,type,correct_responses,weighting,student_response,result,latency' : 'id,type,objectives,timestamp,correct_responses,weighting,learner_response,result,latency,description',
    'cmi.student_data._children': 'mastery_score,max_time_allowed,time_limit_action',
    'cmi.student_preference._children': 'audio,language,speed,text',
    'cmi.learner_preference._children': 'audio_level,language,delivery_speed,audio_captioning',
  };

  function fmt12(sec) { const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60; return String(h).padStart(4, '0') + ':' + String(m).padStart(2, '0') + ':' + s.toFixed(2).padStart(5, '0'); }
  function fmtIso(sec) { const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round((sec % 60) * 100) / 100; return 'PT' + h + 'H' + m + 'M' + s + 'S'; }

  function learnerName12() { const n = CFG.learner; return (n.lastName || '') + ', ' + (n.firstName || ''); }

  function defaults(sco, data) {
    const cmi = data.cmi || {};
    const resumed = data.suspended;
    const total = data.totalSeconds || 0;
    if (STD === 'scorm12') return {
      'cmi._version': '3.4', 'cmi.core.student_id': CFG.learner.id, 'cmi.core.student_name': learnerName12(),
      'cmi.core.credit': CFG.mode === 'review' ? 'no-credit' : 'credit',
      'cmi.core.entry': resumed ? 'resume' : (data.attempted ? '' : 'ab-initio'),
      'cmi.core.total_time': fmt12(total), 'cmi.core.lesson_mode': CFG.mode === 'review' ? 'review' : 'normal',
      'cmi.core.lesson_status': cmi['cmi.core.lesson_status'] || 'not attempted',
      'cmi.launch_data': sco.launchData || '', 'cmi.student_data.mastery_score': sco.masteryScore != null ? String(sco.masteryScore) : '',
      'cmi.student_data.max_time_allowed': sco.maxTimeAllowed || '', 'cmi.student_data.time_limit_action': '', 'cmi.comments_from_lms': '',
    };
    return {
      'cmi._version': '1.0', 'cmi.learner_id': CFG.learner.id, 'cmi.learner_name': (CFG.learner.firstName + ' ' + CFG.learner.lastName).trim(),
      'cmi.credit': CFG.mode === 'review' ? 'no-credit' : 'credit', 'cmi.entry': resumed ? 'resume' : (data.attempted ? '' : 'ab-initio'),
      'cmi.total_time': fmtIso(total), 'cmi.mode': CFG.mode === 'review' ? 'review' : 'normal',
      'cmi.completion_status': cmi['cmi.completion_status'] || 'unknown', 'cmi.success_status': cmi['cmi.success_status'] || 'unknown',
      'cmi.launch_data': sco.launchData || '', 'cmi.completion_threshold': sco.completionThreshold != null ? String(sco.completionThreshold) : '',
      'cmi.scaled_passing_score': sco.scaledPassingScore != null ? String(sco.scaledPassingScore) : '', 'cmi.max_time_allowed': sco.maxTimeAllowed || '',
      'cmi.time_limit_action': 'continue,no message', 'cmi.comments_from_lms._count': '0',
    };
  }

  function countOf(cmi, prefix) {
    let max = -1; const re = new RegExp('^' + prefix.replace(/\./g, '\\.') + '\\.(\\d+)\\.');
    for (const k in cmi) { const m = re.exec(k); if (m) max = Math.max(max, Number(m[1])); }
    return max + 1;
  }

  // ---------------- Núcleo da API ----------------
  function makeCore() {
    const ERR12 = { 0: 'No error', 101: 'General exception', 201: 'Invalid argument error', 202: 'Element cannot have children', 203: 'Element not an array. Cannot have count', 301: 'Not initialized', 401: 'Not implemented error', 402: 'Invalid set value, element is a keyword', 403: 'Element is read only', 404: 'Element is write only', 405: 'Incorrect Data Type' };
    const ERR04 = { 0: 'No Error', 101: 'General Exception', 102: 'General Initialization Failure', 103: 'Already Initialized', 104: 'Content Instance Terminated', 111: 'General Termination Failure', 112: 'Termination Before Initialization', 113: 'Termination After Termination', 122: 'Retrieve Data Before Initialization', 123: 'Retrieve Data After Termination', 132: 'Store Data Before Initialization', 133: 'Store Data After Termination', 142: 'Commit Before Initialization', 143: 'Commit After Termination', 201: 'General Argument Error', 301: 'General Get Failure', 351: 'General Set Failure', 391: 'General Commit Failure', 401: 'Undefined Data Model Element', 402: 'Unimplemented Data Model Element', 403: 'Data Model Element Value Not Initialized', 404: 'Data Model Element Is Read Only', 405: 'Data Model Element Is Write Only', 406: 'Data Model Element Type Mismatch', 407: 'Data Model Element Value Out Of Range', 408: 'Data Model Dependency Not Established' };
    let err = 0;
    const is12 = STD === 'scorm12';
    const set = (c) => { err = c; return c; };

    function init() {
      if (!session) { set(101); return 'false'; }
      if (session.state === 'running') { set(is12 ? 101 : 103); return 'false'; }
      if (session.state === 'terminated') { set(is12 ? 101 : 104); return 'false'; }
      session.state = 'running'; session.startedAt = Date.now(); set(0);
      dbg('Initialize()'); markAttempted(); return 'true';
    }
    function term() {
      if (!session || session.state === 'notInit') { set(is12 ? 301 : 112); return 'false'; }
      if (session.state === 'terminated') { set(is12 ? 101 : 113); return 'false'; }
      dbg('Terminate()');
      session.state = 'terminated'; set(0);
      persist(true);
      setTimeout(afterTerminate, 0);
      return 'true';
    }
    function getValue(k) {
      k = String(k || '');
      if (!session || session.state === 'notInit') { set(is12 ? 301 : 122); return ''; }
      if (session.state === 'terminated' && !is12) { set(123); return ''; }
      if (!k) { set(is12 ? 201 : 301); return ''; }
      if (CHILDREN[k]) { set(0); return CHILDREN[k]; }
      if (/\._count$/.test(k)) { set(0); return String(countOf(session.cmi, k.replace(/\._count$/, ''))); }
      if ((is12 ? WO12 : WO04).includes(k)) { set(is12 ? 404 : 405); return ''; }
      if (k in session.defaults && !(k in session.cmi)) { set(0); return session.defaults[k]; }
      if (k in session.cmi) { set(0); return session.cmi[k]; }
      if (!k.startsWith('cmi.') && !k.startsWith('adl.')) { set(is12 ? 401 : 401); return ''; }
      set(is12 ? 0 : (/(location|suspend_data|score\.|progress_measure)/.test(k) ? 403 : 0)); return '';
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
      if (is12 && k === 'cmi.suspend_data' && v.length > 4096 && !CFG.properties.relaxLimits) { set(405); return 'false'; }
      if (!k.startsWith('cmi.') && !k.startsWith('adl.')) { set(401); return 'false'; }
      session.cmi[k] = v; session.dirty = true; set(0);
      if (CFG.properties.debug) dbg('SetValue(' + k + ', ' + v.substr(0, 120) + ')');
      if (k === 'cmi.core.lesson_status' || k === 'cmi.completion_status' || k === 'cmi.success_status') updateTreeStatus();
      return 'true';
    }
    function commit() {
      if (!session || session.state === 'notInit') { set(is12 ? 301 : 142); return 'false'; }
      if (session.state === 'terminated' && !is12) { set(143); return 'false'; }
      set(0); persist(false); return 'true';
    }
    const getLastError = () => String(err);
    const getErrorString = (c) => (is12 ? ERR12 : ERR04)[Number(c)] || '';
    const getDiagnostic = (c) => getErrorString(c || err);
    return { init, term, getValue, setValue, commit, getLastError, getErrorString, getDiagnostic };
  }

  const core = makeCore();
  window.API = {
    LMSInitialize: () => core.init(), LMSFinish: () => core.term(), LMSGetValue: (k) => core.getValue(k), LMSSetValue: (k, v) => core.setValue(k, v),
    LMSCommit: () => core.commit(), LMSGetLastError: () => core.getLastError(), LMSGetErrorString: (c) => core.getErrorString(c), LMSGetDiagnostic: (c) => core.getDiagnostic(c),
  };
  window.API_1484_11 = {
    Initialize: () => core.init(), Terminate: () => core.term(), GetValue: (k) => core.getValue(k), SetValue: (k, v) => core.setValue(k, v),
    Commit: () => core.commit(), GetLastError: () => core.getLastError(), GetErrorString: (c) => core.getErrorString(c), GetDiagnostic: (c) => core.getDiagnostic(c),
  };
  if (STD !== 'scorm12') delete window.API; else delete window.API_1484_11;

  // ---------------- Persistência ----------------
  function payload(terminated) {
    const elapsed = session.startedAt ? (Date.now() - session.startedAt) / 1000 : 0;
    return JSON.stringify({ scoId: current.id, sessionKey: session.key, cmi: session.cmi, terminated, attempted: true, wallSeconds: elapsed, launchId: CFG.launchId, log: logBuf.splice(0) });
  }
  async function persist(terminated) {
    if (CFG.mode === 'preview' || !session) return;
    session.dirty = false;
    const body = payload(terminated);
    try {
      const r = await fetch(CFG.runtimeUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true });
      const j = await r.json();
      applyServerState(j);
    } catch (e) { dbg('Falha ao salvar: ' + e.message); setStatus('Falha de rede ao salvar progresso', true); }
  }
  function beacon(terminated) {
    if (CFG.mode === 'preview' || !session) return;
    navigator.sendBeacon(CFG.runtimeUrl, new Blob([payload(terminated)], { type: 'application/json' }));
  }
  function applyServerState(j) {
    if (!j || !j.rollup) return;
    if (j.runtime) Object.assign(runtime, j.runtime);
    CFG.rollup = j.rollup; renderProgress(); updateTreeStatus();
    if (CFG.mode === 'dispatch' && window.parent !== window) window.parent.postMessage({ type: 'scormhub:rollup', rollup: j.rollup }, '*');
  }
  function markAttempted() { runtime[current.id] = runtime[current.id] || { cmi: {} }; runtime[current.id].attempted = true; }

  // ---------------- Navegação ----------------
  function launch(sco) {
    if (current && session && session.state === 'running') { session.state = 'terminated'; persist(true); }
    $('#overlay').hidden = true;
    current = sco;
    const data = runtime[sco.id] || { cmi: {} };
    session = { state: 'notInit', cmi: Object.assign({}, data.cmi || {}), defaults: defaults(sco, data), dirty: false, key: Math.random().toString(36).slice(2) + Date.now().toString(36) };
    if (session.cmi['adl.nav.request']) delete session.cmi['adl.nav.request'];
    let url = sco.href;
    if (!/^https?:/i.test(url)) url = CFG.contentBase + url;
    if (STD === 'xapi' || STD === 'cmi5') url = withXapiParams(url, sco);
    dbg('Launch ' + sco.id + ' -> ' + url);
    frame.src = url;
    $('#scoTitle').textContent = sco.title;
    document.querySelectorAll('.tree a').forEach((a) => a.classList.toggle('active', a.dataset.id === sco.id));
    renderNavButtons();
    if (sco.scormType === 'asset' || STD === 'xapi' || STD === 'cmi5') {
      // assets não chamam API: marca como visitado
      session.state = 'running'; session.startedAt = Date.now(); markAttempted();
      if (sco.scormType === 'asset') persist(false);
    }
    if (CFG.properties.launchMode === 'newWindow') window.open(url, 'scormhub_sco');
  }
  function withXapiParams(url, sco) {
    const q = new URLSearchParams(CFG.xapi.params);
    if (STD === 'xapi') q.set('activity_id', sco.id);
    else q.set('activityId', sco.id);
    return url + (url.includes('?') ? '&' : '?') + q.toString();
  }
  function idx() { return scos.findIndex((s) => s.id === current?.id); }
  function go(delta) { const i = idx() + delta; if (i >= 0 && i < scos.length) switchTo(scos[i]); }
  function switchTo(sco) {
    if (session && session.state === 'running') {
      switching = true;
      frame.src = 'about:blank';
      const s0 = session;
      setTimeout(() => { if (s0.state === 'running') { s0.state = 'terminated'; persist(true); } setTimeout(() => { switching = false; launch(sco); }, 50); }, 250);
    } else launch(sco);
  }
  function afterTerminate() {
    if (exiting || switching) return;
    const nav = session.cmi['adl.nav.request'] || '';
    if (nav === 'continue') return go(1);
    if (nav === 'previous') return go(-1);
    const m = /\{target=([^}]+)\}choice/.exec(nav);
    if (m) { const s = scos.find((x) => x.id === m[1]); if (s) return switchTo(s); }
    if (/exitAll|suspendAll|exit/.test(nav)) return exitPlayer();
    // SCORM 1.2 sem pedido de navegação: avança automaticamente se o SCO foi concluído
    const st = CFG.rollup?.perSco?.[current.id];
    if (CFG.properties.autoAdvance && st && st.completion === 'completed' && idx() < scos.length - 1) return go(1);
    if (scos.length === 1 && frame.src === 'about:blank') return;
    showDone();
  }
  function showDone() {
    const last = idx() >= scos.length - 1;
    $('#overlay').innerHTML = '<div class="done"><h2>' + (last ? 'Sessão finalizada' : 'Atividade finalizada') + '</h2><p>Seu progresso foi salvo.</p>' +
      (!last ? '<button class="btn primary" id="ovNext">Próxima atividade →</button>' : '') + '<button class="btn" id="ovExit">Sair do curso</button></div>';
    $('#overlay').hidden = false;
    const n = $('#ovNext'); if (n) n.onclick = () => { $('#overlay').hidden = true; go(1); };
    $('#ovExit').onclick = exitPlayer;
  }
  function exitPlayer() {
    if (exiting) return; exiting = true;
    const finish = () => { beacon(true); setTimeout(() => { if (CFG.exitUrl) location.href = CFG.exitUrl; else { $('#overlay').innerHTML = '<div class="done"><h2>Você saiu do curso</h2><p>Pode fechar esta janela.</p></div>'; $('#overlay').hidden = false; window.close(); } }, 300); };
    if (session && session.state === 'running') { frame.src = 'about:blank'; setTimeout(() => { if (session.state === 'running') { session.state = 'terminated'; } finish(); }, 300); }
    else finish();
  }

  // ---------------- UI ----------------
  function statusIcon(id) {
    const st = CFG.rollup?.perSco?.[id];
    const r = runtime[id];
    if (st?.success === 'passed') return '<span class="ico ok" title="Aprovado">✔</span>';
    if (st?.success === 'failed') return '<span class="ico bad" title="Reprovado">✖</span>';
    if (st?.completion === 'completed' || (r?.attempted && !st && current)) return '<span class="ico ok" title="Concluído">✔</span>';
    if (r?.attempted) return '<span class="ico mid" title="Em andamento">◐</span>';
    return '<span class="ico" title="Não iniciado">○</span>';
  }
  function renderTree() {
    const el = $('#tree');
    const html = (nodes) => '<ul>' + nodes.map((n) => '<li>' + (n.href
      ? '<a href="#" data-id="' + n.id + '" class="' + (CFG.properties.choiceNav === false ? 'disabled' : '') + '">' + statusIcon(n.id) + '<span>' + esc(n.title) + '</span></a>'
      : '<div class="grp">' + esc(n.title) + '</div>') + (n.children && n.children.length ? html(n.children) : '') + '</li>').join('') + '</ul>';
    el.innerHTML = html(CFG.course.tree.children);
    el.querySelectorAll('a').forEach((a) => a.onclick = (e) => { e.preventDefault(); if (CFG.properties.choiceNav === false) return; const s = scos.find((x) => x.id === a.dataset.id); if (s && s !== current) switchTo(s); });
    if (current) el.querySelectorAll('a').forEach((a) => a.classList.toggle('active', a.dataset.id === current.id));
  }
  function updateTreeStatus() {
    if (session && current) {
      const c = session.cmi; CFG.rollup = CFG.rollup || { perSco: {} }; CFG.rollup.perSco = CFG.rollup.perSco || {};
      const ls = c['cmi.core.lesson_status'], cs = c['cmi.completion_status'], ss = c['cmi.success_status'];
      const prev = CFG.rollup.perSco[current.id] || {};
      CFG.rollup.perSco[current.id] = {
        completion: ls ? (['passed', 'failed', 'completed'].includes(ls) ? 'completed' : 'incomplete') : cs ? (cs === 'completed' ? 'completed' : 'incomplete') : prev.completion,
        success: ls ? (ls === 'passed' || ls === 'failed' ? ls : 'unknown') : ss || prev.success, score: prev.score,
      };
    }
    renderTree(); renderProgress();
  }
  function renderProgress() {
    const per = CFG.rollup?.perSco || {};
    const done = scos.filter((s) => per[s.id]?.completion === 'completed' || (s.scormType === 'asset' && runtime[s.id]?.attempted)).length;
    const pct = scos.length ? Math.round((done / scos.length) * 100) : 0;
    $('#progressBar').style.width = pct + '%';
    $('#progressText').textContent = pct + '%';
  }
  function renderNavButtons() {
    const i = idx();
    $('#prevBtn').disabled = i <= 0; $('#nextBtn').disabled = i >= scos.length - 1;
    $('#prevBtn').hidden = $('#nextBtn').hidden = CFG.properties.showPrevNext === false || scos.length < 2;
  }
  function setStatus(t, bad) { const s = $('#status'); s.textContent = t; s.className = 'status' + (bad ? ' bad' : ''); if (t) setTimeout(() => (s.textContent = ''), 4000); }
  function esc(s) { return String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  $('#prevBtn').onclick = () => go(-1);
  $('#nextBtn').onclick = () => go(1);
  $('#exitBtn').onclick = exitPlayer;
  $('#toggleTree').onclick = () => document.body.classList.toggle('no-tree');
  window.addEventListener('beforeunload', () => { if (session && session.state === 'running') beacon(true); });
  setInterval(() => { if (session && session.state === 'running' && session.dirty) persist(false); }, CFG.properties.autoCommitSeconds * 1000 || 60000);

  if (CFG.properties.showTree === false || scos.length < 2) document.body.classList.add('no-tree');
  if (CFG.properties.showNavBar === false) document.body.classList.add('no-nav');
  $('#courseTitle').textContent = CFG.course.title;
  if (CFG.mode === 'preview') $('#modeTag').textContent = 'PRÉ-VISUALIZAÇÃO';
  else if (CFG.mode === 'sandbox') $('#modeTag').textContent = 'SANDBOX';
  renderTree(); renderProgress();
  // Retoma no último SCO acessado ou no primeiro não concluído
  const resume = scos.find((s) => s.id === CFG.lastScoId) || scos.find((s) => CFG.rollup?.perSco?.[s.id]?.completion !== 'completed') || scos[0];
  if (resume) launch(resume); else setStatus('Nenhum conteúdo lançável neste curso', true);
})();
