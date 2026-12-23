// Conversão SCORM → xAPI e gravação de statements no LRS interno.
const crypto = require('crypto');
const { one, exec, nowIso, BASE_URL, learnerName } = require('./core');

async function storeStatement(appId, s) {
  s.id = s.id || crypto.randomUUID(); s.stored = nowIso(); s.timestamp = s.timestamp || s.stored;
  await exec('INSERT INTO scorm_statements (id,app_id,actor,verb,object,body) VALUES (?,?,?,?,?,?) ON CONFLICT (id) DO NOTHING', s.id, appId, JSON.stringify(s.actor || {}), s.verb?.id || '', s.object?.id || '', JSON.stringify(s));
  return s.id;
}
async function emitStatement(appId, learner, verb, course, extra = {}) {
  const app = await one('SELECT * FROM scorm_apps WHERE id=?', appId);
  if (app && !app.xapi_conversion) return;
  await storeStatement(appId, {
    id: crypto.randomUUID(), timestamp: nowIso(),
    actor: { objectType: 'Agent', name: learnerName(learner), mbox: 'mailto:' + learner.email },
    verb: { id: 'http://adlnet.gov/expapi/verbs/' + verb, display: { 'en-US': verb } },
    object: { objectType: 'Activity', id: `${BASE_URL}/courses/${course.id}`, definition: { name: { 'pt-BR': course.title }, type: 'http://adlnet.gov/expapi/activities/course' } },
    ...extra,
  });
}
module.exports = { storeStatement, emitStatement };
