// Normalização de status por SCO e rollup do curso (SCORM 1.2 / 2004 / xAPI / cmi5).

function parse12Time(t) {
  const m = /^(\d{2,4}):(\d{2}):(\d{2})(\.\d{1,2})?$/.exec(String(t || '').trim());
  if (!m) return 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + (m[4] ? Number(m[4]) : 0);
}
function parseIsoDuration(t) {
  const m = /^P(?:(\d+(?:\.\d+)?)Y)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(String(t || '').trim());
  if (!m) return 0;
  const [, y, mo, d, h, mi, s] = m.map((x) => Number(x || 0));
  return y * 31536000 + mo * 2592000 + d * 86400 + h * 3600 + mi * 60 + s;
}
function to12Time(sec) {
  sec = Math.max(0, sec || 0);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return `${String(h).padStart(4, '0')}:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
}
function toIsoDuration(sec) {
  sec = Math.max(0, sec || 0);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round((sec % 60) * 100) / 100;
  return `PT${h}H${m}M${s}S`;
}

function normalizeSco(standard, sco, data = {}) {
  const cmi = data.cmi || {};
  let completion = 'unknown', success = 'unknown', score = null;
  if (standard === 'scorm12') {
    let st = cmi['cmi.core.lesson_status'] || 'not attempted';
    const raw = cmi['cmi.core.score.raw'];
    if (raw !== undefined && raw !== '') {
      const max = Number(cmi['cmi.core.score.max'] || 100), min = Number(cmi['cmi.core.score.min'] || 0);
      score = max > min ? ((Number(raw) - min) / (max - min)) * 100 : Number(raw);
      if (sco?.masteryScore != null && (cmi['cmi.core.credit'] || 'credit') === 'credit' && ['completed', 'incomplete', 'browsed'].includes(st) && data.terminated) {
        st = Number(raw) >= sco.masteryScore ? 'passed' : 'failed';
      }
    }
    if (st === 'passed') { completion = 'completed'; success = 'passed'; }
    else if (st === 'failed') { completion = 'completed'; success = 'failed'; }
    else if (st === 'completed') completion = 'completed';
    else if (st === 'incomplete' || st === 'browsed') completion = 'incomplete';
    else if (data.attempted) completion = 'incomplete';
  } else if (standard === 'scorm2004') {
    let cs = cmi['cmi.completion_status'] || 'unknown';
    let ss = cmi['cmi.success_status'] || 'unknown';
    const pm = cmi['cmi.progress_measure'];
    if (sco?.completionThreshold != null && pm !== undefined && pm !== '') cs = Number(pm) >= sco.completionThreshold ? 'completed' : 'incomplete';
    const scaled = cmi['cmi.score.scaled'];
    if (scaled !== undefined && scaled !== '') {
      score = Number(scaled) * 100;
      if (sco?.scaledPassingScore != null) ss = Number(scaled) >= sco.scaledPassingScore ? 'passed' : 'failed';
    } else if (cmi['cmi.score.raw'] !== undefined && cmi['cmi.score.raw'] !== '') {
      const max = Number(cmi['cmi.score.max'] || 100), min = Number(cmi['cmi.score.min'] || 0);
      score = max > min ? ((Number(cmi['cmi.score.raw']) - min) / (max - min)) * 100 : Number(cmi['cmi.score.raw']);
    }
    completion = cs === 'completed' ? 'completed' : cs === 'incomplete' || (cs === 'unknown' && data.attempted) ? 'incomplete' : cs === 'not attempted' ? 'unknown' : cs;
    if (completion === 'not attempted') completion = 'unknown';
    success = ss === 'passed' || ss === 'failed' ? ss : 'unknown';
  } else {
    // xAPI / cmi5: estado derivado dos statements recebidos pelo LRS
    completion = data.completion || (data.attempted ? 'incomplete' : 'unknown');
    success = data.success || 'unknown';
    score = data.score ?? null;
  }
  if (score != null) score = Math.round(Math.max(0, Math.min(100, score)) * 100) / 100;
  return { completion, success, score };
}

function rollup(course, runtime) {
  const scos = course.structure.scos.filter((s) => s.scormType !== 'asset');
  const statuses = scos.map((s) => normalizeSco(course.standard, s, runtime[s.id]));
  const assets = course.structure.scos.filter((s) => s.scormType === 'asset');
  const allAssetsSeen = assets.every((a) => runtime[a.id]?.attempted);
  let completion = 'unknown';
  const consider = statuses.length ? statuses : assets.map((a) => ({ completion: runtime[a.id]?.attempted ? 'completed' : 'unknown' }));
  if (consider.length && consider.every((s) => s.completion === 'completed') && (statuses.length ? true : allAssetsSeen)) completion = 'completed';
  else if (consider.some((s) => s.completion !== 'unknown') || Object.keys(runtime).length) completion = 'incomplete';
  let success = 'unknown';
  if (statuses.some((s) => s.success === 'failed')) success = 'failed';
  else if (statuses.length && statuses.every((s) => s.success === 'passed')) success = 'passed';
  else if (statuses.some((s) => s.success === 'passed') && statuses.filter((s) => s.success !== 'unknown').length === statuses.filter((s) => s.success !== 'unknown' || s.completion === 'completed').length && completion === 'completed') success = 'passed';
  const scored = statuses.filter((s) => s.score != null);
  const score = scored.length ? Math.round((scored.reduce((a, s) => a + s.score, 0) / scored.length) * 100) / 100 : null;
  const totalSeconds = Object.values(runtime).reduce((a, r) => a + (r.totalSeconds || 0), 0);
  return { completion, success, score, totalSeconds, perSco: Object.fromEntries(scos.map((s, i) => [s.id, statuses[i]])) };
}


// Rollup do curso (v2): aulas de vários tipos, aulas obrigatórias, nota mínima e origem da conclusão.
// lessons: [{ id, type, standard, sco, required }]; course: { passing_score, completion_source }
const SCORM_TYPES = ['scorm12', 'scorm2004', 'cmi5', 'xapi'];
function lessonStatus(course, lesson, data) {
  if (!data) return { completion: 'unknown', success: 'unknown', score: null, attempted: false };
  let st;
  if (SCORM_TYPES.includes(lesson.type)) {
    if (lesson.sco?.scormType === 'asset') st = { completion: data.attempted ? 'completed' : 'unknown', success: 'unknown', score: null };
    else st = normalizeSco(lesson.type === 'scorm12' || lesson.type === 'scorm2004' ? lesson.type : lesson.type, lesson.sco || {}, data);
  } else {
    st = { completion: data.completion || (data.attempted ? 'incomplete' : 'unknown'), success: data.success || 'unknown', score: data.score ?? null };
  }
  if (course.completion_source === 'lms' && data.attempted && !['quiz', 'task'].includes(lesson.type)) st.completion = 'completed';
  if (data.override) Object.assign(st, Object.fromEntries(Object.entries(data.override).filter(([, v]) => v !== undefined && v !== null)));
  if (st.score != null) st.score = Math.round(Math.max(0, Math.min(100, Number(st.score))) * 100) / 100;
  return { ...st, attempted: !!data.attempted, pending: !!data.pending };
}
function courseRollup(course, lessons, runtime) {
  const per = {};
  for (const l of lessons) per[l.id] = lessonStatus(course, l, runtime[l.id]);
  const required = lessons.filter((l) => l.required !== 0 && l.required !== false);
  const req = required.length ? required : lessons;
  const done = req.filter((l) => per[l.id].completion === 'completed').length;
  let completion = 'unknown';
  if (req.length && done === req.length) completion = 'completed';
  else if (lessons.some((l) => per[l.id].attempted || per[l.id].completion !== 'unknown')) completion = 'incomplete';
  const scored = lessons.map((l) => per[l.id]).filter((s) => s.score != null);
  const score = scored.length ? Math.round((scored.reduce((a, s) => a + s.score, 0) / scored.length) * 100) / 100 : null;
  const passing = Number(course.passing_score ?? 80);
  let success = 'unknown';
  const states = lessons.map((l) => per[l.id].success);
  if (completion === 'completed') {
    if (score != null) success = score >= passing ? 'passed' : 'failed';
    else success = states.includes('failed') ? 'failed' : states.includes('passed') ? 'passed' : 'unknown';
  } else if (states.includes('failed') && !lessons.some((l) => per[l.id].pending)) success = 'unknown';
  const totalSeconds = Object.values(runtime || {}).reduce((a, r) => a + (r?.totalSeconds || 0), 0);
  const progress = req.length ? Math.round((done / req.length) * 100) : 0;
  return { completion, success, score, totalSeconds, progress, perSco: per, perLesson: per, lessonsDone: done, lessonsTotal: req.length };
}

module.exports = { parse12Time, parseIsoDuration, to12Time, toIsoDuration, normalizeSco, rollup, courseRollup, lessonStatus, SCORM_TYPES };
