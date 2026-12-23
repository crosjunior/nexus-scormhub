// Página launch.html do pacote de dispatch (roda no LMS do cliente e repassa status/nota)
const { esc } = require('./core');

function dispatchLaunchHtml(target, title) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>html,body,iframe{margin:0;width:100%;height:100%;border:0}</style></head><body>
<iframe id="f" allow="autoplay; fullscreen" allowfullscreen></iframe>
<script>
(function(){var api=null,v=null,origin=new URL(${JSON.stringify(target)}).origin,fin=false;
function find(w){for(var i=0;w&&i<12;i++){if(w.API_1484_11){v='2004';return w.API_1484_11}if(w.API){v='12';return w.API}if(w.parent===w)break;w=w.parent}return null}
api=find(window.parent)||(window.opener&&find(window.opener));
function g(k){return api?(v==='12'?api.LMSGetValue(k):api.GetValue(k)):''}function s(k,x){if(api)v==='12'?api.LMSSetValue(k,String(x)):api.SetValue(k,String(x))}
function c(){if(api)v==='12'?api.LMSCommit(''):api.Commit('')}
if(api){v==='12'?api.LMSInitialize(''):api.Initialize('')}
var lid=g(v==='12'?'cmi.core.student_id':'cmi.learner_id')||'anonimo',ln=g(v==='12'?'cmi.core.student_name':'cmi.learner_name')||'';
document.getElementById('f').src=${JSON.stringify(target)}+'&learner_id='+encodeURIComponent(lid)+'&learner_name='+encodeURIComponent(ln);
var start=Date.now();
window.addEventListener('message',function(e){if(e.origin!==origin||!e.data||e.data.type!=='scormhub:rollup')return;var r=e.data.rollup;
 if(v==='12'){if(r.score!=null){s('cmi.core.score.raw',Math.round(r.score));s('cmi.core.score.min',0);s('cmi.core.score.max',100)}
  s('cmi.core.lesson_status',r.success==='passed'?'passed':r.success==='failed'?'failed':r.completion==='completed'?'completed':'incomplete')}
 else{if(r.score!=null){s('cmi.score.scaled',(r.score/100).toFixed(2));s('cmi.score.raw',Math.round(r.score))}
  s('cmi.completion_status',r.completion==='completed'?'completed':'incomplete');if(r.success!=='unknown')s('cmi.success_status',r.success)}c()});
function finish(){if(fin||!api)return;fin=true;var sec=(Date.now()-start)/1000;
 if(v==='12'){var h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),x=(sec%60).toFixed(2);s('cmi.core.session_time',('000'+h).slice(-4)+':'+('0'+m).slice(-2)+':'+(x<10?'0':'')+x);s('cmi.core.exit','suspend');c();api.LMSFinish('')}
 else{s('cmi.session_time','PT'+sec.toFixed(2)+'S');s('cmi.exit','suspend');c();api.Terminate('')}}
window.addEventListener('pagehide',finish);window.addEventListener('beforeunload',finish);})();
</script></body></html>`;
}

module.exports = { dispatchLaunchHtml };
