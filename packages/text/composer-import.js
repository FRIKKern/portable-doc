// SPDX-License-Identifier: Apache-2.0
// fromComposer: a PHP composer.json (JSON text) as a package reference doc.
//   name           the doc's title (else the file's name); description, the intro
//   facts          a table: type, license, homepage, minimum-stability and require's php version
//   Platform       the platform packages of require and require-dev (php, hhvm, ext-*, lib-*, composer's
//                  APIs), apart: package, version and which list holds it
//   Require, Require-dev  tables of every other package and its version, as written, in the file's order
//   Autoload, Autoload-dev  tables of kind (psr-4, psr-0, classmap, files, exclude-from-classmap), namespace, paths
//   Scripts        a table of each script, its commands as code (an @name naming another script a link to
//                  the Scripts heading) and its scripts-descriptions words
//   Repositories   a table of type and url, as text; Extra and Config, their keys by name only
// Hidden: a URL's user and password, and a value whose name holds KEY, TOKEN, SECRET or PASSWORD (a script
// so named, a NAME=value in a command, quoted or not, a URL query value), an Authorization: Bearer or Basic
// word, the word after a bare Bearer, a JWT (eyJ… in three base64url parts), an _auth= or _authToken= value
// and the value after a --password, --token, --secret or --api-key flag, are shown as (hidden).
// Text only: composer is never run, no script runs, no repository or path is read or fetched. All the work
// is drawn from the import's work meter (import-work.js); where it runs out the rest is left out, said in a
// last paragraph and the budget notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

const ROOT_BYTES = 16_384;
const NAME = /^[a-z0-9][a-z0-9_.-]*\/[a-z0-9][a-z0-9_.-]*$/i;
const PLATFORM = /^(?:php(?:-64bit|-ipv6|-zts|-debug)?|hhvm|composer(?:-plugin-api|-runtime-api)?|(?:ext|lib)-.+)$/i;
const SECRET = /KEY|TOKEN|SECRET|PASSWORD/i;
const HIDDEN = '(hidden)';
const AUTOLOAD = ['psr-4', 'psr-0', 'classmap', 'files', 'exclude-from-classmap'];
const CUT = "The rest of this composer.json was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a composer.json: ${message}` } });

// A NAME= or --name= word, bare or after a quote, at a word's start or after another NAME=; its value, by
// that quote: to the closing quote, else a quoted run or the rest of the word.
const NAMED = /(?<=^|[\s=])(["']?)(-{0,2}[A-Za-z_][\w-]*)=/g;
const VALUE = { '"': /[^"]*/y, "'": /[^']*/y, '': /"[^"]*"?|'[^']*'?|\S*/y };

const hideNamed = (s) => {
  let out = '';
  let from = 0;
  NAMED.lastIndex = 0;
  for (let m = NAMED.exec(s); m; m = NAMED.exec(s)) {
    if (!SECRET.test(m[2])) continue;
    const value = VALUE[m[1]];
    value.lastIndex = NAMED.lastIndex;
    value.exec(s);
    out += `${s.slice(from, NAMED.lastIndex)}${HIDDEN}`;
    from = NAMED.lastIndex = value.lastIndex;
  }
  return out + s.slice(from);
};

/**
 * `s` with these shown as (hidden): a URL's user and password; a query value whose name holds KEY, TOKEN,
 * SECRET or PASSWORD, and such a NAME=value or --name=value word, bare or inside quotes; the word after
 * Authorization: Bearer, Basic or Token, or after a bare Bearer; a JWT (eyJ… in three base64url parts); an
 * _auth= or _authToken= value; and the value after a --password, --token, --secret or --api-key flag (or a
 * --*-password, --*-token, --*-secret, --*-api-key one).
 */
export function hideSecrets(s) {
  return hideNamed(
    s
      .replace(/\/\/[^\s/@]+@/g, `//${HIDDEN}@`)
      .replace(/([?&][\w.-]+)=([^&#\s]*)/g, (all, name) => (SECRET.test(name) ? `${name}=${HIDDEN}` : all))
      .replace(/(Authorization:[ \t]*(?:Bearer|Basic|Token)[ \t]+)[^\s"'\\]+/gi, `$1${HIDDEN}`)
      .replace(/(?<![\w-])(Bearer[ \t]+)[^\s"'\\]+/g, `$1${HIDDEN}`)
      .replace(/(?<![\w-])eyJ[\w-]*\.[\w-]+\.[\w-]+/g, HIDDEN)
      .replace(/(_auth(?:Token)?=)[^\s"']+/gi, `$1${HIDDEN}`)
      .replace(/(^|\s)(--(?:[a-z\d]+-)*(?:password|token|secret|api-key))(\s+)(?!-)(?:"[^"]*"?|'[^']*'?|\S+)/gi, `$1$2$3${HIDDEN}`)
  );
}

/** True when the first 16 kB of `text` are a JSON object with a vendor/package name string and a require or autoload key. */
export function composerRoot(text) {
  const s = str(text).slice(0, ROOT_BYTES);
  if (!/^\uFEFF?\s*\{/.test(s)) return false;
  const keys = new Map();
  let depth = 0;
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"(?:\s*:\s*"((?:[^"\\]|\\.)*)")?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1) keys.set(m[1], m[2]);
  }
  return NAME.test(keys.get('name') ?? '') && (keys.has('require') || keys.has('autoload'));
}

/**
 * A composer.json (JSON text) as { doc, notices }, by the rules above; `title` the doc's title when it has
 * no name. Text that is not JSON, or not an object, gives { doc: null, notices: [], failure }. `limits` are
 * the import's. Never throws, reads no file, runs nothing and fetches nothing.
 */
export function fromComposer(text, limits, { title } = {}) {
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
  const words = (v) => (meter.spend(str(v).length) ? hideSecrets(str(v).replace(/\s+/g, ' ').trim()) : '');
  const cell = (v) => {
    const w = words(v);
    return w ? t(w) : [];
  };
  const code = (v) => (str(v) && meter.spend(str(v).length) ? [{ type: 'code', value: hideSecrets(str(v)) }] : []);
  const list = (v) => (Array.isArray(v) ? (meter.spend(v.length) ? v.filter((x) => typeof x === 'string').join(', ') : '') : str(v));
  const section = (value, id) => {
    if (!meter.over) blocks.push({ type: 'heading', level: 2, ...(id ? { id } : {}), content: t(value) });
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

  if (str(pkg.description).trim()) blocks.push(para(words(pkg.description)));

  const require = entries(pkg.require);
  const dev = entries(pkg['require-dev']);
  const homepage = hideSecrets(str(pkg.homepage).trim());
  const href = homepage === str(pkg.homepage).trim() && /^https?:/i.test(homepage) ? safeUrl(homepage) : null;
  const facts = [
    ['type', cell(pkg.type)],
    ['license', cell(list(pkg.license))],
    ['homepage', href ? [{ type: 'link', href, children: cell(homepage) }] : cell(homepage)],
    ['minimum-stability', cell(pkg['minimum-stability'])],
    ['php', code(str(require.find(([k]) => k === 'php')?.[1]))],
  ].filter(([, value]) => value.length);
  table(['Field', 'Value'], facts, ([key, value]) => [t(key), value]);

  const platform = [...require.map((e) => [...e, 'require']), ...dev.map((e) => [...e, 'require-dev'])].filter(([k]) => PLATFORM.test(k));
  for (const [label, rows, head] of [['Platform', platform, ['Package', 'Version', 'In']], ['Require', require, ['Package', 'Version']], ['Require-dev', dev, ['Package', 'Version']]]) {
    const own = label === 'Platform' ? rows : rows.filter(([k]) => !PLATFORM.test(k));
    if (!own.length || meter.over) continue;
    section(label);
    table(head, own, ([name, version, where]) => [code(name), code(str(version)), ...(where ? [t(where)] : [])]);
  }

  for (const [key, label] of [['autoload', 'Autoload'], ['autoload-dev', 'Autoload-dev']]) {
    const rows = [];
    for (const [kind, map] of entries(pkg[key]).filter(([k]) => AUTOLOAD.includes(k))) {
      if (Array.isArray(map)) rows.push([kind, '', list(map)]);
      else for (const [ns, paths] of entries(map)) rows.push([kind, ns, list(paths)]);
    }
    if (!rows.length || meter.over) continue;
    section(label);
    table(['Kind', 'Namespace', 'Paths'], rows, ([kind, ns, paths]) => [t(kind), ns ? code(ns) : cell(kind.startsWith('psr') ? '(any)' : ''), cell(paths)]);
  }

  const scripts = entries(pkg.scripts);
  if (scripts.length && !meter.over) {
    const named = new Set(scripts.map(([k]) => k));
    const about = isObject(pkg['scripts-descriptions']) ? pkg['scripts-descriptions'] : null;
    // A command as code, or a link to the Scripts heading when it is @name of another script here.
    const command = (c) => (/^@[^\s@]+$/.test(c) && named.has(c.slice(1)) ? [{ type: 'link', href: '#scripts', children: cell(c) }] : code(c));
    section('Scripts', 'scripts');
    table(['Script', 'Runs', ...(about ? ['About'] : [])], scripts, ([name, value]) => {
      const all = Array.isArray(value) ? (meter.spend(value.length) ? value : []) : [value];
      const runs = SECRET.test(name) ? t(HIDDEN) : all.filter((c) => typeof c === 'string').flatMap((c, i) => [...(i ? t(', ') : []), ...command(c)]);
      return [code(name), runs, ...(about ? [cell(Object.hasOwn(about, name) ? about[name] : '')] : [])];
    });
  }

  // Repositories as a list or keyed by name; { "packagist.org": false } turns Packagist off.
  const repos = Array.isArray(pkg.repositories) ? (meter.spend(pkg.repositories.length * CELL_WORK) ? pkg.repositories : []) : entries(pkg.repositories).map(([key, repo]) => (repo === false ? { [key]: false } : repo));
  if (repos.length && !meter.over) {
    section('Repositories');
    table(['Type', 'URL'], repos, (repo) => {
      const off = isObject(repo) && Object.keys(repo).find((key) => repo[key] === false);
      return off ? [cell(off), t('(turned off)')] : isObject(repo) ? [cell(repo.type), cell(repo.url)] : [[], []];
    });
  }

  for (const [key, label] of [['extra', 'Extra'], ['config', 'Config']]) {
    const names = entries(pkg[key]).map(([k]) => k);
    if (names.length && !meter.over) blocks.push(para(`${label}: ${words(names.join(', '))}`));
  }

  const notices = [];
  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  const name = words(pkg.name);
  return { doc: importMeta({ ...(name || title ? { title: name || title } : {}), blocks }), notices };
}
