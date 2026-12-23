// Página do "layout padrão da plataforma" para aulas SCORM: carrega os dados da aula que vêm no pacote
// (scripts como aula.js/extras.js) e renderiza com public/player/layout.js e a identidade da instituição.
const { esc } = require('./core');
const { head } = require('./player');

// Detecta, ao importar, se o SCO traz os dados da aula num formato que a plataforma sabe renderizar.
const DATA_RE = /window\.(AULA|AULAS|EXTRAS|MODULO)\s*=|window\.EXTRAS\.\w+\s*=/;
// read(caminhoRelativoAoPacote) → conteúdo (string) ou exceção
const pjoin = (base, rel) => { const parts = (base ? base.split('/') : []).concat(rel.split('/')); const out = []; for (const x of parts) { if (!x || x === '.') continue; if (x === '..') out.pop(); else out.push(x); } return out.join('/'); };
async function detectLayoutData(read, scoHref) {
  try {
    const htmlPath = scoHref.split(/[?#]/)[0];
    const html = String(await read(htmlPath));
    const base = htmlPath.includes('/') ? htmlPath.slice(0, htmlPath.lastIndexOf('/')) : '';
    const scripts = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1]).filter((s) => !/^https?:|^\/\//i.test(s));
    const data = [];
    let hasAula = false;
    for (const s of scripts) {
      let code = '';
      try { code = String(await read(pjoin(base, s.split(/[?#]/)[0]))); } catch { continue; }
      if (DATA_RE.test(code) && code.length < 2_000_000) { data.push(s); if (/window\.AULAS?\s*=/.test(code)) hasAula = true; }
    }
    if (!hasAula) return null;
    const shared = html.match(/window\.SHARED\s*=\s*['"]([^'"]+)['"]/);
    return { scripts: data, shared: shared ? shared[1] : null };
  } catch { return null; }
}

function layoutHtml(brand, { std, layout, lessonId, passing }) {
  const cfg = JSON.stringify({ std, logoUrl: brand.logoUrl || '', bannerUrl: brand.bannerUrl || '', passing, lessonId }).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="pt-BR"><head>${head(brand, 'Aula')}<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Outfit:wght@600;700&family=Poppins:wght@400;500;600;700&display=swap"><link rel="stylesheet" href="/player/nexus.css?v=5"></head><body class="nxp-body">
<div id="nx"></div>
<script>window.__NX__=${cfg};${layout.shared ? `window.SHARED=${JSON.stringify(layout.shared)};` : ''}
(function(){try{var P=window.parent&&window.parent.__PLAYER__;if(!P)return;var n=window.__NX__;var l=(P.lessons||[]).filter(function(x){return x.id===n.lessonId})[0];
n.course=P.course.title;if(l){n.lessonTitle=l.title;if(P.course.useModules&&l.moduleTitle)n.module=l.moduleTitle;}if(P.course.passing!=null&&n.passing==null)n.passing=P.course.passing;}catch(e){}})();</script>
${layout.scripts.map((s) => `<script src="${esc(s)}"></script>`).join('\n')}
<script src="/player/fx.js?v=5"></script><script src="/player/layout.js?v=5"></script>
</body></html>`;
}
module.exports = { detectLayoutData, layoutHtml };
