/* NexusFX — efeitos compartilhados pelas aulas: comemoração (confete + "Acertou!!"), erro (X + incentivo),
   palco de vídeo (fundo animado, vídeo suspenso, tela cheia em modal). Sem dependências. */
(function () {
  'use strict';
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var css = getComputedStyle(document.documentElement);
  function brand(n) { var v = css.getPropertyValue('--brand-' + n).trim(); return v ? 'rgb(' + v.split(/\s+/).join(',') + ')' : '#4f46e5'; }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

  var CHEERS = ['Acertou!!'];
  var TRY = [
    'Quase lá! Releia o feedback e tente de novo — você está mais perto do que imagina.',
    'Errar faz parte de aprender. Respire, ajuste e vá de novo!',
    'Boa tentativa! Cada erro mostra o caminho. Você consegue!',
    'Não desanime: os melhores profissionais aprendem testando. Mais uma!',
  ];

  // ---------- confete ----------
  function confetti(host) {
    if (reduce) return;
    var c = el('canvas', 'nx-confetti'); host.appendChild(c);
    var ctx = c.getContext('2d'), W, H, dpr = Math.min(2, window.devicePixelRatio || 1);
    function size() { W = c.width = innerWidth * dpr; H = c.height = innerHeight * dpr; c.style.width = innerWidth + 'px'; c.style.height = innerHeight + 'px'; }
    size();
    var colors = [brand(500), brand(300), '#facc15', '#10b981', '#f43f5e', '#38bdf8', '#a855f7'];
    var P = [];
    for (var i = 0; i < 190; i++) {
      var side = i % 2 ? 1 : -1;
      P.push({ x: W / 2 + side * W * (0.05 + Math.random() * 0.1), y: H * 0.62, vx: side * (2 + Math.random() * 9) * dpr * (Math.random() < 0.25 ? -0.6 : 1), vy: -(9 + Math.random() * 13) * dpr,
        w: (6 + Math.random() * 7) * dpr, h: (8 + Math.random() * 10) * dpr, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35, c: colors[i % colors.length], o: 1 });
    }
    var t0 = performance.now();
    (function frame(t) {
      var dt = Math.min(2, (t - (frame.t || t)) / 16.7); frame.t = t;
      ctx.clearRect(0, 0, W, H);
      P.forEach(function (p) {
        p.vy += 0.35 * dpr * dt; p.vx *= 0.99; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt;
        if (t - t0 > 1700) p.o = Math.max(0, p.o - 0.03 * dt);
        ctx.save(); ctx.globalAlpha = p.o; ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 1.7))); ctx.restore();
      });
      if (t - t0 < 2600) requestAnimationFrame(frame); else c.remove();
    })(t0);
  }

  function overlay(kind, title, msg, ms) {
    var old = document.querySelector('.nx-fx'); if (old) old.remove();
    var o = el('div', 'nx-fx nx-fx-' + kind); o.setAttribute('role', 'status'); o.setAttribute('aria-live', 'assertive');
    var badge = kind === 'ok'
      ? '<svg class="nx-fx-icon" viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="36"/><path d="M24 41l11 11 22-24"/></svg>'
      : '<svg class="nx-fx-icon" viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="36"/><path d="M27 27l26 26M53 27L27 53"/></svg>';
    o.innerHTML = '<div class="nx-fx-card">' + badge + '<p class="nx-fx-title">' + title + '</p>' + (msg ? '<p class="nx-fx-msg">' + msg + '</p>' : '') + '</div>';
    document.body.appendChild(o);
    if (kind === 'ok') confetti(o);
    var close = function () { o.classList.add('out'); setTimeout(function () { o.remove(); }, 300); };
    o.addEventListener('click', close);
    setTimeout(close, ms || 2300);
  }
  function celebrate(text) { overlay('ok', text || CHEERS[0], '', 2300); }
  function miss(text) { overlay('bad', 'Não foi dessa vez', text || TRY[Math.floor(Math.random() * TRY.length)], 2800); }

  // ---------- palco de vídeo ----------
  // Fundo com movimento suave, vídeo "suspenso" (sombra profunda) e botão de tela cheia em modal.
  function videoStage(host, opts) {
    opts = opts || {};
    var stage = el('div', 'nx-stage');
    stage.innerHTML = '<div class="nx-stage-bg" aria-hidden="true"><i></i><i></i><i></i></div>';
    var frame = el('div', 'nx-frame');
    var v = el('video'); v.controls = true; v.playsInline = true; v.preload = 'metadata'; v.src = opts.src; if (opts.poster) v.poster = opts.poster;
    v.setAttribute('controlsList', 'nofullscreen'); v.className = 'nx-video';
    frame.appendChild(v);
    var fsBtn = el('button', 'nx-fs-btn', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg><span>Tela cheia</span>');
    fsBtn.type = 'button'; fsBtn.setAttribute('aria-label', 'Ver vídeo em tela cheia');
    stage.appendChild(frame); stage.appendChild(fsBtn); host.appendChild(stage);
    fsBtn.onclick = function () { openModal(v, frame, opts.title); };
    return v;
  }
  function openModal(v, frame, title) {
    var playing = !v.paused, last = document.activeElement;
    var m = el('div', 'nx-vmodal'); m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', title || 'Vídeo em tela cheia');
    m.innerHTML = '<div class="nx-vmodal-bg" aria-hidden="true"><i></i><i></i></div><div class="nx-vmodal-box"></div>';
    var close = el('button', 'nx-vmodal-close', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg><span>Fechar</span>');
    close.type = 'button'; close.setAttribute('aria-label', 'Fechar visualização em tela cheia');
    m.appendChild(close);
    if (title) m.appendChild(el('p', 'nx-vmodal-title', title));
    m.querySelector('.nx-vmodal-box').appendChild(v); // move o mesmo vídeo (mantém o tempo e o som)
    // O player da plataforma expande este quadro para a janela inteira (cobre também o menu lateral)
    try { if (window.parent !== window) window.parent.postMessage({ type: 'scormhub:fullscreen', on: true }, location.origin); } catch (e) {}
    document.body.appendChild(m); document.body.style.overflow = 'hidden';
    requestAnimationFrame(function () { m.classList.add('on'); });
    if (playing) v.play().catch(function () {});
    close.focus();
    function done() {
      var p = !v.paused; frame.appendChild(v); if (p) v.play().catch(function () {});
      m.classList.remove('on'); document.body.style.overflow = ''; setTimeout(function () { m.remove(); }, 250);
      removeEventListener('keydown', key); if (last && last.focus) last.focus();
      try { if (window.parent !== window) window.parent.postMessage({ type: 'scormhub:fullscreen', on: false }, location.origin); } catch (e) {}
      setTimeout(function () { window.dispatchEvent(new Event('resize')); }, 60);
    }
    function key(e) { if (e.key === 'Escape') done(); if (e.key === 'Tab') { e.preventDefault(); close.focus(); } }
    close.onclick = done; m.addEventListener('click', function (e) { if (e.target === m || e.target.classList.contains('nx-vmodal-box')) done(); });
    addEventListener('keydown', key);
  }

  window.NexusFX = { openModal: openModal, celebrate: celebrate, miss: miss, confetti: confetti, videoStage: videoStage, encourage: function () { return TRY[Math.floor(Math.random() * TRY.length)]; } };
})();
