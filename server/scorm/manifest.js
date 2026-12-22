// Parser de pacotes: SCORM 1.2, SCORM 2004 (2ª/3ª/4ª ed.), xAPI (tincan.xml) e cmi5 (cmi5.xml).
const fs = require('fs');
const path = require('path');
const { XMLParser } = require('fast-xml-parser');

const parser = new XMLParser({
  ignoreAttributes: false, attributeNamePrefix: '@', removeNSPrefix: true,
  isArray: (name) => ['organization', 'item', 'resource', 'file', 'dependency', 'activity', 'au', 'block', 'objective'].includes(name),
});
const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const text = (v) => (v == null ? '' : typeof v === 'object' ? (v['#text'] ?? v.langstring?.['#text'] ?? v.langstring ?? v.string?.['#text'] ?? '') : String(v));

function joinHref(...parts) {
  return parts.filter(Boolean).join('/').replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\.\//, '');
}

function parseScormManifest(xml, warnings) {
  const doc = parser.parse(xml);
  const m = doc.manifest;
  if (!m) throw new Error('imsmanifest.xml inválido: elemento <manifest> ausente');
  const schemaversion = String(m.metadata?.schemaversion ?? '').trim();
  let standard = 'scorm12';
  if (/2004|CAM 1\.3/i.test(schemaversion)) standard = 'scorm2004';
  else if (!schemaversion) {
    if (/adlcp_v1p3|imsss/.test(xml)) standard = 'scorm2004';
    warnings.push('schemaversion ausente; padrão inferido: ' + standard);
  }
  const manifestBase = m['@base'] || '';
  const resourcesBase = m.resources?.['@base'] || '';
  const resources = {};
  for (const r of arr(m.resources?.resource)) {
    resources[r['@identifier']] = {
      id: r['@identifier'],
      href: r['@href'] ? joinHref(manifestBase, resourcesBase, r['@base'], r['@href']) : null,
      scormType: (r['@scormType'] || r['@scormtype'] || 'sco').toLowerCase(),
    };
  }
  const orgs = arr(m.organizations?.organization);
  const defaultOrgId = m.organizations?.['@default'];
  const org = orgs.find((o) => o['@identifier'] === defaultOrgId) || orgs[0];
  if (!org) throw new Error('Nenhuma <organization> encontrada no manifesto');

  const scos = [];
  function walk(item, depth) {
    const res = item['@identifierref'] ? resources[item['@identifierref']] : null;
    const node = {
      id: item['@identifier'], title: text(item.title) || item['@identifier'], depth,
      visible: item['@isvisible'] !== 'false', children: [],
    };
    if (res) {
      if (!res.href) warnings.push(`Recurso ${res.id} sem href`);
      const params = item['@parameters'] || '';
      node.href = res.href ? res.href + (params ? (params.startsWith('?') || params.startsWith('#') ? params : '?' + params) : '') : null;
      node.scormType = res.scormType;
      node.launchData = text(item.dataFromLMS ?? item.datafromlms);
      node.masteryScore = item.masteryscore != null ? Number(item.masteryscore) : null;
      node.maxTimeAllowed = text(item.maxtimeallowed);
      node.completionThreshold = item.completionThreshold != null ? Number(text(item.completionThreshold) || item.completionThreshold['@minProgressMeasure'] || 1) : null;
      const pass = item.sequencing?.objectives?.primaryObjective;
      if (pass?.['@satisfiedByMeasure'] === 'true') node.scaledPassingScore = Number(pass.minNormalizedMeasure ?? 1);
      scos.push(node);
    }
    for (const c of arr(item.item)) node.children.push(walk(c, depth + 1));
    return node;
  }
  const tree = { id: org['@identifier'], title: text(org.title), children: arr(org.item).map((i) => walk(i, 0)) };
  if (!scos.length) throw new Error('Nenhum SCO/asset lançável encontrado no manifesto');
  const title = tree.title || text(m.metadata?.lom?.general?.title) || 'Curso sem título';
  return { standard, schemaversion, title, tree, scos: scos.map(({ children, ...s }) => s) };
}

function parseTincan(xml) {
  const doc = parser.parse(xml);
  const acts = arr(doc.tincan?.activities?.activity);
  const main = acts.find((a) => a.launch) || acts[0];
  if (!main) throw new Error('tincan.xml sem atividades');
  const title = text(main.name) || 'Curso xAPI';
  const href = text(main.launch);
  return {
    standard: 'xapi', schemaversion: 'xAPI', title, activityId: main['@id'],
    tree: { id: 'root', title, children: [{ id: main['@id'], title, href, depth: 0, children: [] }] },
    scos: [{ id: main['@id'], title, href, depth: 0, scormType: 'xapi' }],
  };
}

function parseCmi5(xml) {
  const doc = parser.parse(xml);
  const cs = doc.courseStructure;
  const title = text(cs.course?.title) || 'Curso cmi5';
  const aus = [];
  const walk = (node, depth) => {
    const out = [];
    for (const au of arr(node.au)) {
      const n = { id: au['@id'], title: text(au.title) || au['@id'], href: text(au.url), depth, children: [], scormType: 'cmi5',
        moveOn: au['@moveOn'] || 'NotApplicable', masteryScore: au['@masteryScore'] ? Number(au['@masteryScore']) : null };
      aus.push(n); out.push(n);
    }
    for (const b of arr(node.block)) out.push({ id: b['@id'], title: text(b.title), depth, children: walk(b, depth + 1) });
    return out;
  };
  const children = walk(cs, 0);
  return { standard: 'cmi5', schemaversion: 'cmi5', title, courseActivityId: cs.course?.['@id'], tree: { id: 'root', title, children }, scos: aus.map(({ children, ...s }) => s) };
}

// Procura o manifesto (pode estar numa subpasta quando o zip foi compactado com pasta raiz)
function findRoot(dir) {
  const candidates = ['imsmanifest.xml', 'cmi5.xml', 'tincan.xml'];
  for (const c of candidates) if (fs.existsSync(path.join(dir, c))) return { root: dir, file: c };
  const subs = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('__MACOSX'));
  if (subs.length === 1) return findRoot(path.join(dir, subs[0].name));
  return null;
}

function parsePackage(dir) {
  const warnings = [];
  const found = findRoot(dir);
  if (!found) throw new Error('Pacote não reconhecido: imsmanifest.xml, cmi5.xml ou tincan.xml não encontrado');
  const xml = fs.readFileSync(path.join(found.root, found.file), 'utf8');
  let result;
  if (found.file === 'imsmanifest.xml') result = parseScormManifest(xml, warnings);
  else if (found.file === 'cmi5.xml') result = parseCmi5(xml);
  else result = parseTincan(xml);
  const prefix = path.relative(dir, found.root).replace(/\\/g, '/');
  for (const s of result.scos) {
    if (s.href && !/^https?:/i.test(s.href)) {
      const file = s.href.split(/[?#]/)[0];
      if (!fs.existsSync(path.join(found.root, decodeURIComponent(file)))) warnings.push(`Arquivo de lançamento não encontrado: ${file}`);
      if (prefix) s.href = prefix + '/' + s.href;
    }
  }
  const fix = (n) => { if (n.href && prefix && !n.href.startsWith(prefix + '/') && !/^https?:/i.test(n.href)) n.href = prefix + '/' + n.href; (n.children || []).forEach(fix); };
  result.tree.children.forEach(fix);
  result.manifestFile = (prefix ? prefix + '/' : '') + found.file;
  result.warnings = warnings;
  return result;
}

module.exports = { parsePackage };
