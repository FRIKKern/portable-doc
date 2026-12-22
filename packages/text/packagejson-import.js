// SPDX-License-Identifier: Apache-2.0
// fromPackageJson: an npm package.json (JSON text) as a package reference doc.
//   title          name and version (else the file's name); description, the intro
//   facts          a table: license, homepage (a link when safe), repository, type, main, types, private, workspaces
//   Scripts        a table of each script and its command as code; a pre<name> or post<name> of another script
//                  here says so on its row
//   Commands       the bin commands and their files (a bin string is the package's own name, scope left out)
//   Exports        a table of subpath, condition and file, nested conditions flattened in order, fallbacks kept
//   Engines, OS and CPU as lines; then Dependencies, Dev dependencies, Peer dependencies and Optional
//   dependencies as tables of package and range, sorted by name, every range as written (workspace:, file:
//   and link: ones are never read)
// Hidden: a URL's user and password, a NAME=value whose name holds KEY, TOKEN, SECRET or PASSWORD (quoted or
// not), an Authorization: Bearer or Basic word, an _authToken= value and a --password, --token or --secret
// flag's value in a command, as composer-import.js hides them. Text only: no script runs, no registry is asked, no dependency
// is resolved and no file is read. All the work is drawn from the import's work meter (import-work.js);
// where it runs out the rest is left out, said in a last paragraph and the budget notice.

import { hideSecrets } from './composer-import.js';
import { maskedDoc } from './import-mask.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText } from './number-text.js';
import { safeUrl } from './util.js';

const ROOT_BYTES = 16_384;
const CUT = "The rest of this package.json was not read: the import's work budget ran out.";
const DEPENDENCIES = [['dependencies', 'Dependencies'], ['devDependencies', 'Dev dependencies'], ['peerDependencies', 'Peer dependencies'], ['optionalDependencies', 'Optional dependencies']];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a package.json: ${message}` } });

// A URL's user part ends at the last @ of its authority: the text after // up to the first / ? # or space. So
// https://alice:s3c@ret@host is (hidden)@host, and an @ in a query or fragment (?package=@babel/core) is no user part.
// hideSecrets' own //…@ rule runs past a ? or #, so such a // is a stand-in while it reads the text, but only when
// the authority reads as a host: a dotted name, localhost or an [IPv6], with at most a :port. Anything else
// (alice:p?ss@host, TOKEN?x@host) may be a user part holding ? or #, and is left to hideSecrets to hide.
const AUTHORITY = /\/\/([^\s/?#"'`<>\\]*)([?#][^\s/@]*@)?/g;
const HOST = /^(?:\[[0-9A-Fa-f.]*:[0-9A-Fa-f:.]*\]|localhost|[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)(?::\d{1,5})?$/i;
// The stand-in: \ue000\ue001 when that is not in `s`, else \ue000 and the first three code units of \ue001-\uf000
// that follow no \ue000 in `s` (4096^3 choices, more than any string's length). It is made only when a // is
// shielded, takes one scan, never wraps into ASCII, holds \ue000 only at its start so it cannot overlap itself,
// and is at most four code units, so the shielded text is at most twice as long as `s`.
const PUA = (c) => c >= 0xe001 && c <= 0xf000;
function standIn(s) {
  if (!s.includes('\ue000\ue001')) return '\ue000\ue001';
  const used = new Set();
  for (let i = s.indexOf('\ue000'); i !== -1; i = s.indexOf('\ue000', i + 1)) {
    if (PUA(s.charCodeAt(i + 1)) && PUA(s.charCodeAt(i + 2)) && PUA(s.charCodeAt(i + 3))) used.add(s.slice(i + 1, i + 4));
  }
  for (let n = 0; ; n++) {
    const tail = String.fromCharCode(0xe001 + Math.floor(n / 0x1000000), 0xe001 + (Math.floor(n / 0x1000) % 0x1000), 0xe001 + (n % 0x1000));
    if (!used.has(tail)) return `\ue000${tail}`;
  }
}
function hide(s, opts) {
  let stand = '';
  const users = s.replace(AUTHORITY, (all, authority, past = '') => {
    const at = authority.lastIndexOf('@');
    const head = at <= 0 || authority.slice(0, at) === '(hidden)' ? `//${authority}` : `//(hidden)${authority.slice(at)}`;
    if (!past || at !== -1 || !HOST.test(authority)) return `${head}${past}`;
    stand ||= standIn(s);
    return `${stand}${head.slice(2)}${past}`;
  });
  const hidden = hideSecrets(users, opts);
  return stand ? hidden.replaceAll(stand, '//') : hidden;
}

/** True when the first 16 kB of `text` are a JSON object with name and version strings and a scripts, dependencies, exports or bin key. */
export function packageJsonRoot(text) {
  const s = str(text).slice(0, ROOT_BYTES);
  if (!/^\uFEFF?\s*\{/.test(s)) return false;
  const keys = new Map();
  let depth = 0;
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"(?:\s*:\s*"((?:[^"\\]|\\.)*)")?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1) keys.set(m[1], m[2]);
  }
  return Boolean(keys.get('name')) && Boolean(keys.get('version')) && ['scripts', 'dependencies', 'exports', 'bin'].some((key) => keys.has(key));
}

/**
 * A package.json (JSON text) as { doc, notices }, by the rules above; `title` the doc's title when it has no
 * name. Text that is not JSON, or not an object, gives { doc: null, notices: [], failure }. `limits` are the
 * import's. Never throws, reads no file, runs nothing and fetches nothing.
 */
export function fromPackageJson(text, limits, options) {
  return maskedDoc(read, text, limits, options, { units: 'escaped' });
}

function read(text, limits, { title } = {}) {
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
  // Every shown word through hide (hideSecrets), as composer-import.js's words: a description, a license, a repository
  // directory, the engines, os and cpu lines and the title hide a URL's password and a TOKEN=value too.
  const words = (v) => (meter.spend(str(v).length) ? hide(str(v).replace(/\s+/g, ' ').trim()) : '');
  const cell = (v) => {
    const w = words(v);
    return w ? t(w) : [];
  };
  const code = (v) => (str(v) && meter.spend(str(v).length) ? [{ type: 'code', value: hide(str(v), { code: true }) }] : []);
  const link = (v) => {
    const shown = words(v);
    const href = shown === str(v).trim() && !shown.includes('(hidden)') && /^https?:/i.test(shown) ? safeUrl(shown) : null;
    return href ? [{ type: 'link', href, children: t(shown) }] : shown ? t(shown) : [];
  };
  const section = (value) => {
    if (!meter.over) blocks.push({ type: 'heading', level: 2, content: t(value) });
  };
  // A table: each row's cells charged before it is made.
  const table = (head, rows, row) => {
    const out = [];
    for (const r of rows) {
      if (!meter.spend(head.length * CELL_WORK)) break;
      out.push(row(r));
    }
    if (out.length) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: out });
  };
  // An object's entries (an array's items), each charged before it is taken.
  const entries = (v) => {
    const out = [];
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length && meter.spend(CELL_WORK); i++) out.push([numberText(i), v[i]]);
    } else if (isObject(v)) {
      for (const key in v) {
        if (!meter.spend(CELL_WORK)) break;
        out.push([key, v[key]]);
      }
    }
    return out;
  };
  const list = (v) => (Array.isArray(v) ? entries(v).map(([, x]) => str(x)).filter(Boolean).join(', ') : str(v));

  const name = words(pkg.name);
  const version = words(pkg.version);
  if (str(pkg.description).trim()) blocks.push(para(words(pkg.description)));

  const repo = isObject(pkg.repository) ? pkg.repository : { url: pkg.repository };
  const workspaces = isObject(pkg.workspaces) ? pkg.workspaces.packages : pkg.workspaces;
  const facts = [
    ['license', cell(isObject(pkg.license) ? pkg.license.type : pkg.license)],
    ['homepage', link(pkg.homepage)],
    ['repository', [...link(repo.url), ...(str(repo.directory) ? t(` (${words(repo.directory)})`) : [])]],
    ['type', cell(pkg.type)],
    ['main', code(pkg.main)],
    ['types', code(pkg.types ?? pkg.typings)],
    ['private', typeof pkg.private === 'boolean' ? t(pkg.private ? 'true' : 'false') : []],
    ['workspaces', cell(list(workspaces))],
  ].filter(([, value]) => value.length);
  table(['Field', 'Value'], facts, ([key, value]) => [t(key), value]);

  const scripts = entries(pkg.scripts);
  if (scripts.length && !meter.over) {
    const named = new Set(scripts.map(([k]) => k));
    const note = (key) => {
      const [, when, of] = /^(pre|post)(.+)$/.exec(key) ?? [];
      return of && named.has(of) ? `runs ${when === 'pre' ? 'before' : 'after'} ${of}` : '';
    };
    section('Scripts');
    table(['Script', 'Runs', 'Note'], scripts, ([key, command]) => [code(key), code(command), cell(note(key))]);
  }

  const bin = typeof pkg.bin === 'string' ? [[name.replace(/^@[^/]*\//, ''), pkg.bin]] : entries(pkg.bin);
  if (bin.length && !meter.over) {
    section('Commands');
    table(['Command', 'File'], bin, ([key, file]) => [code(key), code(file)]);
  }

  // The exports map flattened: subpath keys ("." first) at the top, else the top is the "." subpath's
  // conditions; each nested condition joined to its parents, an array a list of fallbacks, null blocked.
  const rows = [];
  const top = isObject(pkg.exports) && Object.keys(pkg.exports).some((key) => key.startsWith('.')) ? entries(pkg.exports).map(([key, v]) => [key, '', v]) : pkg.exports === undefined ? [] : [['.', '', pkg.exports]];
  const stack = top.reverse();
  while (stack.length && meter.spend(CELL_WORK + stack.at(-1)[1].length)) {
    const [subpath, condition, value] = stack.pop();
    if (typeof value === 'string' || value === null) rows.push([subpath, condition, value]);
    else {
      // Each item (charged by entries) pushed last first, so the stack hands them back in written order.
      const items = entries(value);
      for (let i = items.length - 1; i >= 0; i--) {
        const [key, v] = items[i];
        stack.push([subpath, Array.isArray(value) ? condition : condition ? `${condition}, ${key}` : key, v]);
      }
    }
  }
  if (rows.length && !meter.over) {
    section('Exports');
    table(['Subpath', 'Condition', 'File'], rows, ([subpath, condition, file]) => [code(subpath), cell(condition || '(any)'), file === null ? t('(blocked)') : code(file)]);
  }

  const engines = entries(pkg.engines).map(([key, range]) => `${key} ${str(range)}`);
  for (const [label, items] of [['Engines', engines.join(', ')], ['OS', list(pkg.os)], ['CPU', list(pkg.cpu)]]) {
    if (items && !meter.over) blocks.push(para(`${label}: ${words(items)}`));
  }

  for (const [key, label] of DEPENDENCIES) {
    const deps = entries(pkg[key]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    if (!deps.length || meter.over) continue;
    section(label);
    table(['Package', 'Range'], deps, ([dep, range]) => [code(dep), code(str(range))]);
  }

  const notices = [];
  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  const heading = [name, version].filter(Boolean).join(' ');
  return { doc: importMeta({ ...(heading || title ? { title: heading || title } : {}), blocks }), notices };
}
