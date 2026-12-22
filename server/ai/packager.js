// Converte um roteiro (outline JSON) em pacote SCORM 1.2 ou 2004 4ª ed. multi-SCO.
const AdmZip = require('adm-zip');

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const xesc = (s) => esc(s).replace(/'/g, '&apos;');

function md(s) {
  const lines = String(s || '').split(/\r?\n/);
  let out = '', list = false;
  const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/_(.+?)_/g, '<em>$1</em>').replace(/`(.+?)`/g, '<code>$1</code>');
  for (const l of lines) {
    if (/^\s*[-*]\s+/.test(l)) { if (!list) { out += '<ul>'; list = true; } out += '<li>' + inline(l.replace(/^\s*[-*]\s+/, '')) + '</li>'; continue; }
    if (list) { out += '</ul>'; list = false; }
    if (/^###?\s+/.test(l)) out += '<h3>' + inline(l.replace(/^#+\s+/, '')) + '</h3>';
    else if (l.trim()) out += '<p>' + inline(l) + '</p>';
  }
  if (list) out += '</ul>';
  return out;
}

const CSS = (theme) => `:root{--p:${theme.primary || '#1f3a52'};--a:${theme.accent || '#5cb85c'};--bg:#f6f8fb;--t:#1c2632;--m:#5e6b78}
*{box-sizing:border-box}body{margin:0;font-family:Inter,system-ui,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--t);line-height:1.6}
.wrap{max-width:860px;margin:0 auto;padding:28px 22px 90px}
.hero{background:var(--p);color:#fff;padding:34px 26px;border-radius:14px;margin-bottom:22px}
.hero small{opacity:.8;text-transform:uppercase;letter-spacing:.08em;font-size:12px}.hero h1{margin:6px 0 8px;font-size:28px;line-height:1.25}.hero p{margin:0;opacity:.9}
.card{background:#fff;border-radius:12px;padding:24px 26px;margin:0 0 18px;box-shadow:0 1px 3px rgba(16,24,40,.06);display:none}
.card.on{display:block;animation:in .35s ease}@keyframes in{from{opacity:0;transform:translateY(8px)}to{opacity:1}}
.card h2{margin-top:0;color:var(--p)}.kp{background:#f0f6ff;border-left:4px solid var(--p);padding:12px 16px;border-radius:8px;margin-top:14px}
.kp b{display:block;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--p);margin-bottom:4px}
.ex{background:#fff8e6;border-left:4px solid #e0a100;padding:12px 16px;border-radius:8px;margin-top:12px}
.q{margin:18px 0;padding:16px;border:1px solid #e3e8ee;border-radius:10px}.q p{margin:0 0 10px;font-weight:600}
.q label{display:flex;gap:10px;padding:8px 10px;border-radius:8px;cursor:pointer}.q label:hover{background:#f4f7fa}
.q.ok{border-color:#2e9d57;background:#f1fbf4}.q.bad{border-color:#d0453a;background:#fdf3f2}.q .fb{font-size:14px;color:var(--m);margin-top:8px;display:none}.q.ok .fb,.q.bad .fb{display:block}
.nav{position:fixed;left:0;right:0;bottom:0;background:#fff;border-top:1px solid #e3e8ee;display:flex;align-items:center;gap:12px;padding:12px 18px}
.nav .bar{flex:1;height:6px;background:#e9eef3;border-radius:3px;overflow:hidden}.nav .bar i{display:block;height:100%;background:var(--a);width:0;transition:width .3s}
button{font:inherit;border:0;border-radius:8px;padding:10px 18px;cursor:pointer;background:#e9eef3;color:var(--t)}button.p{background:var(--p);color:#fff}button:disabled{opacity:.4;cursor:default}
.result{font-size:20px;font-weight:700}.pass{color:#2e9d57}.fail{color:#d0453a}`;

// Wrapper SCORM compatível com 1.2 e 2004 (procura a API na hierarquia de janelas)
const SCORM_JS = `(function(){
var api=null,v=null,start=Date.now(),done=false;
function find(w){for(var i=0;w&&i<10;i++){if(w.API_1484_11){v='2004';return w.API_1484_11}if(w.API){v='12';return w.API}if(w.parent===w)break;w=w.parent}return null}
api=find(window)||(window.opener&&find(window.opener));
function g(k){if(!api)return'';return v==='12'?api.LMSGetValue(k):api.GetValue(k)}
function s(k,val){if(!api)return;v==='12'?api.LMSSetValue(k,String(val)):api.SetValue(k,String(val))}
function c(){if(api)v==='12'?api.LMSCommit(''):api.Commit('')}
function t(sec){if(v==='12'){var h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),x=(sec%60).toFixed(2);return('000'+h).slice(-4)+':'+('0'+m).slice(-2)+':'+(x<10?'0':'')+x}return'PT'+sec.toFixed(2)+'S'}
var S={version:function(){return v},init:function(){if(!api)return false;var r=v==='12'?api.LMSInitialize(''):api.Initialize('');
 if(v==='12'){var st=g('cmi.core.lesson_status');if(st==='not attempted'||st==='')s('cmi.core.lesson_status','incomplete')}else{if(g('cmi.completion_status')!=='completed')s('cmi.completion_status','incomplete')}c();return r},
 get:g,set:s,commit:c,
 location:function(x){if(x===undefined)return g(v==='12'?'cmi.core.lesson_location':'cmi.location');s(v==='12'?'cmi.core.lesson_location':'cmi.location',x);c()},
 suspend:function(x){if(x===undefined)return g('cmi.suspend_data');s('cmi.suspend_data',x)},
 complete:function(){if(v==='12'){var st=g('cmi.core.lesson_status');if(st!=='passed'&&st!=='failed')s('cmi.core.lesson_status','completed')}else s('cmi.completion_status','completed');c()},
 score:function(pct,pass){if(v==='12'){s('cmi.core.score.min',0);s('cmi.core.score.max',100);s('cmi.core.score.raw',Math.round(pct));s('cmi.core.lesson_status',pass?'passed':'failed')}else{s('cmi.score.min',0);s('cmi.score.max',100);s('cmi.score.raw',Math.round(pct));s('cmi.score.scaled',(pct/100).toFixed(2));s('cmi.success_status',pass?'passed':'failed');s('cmi.completion_status','completed')}c()},
 interaction:function(i,id,resp,correct,ok){var p='cmi.interactions.'+i+'.';s(p+'id',id);s(p+'type','choice');s(p+(v==='12'?'student_response':'learner_response'),resp);s(p+'correct_responses.0.pattern',correct);s(p+'result',ok?(v==='12'?'correct':'correct'):(v==='12'?'wrong':'incorrect'));if(v!=='12')s(p+'timestamp',new Date().toISOString().slice(0,19))},
 finish:function(){if(done||!api)return;done=true;var sec=(Date.now()-start)/1000;s(v==='12'?'cmi.core.session_time':'cmi.session_time',t(sec));
  var comp=v==='12'?g('cmi.core.lesson_status'):g('cmi.completion_status');var fin=/completed|passed|failed/.test(comp);
  s(v==='12'?'cmi.core.exit':'cmi.exit',fin?(v==='12'?'':'normal'):'suspend');c();v==='12'?api.LMSFinish(''):api.Terminate('')}};
window.SCORM=S;window.addEventListener('pagehide',S.finish);window.addEventListener('beforeunload',S.finish);
})();`;

// Lógica da página do módulo: seções paginadas + quiz com nota
const PAGE_JS = `(function(){
var cards=[].slice.call(document.querySelectorAll('.card:not(#end)')),i=0,D=window.__MOD__;
SCORM.init();var loc=parseInt(SCORM.location()||'0',10);if(!isNaN(loc)&&loc<cards.length)i=loc;
var prev=document.getElementById('prev'),next=document.getElementById('next'),bar=document.querySelector('.bar i');
function show(){cards.forEach(function(c,k){c.classList.toggle('on',k===i)});prev.disabled=i===0;var last=i===cards.length-1;
 next.textContent=last?(D.hasQuiz?'Enviar respostas':'Concluir'):'Avançar';bar.style.width=Math.round((i+1)/cards.length*100)+'%';
 SCORM.location(String(i));window.scrollTo(0,0);if(last&&!D.hasQuiz)SCORM.complete();}
prev.onclick=function(){if(i>0){i--;show()}};
next.onclick=function(){if(i<cards.length-1){i++;show();return}
 if(D.hasQuiz&&!D.graded){grade();return} SCORM.finish();cards.forEach(function(c){c.classList.remove('on')});document.getElementById('end').classList.add('on');next.disabled=true;prev.disabled=true};
function grade(){var qs=[].slice.call(document.querySelectorAll('.q')),ok=0,miss=false;
 qs.forEach(function(q){if(!q.querySelector('input:checked'))miss=true});if(miss){alert('Responda todas as questões antes de enviar.');return}
 qs.forEach(function(q,k){var sel=q.querySelector('input:checked'),c=q.dataset.c,r=sel.value===c;if(r)ok++;q.classList.add(r?'ok':'bad');
  [].forEach.call(q.querySelectorAll('input'),function(x){x.disabled=true});SCORM.interaction(k,q.dataset.id,sel.value,c,r)});
 var pct=ok/qs.length*100,pass=pct>=D.mastery;D.graded=true;SCORM.score(pct,pass);
 var r=document.getElementById('res');r.innerHTML='<span class="result '+(pass?'pass':'fail')+'">'+Math.round(pct)+'% — '+(pass?'Aprovado':'Não atingiu a nota mínima ('+D.mastery+'%)')+'</span>'+(pass?'':' <button id="retry">Tentar novamente</button>');
 var rt=document.getElementById('retry');if(rt)rt.onclick=function(){location.reload()};next.textContent='Finalizar';}
show();})();`;

function quizHtml(list, prefix) {
  return list.map((q, k) => `<div class="q" data-c="${k}_${q.correct}" data-id="${prefix}_q${k + 1}"><p>${k + 1}. ${esc(q.question)}</p>${(q.options || []).map((o, j) =>
    `<label><input type="radio" name="${prefix}q${k}" value="${k}_${j}"> <span>${esc(o)}</span></label>`).join('')}<div class="fb">${esc(q.explanation || '')}</div></div>`).join('');
}

function modulePage(outline, mod, i, theme, mastery) {
  const quiz = mod.quiz || [];
  const cards = [
    `<div class="card"><h2>Visão geral</h2>${md(mod.summary)}${i === 0 && outline.objectives?.length ? '<div class="kp"><b>Objetivos do treinamento</b><ul>' + outline.objectives.map((o) => '<li>' + esc(o) + '</li>').join('') + '</ul></div>' : ''}</div>`,
    ...(mod.sections || []).map((s) => `<div class="card"><h2>${esc(s.heading)}</h2>${md(s.body)}${s.keyPoints?.length ? '<div class="kp"><b>Pontos-chave</b><ul>' + s.keyPoints.map((k) => '<li>' + esc(k) + '</li>').join('') + '</ul></div>' : ''}${s.example ? '<div class="ex"><b>Exemplo</b> ' + md(s.example) + '</div>' : ''}</div>`),
  ];
  if (quiz.length) cards.push(`<div class="card"><h2>Verificação de aprendizagem</h2><p>Nota mínima: ${mastery}%</p>${quizHtml(quiz, 'm' + (i + 1))}<div id="res"></div></div>`);
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(mod.title)}</title>
<link rel="stylesheet" href="../shared/style.css"></head><body><div class="wrap">
<div class="hero"><small>${esc(outline.title)}${theme.client ? ' · ' + esc(theme.client) : ''}</small><h1>${esc(mod.title)}</h1></div>
${cards.join('\n')}
<div class="card" id="end"><h2>Módulo finalizado ✔</h2><p>Seu progresso foi registrado. Use a navegação do curso para seguir.</p></div>
</div><div class="nav"><button id="prev">Voltar</button><div class="bar"><i></i></div><button class="p" id="next">Avançar</button></div>
<script src="../shared/scorm.js"></script><script>window.__MOD__=${JSON.stringify({ hasQuiz: !!quiz.length, mastery }).replace(/</g, '\\u003c')}</script><script src="../shared/page.js"></script></body></html>`;
}

function manifest12(outline, ids, mastery) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${ids.manifest}" version="1.0" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd http://www.imsglobal.org/xsd/imsmd_rootv1p2p1 imsmd_rootv1p2p1.xsd http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
<metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
<organizations default="ORG1"><organization identifier="ORG1"><title>${xesc(outline.title)}</title>
${ids.items.map((it) => `<item identifier="${it.item}" identifierref="${it.res}" isvisible="true"><title>${xesc(it.title)}</title>${it.quiz ? `<adlcp:masteryscore>${mastery}</adlcp:masteryscore>` : ''}</item>`).join('\n')}
</organization></organizations>
<resources>
${ids.items.map((it) => `<resource identifier="${it.res}" type="webcontent" adlcp:scormtype="sco" href="${it.href}"><file href="${it.href}"/><dependency identifierref="SHARED"/></resource>`).join('\n')}
<resource identifier="SHARED" type="webcontent" adlcp:scormtype="asset"><file href="shared/style.css"/><file href="shared/scorm.js"/><file href="shared/page.js"/></resource>
</resources></manifest>`;
}

function manifest2004(outline, ids) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${ids.manifest}" version="1" xmlns="http://www.imsglobal.org/xsd/imscp_v1p1" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_v1p3" xmlns:adlseq="http://www.adlnet.org/xsd/adlseq_v1p3" xmlns:adlnav="http://www.adlnet.org/xsd/adlnav_v1p3" xmlns:imsss="http://www.imsglobal.org/xsd/imsss" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.imsglobal.org/xsd/imscp_v1p1 imscp_v1p1.xsd http://www.adlnet.org/xsd/adlcp_v1p3 adlcp_v1p3.xsd http://www.adlnet.org/xsd/adlseq_v1p3 adlseq_v1p3.xsd http://www.adlnet.org/xsd/adlnav_v1p3 adlnav_v1p3.xsd http://www.imsglobal.org/xsd/imsss imsss_v1p0.xsd">
<metadata><schema>ADL SCORM</schema><schemaversion>2004 4th Edition</schemaversion></metadata>
<organizations default="ORG1"><organization identifier="ORG1"><title>${xesc(outline.title)}</title>
${ids.items.map((it) => `<item identifier="${it.item}" identifierref="${it.res}"><title>${xesc(it.title)}</title></item>`).join('\n')}
<imsss:sequencing><imsss:controlMode choice="true" flow="true"/></imsss:sequencing>
</organization></organizations>
<resources>
${ids.items.map((it) => `<resource identifier="${it.res}" type="webcontent" adlcp:scormType="sco" href="${it.href}"><file href="${it.href}"/><dependency identifierref="SHARED"/></resource>`).join('\n')}
<resource identifier="SHARED" type="webcontent" adlcp:scormType="asset"><file href="shared/style.css"/><file href="shared/scorm.js"/><file href="shared/page.js"/></resource>
</resources></manifest>`;
}

function buildPackage(outline, opts = {}) {
  const standard = opts.standard || 'scorm12';
  const mastery = Number(opts.mastery ?? 70);
  const theme = { primary: opts.primary, accent: opts.accent, client: opts.client };
  const zip = new AdmZip();
  const mods = [...(outline.modules || [])];
  if (outline.finalAssessment?.length) mods.push({ title: 'Avaliação final', summary: 'Responda às questões para concluir o treinamento.', sections: [], quiz: outline.finalAssessment });
  const ids = { manifest: 'MANIFEST_' + Date.now(), items: [] };
  mods.forEach((m, i) => {
    const href = `modules/m${i + 1}.html`;
    zip.addFile(href, Buffer.from(modulePage(outline, m, i, theme, mastery)));
    ids.items.push({ item: `ITEM_${i + 1}`, res: `RES_${i + 1}`, href, title: m.title, quiz: !!(m.quiz && m.quiz.length) });
  });
  zip.addFile('shared/style.css', Buffer.from(CSS(theme)));
  zip.addFile('shared/scorm.js', Buffer.from(SCORM_JS));
  zip.addFile('shared/page.js', Buffer.from(PAGE_JS));
  zip.addFile('imsmanifest.xml', Buffer.from(standard === 'scorm2004' ? manifest2004(outline, ids) : manifest12(outline, ids, mastery)));
  return zip.toBuffer();
}

module.exports = { buildPackage };
