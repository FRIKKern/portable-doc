// SPDX-License-Identifier: Apache-2.0
// fromCaddyfile: a Caddyfile as a site reference doc. Text only: caddy is never run, no import is read and no
// upstream is contacted. A small reader of its own: one directive per line, a { word ending a line opens its
// block and a } word closes it (nested by a stack, never by recursion), "…" and `…` tokens, {placeholders} kept
// as words, and # comments; the comment lines right above a directive are its note. Written, under the file
// name as the title:
//   # Imports          each import of a file, named and never read
//   # Global options   the leading { } block as a table of option and value
//   # Snippets         each (name) with its directives
//   # <addresses>      per site block: a Matchers table (@name and its conditions), a Routes table in written
//                      order (matcher, directive, target, note; handle, handle_path and route blocks opened)
//                      and a TLS table
// Key, token, secret and password values, dns provider tokens, basicauth hashes and Authorization or Cookie
// header values, and the password in an address (https://user:pass@host), are shown as "(hidden)". Every token and
// cell is drawn from the import's work meter (import-work.js); where it runs out the rest is left out, said in a
// last paragraph and the budget notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

/** The work of one token over its length. */
export const TOKEN_WORK = 8;
/** The notice for text the reader stops at: what was read before it is kept. */
export const SYNTAX = 'caddyfile_syntax';
/** The notice for an import of a file: the file is never read. */
export const IMPORT = 'import_not_followed';
export const HIDDEN = '(hidden)';
const CUT = "The rest of this Caddyfile was not read: the import's work budget ran out.";
// Blanks; a line end; a comment; a quote opening a token; a word.
const TOKEN = /([^\S\n]+)|(\n)|#([^\n]*)|(["`])|([^\s"`#]\S*)/y;
const SECRET = /key|token|secret|password/i;
const CONTAINERS = new Set(['handle', 'handle_path', 'route', 'handle_errors']);
const NEEDS_TARGET = new Set(['redir', 'root', 'rewrite', 'reverse_proxy', 'uri']);

// The secrets in an address: the password of its user part, and a secret ?pair value.
// Where an address's authority ends: its path, query or fragment, a , or | between addresses, or the end of its word.
const AUTH_END = /[/?#,|\s"`<>\\]/;
const SCHEME_CHAR = /[A-Za-z0-9+.-]/;
// A pair's value stops at @ / ? # & ; , so a token=value in a user part never takes in the host or path after it.
const PAIR = /(^|[?&;\s])([A-Za-z_][\w.-]{0,64})=([^@/?#&;,\s"`<>\\]*)/g;
const SECRET_PAIR = /pass(?:word|wd)?$|^pwd$|secret|token|api[-_]?key|^key$|^auth$|credential|accountkey|accesskey|^sig$|signature/i;

/**
 * `s` with each address's password and secret pair values shown as (hidden). The user part ends at the last @ of the
 * authority, which ends at the first / ? # , or |, so a password holding @ or ' is hidden whole and an @ in a path or a
 * query (?email=a@b) is never read as one: the : and the @ of user:password@ both sit in the authority. An authority
 * opening with [ is an IPv6 host ([2001:db8::1]:8443), never a user part. A user part with no : is hidden when it
 * reads as a token (a digit and 8 or more characters, or 20 or more). Every :// in `s` starts an address, so each of
 * a list (https://a:p@one,https://b:q@two) and one in a query (?next=https://x:y@z) is hidden. Linear: the walk reads
 * only each authority, up to where the next :// can start, and PAIR reads each character once.
 */
function hideAddressSecrets(s) {
  let out = '';
  let from = 0;
  // Each address's host and port as [start, end) in `out`: a name=value there (foo.example;token=bar) is no secret pair.
  const hosts = [];
  for (let at = s.indexOf('://'); at !== -1; ) {
    let end = at + 3;
    let authAt = -1;
    for (; end < s.length && !AUTH_END.test(s[end]); end++) if (s[end] === '@') authAt = end;
    const userEnd = s[at + 3] === '[' ? -1 : authAt;
    if (at > 0 && SCHEME_CHAR.test(s[at - 1]) && userEnd > at + 3) {
      const user = s.slice(at + 3, userEnd);
      const c = user.indexOf(':');
      const start = c !== -1 ? at + 4 + c : (user.length >= 8 && /\d/.test(user)) || user.length >= 20 ? at + 3 : userEnd;
      if (start < userEnd && s.slice(start, userEnd) !== HIDDEN) {
        out += s.slice(from, start) + HIDDEN;
        from = userEnd;
      }
    }
    const hostStart = Math.max(userEnd + 1, at + 3);
    hosts.push([out.length + hostStart - from, out.length + end - from]);
    // The next address: an authority that stopped at the / of a :// (https://https://u:p@h, a:p@h1;https://b:q@h2)
    // leaves that :// one back, so the search starts at its :. That : is past `at`, so the walk always moves on.
    at = s.indexOf('://', Math.max(s[end - 1] === ':' ? end - 1 : end, at + 1));
  }
  out += s.slice(from);
  // PAIR's matches and the hosts both run forward, so one pointer walks the hosts once: linear.
  let h = 0;
  return out.replace(PAIR, (all, lead, name, value, i) => {
    const p = i + lead.length;
    while (h < hosts.length && hosts[h][1] <= p) h++;
    const inHost = h < hosts.length && hosts[h][0] <= p;
    return value && value !== HIDDEN && SECRET_PAIR.test(name) && !inHost ? `${lead}${name}=${HIDDEN}` : all;
  });
}

// Every word shown goes through hideAddressSecrets, so an upstream or a redirect written https://user:pass@host shows
// its password as (hidden).
const t = (value) => (value ? [{ type: 'text', value: hideAddressSecrets(value) }] : []);
const code = (s) => (s ? [{ type: 'code', value: hideAddressSecrets(s) }] : []);
const joined = (parts, sep = ', ') => parts.flatMap((p, i) => (i ? [...t(sep), ...p] : p));

/** The tokens of `src`, each { k: 'nl' | 'note' | 'word', v, q (quoted), line }, charged to `meter`; `stop` set where it could not go on. */
function tokenize(src, meter) {
  const out = [];
  let at = 0;
  let line = 1;
  while (at < src.length) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(src);
    let end = at + m[0].length;
    let tok = null;
    if (m[4]) {
      // A quoted token, over lines if need be: "…" takes \" as a quote, `…` is raw.
      for (end = at + 1; end < src.length && src[end] !== m[4]; end += m[4] === '"' && src[end] === '\\' ? 2 : 1) if (!meter.spend(1)) return { out, stop: { budget: true, line }, line };
      if (end >= src.length) return { out, stop: { why: 'a quoted token that is never closed', line }, line };
      const v = src.slice(at + 1, end++);
      tok = { k: 'word', q: true, v: m[4] === '"' ? v.replace(/\\"/g, '"') : v };
    } else if (m[2]) tok = { k: 'nl' };
    else if (m[3] !== undefined) tok = { k: 'note', v: m[3].trim() };
    else if (m[5]) tok = { k: 'word', v: m[5] };
    if (!meter.spend(TOKEN_WORK + (m[4] ? 0 : end - at))) return { out, stop: { budget: true, line }, line };
    if (tok) out.push({ ...tok, line });
    line += m[2] ? 1 : m[4] ? src.slice(at, end).split('\n').length - 1 : 0;
    at = end;
  }
  return { out, stop: null, line };
}

/** The directives of `tokens` as a tree: each { name, args, note, line, kids (a block's directives, or null), up }. */
function parse(tokens, meter) {
  const top = { kids: [], up: null };
  let body = top;
  let words = [];
  let note = [];
  let blank = false;
  let done = null;
  const free = meter.over;
  const add = (kids) => {
    const d = { name: words[0]?.v ?? '', args: words.slice(1).map((w) => w.v), note: note.join(' '), line: words[0]?.line ?? done, kids, up: body };
    body.kids.push(d);
    words = [];
    note = [];
    return d;
  };
  for (const tok of tokens) {
    if (!free && !meter.spend(1)) break;
    if (tok.k === 'nl') {
      if (words.length) add(null);
      else if (blank) note = [];
      blank = true;
      continue;
    }
    blank = false;
    if (tok.k === 'note') {
      const prev = body.kids.at(-1);
      // A comment after a directive on its line is its note, as are the lines right above it.
      if (!words.length && prev && prev.line === tok.line && !prev.note) prev.note = tok.v;
      else note.push(tok.v);
    } else if (tok.v === '{' && !tok.q) {
      done = tok.line;
      body = add([]);
    } else if (tok.v === '}' && !tok.q) {
      if (words.length) add(null);
      if (!body.up) return { top, done: tok.line, why: 'a } with no {' };
      body = body.up;
      note = [];
    } else words.push(tok);
    done = tok.line;
  }
  if (words.length) add(null);
  return { top, done, why: body !== top ? 'a block that is never closed' : '' };
}

/** A directive's matcher token (@name, a /path or *), or ''. */
const matcherOf = (d) => (/^[@/*]/.test(d.args[0] ?? '') && (d.args.length > 1 || !NEEDS_TARGET.has(d.name)) ? d.args[0] : '');

const AUTH_HEADER = /^[+-]?(authorization|cookie|proxy-authorization|set-cookie)$/i;

/** A directive's arguments as inline nodes, with secret values hidden. */
function shown(name, args) {
  if (SECRET.test(name)) return t(HIDDEN);
  if (name === 'dns' || name === 'acme_dns') return [...code(args[0] ?? ''), ...t(args.length > 1 ? ` ${HIDDEN}` : '')];
  const auth = args.findIndex((a) => AUTH_HEADER.test(a));
  if (auth >= 0 && /header/.test(name)) return [...code(args.slice(0, auth + 1).join(' ')), ...t(` ${HIDDEN}`)];
  return code(args.join(' '));
}

/** A block's directives in one line: `name args; …`, a block in a block as {…}; basicauth users with their hashes hidden. */
function inBlock(d, spend) {
  if (!d.kids || !spend(d.kids.length)) return [];
  const auth = /^basic_?auth$/.test(d.name);
  return joined(d.kids.map((k) => [...code(k.name), ...t(k.args.length || auth ? ' ' : ''), ...(auth ? t(HIDDEN) : shown(k.name, k.args)), ...t(k.kids ? ' {…}' : '')]), '; ');
}

/**
 * A Caddyfile's text as { doc, notices }, by the rules above; `title` the doc's title (the file name).
 * `limits` are the import's limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromCaddyfile(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const { out: tokens, stop, line: last } = tokenize(src, meter);
  const read = parse(tokens, meter);
  const readOver = meter.over;
  const spend = (n) => readOver || meter.spend(n);
  const blocks = [];
  const notices = [];
  const heading = (level, words) => blocks.push({ type: 'heading', level, content: t(words) });
  const table = (head, rows) => rows.length && spend((rows.length + 1) * head.length * CELL_WORK) && blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: rows.map((r) => r()) });

  // The top: the global options block, snippets, imports and sites; a first line with no block is the one site of the file.
  let global = null;
  const snippets = [];
  const sites = [];
  const imports = [];
  for (const d of read.top.kids) {
    if (!spend(1)) break;
    const one = sites.at(-1)?.one;
    if (one) one.kids.push(d);
    else if (d.name === 'import') imports.push(d);
    else if (!d.name && d.kids && !global && !sites.length) global = d;
    else if (/^\(.+\)$/.test(d.name) && d.kids) snippets.push(d);
    else sites.push({ note: d.note, addresses: [d.name, ...d.args].flatMap((a) => a.split(',')).filter(Boolean), kids: d.kids ?? [], one: d.kids ? null : { kids: [] } });
  }
  for (const s of sites) if (s.one) s.kids = s.one.kids;
  const names = new Set(snippets.map((d) => d.name.slice(1, -1)));
  const fileImport = (d) => !names.has(d.args[0]) && imports.push(d);

  const rowsOf = [];
  for (const s of sites) {
    const matchers = [];
    const routes = [];
    const tls = [];
    for (const stack = s.kids.map((d) => ({ d, in: null })).reverse(); stack.length; ) {
      const { d, in: parent } = stack.pop();
      if (!spend(1)) break;
      if (d.name.startsWith('@')) matchers.push(d);
      else if (d.name === 'tls') tls.push(d);
      else {
        if (d.name === 'import') fileImport(d);
        routes.push({ d, parent });
        if (CONTAINERS.has(d.name) && d.kids) for (let k = d.kids.length - 1; k >= 0; k--) stack.push({ d: d.kids[k], in: d });
      }
    }
    rowsOf.push({ s, matchers, routes, tls });
  }

  if (imports.length && spend(imports.length * CELL_WORK)) {
    heading(1, 'Imports');
    blocks.push({ type: 'list', ordered: false, items: imports.map((d) => ({ content: [...code(d.args.join(' ')), ...t(': not read')] })) });
    for (const d of imports) notices.push({ code: IMPORT, importer: 'caddyfile', path: '', line: d.line, fix: `the file ${hideAddressSecrets(d.args.join(' '))} names was not read` });
  }
  if (global?.kids.length && spend(CELL_WORK)) {
    heading(1, 'Global options');
    table(['Option', 'Value', 'Note'], global.kids.map((d) => () => [code(d.name), [...shown(d.name, d.args), ...t(d.kids && d.args.length ? ': ' : ''), ...inBlock(d, spend)], t(d.note)]));
  }
  if (snippets.length && spend(snippets.length * CELL_WORK)) {
    heading(1, 'Snippets');
    blocks.push({ type: 'list', ordered: false, items: snippets.map((d) => ({ content: [...code(d.name), ...t(d.kids.length ? ': ' : ''), ...inBlock(d, spend)] })) });
  }
  for (const { s, matchers, routes, tls } of rowsOf) {
    if (!spend(CELL_WORK)) break;
    heading(1, s.addresses.join(', ') || 'site');
    if (s.note) blocks.push({ type: 'paragraph', content: t(s.note) });
    const root = s.kids.find((d) => d.name === 'root');
    if (matchers.length && spend(CELL_WORK)) {
      heading(2, 'Matchers');
      table(['Matcher', 'Matches', 'Note'], matchers.map((d) => () => [code(d.name), d.kids ? inBlock(d, spend) : [...code(d.args[0] ?? ''), ...t(d.args.length > 1 ? ' ' : ''), ...shown(d.args[0] ?? '', d.args.slice(1))], t(d.note)]));
    }
    if (routes.length && spend(CELL_WORK)) {
      heading(2, 'Routes');
      table(['Matcher', 'Directive', 'Target', 'Note'], routes.map(({ d, parent }) => () => {
        const matcher = matcherOf(d);
        const rest = matcher ? d.args.slice(1) : d.args;
        return [code(matcher || (parent && matcherOf(parent))), code(d.name), target(d, rest, matcher, root, names, spend), t([parent && `in ${parent.name}`, d.note].filter(Boolean).join('; '))];
      }));
    }
    if (tls.length && spend(CELL_WORK)) {
      heading(2, 'TLS');
      table(['Setting', 'Value'], tls.flatMap((d) => [
        ...(d.args.length === 2 ? [() => [t('Certificate'), code(d.args[0])], () => [t('Key'), t(HIDDEN)]] : d.args.length ? [() => [t('Mode'), shown('tls', d.args)]] : []),
        ...(d.kids ?? []).map((k) => () => [code(k.name), [...shown(k.name, k.args), ...t(k.kids ? ': ' : ''), ...(k.name === 'dns' ? (k.kids?.length ? t(HIDDEN) : []) : inBlock(k, spend))]]),
      ]));
    }
  }

  if (meter.over || stop?.budget) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, stop?.line ?? read.done ?? 1, last));
  } else if (stop || read.why) {
    notices.push({ code: SYNTAX, path: '', line: stop ? stop.line : (read.done ?? last), fix: `the Caddyfile was read up to here: ${stop ? stop.why : read.why}` });
  }
  return { doc: importMeta({ ...(title ? { title } : {}), blocks }), notices };
}

/** What a route directive does, as inline nodes. */
function target(d, rest, matcher, root, names, spend) {
  const all = rest.join(' ');
  if (d.name === 'reverse_proxy') return [...t('proxy to '), ...joined([...rest, ...(d.kids ?? []).filter((k) => k.name === 'to').flatMap((k) => k.args)].map(code))];
  if (d.name === 'file_server') {
    const from = d.kids?.find((k) => k.name === 'root') ?? root;
    const path = from ? from.args.slice(matcherOf(from) ? 1 : 0).join(' ') : '';
    return [...t(path ? 'serves files from ' : 'serves files'), ...code(path), ...t(rest.length ? ` (${all})` : '')];
  }
  if (d.name === 'redir') {
    const href = /^https?:\/\//i.test(rest[0] ?? '') && !/[{}]/.test(rest[0]) ? safeUrl(hideAddressSecrets(rest[0])) : null;
    return [...t('redirects to '), ...(href ? [{ type: 'link', href, children: t(rest[0]) }] : code(rest[0] ?? '')), ...t(rest[1] ? ` (${rest[1]})` : '')];
  }
  if (d.name === 'respond') return [...t('responds '), ...code(all)];
  if (d.name === 'handle_path') return [...t('strips the prefix '), ...code(matcher)];
  if (d.name === 'import') return names.has(rest[0]) ? [...t('the snippet '), ...code(`(${rest[0]})`)] : [...t('the file '), ...code(all), ...t(', not read')];
  if (/^basic_?auth$/.test(d.name)) return [...t('users '), ...joined((d.kids ?? []).map((k) => [...code(k.name), ...t(` ${HIDDEN}`)]))];
  if (CONTAINERS.has(d.name)) return [];
  return [...shown(d.name, rest), ...t(d.kids && rest.length ? ': ' : ''), ...inBlock(d, spend)];
}
