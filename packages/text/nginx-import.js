// SPDX-License-Identifier: Apache-2.0
// fromNginx: an nginx config file as a server reference doc. Text only: nginx is never run or reloaded, no
// include is read and no upstream is contacted. A small reader of its own: directives ending in ;, blocks in
// { } (nested by a stack, never by recursion), "…" and '…' strings, ${name} in words, and # comments; the
// comment lines right above a directive are its note. Written, under the file name as the title:
//   # Includes     each include's path, named and never read
//   # Upstreams    name, servers, balancing method, note
//   # <server>     per server block, headed by its first server_name (or "default server"): its note, a
//                  facts table (listen, names, root, index, ssl_protocols, certificate, key, …) and a
//                  Locations table (match, path as code, what it does: proxy_pass, root or alias, return,
//                  try_files, headers set; note)
// Key files, password files, password or secret values, Authorization, Cookie and key, token, secret or auth header
// values, and a URL's user and password (proxy_pass, upstream servers) are shown
// as "(hidden)". Every character, token and cell is drawn from the import's work meter (import-work.js); where
// it runs out the rest is left out, said in a last paragraph and the budget notice. The finished doc and its
// notices then go through the shared URL masking (maskDoc), which can only hide more.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { hideInText, maskDoc } from './masked-doc.js';
import { maskedImport } from './url-secret.js';
import { safeUrl } from './util.js';

/** The work of one token over its length. */
export const TOKEN_WORK = 8;
/** The notice for text the reader stops at: what was read before it is kept. */
export const SYNTAX = 'nginx_syntax';
/** The notice for an include: the file it names is never read. */
export const INCLUDE = 'include_not_followed';
export const HIDDEN = '(hidden)';
const CUT = "The rest of this config was not read: the import's work budget ran out.";
// Blanks; a line end; a comment; a punctuator; a quote; a word (${name} and quotes after its start kept in it).
const TOKEN = /([^\S\n]+)|(\n)|#([^\n]*)|([{};])|(["'])|((?:\$\{[\w]*\}|[^\s{};"'#])(?:\$\{[\w]*\}|[^\s{};])*)/y;
// A variable ($arg_id, $1, ${name}): no password to hide.
const NGINX_VARIABLES = /^(?:\$(?:\w+|\{\w+\}))+$/;
const SECRET = /key|password|passwd|secret|user_file/i;
const MATCH = { '=': 'exact', '~': 'regex', '~*': 'regex, any case', '^~': 'prefix, before regex' };
const FACTS = [['root', 'Root'], ['index', 'Index'], ['ssl_protocols', 'SSL protocols'], ['ssl_certificate', 'Certificate'], ['return', 'Returns'], ['proxy_pass', 'Proxy to']];
const BALANCING = ['least_conn', 'ip_hash', 'hash', 'random', 'least_time', 'sticky', 'ntlm'];

const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (s) => (s ? [{ type: 'code', value: s }] : []);
const joined = (parts, sep = ', ') => parts.flatMap((p, i) => (i ? [...t(sep), ...p] : p));

/** The tokens of `src`, each { k: 'nl' | 'note' | 'punct' | 'word', v, line }, charged to `meter`; `stop` set where it could not go on. */
function tokenize(src, meter) {
  const out = [];
  let at = 0;
  let line = 1;
  while (at < src.length) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(src);
    let end = at + m[0].length;
    let tok = null;
    if (m[5]) {
      // A string: to its closing quote, a \ taking the next character; it may run over lines.
      for (end = at + 1; end < src.length && src[end] !== m[5]; end += src[end] === '\\' ? 2 : 1) if (!meter.spend(1)) return { out, stop: { budget: true, line }, line };
      if (end >= src.length) return { out, stop: { why: 'a string that is never closed', line }, line };
      tok = { k: 'word', v: src.slice(at + 1, end++).replace(/\\([\s\S])/g, '$1') };
    } else if (m[2]) tok = { k: 'nl' };
    else if (m[3] !== undefined) tok = { k: 'note', v: m[3].trim() };
    else if (m[4]) tok = { k: 'punct', v: m[4] };
    else if (m[6]) tok = { k: 'word', v: m[6] };
    if (!meter.spend(TOKEN_WORK + (m[5] ? 0 : end - at))) return { out, stop: { budget: true, line }, line };
    if (tok) out.push({ ...tok, line });
    line += m[2] ? 1 : m[5] ? src.slice(at, end).split('\n').length - 1 : 0;
    at = end;
  }
  return { out, stop: null, line };
}

/** The directives of `tokens` as a tree: each { name, args, note, line, kids (a block's directives, or null), up }. */
function parse(tokens, meter) {
  const top = { name: '', args: [], kids: [], up: null };
  let body = top;
  let words = [];
  let note = [];
  let lastNl = false;
  let done = null;
  // Tokens the read was charged for are parsed even when it ran out: no more than it read.
  const free = meter.over;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!free && !meter.spend(1)) break;
    if (tok.k === 'nl') {
      if (lastNl && !words.length) note = [];
      lastNl = true;
      continue;
    }
    lastNl = false;
    if (tok.k === 'note') {
      const prev = body.kids.at(-1);
      // A comment after a directive on its own line is that directive's note; else the next one's.
      if (!words.length && prev && prev.line === tok.line && !prev.kids && !prev.note) prev.note = tok.v;
      else if (!words.length) note.push(tok.v);
    } else if (tok.k === 'word') words.push(tok);
    else if (tok.v === '}') {
      if (words.length || !body.up) return { top, done: tok.line, why: words.length ? 'a directive with no ;' : 'a } with no {' };
      body = body.up;
      note = [];
    } else {
      if (!words.length) return { top, done: tok.line, why: `a ${tok.v} with no directive` };
      const d = { name: words[0].v, args: words.slice(1).map((w) => w.v), note: note.join(' '), line: words[0].line, kids: tok.v === '{' ? [] : null, up: body };
      body.kids.push(d);
      if (d.kids) body = d;
      words = [];
      note = [];
    }
    done = tok.line;
  }
  return { top, done, why: words.length ? 'a directive with no ;' : body !== top ? 'a block that is never closed' : '' };
}

// A header whose value is a credential: Authorization and Cookie ones, and any whose name holds key, token,
// secret, password or auth (X-Api-Key, X-Auth-Token).
const hiddenHeader = (args) => /^(?:authorization|cookie|proxy-authorization|set-cookie)$|key|token|secret|passw|auth/i.test(args[0] ?? '');
// A URL's user and password (proxy_pass http://user:password@host), from each //. The class holds no /, so no
// character is read twice.
const user = (s) => s.replace(/\/\/[^\s/@'"]+@/g, `//${HIDDEN}@`);
// An address with one is masked as written first: with its user away, the password can't be found. A password that
// holds the // takes it along, so what comes after it is hidden up to the @, as it was.
const creds = (s) => (user(s) === s ? s : user(hideInText(s, NGINX_VARIABLES)).replace(/\(hidden\)[^\s/@'"]*@/g, `${HIDDEN}@`));

/**
 * An nginx config's text as { doc, notices }, by the rules above; `title` the doc's title (the file name).
 * `limits` are the import's limits or its meter. Never throws (URL masking that cannot finish is a usage failure,
 * decision 0022), reads no file and fetches nothing.
 */
export function fromNginx(text, limits, options) {
  return maskedImport((source, budget, given) => maskDoc(readNginx(source, budget, given), NGINX_VARIABLES), text, limits, options);
}

function readNginx(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '');
  const { out: tokens, stop, line: last } = tokenize(src, meter);
  const read = parse(tokens, meter);
  // Once the read ran out, what it read is still written: cells are fewer than the tokens charged for them.
  const readOver = meter.over;
  const spend = (n) => readOver || meter.spend(n);
  const blocks = [];
  const notices = [];
  const upstreams = [];
  const servers = [];
  const includes = [];
  // Every directive, in order, by a stack.
  for (const stack = [...read.top.kids].reverse(); stack.length; ) {
    const d = stack.pop();
    if (!spend(1)) break;
    if (d.name === 'include') includes.push(d);
    else if (d.name === 'upstream' && d.kids) upstreams.push(d);
    else if (d.name === 'server' && d.kids) servers.push(d);
    if (d.kids) for (let k = d.kids.length - 1; k >= 0; k--) stack.push(d.kids[k]);
  }
  const table = (head, rows) => spend((rows.length + 1) * head.length * CELL_WORK) && blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: rows.map((r) => r()) });
  const heading = (words) => blocks.push({ type: 'heading', level: 1, content: t(words) });

  if (includes.length && spend(includes.length * CELL_WORK)) {
    heading('Includes');
    blocks.push({ type: 'list', ordered: false, items: includes.map((d) => ({ content: [...code(d.args.join(' ')), ...t(': not read')] })) });
    for (const d of includes) notices.push({ code: INCLUDE, importer: 'nginx', path: '', line: d.line, fix: `the file ${d.args.join(' ')} names was not read` });
  }
  if (upstreams.length && spend(CELL_WORK)) {
    heading('Upstreams');
    table(['Name', 'Servers', 'Balancing', 'Note'], upstreams.map((u) => () => {
      const method = u.kids.find((d) => BALANCING.includes(d.name));
      return [t(u.args.join(' ')), joined(u.kids.filter((d) => d.name === 'server').map((d) => code(creds(d.args.join(' '))))), method ? code([method.name, ...method.args].join(' ')) : t('round robin'), t(u.note)];
    }));
  }
  for (const s of servers) {
    if (!spend(CELL_WORK)) break;
    const all = (name) => s.kids.filter((d) => d.name === name);
    const names = all('server_name').flatMap((d) => d.args);
    heading(names[0] && names[0] !== '_' ? names[0] : 'default server');
    if (s.note) blocks.push({ type: 'paragraph', content: t(s.note) });
    const facts = [];
    const fact = (label, cells) => cells.length && facts.push(() => [t(label), joined(cells)]);
    fact('Listen', all('listen').map((d) => code(d.args.join(' '))));
    fact('Names', names.map(code));
    for (const [name, label] of FACTS) fact(label, all(name).map((d) => code(creds(d.args.join(' ')))));
    for (const d of s.kids) if (!d.kids && d.name !== 'ssl_certificate' && SECRET.test(d.name)) facts.push(() => [code(d.name), t(HIDDEN)]);
    fact('Headers', s.kids.filter((d) => /^(add_header|proxy_set_header)$/.test(d.name)).map((d) => [...code(d.args[0] ?? ''), ...t(' '), ...(hiddenHeader(d.args) ? t(HIDDEN) : code(creds(d.args.slice(1).join(' '))))]));
    if (facts.length) table(['Setting', 'Value'], facts);
    const locations = [];
    for (const stack = s.kids.filter((d) => d.name === 'location' && d.kids).reverse(); stack.length; ) {
      const l = stack.pop();
      if (!spend(1)) break;
      locations.push(l);
      for (let k = l.kids.length - 1; k >= 0; k--) if (l.kids[k].name === 'location' && l.kids[k].kids) stack.push(l.kids[k]);
    }
    if (!locations.length || !spend(CELL_WORK)) continue;
    blocks.push({ type: 'heading', level: 2, content: t('Locations') });
    table(['Match', 'Path', 'Does', 'Note'], locations.map((l) => () => {
      const named = l.args.length === 1 && l.args[0].startsWith('@');
      const match = l.args.length > 1 ? (Object.hasOwn(MATCH, l.args[0]) ? MATCH[l.args[0]] : l.args[0]) : named ? 'named' : 'prefix';
      const does = l.kids.filter((d) => !d.kids).flatMap((d) => {
        const all = creds(d.args.join(' '));
        if (d.name === 'proxy_pass') return [[...t('proxy to '), ...code(all)]];
        if (d.name === 'root' || d.name === 'alias') return [[...t(`${d.name === 'root' ? 'serves' : 'alias'} `), ...code(all)]];
        if (d.name === 'try_files') return [[...t('tries '), ...code(all)]];
        if (d.name === 'return') {
          // A return address is a link only when it holds no user or password; else it is code, with them hidden.
          const target = d.args.at(-1) ?? '';
          const href = d.args.length > 1 && user(target) === target && /^https?:\/\/[^$]*$/i.test(target) ? safeUrl(target) : null;
          return [[...t('returns '), ...(href ? [...code(d.args.slice(0, -1).join(' ')), ...t(' '), { type: 'link', href, children: t(target) }] : code(all))]];
        }
        if (d.name === 'proxy_set_header' || d.name === 'add_header') return [[...t('header '), ...code(d.args[0] ?? ''), ...t(' '), ...(hiddenHeader(d.args) ? t(HIDDEN) : code(creds(d.args.slice(1).join(' '))))]];
        if (SECRET.test(d.name)) return [[...code(d.name), ...t(` ${HIDDEN}`)]];
        return [];
      });
      return [t(match), code(l.args.at(-1) ?? ''), joined(does, '; '), t(l.note)];
    }));
  }

  if (meter.over || stop?.budget) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, stop?.line ?? read.done ?? 1, last));
  } else if (stop || read.why) {
    notices.push({ code: SYNTAX, path: '', line: stop ? stop.line : (read.done ?? last), fix: `the config was read up to here: ${stop ? stop.why : read.why}` });
  }
  return { doc: importMeta({ ...(title ? { title } : {}), blocks }), notices };
}
