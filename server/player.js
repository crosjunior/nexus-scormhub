// HTML do player (frameset moderno): barra superior, árvore do curso, iframe do conteúdo.
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function playerHtml(cfg, brand) {
  const safe = JSON.stringify(cfg).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(cfg.course.title)} — ${esc(brand.name)}</title>
<style>
:root{--bar:${brand.color || '#1f3a52'};--accent:${brand.accent || '#5cb85c'};--bg:#f4f6f8;--line:#dde3ea;--txt:#1d2733}
*{box-sizing:border-box}html,body{margin:0;height:100%;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:var(--txt)}
body{display:grid;grid-template-rows:52px 1fr;grid-template-columns:280px 1fr;grid-template-areas:"top top" "side main";height:100vh;background:var(--bg)}
body.no-tree{grid-template-columns:0 1fr}body.no-tree aside{display:none}
body.no-nav{grid-template-rows:0 1fr}body.no-nav header{display:none}
header{grid-area:top;background:var(--bar);color:#fff;display:flex;align-items:center;gap:12px;padding:0 14px}
header .t{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;min-width:0}
header .t small{display:block;font-weight:400;opacity:.75;font-size:12px}
#modeTag{font-size:10px;letter-spacing:.08em;background:rgba(255,255,255,.18);padding:2px 6px;border-radius:3px}
.prog{width:140px;height:8px;background:rgba(255,255,255,.2);border-radius:4px;overflow:hidden}
#progressBar{height:100%;width:0;background:var(--accent);transition:width .4s}
#progressText{font-size:12px;width:36px}
.btn{border:1px solid rgba(255,255,255,.35);background:transparent;color:#fff;padding:7px 12px;border-radius:6px;cursor:pointer;font-size:13px}
.btn:hover:not(:disabled){background:rgba(255,255,255,.12)}.btn:disabled{opacity:.35;cursor:default}
.btn.primary{background:var(--accent);border-color:var(--accent);color:#fff}
.icon{background:none;border:0;color:#fff;font-size:20px;cursor:pointer;padding:4px}
aside{grid-area:side;background:#fff;border-right:1px solid var(--line);overflow:auto}
aside h4{margin:0;padding:14px 16px;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#6b7785;border-bottom:1px solid var(--line)}
.tree ul{list-style:none;margin:0;padding:0}.tree ul ul{padding-left:14px}
.tree a{display:flex;gap:8px;align-items:flex-start;padding:9px 14px;color:var(--txt);text-decoration:none;font-size:14px;border-left:3px solid transparent}
.tree a:hover{background:#f2f5f8}.tree a.active{background:#eaf1f8;border-left-color:var(--bar);font-weight:600}
.tree a.disabled{cursor:default}.tree .grp{padding:10px 14px 4px;font-size:12px;font-weight:700;color:#55606c;text-transform:uppercase}
.ico{width:16px;flex:none;color:#9aa5b1}.ico.ok{color:#2e9d57}.ico.bad{color:#d0453a}.ico.mid{color:#e3a21a}
main{grid-area:main;position:relative}
iframe{border:0;width:100%;height:100%;background:#fff;display:block}
#overlay{position:absolute;inset:0;background:rgba(244,246,248,.96);display:flex;align-items:center;justify-content:center}
#overlay[hidden]{display:none}
.done{background:#fff;padding:32px 40px;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.08);text-align:center}
.done .btn{color:var(--txt);border-color:var(--line);margin:6px}.done .btn.primary{color:#fff}
.status{position:fixed;bottom:14px;right:14px;font-size:12px;color:#55606c}.status.bad{color:#d0453a}
#scoTitle{display:none}#modeTag:empty{display:none}
@media(max-width:760px){body{grid-template-columns:0 1fr}aside{display:none;position:fixed;top:52px;left:0;bottom:0;width:85%;z-index:5;box-shadow:0 0 30px rgba(0,0,0,.2)}
body.show-tree aside{display:block}.prog,#progressText{display:none}}
</style></head><body>
<header>
  <button class="icon" id="toggleTree" title="Estrutura do curso">☰</button>
  <div class="t">${esc(cfg.course.title)} <span id="modeTag"></span><small id="scoTitle"></small><span id="courseTitle" hidden></span></div>
  <div class="prog"><div id="progressBar"></div></div><span id="progressText">0%</span>
  <button class="btn" id="prevBtn">◀ Anterior</button><button class="btn" id="nextBtn">Próximo ▶</button>
  <button class="btn primary" id="exitBtn">${cfg.properties.showFinish === false ? 'Sair' : 'Concluir e sair'}</button>
</header>
<aside><h4>Estrutura do curso</h4><nav class="tree" id="tree"></nav></aside>
<main><iframe id="content" title="Conteúdo do curso" allow="autoplay; fullscreen; clipboard-write" allowfullscreen></iframe><div id="overlay" hidden></div></main>
<div class="status" id="status"></div>
<script>window.__PLAYER__=${safe};
document.getElementById('toggleTree').addEventListener('click',()=>{if(innerWidth<760)document.body.classList.toggle('show-tree')});</script>
<script src="/player/runtime.js"></script>
</body></html>`;
}

module.exports = { playerHtml };
