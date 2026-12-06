// SPDX-License-Identifier: Apache-2.0
// fromPackageJson: an npm package.json (JSON text) as a package reference doc.
//   name version   the doc's title (else the file's name); description, the intro
//   facts          a table: license, homepage, repository, type, main, types, private, workspaces
//   Scripts        a table of each script's name and command (both code), as written; a pre/post script's
//                  row says which script it runs before or after, and that script's row names it
//   Commands       bin's commands and their files; Exports, the exports map as rows of subpath, condition
//                  and file, nested conditions joined with ' + ' (at most EXPORT_LAYERS layers)
//   Engines, OS, CPU  a line each; then dependencies, devDependencies, peerDependencies and
//                  optionalDependencies as tables of name and range, sorted, every range as written
// Text only: no script is run, no range is resolved, no workspace: or file: path is read and nothing is
// fetched. All the work is drawn from the import's work meter (import-work.js); where it runs out the rest is
// left out, said in a last paragraph and the budget notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

/** The most layers of nested conditions under one export subpath that are shown. */
export const EXPORT_LAYERS = 16;
const FACTS = ['license', 'homepage', 'repository', 'type', 'main', 'types', 'private', 'workspaces'];
const DEPS = [['dependencies', 'Dependencies'], ['devDependencies', 'Dev dependencies'], ['peerDependencies', 'Peer dependencies'], ['optionalDependencies', 'Optional dependencies']];
const CUT = "The rest of this package.json was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const heading = (value) => ({ type: 'heading', level: 2, content: t(value) });
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a package.json: ${message}` } });

/** True when the first 4 kB of `text` are a JSON object with top-level name and version strings and a scripts, dependencies, exports or bin key. */
export function packageJsonRoot(text) {
  const s = str(text).slice(0, 4096);
  if (!/^\uFEFF?\s*\{/.test(s)) return false;
  const keys = new Set();
  let depth = 0;
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"(\s*:\s*"(?:[^"\\]|\\.)*")?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1 && (m[2] || !['name', 'version'].includes(m[1]))) keys.add(m[1]);
  }
  return keys.has('name') && keys.has('version') && ['scripts', 'dependencies', 'exports', 'bin'].some((k) => keys.has(k));
}

/**
 * A package.json (JSON text) as { doc, notices }, by the rules above; `title` the doc's title when it has no
 * name. Text that is not JSON, or not an object, gives { doc: null, notices: [], failure }. `limits` are the
 * import's. Never throws, reads no file, runs nothing and fetches nothing.
 */
export function fromPackageJson(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = str(text).replace(/^\uFEFF/, '');
  const lines = () => src.split('\n').length;
  if (!meter.spend(src.length)) return { doc: importMeta({ ...(title ? { title } : {}), blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  let pkg;
  try {
    pkg = JSON.parse(src);
  } catch {
    return fail('its text is not JSON');
  }
  if (!isObject(pkg)) return fail('its root is not an object');

  const blocks = [];
  const words = (v) => (meter.spend(str(v).length) ? str(v).replace(/\s+/g, ' ').trim() : '');
  const cell = (v) => {
    const w = words(v);
    return w ? t(w) : [];
  };
  const code = (v) => (meter.spend(str(v).length) && str(v) ? [{ type: 'code', value: str(v) }] : []);
  const link = (v) => {
    const href = safeUrl(str(v).trim());
    return href && /^https?:/i.test(href) ? [{ type: 'link', href, children: cell(v) }] : cell(v);
  };
  // A table: each row's cells charged before it is made.
  const table = (head, entries, row) => {
    const rows = [];
    for (const entry of entries) {
      if (!meter.spend(head.length * CELL_WORK)) break;
      rows.push(row(entry));
    }
    if (rows.length) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows });
  };
  // An object's entries, each charged before it is taken.
  const entries = (v) => {
    const out = [];
    if (!isObject(v)) return out;
    for (const key in v) {
      if (!meter.spend(CELL_WORK)) break;
      out.push([key, v[key]]);
    }
    return out;
  };
  const list = (v) => (Array.isArray(v) && meter.spend(v.length) ? v.filter((x) => typeof x === 'string').join(', ') : str(v));

  if (str(pkg.description).trim()) blocks.push(para(words(pkg.description)));

  const facts = [];
  for (const key of FACTS) {
    let v = key === 'types' ? (pkg.types ?? pkg.typings) : pkg[key];
    const dir = key === 'repository' && isObject(v) ? words(v.directory) : '';
    if (key === 'repository' && isObject(v)) v = v.url;
    if (key === 'workspaces' && isObject(v)) v = v.packages;
    if (key === 'private' && typeof v === 'boolean') v = v ? 'yes' : 'no';
    const value = key === 'workspaces' ? list(v) : str(v);
    if (value) facts.push([key, key === 'homepage' || key === 'repository' ? [...link(value), ...(dir ? t(` (${dir})`) : [])] : cell(value)]);
  }
  table(['Field', 'Value'], facts, ([key, value]) => [t(key), value]);

  const scripts = entries(pkg.scripts).filter(([, v]) => typeof v === 'string');
  if (scripts.length && !meter.over) {
    const named = new Set(scripts.map(([k]) => k));
    blocks.push(heading('Scripts'));
    table(['Script', 'Command', 'Note'], scripts, ([name, command]) => {
      const base = /^(?:pre|post)(.+)$/.exec(name)?.[1];
      const note = base && named.has(base) ? `runs ${name.startsWith('pre') ? 'before' : 'after'} ${base}` : [[`pre${name}`, 'first'], [`post${name}`, 'after']].filter(([n]) => named.has(n)).map(([n, when]) => `${n} runs ${when}`).join(', ');
      return [code(name), code(command), cell(note)];
    });
  }

  const bin = typeof pkg.bin === 'string' ? [[str(pkg.name).replace(/^@[^/]*\//, ''), pkg.bin]] : entries(pkg.bin);
  if (bin.length && !meter.over) {
    blocks.push(heading('Commands'));
    table(['Command', 'File'], bin, ([name, file]) => [code(name), code(file)]);
  }

  // The exports map as rows [subpath, condition, file]: a stack, each node charged; past EXPORT_LAYERS named, not walked.
  if (pkg.exports !== undefined && !meter.over) {
    const rows = [];
    const top = isObject(pkg.exports) && Object.keys(pkg.exports).some((k) => k.startsWith('.')) ? entries(pkg.exports).reverse() : [['.', pkg.exports]];
    const stack = top.map(([sub, v]) => [sub, [], v]);
    while (stack.length && meter.spend(CELL_WORK)) {
      const [sub, path, v] = stack.pop();
      const file = Array.isArray(v) ? list(v) : str(v);
      if (isObject(v) && path.length < EXPORT_LAYERS) for (const [k, inner] of entries(v).reverse()) stack.push([sub, [...path, k], inner]);
      else rows.push([sub, path.join(' + '), isObject(v) ? cell('(nested too deep)') : v === null ? cell('(not exported)') : code(file)]);
    }
    blocks.push(heading('Exports'));
    table(['Subpath', 'Condition', 'File'], rows, ([sub, cond, file]) => [code(sub), cell(cond), file]);
  }

  const env = [['Engines', entries(pkg.engines).map(([k, v]) => `${k} ${str(v)}`.trim()).join(', ')], ['OS', list(pkg.os)], ['CPU', list(pkg.cpu)]];
  for (const [label, value] of env) if (value && !meter.over) blocks.push(para(`${label}: ${words(value)}`));

  for (const [key, label] of DEPS) {
    const deps = entries(pkg[key]);
    if (!deps.length || meter.over || !meter.spend(deps.length * Math.ceil(Math.log2(deps.length + 1)))) continue;
    deps.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    blocks.push(heading(label));
    table(['Package', 'Range'], deps, ([name, range]) => [code(name), code(str(range))]);
  }

  const notices = [];
  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  const name = words(pkg.name);
  const titled = name ? `${name}${str(pkg.version) ? ` ${words(pkg.version)}` : ''}` : title;
  return { doc: importMeta({ ...(titled ? { title: titled } : {}), blocks }), notices };
}
