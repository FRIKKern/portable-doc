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
// Hidden: a URL's user and password, and a value whose name is a secret's (secret-floor.js) (a script
// so named, a NAME=value in a command, quoted or not, a URL query value), an Authorization: Bearer or Basic
// word, an _auth= or _authToken= value and the value after a --password, --token or --secret flag, are
// shown as (hidden).
// Text only: composer is never run, no script runs, no repository or path is read or fetched. All the work
// is drawn from the import's work meter (import-work.js); where it runs out the rest is left out, said in a
// last paragraph and the budget notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { hideCommand } from './masked-doc.js';
import { harmless, ruleFor } from './secret-floor.js';
import { secretKind } from './secret-name.js';
import { safeUrl } from './util.js';

const { floor, secretName } = ruleFor('composer');
const { floor: secretScript } = ruleFor('composer script');

const ROOT_BYTES = 16_384;
const NAME = /^[a-z0-9][a-z0-9_.-]*\/[a-z0-9][a-z0-9_.-]*$/i;
const PLATFORM = /^(?:php(?:-64bit|-ipv6|-zts|-debug)?|hhvm|composer(?:-plugin-api|-runtime-api)?|(?:ext|lib)-.+)$/i;
const HIDDEN = '(hidden)';
const AUTOLOAD = ['psr-4', 'psr-0', 'classmap', 'files', 'exclude-from-classmap'];
const CUT = "The rest of this composer.json was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a composer.json: ${message}` } });

// A flag whose whole last word is a secret (--password, --api-key, --token), not one that only holds it (--sort-keys).
const SECRET_FLAG = /(?:^|-)(?:api-?key|key|token|secret|client-secret|password|passwd|pass)$/i;
// A value: double or single quoted (escapes and line breaks kept inside, a PEM key too), a $( ) or ${ } expansion,
// else up to a space, quote or
// shell separator. Every alternative is linear.
const VALUE = String.raw`"(?:[^"\\]|\\.){0,4096}"|'(?:[^'\\]|\\.){0,4096}'|\$\([^()\n]{0,4096}\)|\$\{[^{}\n]{0,4096}\}|[^\s"'` + '`' + String.raw`;&|)<>,]*`;
// "NAME=value" or 'NAME=value' as one quoted word: the value runs to the closing quote, spaces and escapes and all.
// A pair never starts at an escaped quote, and its value is bounded, so a run of \" is scanned once.
// A name about a secret that is on no list is judged by the word after it, as in a command ('AUTH_URL=… next dev').
const QUOTED_PAIR = /(?<!\\)(["'])(-{0,2}[A-Za-z_][\w.-]*)=((?:\\.|(?!\1)[^\\]){0,4096})\1/g;
// NAME=value after a start, a space, a quote, a colon or a slash (so //registry/:_authToken=x counts); one already
// (hidden) is left.
const NAME_VALUE = new RegExp(String.raw`(^|[\s"'` + '`' + String.raw`:;(,/])(-{0,2}[A-Za-z_][\w.-]*)=(?!\(hidden\))(${VALUE})`, 'g');
// In code only (a script, a command): an Authorization header's credentials (Digest to the end of the line), a
// Bearer token, a secret-named Header: value or JSON "key": "value", and a --secret-flag's value.
const AUTHORIZATION = /(\bAuthorization:\s*)(?!(?:(?:Bearer|Basic|Token|Digest)\s+)?\(hidden\))((?:(?:Bearer|Basic|Token|Digest)\s+)?)([^\s'"`]+)/gi;
const DIGEST = /(\bAuthorization:\s*Digest\s+)[^\n'`]*/gi;
const BEARER = /(\bBearer\s+)(?!\(hidden\))([\w.~+/-]{8,}=*)/gi;
// In words, a credential only when it looks like one (a digit and 8 or more characters, or 20 or more), so
// "Bearer authentication" and "Authorization: required" stay words.
// A JWT anywhere: a JWS (three base64url parts, the first two starting eyJ) or a JWE (five parts, the first starting
// eyJ), with any = padding. It starts only where no word character or - comes before, so each scan begins at most
// once per word and runs over at most its five parts: linear, however long the token.
const BARE_JWT = /(?<![\w-])eyJ[\w-]{2,}(?:\.eyJ[\w-]*\.[\w-]*|(?:\.[\w-]*){4})=*/g;
const tokenLike = (v) => (v.length >= 8 && /\d/.test(v)) || v.length >= 20;
// A flag's value in words: hidden unless it is a plain word ("the --token option"), so --password hunter2 is not.
const plainWord = (v) => /^[A-Za-z]{1,11}$/.test(v);
// In code: npm's `config set //host/:_authToken value` (a space, not =), curl's -u/--user user:password, a
// mysql -pPASSWORD, and a Cookie header's whole value.
const NPM_SETTING = /(:_(?:authToken|auth|password)[ \t]+)(?!\(hidden\))[^\s'"`]+/gi;
const USER_PASSWORD = /((?:^|\s)(?:-u|--user)(?:[ \t]+|=))([^\s:'"`]{1,256}):(?!\(hidden\))[^\s'"`]+/g;
const MYSQL_PASSWORD = /(\b(?:mysql|mysqldump|mysqladmin|mariadb)\b[^\n;&|]{0,200}?[ \t]-p)(?:\\?'[^'\\\n]{1,256}\\?'|\\?"[^"\\\n]{1,256}\\?"|(?=[^\s'"`-])[^\s'"`]+)/g;
const COOKIE = /(\bCookie:[ \t]*)(?!\(hidden\))[^'"`\n]+/gi;
// A header or YAML key: a name with a - or _ in it (X-Api-Key, PRIVATE-TOKEN, api_key), so `key: done` is words.
// Its name's parts are split only at - or _ and bounded, so a long run of letters and _ is tried once, not at every split.
const HEADER = /(^|[\s"'`])([A-Za-z][A-Za-z0-9]{0,63}(?:[-_][A-Za-z0-9]{1,64}){1,8})(:[ \t]*)(?!\(hidden\))([^\s'"`,;]+)/g;
// JSON escaped inside a shell string: \"token\":\"abc\".
const ESCAPED_JSON_PAIR = /(\\"([\w.-]{0,256})\\"\s*:\s*)\\"((?:[^"\\\n]|\\[^"\n]){0,4096})\\"/g;
const JSON_PAIR = /("([\w.-]{0,256})"\s*:\s*)"((?:[^"\\\n]|\\.){0,4096})"/g;
const FLAG_VALUE = new RegExp(String.raw`(^|\s)(--?[A-Za-z][\w-]*)(\s+)(?!\(hidden\))("(?:[^"\\\n]|\\.){0,4096}"|'(?:[^'\\\n]|\\.){0,4096}'|\$\([^()\n]{0,4096}\)|[^\s"'` + '`' + String.raw`;&|)<>-][^\s"'` + '`' + ';&|)<>]*)', 'g');

// NAME=value hidden when its name is secret; else its value is read again (at most `depth` times), so a pair a
// non-secret quoted value swallowed (KEY='a //h/:_auth=x b') is still found.
const namedValue = (secretName, depth) => (all, before, name, value) =>
  value === '(' ? all : secretName(name, value) ? `${before}${name}=${HIDDEN}` : depth > 0 && value.includes('=') ? `${before}${name}=${value.replace(NAME_VALUE, namedValue(secretName, depth - 1))}` : all;

/**
 * `s` with a URL's user and password, a query value whose name is a secret's (secret-floor.js), and such a
 * NAME=value or --name=value (quoted, escaped or after a colon, as in //registry/:_authToken=) shown as (hidden).
 * With { code: true } (a script or command, never words), also an Authorization header's or a Bearer token's
 * credentials, a secret-named Header: value or JSON "key": "value", and a --password, --token or --api-key value.
 * A password holding a raw @ is hidden up to the last @ before a /, ? or # (see REST_OF_PASSWORD).
 * Every pattern is linear in `s`. The steps go by the names on the list first, on `s` as it is written, and then by the
 * shared rule on what they leave.
 */
export function hideSecrets(s, { code = false } = {}) {
  return [listed, secretName].reduce((left, rule) => hideAll(left, code, rule).replace(REST_OF_PASSWORD, `//${HIDDEN}@`), s);
}
const listed = (name, value) => floor(name) && !harmless(name, value);

// What is left of a password after the first pass hid it only up to its first @ (//u:p@ss@host): the rest, up to
// the last @ before a /, ? or #, as in //(hidden)@ss@host or //(hidden)@@x@host. It runs last and only takes text
// away, so it never shows a word the other patterns hid, and an @ in a query or fragment is left alone.
const REST_OF_PASSWORD = /\/\/\(hidden\)@(?:[^\s/?#@]*@)+/g;

function hideAll(s, code, secretName) {
  const out = s
    .replace(/\/\/[^\s/@]+@/g, `//${HIDDEN}@`)
    .replace(/([?&][\w.-]+)=([^&#\s]*)/g, (all, name, value) => (secretName(name, value) ? `${name}=${HIDDEN}` : all))
    .replace(BARE_JWT, HIDDEN)
    .replace(QUOTED_PAIR, (all, quote, name, value) => (secretName(name, floor(name) || secretKind(name) !== 'about' ? value : value.split(/\s/, 1)[0]) ? `${quote}${name}=${HIDDEN}${quote}` : all))
    .replace(NAME_VALUE, namedValue(secretName, 2))
    .replace(AUTHORIZATION, (all, head, scheme, value) => (code || tokenLike(value) ? `${head}${scheme}${HIDDEN}` : all))
    .replace(BEARER, (all, head, value) => (code || tokenLike(value) ? `${head}${HIDDEN}` : all))
    .replace(FLAG_VALUE, (all, before, flag, gap, value) => (SECRET_FLAG.test(flag) && !/^--no-/i.test(flag) && (code || !plainWord(value)) ? `${before}${flag}${gap}${HIDDEN}` : all));
  if (!code) return out;
  return out
    .replace(DIGEST, `$1${HIDDEN}`)
    .replace(NPM_SETTING, `$1${HIDDEN}`)
    .replace(USER_PASSWORD, `$1$2:${HIDDEN}`)
    .replace(MYSQL_PASSWORD, `$1${HIDDEN}`)
    .replace(COOKIE, (all, head) => (all.slice(head.length).trim() === HIDDEN ? all : `${head}${HIDDEN}`))
    .replace(HEADER, (all, before, name, colon, value) => (secretName(name, value) ? `${before}${name}${colon}${HIDDEN}` : all))
    .replace(JSON_PAIR, (all, head, name, value) => (secretName(name, value) ? `${head}"${HIDDEN}"` : all))
    .replace(ESCAPED_JSON_PAIR, (all, head, name, value) => (secretName(name, value) ? `${head}\\"${HIDDEN}\\"` : all));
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
  const code = (v, hide = (s) => hideSecrets(s, { code: true })) => (str(v) && meter.spend(str(v).length) ? [{ type: 'code', value: hide(str(v)) }] : []);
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
    const command = (c) => (/^@[^\s@]+$/.test(c) && named.has(c.slice(1)) ? [{ type: 'link', href: '#scripts', children: cell(c) }] : code(c, (s) => hideCommand(hideSecrets(s, { code: true }))));
    section('Scripts', 'scripts');
    table(['Script', 'Runs', ...(about ? ['About'] : [])], scripts, ([name, value]) => {
      const all = Array.isArray(value) ? (meter.spend(value.length) ? value : []) : [value];
      const runs = secretScript(name) ? t(HIDDEN) : all.filter((c) => typeof c === 'string').flatMap((c, i) => [...(i ? t(', ') : []), ...command(c)]);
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
