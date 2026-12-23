// HTML do player (Tailwind) e moldura das páginas públicas (portal, convites, certificado, aulas nativas).
const { esc } = require('./core');

// Gera os tons da marca (50…950) a partir de uma cor #RRGGBB
function brandVars(hex) {
  const n = parseInt(String(hex || '#4f46e5').slice(1), 16);
  const base = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const mix = (c, t, w) => c.map((v, i) => Math.round(v + (t[i] - v) * w));
  const W = [255, 255, 255], K = [0, 0, 0];
  const tones = { 50: mix(base, W, 0.92), 100: mix(base, W, 0.84), 200: mix(base, W, 0.7), 300: mix(base, W, 0.5), 400: mix(base, W, 0.25), 500: mix(base, W, 0.1), 600: base, 700: mix(base, K, 0.15), 800: mix(base, K, 0.3), 900: mix(base, K, 0.45), 950: mix(base, K, 0.65) };
  return ':root{' + Object.entries(tones).map(([k, v]) => `--brand-${k}:${v.join(' ')}`).join(';') + '}';
}
const FONTS = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans:wght@400;500;600;700&display=swap"><link rel="stylesheet" href="https://fonts.cdnfonts.com/css/opendyslexic">';
// Preferências de acessibilidade guardadas no navegador (as mesmas do painel)
const A11Y_BOOT = `<script>(function(){try{var p=JSON.parse(localStorage.getItem('sh_a11y')||'{}');var h=document.documentElement;if(p.dark||(p.dark==null&&matchMedia('(prefers-color-scheme: dark)').matches))h.classList.add('dark');if(p.contrast)h.classList.add('high-contrast');if(p.dyslexic)h.classList.add('font-dyslexic');if(p.underline)h.classList.add('underline-links');}catch(e){}})();</script>`;
const head = (brand, title) => `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} — ${esc(brand.name)}</title>${FONTS}<link rel="stylesheet" href="/assets/app.css"><style>${brandVars(brand.color)}</style>${A11Y_BOOT}`;
const logo = (brand) => `<div class="flex items-center gap-2.5">${brand.logoUrl ? `<img src="${esc(brand.logoUrl)}" alt="" class="h-10 w-10 rounded-xl object-contain">` : `<span class="grid h-9 w-9 place-items-center rounded-xl bg-brand-600 text-sm font-bold text-white">${esc(brand.initials)}</span>`}<span class="leading-tight"><span class="block text-sm font-bold">${esc(brand.logoText || brand.name)}</span>${brand.subtitle ? `<span class="block text-[11px] text-slate-500 dark:text-slate-400">${esc(brand.subtitle)}</span>` : ''}</span></div>`;

function pageShell(brand, title, body, { wide = false } = {}) {
  return `<!doctype html><html lang="pt-BR"><head>${head(brand, title)}</head><body class="min-h-screen">
<header class="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 hc-surface"><div class="mx-auto flex h-16 ${wide ? 'max-w-5xl' : 'max-w-xl'} items-center px-5">${logo(brand)}</div></header>
${wide && brand.bannerUrl ? `<div class="mx-auto mt-6 max-w-5xl px-5"><div class="h-36 rounded-3xl bg-cover bg-center shadow-sm sm:h-48" style="background-image:url(${esc(JSON.stringify(brand.bannerUrl))})" role="img" aria-label="Banner"></div></div>` : ''}
<main class="mx-auto ${wide ? 'max-w-5xl' : 'max-w-xl'} px-5 py-8"><div class="${wide ? '' : 'card hc-surface p-6'}"><h1 class="text-2xl font-bold tracking-tight">${esc(title)}</h1><div class="mt-4">${body}</div></div></main></body></html>`;
}

function playerHtml(cfg, brand) {
  const safe = JSON.stringify(cfg).replace(/</g, '\\u003c');
  const tag = cfg.mode === 'preview' ? 'Pré-visualização' : cfg.mode === 'sandbox' ? 'Teste (sandbox)' : '';
  const mark = brand.logoUrl ? `<img src="${esc(brand.logoUrl)}" alt="" class="h-9 w-9 rounded-xl bg-white object-contain p-0.5">` : `<span class="grid h-9 w-9 place-items-center rounded-xl bg-white/15 text-sm font-bold">${esc(brand.initials)}</span>`;
  return `<!doctype html><html lang="pt-BR"><head>${head(brand, cfg.course.title)}
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Outfit:wght@600;700&family=Poppins:wght@400;500;600;700&display=swap"><style>html,body{height:100%;margin:0}</style></head>
<body class="nxs h-full overflow-hidden">
<div class="flex h-full flex-col">
  <header class="nxs-top flex h-14 shrink-0 items-center gap-3 px-3 sm:px-4">
    <button id="toggleSide" class="nxs-icon" aria-label="Mostrar ou ocultar o menu do curso" title="Menu do curso"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>
    <nav aria-label="Você está em" class="nxs-bc flex min-w-0 flex-1 items-center gap-1.5">
      <span class="truncate">${esc(cfg.course.title)}</span><span id="crumbModuleSep" class="hidden">›</span><span id="crumbModule" class="hidden truncate"></span><span>›</span><b id="lessonTitle" class="truncate">Carregando…</b><span id="crumbStepSep" class="hidden">›</span><b id="crumbStep" class="hidden truncate"></b>
      ${tag ? `<span class="nxs-chip-prev ml-1 shrink-0">${tag}</span>` : ''}
    </nav>
    <div class="hidden items-center gap-2 md:flex" title="Progresso do curso"><div class="h-2 w-28 overflow-hidden rounded-full nxs-track"><div id="progressBar" class="h-full rounded-full transition-all" style="width:0;background:linear-gradient(90deg,#254CAF,#22C47A)"></div></div><span id="progressText" class="w-9 text-xs font-semibold tabular-nums">0%</span></div>
    <button id="prevBtn" class="nxs-btn sec hidden">‹ Aula anterior</button>
    <button id="nextBtn" class="nxs-btn sec hidden">Próxima aula ›</button>
    <button id="exitBtn" class="nxs-btn">Guardar e Sair</button>
  </header>
  <div class="relative flex min-h-0 flex-1">
    <aside id="side" class="nxs-side flex w-[288px] shrink-0 flex-col max-lg:absolute max-lg:inset-y-0 max-lg:left-0 max-lg:z-20 max-lg:shadow-2xl">
      <div class="space-y-3 p-3">
        <div class="nxs-brand">${mark}<span class="min-w-0 leading-tight"><span class="block truncate text-sm font-semibold">${esc(brand.logoText || brand.name)}</span>${brand.subtitle ? `<span class="block truncate text-[11px] opacity-75">${esc(brand.subtitle)}</span>` : ''}</span></div>
        <div class="nxs-course"><span class="nxs-eyb">Curso</span><h2>${esc(cfg.course.title)}</h2><div class="flex flex-wrap gap-1.5"><span class="nxs-chip" id="lessonCount"></span><span class="nxs-chip" id="sideProg">0% concluído</span></div></div>
      </div>
      <p class="nxs-eyb px-5">Conteúdo</p>
      <nav id="lessonList" class="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-1" aria-label="Aulas e etapas"></nav>
      <div class="nxs-foot space-y-2 p-4 text-xs">
        <div class="flex items-center justify-between"><span class="opacity-70">Tentativa</span><span id="attemptInfo" class="font-semibold"></span></div>
        <div class="flex items-center justify-between"><span class="opacity-70">Entrada</span><span id="entryInfo" class="nxs-chip">—</span></div>
        <div id="suspendBox" class="hidden"><div class="flex items-center justify-between"><span class="opacity-70">Dados de retomada</span><span id="suspendText" class="font-mono text-[11px]"></span></div>
          <div class="mt-1 h-1.5 overflow-hidden rounded-full nxs-track"><div id="suspendBar" class="h-full rounded-full bg-brand-500" style="width:0"></div></div>
          <p id="suspendWarn" class="mt-1 hidden text-[11px] font-semibold text-amber-600">Acima de 85% do limite do padrão — o conteúdo pode perder o ponto de retomada.</p></div>
        <button id="consoleBtn" class="nxs-link ${cfg.mode === 'normal' && !cfg.properties.showConsole ? 'hidden' : ''}">⌘ Console de diagnóstico</button>
      </div>
    </aside>
    <main id="stageMain" class="nxs-main relative min-w-0 flex-1">
      <iframe id="content" title="Conteúdo da aula" class="block h-full w-full border-0" allow="autoplay; fullscreen; clipboard-write" allowfullscreen></iframe>
      <div id="overlay" class="absolute inset-0 hidden items-center justify-center p-6 nxs-overlay"></div>
      <section id="console" class="absolute inset-x-0 bottom-0 hidden h-64 flex-col border-t border-slate-700 bg-slate-950 text-slate-200" aria-label="Console de diagnóstico">
        <div class="flex items-center justify-between border-b border-slate-800 px-4 py-2 text-xs"><span class="font-semibold">Console SCORM <span id="consoleStd" class="ml-2 font-mono text-indigo-300"></span></span>
          <span class="flex gap-2"><button id="consoleDump" class="rounded border border-slate-700 px-2 py-0.5 hover:bg-slate-800">Dados CMI</button><button id="consoleClose" class="rounded border border-slate-700 px-2 py-0.5 hover:bg-slate-800">Fechar</button></span></div>
        <pre id="consoleLog" class="min-h-0 flex-1 overflow-auto whitespace-pre-wrap px-4 py-2 font-mono text-[11px] leading-relaxed"></pre>
      </section>
    </main>
  </div>
  <div id="status" role="status" aria-live="polite" class="pointer-events-none fixed bottom-4 right-4 z-30 rounded-lg bg-slate-900 px-3 py-2 text-xs text-white opacity-0 shadow-lg transition"></div>
</div>
<script>window.__PLAYER__=${safe};</script>
<script src="/player/runtime.js?v=5"></script>
</body></html>`;
}

module.exports = { playerHtml, pageShell, brandVars, head, logo, FONTS, A11Y_BOOT };
