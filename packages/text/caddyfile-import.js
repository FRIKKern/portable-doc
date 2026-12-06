// SPDX-License-Identifier: Apache-2.0
// fromCaddyfile: a Caddyfile as a site reference doc. Text only: caddy is never run, no import is read, no
// upstream or address is contacted. A small reader of its own: tokens split by blanks, "quoted" (\" kept) and
// `backtick` tokens, # comments, a bare { or } a brace (so {placeholders} stay words), each line one entry
// whose trailing { opens a block, nested by a stack, never by recursion. Written, under the file name as title:
//   # Global options  the first block with no address: a table of option and value
//   # Snippets        each (name) block as a list item with its directives
//   # Imports         import lines, named and never read
//   # <addresses>     per site block: Routes (matcher, directive, target, note) in written order, the
//                     directives inside handle, handle_path and route after it; Matchers; TLS settings
// dns provider tokens, basicauth hashes, bcrypt hashes and the values of a key, token, secret or password
// setting are shown as (hidden), with one notice counting them. Every token and row is drawn from the import's
// work meter (import-work.js); where it runs out the rest is left out, said in a last paragraph and the notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

/** The work of one token over its length. */
export const TOKEN_WORK = 8;
/** The notice for a brace or quote the reader could not match: what was read is kept. */
export const SYNTAX = 'caddyfile_syntax';
/** The notice counting the values shown as (hidden). */
export const HIDDEN = 'caddyfile_values_hidden';
/** The notice naming the import lines, which are not read. */
export const IMPORTS = 'caddyfile_imports_not_read';
const CUT = "The rest of this Caddyfile was not read: the import's work budget ran out.";
// Blanks; a line end; a comment; a word (to the next blank); an opening quote.
const TOKEN = /([^\S\n]+)|(\n)|(#[^\n]*)|([^\s"`]\S*)|(["`])/y;
const SECRET_NAME = /(?:^|_)(?:key|token|secret|password|passwd)$/i;
const SECRET_VALUE = /^\$2[aby]\$|^[A-Za-z0-9+/]{40,}={0,2}$/;
const GROUPS = new Set(['handle', 'handle_path', 'route', 'handle_errors']);
const AUTH = new Set(['basicauth', 'basic_auth']);

const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (s) => (s ? [{ type: 'code', value: s }] : []);

/** The tokens of `src`, each { v, q: quoted, nl, note, line }, charged to `meter`; `stop` where it could not go on. */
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
      // A quoted token: its close found by indexOf hops, each charged; \" inside a "…" token.
      let close = -1;
      for (let from = at + 1; ; from = close + 1) {
        close = src.indexOf(m[5], from);
        if (!meter.spend(TOKEN_WORK + (close === -1 ? src.length : close) - from)) return { out, stop: { line, budget: true } };
        let b = close;
        while (m[5] === '"' && close !== -1 && src[b - 1] === '\\') b--;
        if (close === -1 || (close - b) % 2 === 0) break;
      }
      if (close === -1) return { out, stop: { line, why: `a ${m[5]} quote that is never closed` } };
      end = close + 1;
      const raw = src.slice(at + 1, close);
      tok = { v: m[5] === '"' ? raw.replace(/\\(["\\])/g, '$1') : raw, q: true };
    } else if (!meter.spend(TOKEN_WORK + end - at)) return { out, stop: { line, budget: true } };
    else if (m[2]) tok = { nl: true };
    else if (m[3]) tok = { note: m[3].replace(/^#+/, '').trim() };
    else if (m[4]) tok = { v: m[4], q: false };
    if (tok) out.push({ ...tok, line });
    line += m[2] ? 1 : m[5] ? src.slice(at, end).split('\n').length - 1 : 0;
    at = end;
  }
  return { out, stop: null };
}

/** The entries of `tokens`: { args, line, note, children (null, or the entries of its block) }, by a stack. */
function parse(tokens) {
  const top = { children: [] };
  const stack = [top];
  let cur = null;
  let notes = [];
  let blank = 0;
  let why = null;
  const entry = (line) => {
    const e = { args: [], line, note: notes.join(' '), children: null };
    stack.at(-1).children.push(e);
    notes = [];
    return e;
  };
  for (const tk of tokens) {
    if (tk.nl) {
      if (!cur && ++blank > 1) notes = [];
      cur = null;
      continue;
    }
    blank = 0;
    if (tk.note !== undefined) {
      if (!cur && tk.note) notes.push(tk.note);
    } else if (!tk.q && tk.v === '{') {
      const e = cur ?? entry(tk.line);
      e.children = [];
      stack.push(e);
      cur = null;
    } else if (!tk.q && tk.v === '}') {
      if (stack.length > 1) stack.pop();
      else why ??= { line: tk.line, why: 'a } with no { before it' };
      cur = null;
    } else (cur ??= entry(tk.line)).args.push(tk.v);
  }
  if (stack.length > 1) why ??= { line: stack.at(-1).line, why: 'a { that is never closed' };
  return { top: top.children, why };
}

/**
 * A Caddyfile's text as { doc, notices }, by the rules above; `title` the doc's title (the file name).
 * `limits` are the import's limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromCaddyfile(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '');
  const { out: tokens, stop } = tokenize(src, meter);
  const { top, why } = parse(tokens);
  const readOver = meter.over;
  const pay = (n) => readOver || meter.spend(n);
  const blocks = [];
  const notices = [];
  let hidden = 0;
  let cut = false;
  const conceal = () => (hidden++, '(hidden)');
  // An entry's arguments after its name, secrets hidden; `all` hides every one (a basicauth user's hash).
  const shown = (name, args, all = false) => args.map((a, i) => (all || SECRET_NAME.test(name) || (/(?:^|_)dns$/.test(name) && i > 0) || SECRET_VALUE.test(a) ? conceal() : a));
  // An entry's value: its words after its name, and its block's entries one level down ({ … } past that).
  const value = (e, from = 1, all = false) => {
    const own = shown(e.args[0] ?? '', e.args.slice(from), all).join(' ');
    if (!e.children) return own;
    const inner = e.children.map((c) => [c.args[0] ?? '', ...shown(c.args[0] ?? '', c.args.slice(1), all || AUTH.has(e.args[0])), c.children ? '{ … }' : ''].join(' ').trim());
    return `${own} { ${inner.join('; ')} }`.trim();
  };
  const line = (e) => `${e.args[0] ?? ''} ${value(e)}`.trim();
  const section = (heading, level, head, rows) => {
    if (!rows.length) return;
    if (cut || !pay(CELL_WORK * (1 + (rows.length + 1) * (head?.length ?? 1)))) return void (cut = true);
    blocks.push({ type: 'heading', level, content: heading });
    blocks.push(head ? { type: 'table', head: head.map((h) => t(h)), rows } : { type: 'list', ordered: false, items: rows.map((content) => ({ content })) });
  };

  let entries = top;
  if (entries[0] && !entries[0].args.length && entries[0].children) {
    section(t('Global options'), 1, ['Option', 'Value'], entries[0].children.map((c) => [code(c.args[0] ?? ''), t(value(c))]));
    entries = entries.slice(1);
  }
  const snippets = entries.filter((e) => e.children && e.args.length === 1 && /^\(.+\)$/.test(e.args[0]));
  section(t('Snippets'), 1, null, snippets.map((e) => [...code(e.args[0]), ...t(`: ${e.children.map((c) => line(c)).join('; ')}`)]));
  const imports = entries.filter((e) => e.args[0] === 'import');
  section(t('Imports'), 1, null, imports.map((e) => [...code(e.args.slice(1).join(' ')), ...t(' (not read)')]));
  let sites = entries.filter((e) => e.children && !snippets.includes(e) && e.args.length);
  const loose = entries.filter((e) => !e.children && e.args[0] !== 'import');
  // A Caddyfile of one site may leave out its braces: the first line is its address, the rest its directives.
  if (!sites.length && loose.length) sites = [{ ...loose[0], children: loose.slice(1) }];

  for (const site of sites) {
    const addresses = site.args.join(' ').split(/[\s,]+/).filter(Boolean).join(', ');
    const routes = [];
    const matchers = [];
    const tls = [];
    const root = site.children.find((c) => c.args[0] === 'root')?.args.at(-1) ?? '';
    // The directives in written order; a group's own directives right after it, by a stack, never by recursion.
    const todo = site.children.map((e) => ({ e, matcher: '', within: '' })).reverse();
    while (todo.length && !cut) {
      const { e, matcher: outer, within } = todo.pop();
      if (!pay(CELL_WORK * 4)) {
        cut = true;
        break;
      }
      const name = e.args[0] ?? '';
      const first = e.args[1] ?? '';
      const has = first[0] === '@' || first[0] === '/' || first === '*';
      const rest = e.args.slice(has ? 2 : 1);
      const matcher = has ? first : outer;
      if (name[0] === '@') matchers.push([code(name), t(value(e))]);
      else if (name === 'tls') {
        if (rest.length) tls.push([code('tls'), t(shown('tls', rest).join(' '))]);
        for (const c of e.children ?? []) tls.push([code(c.args[0] ?? ''), t(value(c))]);
      } else {
        let target = shown(name, rest).join(' ');
        if (name === 'reverse_proxy') target = shown(name, [...rest, ...(e.children ?? []).filter((c) => c.args[0] === 'to').flatMap((c) => c.args.slice(1))]).join(' ');
        else if (name === 'file_server') target = e.children?.find((c) => c.args[0] === 'root')?.args[1] ?? (root || rest.join(' '));
        else if (AUTH.has(name)) target = (e.children ?? []).map((c) => [c.args[0], ...shown('', c.args.slice(1), true)].join(' ')).join(', ');
        else if (name === 'import') target = `${rest.join(' ')} (not read)`;
        const href = name === 'redir' && /^https?:\/\//i.test(rest[0] ?? '') ? safeUrl(rest[0]) : null;
        const note = [e.note, within && `in ${within}`, e.children && !GROUPS.has(name) && !AUTH.has(name) && name !== 'reverse_proxy' ? value(e, e.args.length) : ''].filter(Boolean).join('; ');
        routes.push([code(matcher), code(name), href ? [{ type: 'link', href, children: t(target) }] : t(target), t(note)]);
        if (GROUPS.has(name)) for (const c of [...(e.children ?? [])].reverse()) todo.push({ e: c, matcher, within: [name, has ? first : ''].join(' ').trim() });
      }
    }
    if (cut || !pay(CELL_WORK)) {
      cut = true;
      break;
    }
    blocks.push({ type: 'heading', level: 1, content: t(addresses || 'Site') });
    section(t('Routes'), 2, ['Matcher', 'Directive', 'Target', 'Note'], routes);
    section(t('Matchers'), 2, ['Matcher', 'Rule'], matchers);
    section(t('TLS'), 2, ['Setting', 'Value'], tls);
  }

  if (imports.length) notices.push({ code: IMPORTS, path: '', line: imports[0].line, fix: `${imports.length} import line${imports.length === 1 ? ' is' : 's are'} named, not read: import the files ${imports.length === 1 ? 'it names' : 'they name'} on their own` });
  if (hidden) notices.push({ code: HIDDEN, path: '', line: 1, fix: `${hidden} value${hidden === 1 ? '' : 's'} that look secret (a dns token, a password hash, a key, token, secret or password) shown as (hidden), not as written` });
  if (readOver || cut || stop?.budget) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    const from = stop?.line ?? tokens.at(-1)?.line ?? 1;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, from, src.split('\n').length - from + 1));
  } else if (stop || why) {
    const s = stop ?? why;
    notices.push({ code: SYNTAX, path: '', line: s.line, fix: `the Caddyfile was read up to here: ${s.why}` });
  }
  return { doc: importMeta({ ...(title ? { title } : {}), blocks }), notices };
}
