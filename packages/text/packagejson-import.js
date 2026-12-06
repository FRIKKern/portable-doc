// SPDX-License-Identifier: Apache-2.0
// fromPackageJson: an npm package.json as a package reference doc. Its name and version are the title, its
// description the intro, then a facts table (license, homepage, repository, type, main, types, private,
// workspaces); Scripts as a table (name and command as code, a pre or post script noted on its row); Commands
// from bin; Exports as a table of subpath, condition and file, nested conditions flattened; engines, os and cpu
// as lines; and each kind of dependencies as a table of name and range, sorted, every range kept as written.
// Read as text: no script is run, no registry is asked and no range is resolved or read (workspace:, file:).
// Every step is drawn from the import's work meter (import-work.js); where it runs out the rest is left out,
// said in a last paragraph and the budget notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText } from './number-text.js';
import { safeUrl } from './util.js';

const CUT = "The rest of this package was not read: the import's work budget ran out.";
const KINDS = [['dependencies', 'Dependencies'], ['devDependencies', 'Dev dependencies'], ['peerDependencies', 'Peer dependencies'], ['optionalDependencies', 'Optional dependencies']];
// The scripts npm runs a pre and post script around even when the package names none of its own.
const LIFECYCLE = new Set(['install', 'uninstall', 'publish', 'pack', 'version', 'test', 'start', 'stop', 'restart', 'shrinkwrap']);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? numberText(v) : typeof v === 'boolean' ? (v ? 'true' : 'false') : '');
const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => (value ? [{ type: 'code', value }] : []);
const para = (value) => ({ type: 'paragraph', content: t(value) });
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a package.json: ${message}` } });

/**
 * Whether `text` is a package.json by its root: an object whose first 16 kB give, at its top level, name and
 * version and one of scripts, dependencies, exports or bin. A doc, an OpenAPI or a JSON Schema has none of these.
 */
export function packageJsonRoot(text) {
  const s = str(text).slice(0, 16384);
  if (!/^﻿?\s*\{/.test(s)) return false;
  const keys = new Set();
  let open = 0;
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"(\s*:)?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') open++;
    else if (m[0] === '}' || m[0] === ']') open--;
    else if (open === 1 && m[2]) keys.add(m[1]);
  }
  return keys.has('name') && keys.has('version') && ['scripts', 'dependencies', 'exports', 'bin'].some((k) => keys.has(k));
}

/**
 * A package.json (JSON text) as { doc, notices }, by the rules above; `title` the doc's title when it has no name.
 * Text that is not JSON, or JSON that is no object, gives { doc: null, notices: [], failure }. `limits` are the
 * import's limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromPackageJson(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = str(text).replace(/^﻿/, '');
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
  const heading = (id, value) => blocks.push({ type: 'heading', level: 1, id, content: t(value) });
  const table = (head, rows) => {
    if (rows.length && meter.spend((rows.length + 1) * head.length * CELL_WORK)) blocks.push({ type: 'table', head: head.map(t), rows });
  };
  // A heading and its table, the table charged first, so a heading never stands without its rows.
  const section = (id, label, head, rows) => {
    if (!rows.length || !meter.spend((rows.length + 1) * head.length * CELL_WORK)) return;
    heading(id, label);
    blocks.push({ type: 'table', head: head.map(t), rows });
  };
  // An object's entries, charged before they are taken; none when the budget cannot hold them.
  const entries = (v) => {
    const all = isObject(v) ? Object.entries(v) : [];
    return meter.spend(all.length * CELL_WORK) ? all : [];
  };
  const link = (value) => {
    const href = safeUrl(value.replace(/^git\+/, ''));
    return href && /^https?:\/\//i.test(href) ? [{ type: 'link', href, children: t(value) }] : t(value);
  };

  const name = words(pkg.name);
  const version = words(pkg.version);
  const own = [name, version].filter(Boolean).join(' ');
  if (words(pkg.description)) blocks.push(para(words(pkg.description)));

  const repo = isObject(pkg.repository) ? words(pkg.repository.url) : words(pkg.repository);
  const spaces = Array.isArray(pkg.workspaces) ? pkg.workspaces : isObject(pkg.workspaces) && Array.isArray(pkg.workspaces.packages) ? pkg.workspaces.packages : [];
  const facts = [
    ['License', t(words(isObject(pkg.license) ? pkg.license.type : pkg.license))],
    ['Homepage', link(words(pkg.homepage))],
    ['Repository', link(repo)],
    ['Type', t(words(pkg.type))],
    ['Main', code(words(pkg.main))],
    ['Types', code(words(pkg.types ?? pkg.typings))],
    ['Private', t(typeof pkg.private === 'boolean' ? (pkg.private ? 'yes' : 'no') : '')],
    ['Workspaces', t(meter.spend(spaces.length * CELL_WORK) ? spaces.map(words).filter(Boolean).join(', ') : '')],
  ].filter(([, cell]) => cell.length);
  table(['Field', 'Value'], facts.map(([field, cell]) => [t(field), cell]));

  const scripts = entries(pkg.scripts);
  if (scripts.length && !meter.over) {
    const named = new Set(scripts.map(([k]) => k));
    const note = (k) => {
      const [, when, base] = /^(pre|post)(.+)$/.exec(k) ?? [];
      return base && (named.has(base) || LIFECYCLE.has(base)) ? `runs ${when === 'pre' ? 'before' : 'after'} ${base}` : '';
    };
    section('scripts', 'Scripts', ['Script', 'Command', 'Note'], scripts.map(([k, v]) => [code(words(k)), code(words(v)), t(note(k))]));
  }

  const bin = typeof pkg.bin === 'string' ? [[name.replace(/^@[^/]*\//, ''), pkg.bin]] : entries(pkg.bin);
  if (bin.length && !meter.over) {
    section('commands', 'Commands', ['Command', 'File'], bin.map(([k, v]) => [code(words(k)), code(words(v))]));
  }

  // Exports: one row per file, its subpath (. when the map has none) and its conditions joined by " > ";
  // walked from a stack, each step charged its path, so a deep map ends on the meter, never on the call stack.
  const rows = [];
  const top = pkg.exports;
  if (top !== undefined && !meter.over) {
    const all = entries(top);
    const stack = all.some(([k]) => k.startsWith('.')) ? all.reverse().map(([k, v]) => [k, '', v]) : [['.', '', top]];
    while (stack.length && !meter.over) {
      const [sub, when, value] = stack.pop();
      if (!meter.spend(CELL_WORK + sub.length + when.length)) break;
      if (Array.isArray(value)) {
        if (!meter.spend(value.length * CELL_WORK)) break;
        for (let i = value.length - 1; i >= 0; i--) stack.push([sub, when, value[i]]);
      } else if (isObject(value)) {
        const kids = entries(value);
        for (let i = kids.length - 1; i >= 0; i--) stack.push([sub, when ? `${when} > ${kids[i][0]}` : kids[i][0], kids[i][1]]);
      } else rows.push([code(sub), t(when), value === null ? t('(not exported)') : code(str(value))]);
    }
    section('exports', 'Exports', ['Subpath', 'Condition', 'File'], rows);
  }

  const engines = entries(pkg.engines).map(([k, v]) => `${words(k)} ${words(v)}`).filter((s) => s.trim());
  const listed = (v) => (Array.isArray(v) && meter.spend(v.length * CELL_WORK) ? v.map(words).filter(Boolean).join(', ') : '');
  const platform = [engines.length ? `Engines: ${engines.join('; ')}.` : '', listed(pkg.os) && `OS: ${listed(pkg.os)}.`, listed(pkg.cpu) && `CPU: ${listed(pkg.cpu)}.`].filter(Boolean);
  if (platform.length && !meter.over) {
    heading('platform', 'Platform');
    for (const line of platform) blocks.push(para(line));
  }

  for (const [key, label] of KINDS) {
    const deps = meter.over ? [] : entries(pkg[key]);
    if (!deps.length || !meter.spend(deps.length * 32)) continue;
    deps.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    section(key.toLowerCase(), label, ['Package', 'Range'], deps.map(([k, v]) => [code(words(k)), code(words(v))]));
  }

  const doc = (b) => importMeta({ ...((own || title) ? { title: own || title } : {}), blocks: b });
  if (meter.over) {
    blocks.push(para(CUT));
    return { doc: doc(blocks), notices: [budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines())] };
  }
  return { doc: doc(blocks), notices: [] };
}
