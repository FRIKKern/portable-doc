// SPDX-License-Identifier: Apache-2.0
// fromPom: a Maven pom.xml as a project reference doc. Text only: Maven never runs, no parent, module
// or repository is read or fetched, and ${properties} stay as written. docbook-import.js's xmlTree
// reads the XML: the DOCTYPE is never read and only the five XML entities are decoded. Written, under
// "name (groupId:artifactId:version)" (groupId and version from the parent when not given):
//   the description        the intro
//   a facts table          packaging, parent, url, licenses, Java release
//   # Properties           property and value
//   # Dependencies         ## one table per scope: coordinates, version, optional, exclusions
//   # Dependency management, # Build plugins (coordinates, version, executions), # Repositories
//   # Modules              their paths, never read
//   # Profiles             their ids
// A value whose name holds KEY, TOKEN, SECRET or PASSWORD, and any user or password in a URL, are
// "(hidden)". The parse and every row are drawn from the import's work meter (import-work.js); where it
// runs out the rest is left out, said in a last paragraph and the notice. Nodes are built as text, code
// and links (safeUrl), never read as Markdown, so { } < > in the file stay text.

import { HIDDEN } from './csproj-import.js';
import { xmlTree } from './docbook-import.js';
import { maskedDoc } from './import-mask.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

const CUT = "The rest of this pom.xml was not read: the import's work budget ran out.";
const ROOTS = new Set(['project']);
const SECRET = /key|token|secret|password/i;
const SCOPES = ['compile', 'provided', 'runtime', 'test', 'system', 'import'];
const JAVA = ['maven.compiler.release', 'java.version', 'maven.compiler.target', 'maven.compiler.source'];

// The user and password before each URL's host as (hidden): everything up to the last "@" before the
// next "/", "?" or "#", since a password may hold "@" itself; an "@" in the path, query or fragment stays.
// Each try starts only at a "://" and stops at the next "/", and each repeat ends at one "@" no other repeat
// can take, so a 5 MB value is one pass (a scheme pattern before "://" would retry from every letter).
const hideCredentials = (s) => s.replace(/:\/\/(?:[^/@?#\s;]*@)+/g, `://${HIDDEN}@`);
const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => (value ? [{ type: 'code', value }] : []);
const squash = (s) => s.replace(/\s+/g, ' ').trim();
const textOf = (n) => (typeof n === 'string' ? n : n.kids.map(textOf).join(''));
const els = (n) => (n ? n.kids.filter((k) => typeof k !== 'string') : []);
/** The child at `path` (lower-case element names), or undefined. */
const walk = (n, path) => path.reduce((x, name) => x && els(x).find((k) => k.name === name), n);
const at = (n, ...path) => walk(n, path);
const val = (n, ...path) => {
  const k = walk(n, path);
  return k ? hideCredentials(squash(textOf(k))) : '';
};
const each = (n, path, name) => els(walk(n, path)).filter((k) => name === undefined || k.name === name);
const coords = (n, group = '') => [val(n, 'groupid') || group, val(n, 'artifactid'), val(n, 'type') !== 'jar' && val(n, 'type'), val(n, 'classifier')].filter(Boolean).join(':');
/** A URL as a link when safeUrl takes it and no credential was hidden from it, else its text. */
const link = (n, ...path) => {
  const raw = walk(n, path) ? squash(textOf(walk(n, path))) : '';
  const shown = hideCredentials(raw);
  const href = shown === raw && !raw.includes(HIDDEN) && /^https?:\/\//i.test(raw) ? safeUrl(raw) : null;
  return href ? [{ type: 'link', href, children: t(shown) }] : t(shown);
};

/**
 * A pom.xml's text as { doc, notices } by the rules above, or { doc: null, notices: [], failure } when
 * its root element is not <project>. `limits` the import's limits or its meter. Never throws, reads no
 * file and fetches nothing.
 */
export function fromPom(text, limits) {
  return maskedDoc(read, text, limits, undefined, { units: 'xml' });
}

function read(text, limits) {
  const meter = meterFor(limits);
  let file;
  try {
    file = xmlTree(typeof text === 'string' ? text : '', meter, ROOTS);
  } catch {
    file = { root: null };
  }
  if (file.root !== 'project') {
    const message = file.root ? `not a Maven pom.xml: its root element is <${file.root}>, not <project>` : 'not a Maven pom.xml: it has no <project> element';
    return { doc: null, notices: [], failure: { kind: 'pom', message } };
  }
  const pom = els(file.top)[0];
  const parent = at(pom, 'parent');
  let cutLine = 0;
  // Each row is charged its cells and its bytes on the same meter as the parse; the first one past the
  // budget ends the doc there.
  const take = (list, n, row) => {
    if (cutLine) return;
    const size = row.flat().reduce((sum, x) => sum + (x.value ?? '').length, 0);
    if (meter.spend(row.length * CELL_WORK + size)) list.push(row);
    else cutLine = n.line;
  };
  const rows = (path, name, row) => {
    const out = [];
    for (const n of each(pom, path, name)) take(out, n, row(n));
    return out;
  };

  const intro = [];
  if (val(pom, 'description')) take(intro, at(pom, 'description'), t(val(pom, 'description')));
  const props = rows(['properties'], undefined, (p) => [code(p.as), t(SECRET.test(p.as) && squash(textOf(p)) ? HIDDEN : val(p))]);
  const prop = (name) => props.find((r) => r[0][0]?.value === name)?.[1][0]?.value ?? '';
  const java = JAVA.map(prop).find(Boolean) || val(each(pom, ['build', 'plugins'], 'plugin').find((p) => val(p, 'artifactid') === 'maven-compiler-plugin'), 'configuration', 'release');
  const facts = [];
  for (const [fact, value] of [
    ['Packaging', t(val(pom, 'packaging') || 'jar')],
    ['Parent', parent ? [...code(coords(parent) + (val(parent, 'version') ? `:${val(parent, 'version')}` : '')), ...t(' (not read)')] : []],
    ['URL', link(pom, 'url')],
    ['Licenses', t(each(pom, ['licenses'], 'license').map((l) => val(l, 'name')).filter(Boolean).join(', '))],
    ['Java release', t(java)],
  ]) {
    if (value.length) take(facts, pom, [t(fact), value]);
  }
  const scopes = new Map();
  for (const d of each(pom, ['dependencies'], 'dependency')) {
    const scope = val(d, 'scope') || 'compile';
    if (!scopes.has(scope)) scopes.set(scope, []);
    const exclusions = each(d, ['exclusions'], 'exclusion').map((e) => coords(e)).join(', ');
    take(scopes.get(scope), d, [code(coords(d)), t(val(d, 'version')), t(val(d, 'optional') === 'true' ? 'yes' : ''), code(exclusions)]);
  }
  const managed = rows(['dependencymanagement', 'dependencies'], 'dependency', (d) => [code(coords(d)), t(val(d, 'version')), t(val(d, 'scope'))]);
  const plugins = rows(['build', 'plugins'], 'plugin', (p) => {
    const runs = each(p, ['executions'], 'execution').map((e) => {
      const goals = each(e, ['goals'], 'goal').map((g) => val(g)).join(', ');
      return `${val(e, 'id') || 'default'}${val(e, 'phase') ? ` at ${val(e, 'phase')}` : ''}${goals ? `: ${goals}` : ''}`;
    });
    return [code(coords(p, 'org.apache.maven.plugins')), t(val(p, 'version')), t(runs.join('; '))];
  });
  const repo = (r) => [code(val(r, 'id')), link(r, 'url')];
  const repos = rows(['repositories'], 'repository', repo).concat(rows(['pluginrepositories'], 'pluginrepository', repo));
  for (const kind of ['repository', 'snapshotrepository']) for (const r of each(pom, ['distributionmanagement'], kind)) take(repos, r, [code(val(r, 'id')), link(r, 'url')]);
  const modules = rows(['modules'], 'module', (m) => [...code(val(m)), ...t(' (not read)')]);
  const profiles = rows(['profiles'], 'profile', (p) => code(val(p, 'id') || '(no id)'));

  const blocks = intro.map((content) => ({ type: 'paragraph', content }));
  const table = (heading, head, list, level = 1) => {
    if (!list.length) return;
    if (heading) blocks.push({ type: 'heading', level, content: t(heading) });
    blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: list });
  };
  const items = (heading, list) => list.length && blocks.push({ type: 'heading', level: 1, content: t(heading) }, { type: 'list', ordered: false, items: list.map((content) => ({ content })) });
  table('', ['Fact', 'Value'], facts);
  table('Properties', ['Property', 'Value'], props);
  if (scopes.size) blocks.push({ type: 'heading', level: 1, content: t('Dependencies') });
  const rank = (s) => (SCOPES.includes(s) ? SCOPES.indexOf(s) : SCOPES.length);
  for (const scope of [...scopes.keys()].sort((a, b) => rank(a) - rank(b))) table(scope, ['Dependency', 'Version', 'Optional', 'Exclusions'], scopes.get(scope), 2);
  table('Dependency management', ['Dependency', 'Version', 'Scope'], managed);
  table('Build plugins', ['Plugin', 'Version', 'Executions'], plugins);
  table('Repositories', ['Id', 'URL'], repos);
  items('Modules', modules);
  items('Profiles', profiles);
  const notices = [];
  cutLine ||= file.cut?.line ?? 0;
  if (cutLine) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, cutLine, 1));
  }
  const id = [val(pom, 'groupid') || val(parent, 'groupid'), val(pom, 'artifactid'), val(pom, 'version') || val(parent, 'version')].filter(Boolean).join(':');
  const name = val(pom, 'name');
  return { doc: importMeta({ title: name && id ? `${name} (${id})` : name || id || 'Maven project', blocks }), notices };
}
