// SPDX-License-Identifier: Apache-2.0
// fromBrewfile: a Homebrew Brewfile as a machine setup doc, read as text: no line is evaluated and brew
// never runs. Read: tap, brew, cask, mas, vscode and whalebrew lines (a name string, then key: value options
// of strings, symbols, numbers, true/false/nil, or one flat [ ] or { }), cask_args lines, a call carried on
// over lines ending in a comma or an open bracket, and # comments (the lines right above an entry, or after
// it on its line: its note). A line with other Ruby (if/unless blocks and what is inside them, a trailing
// `if`, variables, method calls, "#{…}") is kept as written in an "Evaluated at runtime" list, one notice.
// Written: the file name as the title; a table per kind (Taps, Formulae, Casks, App Store, VS Code
// extensions, Whalebrew) in written order, names as code; cask_args as a line under Casks; a tap address's
// user and password left out, and a URL's password in it, an option, a note or cask_args shown hidden. Every line
// is charged to the import's work meter (import-work.js) before it is read, every table before it is written.
// Nothing is run, fetched or read.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { hideNote } from './masked-doc.js';
import { secretSetting } from './secret-name.js';
import { safeUrl } from './util.js';

/** The work of one line over its length. */
export const LINE_WORK = 8;
/** The notice for lines kept as runtime code (one per file). */
export const RUNTIME = 'brewfile_runtime';
const CUT = "The rest of this Brewfile was not read: the import's work budget ran out.";
const KINDS = { tap: 'Taps', brew: 'Formulae', cask: 'Casks', mas: 'App Store', vscode: 'VS Code extensions', whalebrew: 'Whalebrew' };
const HEAD = { tap: 'Tap', brew: 'Formula', cask: 'Cask', mas: 'App', vscode: 'Extension', whalebrew: 'Image' };
// A line that opens a block: a keyword first, or a do (and its |args|) last. The spaces after |args| are
// read once, inside that group: a \s* on each side of it split a run of spaces every way, so took time squared.
export const OPENS = /^\s*(?:if|unless|case|while|until|begin|def|class|module|for)\b|\bdo\s*(?:\|[^|]*\|\s*)?$/;
const ESC = { a: '\x07', b: '\b', e: '\x1b', f: '\f', n: '\n', r: '\r', s: ' ', t: '\t', v: '\v' };
const isOct = (c) => c >= '0' && c <= '7';
const isHex = (c) => (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');

function scanRubyEscapeBody(s, j, end, flags) {
  if (j >= end) return end;
  const e = s[j];
  if (!(flags & 1) && (e === 'c' || (e === 'C' && j + 1 < end && s[j + 1] === '-'))) {
    const at = e === 'c' ? j + 1 : j + 2;
    if (at >= end) return end;
    if (s[at] === '\\') return scanRubyEscapeBody(s, at + 1, end, flags | 1);
    return at + 1;
  }
  if (!(flags & 2) && e === 'M' && j + 1 < end && s[j + 1] === '-') {
    const at = j + 2;
    if (at >= end) return end;
    if (s[at] === '\\') return scanRubyEscapeBody(s, at + 1, end, flags | 2);
    return at + 1;
  }
  if (isOct(e)) {
    let k = j + 1;
    while (k < j + 3 && k < end && isOct(s[k])) k++;
    return k;
  }
  if (e === 'x' && j + 1 < end && isHex(s[j + 1])) {
    return j + 2 < end && isHex(s[j + 2]) ? j + 3 : j + 2;
  }
  if (flags === 0 && e === 'u') {
    if (j + 1 < end && s[j + 1] === '{') {
      let k = j + 2;
      let count = 0;
      while (k < end && (s[k] === ' ' || s[k] === '\t')) k++;
      while (k < end && s[k] !== '}') {
        const start = k;
        while (k < end && k - start < 6 && isHex(s[k])) k++;
        if (k === start) return j + 1;
        if (parseInt(s.slice(start, k), 16) > 0x10ffff) return j + 1;
        count++;
        if (k < end && s[k] === '}') break;
        if (k >= end || (s[k] !== ' ' && s[k] !== '\t')) return j + 1;
        while (k < end && (s[k] === ' ' || s[k] === '\t')) k++;
      }
      if (count > 0 && k < end && s[k] === '}') return k + 1;
      return j + 1;
    }
    if (j + 4 < end && isHex(s[j + 1]) && isHex(s[j + 2]) && isHex(s[j + 3]) && isHex(s[j + 4])) {
      return j + 5;
    }
  }
  return j + 1;
}

/** Return the index right after a Ruby backslash escape starting at `s[i] === '\\'`, bounded by `end`. */
export function scanRubyEscape(s, i, end = s.length) {
  return i >= end ? end : scanRubyEscapeBody(s, i + 1, end, 0);
}

function rubyEscape(s, j, flags = 0) {
  const e = s[j];
  if (Object.hasOwn(ESC, e)) return [ESC[e], j];
  if (!(flags & 1) && ((e === 'c' && j + 1 < s.length) || (e === 'C' && s[j + 1] === '-' && j + 2 < s.length))) {
    const at = e === 'c' ? j + 1 : j + 2;
    if (s[at] === '\\' && at + 1 < s.length) {
      const inner = s[at + 1];
      if (inner === 'c' || (inner === 'C' && s[at + 2] === '-') || inner === 'u'
          || ((flags & 2) && inner === 'M' && s[at + 2] === '-')) {
        return [e, j];
      }
      const [rep, nextEnd] = rubyEscape(s, at + 1, flags | 1);
      const code = rep.charCodeAt(0);
      if (code < 0x100) return [String.fromCharCode(code & 0x9f), nextEnd];
    } else {
      const code = s.charCodeAt(at);
      if (code < 0x80) return [String.fromCharCode(code === 0x3f ? 0x7f : code & 0x1f), at];
    }
  }
  if (!(flags & 2) && e === 'M' && s[j + 1] === '-' && j + 2 < s.length) {
    const at = j + 2;
    if (s[at] === '\\' && at + 1 < s.length) {
      const inner = s[at + 1];
      if ((inner === 'M' && s[at + 2] === '-') || inner === 'u'
          || ((flags & 1) && (inner === 'c' || (inner === 'C' && s[at + 2] === '-')))) {
        return [e, j];
      }
      const [rep, nextEnd] = rubyEscape(s, at + 1, flags | 2);
      const code = rep.charCodeAt(0);
      if (code < 0x100) return [String.fromCharCode(code | 0x80), nextEnd];
    } else {
      const code = s.charCodeAt(at);
      if (code < 0x80) return [String.fromCharCode(code | 0x80), at];
    }
  }
  if (isOct(e)) {
    let k = j + 1;
    while (k < j + 3 && k < s.length && isOct(s[k])) k++;
    return [String.fromCharCode(parseInt(s.slice(j, k), 8) & 0xff), k - 1];
  }
  if (e === 'x' && j + 1 < s.length && isHex(s[j + 1])) {
    const k = j + 2 < s.length && isHex(s[j + 2]) ? j + 3 : j + 2;
    return [String.fromCharCode(parseInt(s.slice(j + 1, k), 16)), k - 1];
  }
  if (flags === 0 && e === 'u') {
    if (s[j + 1] === '{') {
      let k = j + 2;
      let out = '';
      while (k < s.length && (s[k] === ' ' || s[k] === '\t')) k++;
      while (k < s.length && s[k] !== '}') {
        const start = k;
        while (k < s.length && k - start < 6 && isHex(s[k])) k++;
        if (k === start) return ['u', j];
        const cp = parseInt(s.slice(start, k), 16);
        if (cp > 0x10ffff) return ['u', j];
        out += String.fromCodePoint(cp);
        if (s[k] === '}') break;
        if (s[k] !== ' ' && s[k] !== '\t') return ['u', j];
        while (k < s.length && (s[k] === ' ' || s[k] === '\t')) k++;
      }
      if (out && s[k] === '}') return [out, k];
      return ['u', j];
    }
    if (j + 4 < s.length && isHex(s[j + 1]) && isHex(s[j + 2]) && isHex(s[j + 3]) && isHex(s[j + 4])) {
      return [String.fromCharCode(parseInt(s.slice(j + 1, j + 5), 16)), j + 4];
    }
  }
  return [e, j];
}
const WORD = /[A-Za-z_]\w*[?!]?/y;
const NUM = /-?\d[\d_]*(?:\.\d+)?/y;

const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => (value ? [{ type: 'code', value }] : []);
const para = (value) => ({ type: 'paragraph', content: t(value) });
const flat = (s) => s.replace(/\s+/g, ' ').trim();

// `s` as tokens [kind, value]: s string, y symbol, n number, w true/false/nil, k a key (key: or "key":),
// p one of , [ ] { } =>, # the comment after. null for anything else: Ruby this does not read. One pass.
export function tokens(s) {
  const out = [];
  for (let i = 0; i < s.length; ) {
    const c = s[i];
    if (c === ' ' || c === '\t' || c === '\r') i++;
    else if (c === '#') return out.push(['#', s.slice(i + 1).trim()]), out;
    else if (c === '"' || c === "'") {
      let v = '';
      let j = i + 1;
      let from = j;
      for (; j < s.length && s[j] !== c; j++) {
        if (s[j] === '\\' && j + 1 < s.length) {
          const prev = j;
          if (c === '"') {
            const [rep, end] = rubyEscape(s, j + 1);
            v += s.slice(from, prev) + rep;
            j = end;
          } else {
            const e = s[++j];
            v += s.slice(from, prev) + (e === "'" || e === '\\' ? e : '\\' + e);
          }
          from = j + 1;
        } else if (c === '"' && s[j] === '#' && s[j + 1] === '{') return null;
      }
      if (j >= s.length) return null;
      v += s.slice(from, j);
      i = j + 1;
      if (s[i] === ':' && s[i + 1] !== ':') out.push(['k', v]), i++;
      else out.push(['s', v]);
    } else if (c === ':' && s[i + 1] !== ':') {
      WORD.lastIndex = i + 1;
      const m = WORD.exec(s);
      if (!m) return null;
      out.push(['y', m[0]]), (i += 1 + m[0].length);
    } else if (/[A-Za-z_]/.test(c)) {
      WORD.lastIndex = i;
      const w = WORD.exec(s)[0];
      i += w.length;
      if (s[i] === ':' && s[i + 1] !== ':') out.push(['k', w]), i++;
      else if (w === 'true' || w === 'false' || w === 'nil') out.push(['w', w]);
      else return null;
    } else if (/[-\d]/.test(c)) {
      NUM.lastIndex = i;
      const m = NUM.exec(s);
      if (!m) return null;
      out.push(['n', m[0].replace(/_/g, '')]), (i += m[0].length);
    } else if (c === '=' && s[i + 1] === '>') out.push(['p', '=>']), (i += 2);
    else if (',[]{}'.includes(c)) out.push(['p', c]), i++;
    else return null;
  }
  return out;
}

const is = (tk, kind, value) => tk?.[0] === kind && (value === undefined || tk[1] === value);
const scalar = (tk) => (tk && 'synw'.includes(tk[0]) ? tk : null);

// The value at tk[i]: a scalar, or one flat [ ] of scalars or { } of key/scalar pairs; [value, next] or null.
function valueAt(tk, i) {
  const one = scalar(tk[i]);
  if (one) return [{ kind: one[0], text: one[1] }, i + 1];
  const open = tk[i]?.[1];
  if (!is(tk[i], 'p', '[') && !is(tk[i], 'p', '{')) return null;
  const close = open === '[' ? ']' : '}';
  const items = [];
  for (i++; !is(tk[i], 'p', close); ) {
    let key = '';
    if (open === '{') {
      if (is(tk[i], 'k')) key = tk[i++][1];
      else if ((is(tk[i], 's') || is(tk[i], 'y')) && is(tk[i + 1], 'p', '=>')) (key = tk[i][1]), (i += 2);
      else return null;
    }
    const v = scalar(tk[i++]);
    if (!v) return null;
    items.push(key ? `${key}: ${v[1]}` : v[1]);
    if (is(tk[i], 'p', ',')) i++;
    else if (!is(tk[i], 'p', close)) return null;
  }
  return [{ kind: open, text: items.length ? items.join(', ') : open + close }, i + 1];
}

// A call's tokens (after its word) as { name, more, opts }, or null when it is not one this reads.
export function call(tk) {
  if (!is(tk[0], 's')) return null;
  const more = [];
  const opts = [];
  for (let i = 1; i < tk.length; ) {
    if (!is(tk[i++], 'p', ',')) return null;
    if (i === tk.length) break;
    let key = null;
    if (is(tk[i], 'k')) key = tk[i++][1];
    else if ((is(tk[i], 's') || is(tk[i], 'y')) && is(tk[i + 1], 'p', '=>')) (key = tk[i][1]), (i += 2);
    const got = valueAt(tk, i);
    if (!got || (key === null && opts.length)) return null;
    if (key === null) more.push(got[0]);
    else opts.push([key, got[0]]);
    i = got[1];
  }
  return { name: tk[0][1], more, opts };
}

// An address with its user and password left out, and whether there were any.
export function hidden(s) {
  const m = /^[a-z][a-z0-9+.-]{0,30}:\/\//i.exec(s);
  if (!m) return [s, false];
  const rest = s.slice(m[0].length);
  const end = rest.search(/[/?#]/);
  const at = (end === -1 ? rest : rest.slice(0, end)).lastIndexOf('@');
  return at === -1 ? [s, false] : [m[0] + rest.slice(at + 1), true];
}

// A runtime line with the user and password left out of every scheme://user:pass@ address it holds.
export const unsecret = (line) => line.replace(/\b([a-z][a-z0-9+.-]{0,30}:\/\/)[^\s"'`/?#]*@/gi, '$1');

/** Options as `key: value`, a secret's value (secret-name.js) shown as (hidden). */
export const optionWords = (list) => list.map(([k, v]) => `${k}: ${secretSetting(k, v.text) ? '(hidden)' : v.text}`).join('; ');

/**
 * A Brewfile as { doc, notices }, by the rules above; `title` the doc's title (the file name, else
 * "Brewfile"). `limits` are the import's limits or its meter. Never throws (URL masking that cannot finish
 * is a usage failure, decision 0022), runs nothing, reads no file and fetches nothing.
 */
export function fromBrewfile(source, limits, options = {}) {
  return read(source, limits, options);
}

function read(source, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof source === 'string' ? source : '').replace(/^\uFEFF/, '');
  const lists = Object.fromEntries(Object.keys(KINDS).map((k) => [k, []]));
  const caskArgs = [];
  const runtime = [];
  const notices = [];
  let note = [];
  let block = 0;
  let open = null;
  let stop = null;

  let runtimeAt = 0;
  const keep = (lines, line) => {
    runtimeAt ||= line;
    for (const l of lines) runtime.push(unsecret(l));
  };
  function finish(o) {
    const got = call(o.tk);
    const words = o.trail.join(' ') || o.note;
    if (o.kind === 'cask_args') {
      const all = call([['s', ''], ['p', ','], ...o.tk]);
      if (!all || all.more.length) return keep(o.lines, o.line);
      return void caskArgs.push(optionWords(all.opts));
    }
    if (!got || (got.more.length && o.kind !== 'tap') || got.more.length > 1 || got.more[0]?.kind === '[' || got.more[0]?.kind === '{') return keep(o.lines, o.line);
    lists[o.kind].push({ ...got, note: words, line: o.line });
  }

  let lineNo = 0;
  for (let at = 0; at <= src.length; ) {
    const nl = src.indexOf('\n', at);
    const end = nl === -1 ? src.length : nl;
    lineNo++;
    if (!meter.spend(LINE_WORK + end - at)) {
      stop = lineNo;
      break;
    }
    const line = src.slice(at, end).replace(/\r$/, '');
    at = end + 1;
    const bare = line.trim();
    if (open) {
      const tk = tokens(line);
      if (!tk) {
        keep([...open.lines, line], open.line);
        open = null;
        note = [];
      } else {
        open.lines.push(line);
        if (is(tk.at(-1), '#')) open.trail.push(tk.pop()[1]);
        for (const k of tk) open.tk.push(k);
        for (const [k, v] of tk) if (k === 'p') open.depth += '[{'.includes(v) ? 1 : ']}'.includes(v) ? -1 : 0;
        if (open.depth <= 0 && !is(open.tk.at(-1), 'p', ',') && !is(open.tk.at(-1), 'p', '=>')) finish(open), (open = null), (note = []);
      }
      continue;
    }
    if (!bare) {
      note = [];
      continue;
    }
    if (block || OPENS.test(line) || /^(?:end|else|elsif|when|rescue|ensure)\b/.test(bare)) {
      if (OPENS.test(line)) block++;
      else if (/^end\b/.test(bare)) block = Math.max(0, block - 1);
      keep([line], lineNo), (note = []);
      continue;
    }
    if (bare.startsWith('#')) {
      note.push(bare.replace(/^#+\s?/, '').trim());
      continue;
    }
    const word = /^([a-z_]+)(?=[\s"'])/.exec(bare)?.[1];
    const tk = (Object.hasOwn(KINDS, word) || word === 'cask_args') && tokens(bare.slice(word.length));
    if (!tk) {
      keep([line], lineNo), (note = []);
      continue;
    }
    const o = { kind: word, tk, lines: [line], trail: [], note: note.join(' '), line: lineNo, depth: 0 };
    if (is(tk.at(-1), '#')) o.trail.push(tk.pop()[1]);
    for (const [k, v] of tk) if (k === 'p') o.depth += '[{'.includes(v) ? 1 : ']}'.includes(v) ? -1 : 0;
    if (o.depth > 0 || is(tk.at(-1), 'p', ',') || is(tk.at(-1), 'p', '=>')) open = o;
    else finish(o), (note = []);
  }
  if (open && stop === null) keep(open.lines, open.line);

  // Written. What was read before a cut is kept: its lines are charged already.
  const readOver = meter.over;
  const pay = (n) => readOver || meter.spend(n);
  const blocks = [];
  let cut = false;
  const opts = optionWords;
  for (const [kind, heading] of Object.entries(KINDS)) {
    const items = lists[kind];
    const line = kind === 'cask' && caskArgs.length ? `Cask options for every cask: ${caskArgs.join('; ')}` : '';
    if (cut || (!items.length && !line)) continue;
    const size = items.reduce((n, e) => n + e.name.length + e.note.length + opts(e.opts).length + (e.more[0]?.text.length ?? 0), line.length);
    if (!pay(size + CELL_WORK * (1 + items.length) * 4)) {
      cut = true;
      continue;
    }
    blocks.push({ type: 'heading', level: 2, content: t(heading) });
    if (line) blocks.push(para(hideNote(flat(line))));
    if (!items.length) continue;
    // Options and notes with a URL's password shown hidden: a comment or an option can hold one too.
    const cell = (s) => t(hideNote(flat(s)));
    const row = (e) => {
      if (kind === 'tap') {
        // The address with its user part left out, then a password or a ?token= still in it shown hidden: in the
        // link's text and its href both.
        const [url, gone] = hidden(e.more[0]?.text ?? '');
        const shown = hideNote(url);
        const href = /^https?:\/\//i.test(url) && safeUrl(url) && safeUrl(shown);
        const link = href ? [{ type: 'link', href, children: t(shown) }] : cell(url);
        return [code(e.name), [...link, ...(gone ? t(' (user and password hidden)') : [])], cell(opts(e.opts)), cell(e.note)];
      }
      if (kind === 'mas') {
        const id = e.opts.find(([k]) => k === 'id')?.[1];
        return [code(e.name), cell(id?.text ?? ''), cell(opts(e.opts.filter(([k]) => k !== 'id'))), cell(e.note)];
      }
      return [code(e.name), cell(opts(e.opts)), cell(e.note)];
    };
    const head = kind === 'tap' ? [HEAD.tap, 'Address', 'Options', 'Note'] : kind === 'mas' ? [HEAD.mas, 'ID', 'Options', 'Note'] : [HEAD[kind], 'Options', 'Note'];
    blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: items.map(row) });
  }
  if (runtime.length && !cut) {
    if (!pay(CELL_WORK * runtime.length + runtime.reduce((n, l) => n + l.length, 0))) cut = true;
    else {
      blocks.push(
        { type: 'heading', level: 2, content: t('Evaluated at runtime') },
        para('These lines use Ruby beyond the Brewfile words. They were not run, so what they would install is not in the tables above.'),
        { type: 'list', ordered: false, items: runtime.map((l) => ({ content: code(l.trim()) })) },
      );
      notices.push({ code: RUNTIME, path: `/blocks/${blocks.length - 1}`, line: runtimeAt, fix: `${runtime.length === 1 ? 'One line uses' : `${runtime.length} lines use`} Ruby beyond the Brewfile words; listed under "Evaluated at runtime", never run` });
    }
  }
  if (stop !== null || cut) {
    blocks.push(para(CUT));
    const total = src.split('\n').length;
    const from = stop ?? 1;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, from, total - from + 1));
  }
  return { doc: importMeta({ title: title || 'Brewfile', blocks }), notices };
}
