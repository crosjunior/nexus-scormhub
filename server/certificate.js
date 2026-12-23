// Certificado de conclusão (página imprimível, validável pelo código).
const { esc, BASE_URL } = require('./core');
const { head, logo } = require('./player');

function certificateHtml(brand, z, expired) {
  const name = `${z.first_name || ''} ${z.last_name || ''}`.trim() || z.email;
  const d = (x) => new Date(x).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' });
  return `<!doctype html><html lang="pt-BR"><head>${head(brand, 'Certificado — ' + z.title)}
<style>@page{size:A4 landscape;margin:0}@media print{.noprint{display:none}body{background:#fff}}</style></head><body class="min-h-screen bg-slate-100 py-8 dark:bg-slate-950">
<div class="noprint mx-auto mb-4 flex max-w-4xl justify-end gap-2 px-4"><button onclick="print()" class="btn-primary">Imprimir / salvar PDF</button></div>
<article class="mx-auto aspect-[1.414/1] max-w-4xl rounded-2xl border-[10px] border-brand-600 bg-white p-10 text-slate-900 shadow-xl sm:p-14">
  <div class="flex h-full flex-col">
    <div class="flex items-start justify-between">${logo(brand)}<span class="chip ${expired ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}">${expired ? 'Certificado vencido' : 'Certificado válido'}</span></div>
    <div class="flex flex-1 flex-col items-center justify-center text-center">
      <p class="text-xs font-semibold uppercase tracking-[0.3em] text-brand-600">Certificado de conclusão</p>
      <p class="mt-6 text-sm text-slate-500">Certificamos que</p>
      <h1 class="mt-2 text-4xl font-bold tracking-tight">${esc(name)}</h1>
      <p class="mt-4 max-w-2xl text-sm text-slate-600">concluiu com aproveitamento o curso <strong class="text-slate-900">${esc(z.title)}</strong>${z.course_code ? ` (${esc(z.course_code)})` : ''}${z.workload_hours ? `, com carga horária de ${z.workload_hours} hora(s)` : ''}${z.score != null ? `, obtendo nota final de ${Math.round(z.score)}%` : ''}.</p>
      <p class="mt-6 text-sm text-slate-500">Emitido em ${d(z.issued_at)}${z.expires_at ? ` · válido até ${d(z.expires_at)}` : ''}</p>
    </div>
    <div class="flex items-end justify-between text-[11px] text-slate-500"><span>Código de validação: <strong class="font-mono text-slate-800">${esc(z.code)}</strong></span><span>${esc(BASE_URL.replace(/^https?:\/\//, ''))}/cert/${esc(z.code)}</span></div>
  </div>
</article></body></html>`;
}
module.exports = { certificateHtml };
