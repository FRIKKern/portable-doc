// SPDX-License-Identifier: Apache-2.0
// fromPom: a Maven pom.xml as a project reference doc.
//   name and groupId:artifactId:version   the title (groupId and version from <parent> when the pom has none)
//   description                           the intro
//   facts                                 a table: packaging, parent, url, licenses, Java release
//   Properties                            a table of name and value, ${…} kept as written
//   Dependencies                          one table per scope (compile first): coordinates, version, optional, exclusions
//   Dependency management, Build plugins  tables (a plugin with its executions); Repositories, id and url
//   Modules, Profiles                     lists of the module folders (never read) and the profile ids
// Hidden: a URL's user and password, and a property whose name holds KEY, TOKEN, SECRET or PASSWORD,
// shown as (hidden). The XML is read by docbook-import.js's xmlTree: a DOCTYPE is never read and only
// the five XML entities are decoded, so a declared entity stays as written. Text only: Maven never runs,
// no module, parent or repository is read or fetched. All the work is drawn from the import's work meter
// (import-work.js); where it runs out the rest is left out, said in a last paragraph and the budget notice.

import { hideSecrets } from './composer-import.js';
import { xmlTree } from './docbook-import.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

const ROOTS = new Set(['project']);
const SECRET = /KEY|TOKEN|SECRET|PASSWORD/i;
const HIDDEN = '(hidden)';
const SCOPES = ['compile', 'provided', 'runtime', 'test', 'system', 'import'];
const JAVA = ['maven.compiler.release', 'java.version', 'maven.compiler.target', 'maven.compiler.source'];
const CUT = "The rest of this pom.xml was not read: the import's work budget ran out.";

const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const heading = (level, value) => ({ type: 'heading', level, content: t(value) });
const isEl = (n) => typeof n !== 'string';

/**
 * A pom.xml's text as { doc, notices }, by the rules above; `title` the doc's title when the pom has no
 * name or coordinates. Text whose root element is not <project> gives { doc: null, notices: [], failure }.
 * `limits` are the import's. Never throws, reads no file, runs nothing and fetches nothing.
 */
export function fromPom(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const s = typeof text === 'string' ? text : '';
  let file;
  try {
    file = xmlTree(s, meter, ROOTS);
  } catch {
    file = { root: null };
  }
  if (file.root !== 'project') {
    const message = file.root ? `not a Maven pom.xml: its root element is <${file.root}>, not project` : 'not a Maven pom.xml: it has no root element';
    return { doc: null, notices: [], failure: { kind: 'usage', message } };
  }
  const project = file.top.kids.find((k) => isEl(k) && k.name === 'project');
  const blocks = [];

  // A child element by name (xmlTree lower-cases names); an element's words, charged on the meter; the
  // child elements of a wrapper, by name or all, each charged before it is taken.
  const el = (n, name) => n?.kids.find((k) => isEl(k) && k.name === name.toLowerCase());
  const textOf = (n) => (typeof n === 'string' ? n : n.kids.map(textOf).join(''));
  const words = (k) => {
    const w = k ? textOf(k) : '';
    return w && meter.spend(w.length) ? w.replace(/\s+/g, ' ').trim() : '';
  };
  const val = (n, name) => words(el(n, name));
  const items = (n, wrapper, name) => {
    const out = [];
    for (const k of el(n, wrapper)?.kids ?? []) {
      if (!meter.spend(CELL_WORK)) break;
      if (isEl(k) && (!name || k.name === name.toLowerCase())) out.push(k);
    }
    return out;
  };
  const code = (v) => (v ? [{ type: 'code', value: hideSecrets(v) }] : []);
  const cell = (v) => (v ? t(hideSecrets(v)) : []);
  const coords = (n, group = '') => [val(n, 'groupId') || group, val(n, 'artifactId')].filter(Boolean).join(':');
  const table = (head, rows, row) => {
    const out = [];
    for (const r of rows) {
      if (!meter.spend(head.length * CELL_WORK)) break;
      out.push(row(r));
    }
    if (out.length) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: out });
  };
  const list = (label, names) => {
    if (!names.length || meter.over) return;
    blocks.push(heading(2, label), { type: 'list', ordered: false, items: names.map((name) => ({ content: code(name) })) });
  };

  const parent = el(project, 'parent');
  const gav = [coords(project, val(parent, 'groupId')), val(project, 'version') || val(parent, 'version')].filter(Boolean).join(':');
  const [name, description] = [val(project, 'name'), val(project, 'description')];
  if (description) blocks.push(para(hideSecrets(description)));

  const props = items(project, 'properties');
  const prop = (key) => words(props.find((p) => p.name === key));
  const [url, shown] = [val(project, 'url'), hideSecrets(val(project, 'url'))];
  const href = shown === url ? safeUrl(url) : null;
  const facts = [
    ['packaging', cell(val(project, 'packaging'))],
    ['parent', parent ? code([coords(parent), val(parent, 'version')].filter(Boolean).join(':')) : []],
    ['url', href ? [{ type: 'link', href, children: t(shown) }] : cell(url)],
    ['licenses', cell(items(project, 'licenses', 'license').map((l) => val(l, 'name') || val(l, 'url')).filter(Boolean).join(', '))],
    ['Java release', code(JAVA.map(prop).find(Boolean) ?? '')],
  ].filter(([, value]) => value.length);
  table(['Field', 'Value'], facts, ([key, value]) => [t(key), value]);

  if (props.length && !meter.over) {
    blocks.push(heading(2, 'Properties'));
    table(['Property', 'Value'], props, (p) => [code(p.tag), SECRET.test(p.tag) ? t(HIDDEN) : cell(words(p))]);
  }

  const dep = (d) => [code(coords(d)), code(val(d, 'version'))];
  const deps = items(project, 'dependencies', 'dependency').map((d) => [d, val(d, 'scope') || 'compile']);
  const used = [...new Set([...SCOPES, ...deps.map(([, scope]) => scope)])].filter((scope) => deps.some(([, own]) => own === scope));
  if (used.length && !meter.over) blocks.push(heading(2, 'Dependencies'));
  for (const scope of used) {
    if (meter.over) break;
    blocks.push(heading(3, `Scope ${scope}`));
    table(['Dependency', 'Version', 'Optional', 'Exclusions'], deps.filter(([, own]) => own === scope), ([d]) => [
      ...dep(d),
      val(d, 'optional') === 'true' ? t('yes') : [],
      cell(items(d, 'exclusions', 'exclusion').map((x) => coords(x)).join(', ')),
    ]);
  }

  const managed = items(el(project, 'dependencyManagement'), 'dependencies', 'dependency');
  if (managed.length && !meter.over) {
    blocks.push(heading(2, 'Dependency management'));
    table(['Dependency', 'Version', 'Scope'], managed, (d) => [...dep(d), cell(val(d, 'scope'))]);
  }

  const plugins = items(el(project, 'build'), 'plugins', 'plugin');
  if (plugins.length && !meter.over) {
    blocks.push(heading(2, 'Build plugins'));
    const runs = (p) => items(p, 'executions', 'execution').map((x) => [val(x, 'id'), items(x, 'goals', 'goal').map(words).join(', ')].filter(Boolean).join(': '));
    table(['Plugin', 'Version', 'Executions'], plugins, (p) => [code(coords(p, 'org.apache.maven.plugins')), code(val(p, 'version')), cell(runs(p).join('; '))]);
  }

  const repos = [...items(project, 'repositories', 'repository'), ...items(project, 'pluginRepositories', 'pluginRepository')];
  if (repos.length && !meter.over) {
    blocks.push(heading(2, 'Repositories'));
    table(['Repository', 'URL'], repos, (r) => [code(val(r, 'id')), cell(val(r, 'url'))]);
  }

  list('Modules', items(project, 'modules', 'module').map(words).filter(Boolean));
  list('Profiles', items(project, 'profiles', 'profile').map((p) => val(p, 'id')).filter(Boolean));

  const notices = [];
  if (file.cut || meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, file.cut?.line ?? 1, s.split('\n').length - (file.cut?.line ?? 1) + 1));
  }
  const full = name && gav ? `${name} (${gav})` : name || gav || title;
  return { doc: importMeta({ ...(full ? { title: hideSecrets(full) } : {}), blocks }), notices };
}
