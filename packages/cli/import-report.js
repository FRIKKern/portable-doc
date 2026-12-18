// SPDX-License-Identifier: Apache-2.0
// `portable-doc import --report`: what a Markdown note would not survive. Its doc is written back as
// readable Markdown and compared with the note by lines, once the spellings Markdown reads as the same
// are made one; each change left is a hunk at its source line, under the notice that explains it.

import { toMarkdown } from '@portable-doc/text';
import { lineDiff, MAX_LINES } from './diff-text.js';
import { jsonText } from './shared.js';

const DELIMITER = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/;
const HTML = /^<(?:[A-Za-z][\w-]*(?:[\s/>]|$)|\/|!|\?)/;
// Fences, headings, list markers and quote markers are read forward once, by hand, as the regexes in each
// one's comment read them: those regexes walked back over a long run of spaces or backticks before a U+2028
// once per character of it. A line end here is what a regex's . does not match.
const LINE_END = /[\n\r\u2028\u2029]/;
const SPACES = /\s*/y;
const QUOTE = / {0,3}> ?/y;

/** The end of the \s run in `s` from `at`. */
function spacesEnd(s, at) {
  SPACES.lastIndex = at;
  SPACES.test(s);
  return SPACES.lastIndex;
}

/** How many `c` `s` opens with. */
function runOf(s, c) {
  let i = 0;
  while (s[i] === c) i++;
  return i;
}

/** A trimmed line as /^(`{3,}|~{3,})\s*(.*)$/ reads it: [line, run, info], else null. */
function fenceOf(s) {
  const c = s[0];
  if (c !== '`' && c !== '~') return null;
  const run = runOf(s, c);
  if (run < 3) return null;
  const info = s.slice(spacesEnd(s, run));
  return LINE_END.test(info) ? null : [s, s.slice(0, run), info];
}

/** A trimmed line as /^(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?$/ reads it: [line, hashes, text or undefined], else null. */
function headingOf(s) {
  const level = runOf(s, '#');
  if (level < 1 || level > 6) return null;
  if (level === s.length) return [s, s, undefined];
  let from = level;
  while (s[from] === ' ' || s[from] === '\t') from++;
  if (from === level || LINE_END.test(s.slice(from))) return null;
  // Closing #s count only after a space or tab, and only when the text holds more than them.
  let hashes = s.length;
  while (hashes > from && s[hashes - 1] === '#') hashes--;
  let to = hashes;
  while (to > from && (s[to - 1] === ' ' || s[to - 1] === '\t')) to--;
  return [s, s.slice(0, level), s.slice(from, hashes < s.length && to < hashes ? to : s.length)];
}

/** A trimmed line as /^([-*+]|\d{1,9}[.)])(?:\s+(.*))?$/ reads it: [line, marker, text or undefined], else null. */
function markerOf(s) {
  let end;
  if (s[0] === '-' || s[0] === '*' || s[0] === '+') end = 1;
  else {
    let digits = 0;
    while (digits < s.length && s.charCodeAt(digits) >= 48 && s.charCodeAt(digits) <= 57) digits++;
    if (digits < 1 || digits > 9 || (s[digits] !== '.' && s[digits] !== ')')) return null;
    end = digits + 1;
  }
  if (end === s.length) return [s, s.slice(0, end), undefined];
  const from = spacesEnd(s, end);
  if (from === end) return null;
  const text = s.slice(from);
  return LINE_END.test(text) ? null : [s, s.slice(0, end), text];
}

/** Where the > markers `s` opens with end, up to `most` of them, as /^ {0,3}> ?/ cuts them one by one: [end, count]. */
function quotesEnd(s, most = Infinity) {
  let at = 0;
  let count = 0;
  for (; count < most; count++) {
    QUOTE.lastIndex = at;
    if (!QUOTE.test(s)) break;
    at = QUOTE.lastIndex;
  }
  return [at, count];
}

const URL_CHARS = /[^()\s<>]*/y;
/**
 * `s` with each link whose text is its address, [a](a), as the address: what replacing
 * /\[([^\]]*)\]\(\s*<?([^()\s<>]*)>?\s*\)/g gives, read forward. That regex tried each [ of a run with no ]
 * after it, and each space after a ]( with no ) to close it, to the end again.
 */
function plainLinks(s) {
  let out = '';
  let done = 0;
  let open = s.indexOf('[');
  while (open !== -1) {
    const close = s.indexOf(']', open + 1);
    if (close === -1) break;
    // Every [ before this ] reads the same text up to it, so one look after the ] answers for all of them.
    let at = close + 1;
    if (s[at] === '(') {
      at = spacesEnd(s, at + 1);
      if (s[at] === '<') at++;
      URL_CHARS.lastIndex = at;
      URL_CHARS.test(s);
      const url = s.slice(at, URL_CHARS.lastIndex);
      at = URL_CHARS.lastIndex;
      if (s[at] === '>') at++;
      at = spacesEnd(s, at);
      if (s[at] === ')') {
        const text = s.slice(open + 1, close);
        out += s.slice(done, open) + (text === url ? url : s.slice(open, at + 1));
        done = at + 1;
        open = s.indexOf('[', done);
        continue;
      }
    }
    open = s.indexOf('[', close + 1);
  }
  return done ? out + s.slice(done) : s;
}

/** Inline text as compared: escapes, `_` emphasis (as `*`), links whose text is their address, and spaces made one. */
export function inline(s) {
  return plainLinks(s.replace(/\\\n/g, ' ').replace(/\\([!-/:-@[-`{-~])/g, '$1').replace(/<((?:https?|mailto):[^<>\s]+)>/g, '$1'))
    .replace(/(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, (m) => '*'.repeat(m.length))
    .replace(/\s+/g, ' ')
    .trim();
}

// A table row as compared: its cells trimmed between single pipes, a delimiter cell as its alignment.
function row(s) {
  const cells = s.replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());
  const cell = (c) => (/^:?-+:?$/.test(c) ? `${c.startsWith(':') ? ':' : ''}-${c.length > 1 && c.endsWith(':') ? ':' : ''}` : inline(c));
  return `| ${cells.map(cell).join(' | ')} |`;
}

/**
 * A Markdown text as units, one per line or per paragraph across its wraps: { line, end, raw, key }, the
 * first and last source line (from 1), the lines as written, and the key compared: * + or - bullets
 * as -, list numbers as 1., setext headings as #, closing #s, quote and list indents, trailing spaces,
 * and table cell padding left out. Code in fences is compared as written, less the fence's indent.
 */
export function unitsOf(text) {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  const units = [];
  let open = null; // the paragraph or list item a next line of text joins
  let fence = null; // { char, len, indent, depth, q } inside a fenced block
  let html = false; // inside an HTML block: each line its own unit, up to a blank line
  let table = false;
  const add = (no, raw, fields) => {
    const u = { line: no, end: no, raw, ...fields };
    units.push(u);
    open = null;
    return u;
  };
  let i = 0;
  // Front matter: each line as written, a value's quotes aside.
  if (lines[0]?.trimEnd() === '---') {
    const close = lines.findIndex((l, k) => k > 0 && /^(---|\.\.\.)\s*$/.test(l));
    for (; close > 0 && i <= close; i++) add(i + 1, lines[i], { key: lines[i].trimEnd().replace(/^([\w-]+:\s*)(['"])(.*)\2$/, '$1$3') });
  }
  for (; i < lines.length; i++) {
    const no = i + 1;
    const raw = lines[i];
    let rest = raw.trimEnd();
    if (fence) {
      // At most the fence's own depth of > markers, read once from the start, not a pass per marker.
      rest = rest.slice(quotesEnd(rest, fence.depth)[0]);
      const t = rest.trim();
      if (t[0] === fence.char && t.length >= fence.len && /^(`+|~+)$/.test(t)) (add(no, raw, { key: `${fence.q}\`\`\`` }), (fence = null));
      else add(no, raw, { key: fence.q + rest.slice(Math.min(fence.indent, runOf(rest, ' '))) });
      continue;
    }
    const [quoted, depth] = quotesEnd(rest);
    rest = rest.slice(quoted);
    const q = '> '.repeat(depth);
    const indent = rest.length - rest.trimStart().length;
    rest = rest.trim();
    if (!rest) {
      open = null;
      html = table = false;
      continue;
    }
    const f = fenceOf(rest);
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      fence = { char: f[1][0], len: f[1].length, indent, depth, q };
      add(no, raw, { key: `${q}\`\`\`${f[2].trim().split(/\s/)[0].replace(/[^\w+#.-]/g, '').toLowerCase()}` });
      html = table = false;
      continue;
    }
    if (html) {
      add(no, raw, { key: q + rest });
      continue;
    }
    // A setext underline makes the paragraph above it a heading.
    if (open && open.head === q && /^(=+|-+)$/.test(rest)) {
      Object.assign(open, { head: `${q}${rest[0] === '=' ? '#' : '##'} `, end: no, raw: `${open.raw}\n${raw}` });
      open = null;
      continue;
    }
    if (rest.includes('|') && DELIMITER.test(rest)) {
      const last = units.at(-1);
      if (open === last && last.head === q && !last.raw.includes('\n')) last.key = q + row(last.body);
      add(no, raw, { key: q + row(rest) });
      table = true;
      continue;
    }
    if (table && rest.includes('|')) {
      add(no, raw, { key: q + row(rest) });
      continue;
    }
    table = false;
    if (/^([-*_])( *\1){2,}$/.test(rest)) {
      add(no, raw, { key: `${q}---` });
      continue;
    }
    if (!open && HTML.test(rest)) {
      html = true;
      add(no, raw, { key: q + rest });
      continue;
    }
    const h = headingOf(rest);
    if (h) {
      add(no, raw, { head: `${q}${h[1]} `, body: h[2] ?? '' });
      continue;
    }
    const m = markerOf(rest);
    // Only a 1. may open a list inside a paragraph; any other number there is its text, wrapped.
    const item = m && !(open && open.head === q && /^\d/.test(m[1]) && !/^1[.)]$/.test(m[1]));
    if (item || /^:\s/.test(rest) || !open || depth > open.depth) {
      const head = item ? `${q}${/^\d/.test(m[1]) ? '1.' : '-'} ` : /^:\s/.test(rest) ? `${q}: ` : q;
      const body = item ? (m[2] ?? '').replace(/^\[([ xX])\](?=\s|$)/, (s, c) => `[${c === ' ' ? ' ' : 'x'}]`) : rest.replace(/^:\s+/, '');
      open = add(no, raw, { head, body: body.replace(/\\$/, ''), depth });
      continue;
    }
    // A wrapped line of the open paragraph or item (a lazy one too).
    Object.assign(open, { body: `${open.body}\n${rest.replace(/\\$/, '')}`, end: no, raw: `${open.raw}\n${raw}` });
  }
  for (const u of units) if (u.key === undefined) u.key = u.head + inline(u.body);
  return units;
}

/**
 * One note's report: { same, hunks: [{ line, before, after, notice }] }. `doc` and `notices` are what
 * import gave for `text`; the doc is written back as readable Markdown, front matter kept, and each
 * change is one hunk: its first source line, the lines as written and as written back, and the code
 * of the first notice whose lines it touches, else null.
 */
export function noteReport(text, doc, notices) {
  const before = unitsOf(text);
  const after = unitsOf(toMarkdown(doc, { frontMatter: true }));
  if (before.length > MAX_LINES || after.length > MAX_LINES) return { same: false, hunks: [{ line: 1, before: `more than ${MAX_LINES} lines to compare`, after: '', notice: null }] };
  const ops = lineDiff(before.map((u) => u.key), after.map((u) => u.key));
  const changes = [];
  let i = 0;
  let j = 0;
  let change = null;
  for (const { op } of ops) {
    if (op === '=') {
      i++, j++, (change = null);
      continue;
    }
    if (!change) changes.push((change = { at: i, gone: [], added: [] }));
    if (op === '-') change.gone.push(before[i++]);
    else change.added.push(after[j++]);
  }
  const spans = changes.map(({ at, gone }) => {
    const line = gone[0]?.line ?? before[at]?.line ?? (before.at(-1)?.end ?? 0) + 1;
    return { line, last: gone.at(-1)?.end ?? line };
  });
  const first = firstNotices(spans, notices);
  const hunks = changes.map(({ gone, added }, k) => ({
    line: spans[k].line,
    before: gone.map((u) => u.raw).join('\n'),
    after: added.map((u) => u.raw).join('\n'),
    notice: first[k] === -1 ? null : notices[first[k]].code ?? null,
  }));
  return { same: !hunks.length, hunks };
}

/**
 * The positions 0 to size - 1, each taken at most once, and the first not yet taken from any position, in a
 * tree of 32-bit words: a word per 32 positions, a word per 32 words above it, and so on. A hunk count is at most
 * MAX_LINES + 1, under 32 ** 3, so a look or a take is at most three words up and three down.
 */
function freeSlots(size) {
  const levels = [];
  for (let n = size; ; n = Math.ceil(n / 32)) {
    const words = new Uint32Array(Math.ceil(n / 32));
    words.fill(0xffffffff);
    if (n % 32) words[words.length - 1] = 2 ** (n % 32) - 1;
    levels.push(words);
    if (words.length <= 1) break;
  }
  const lowest = (m) => 31 - Math.clz32(m & -m);
  return {
    /** The first position at or after `at` not taken, else -1. */
    first(at) {
      let level = 0;
      let pos = at;
      for (;;) {
        if (level === levels.length) return -1;
        const word = pos >>> 5;
        if (word >= levels[level].length) return -1;
        const m = levels[level][word] & (~0 << (pos & 31));
        if (m) {
          pos = (word << 5) + lowest(m);
          break;
        }
        pos = word + 1;
        level++;
      }
      while (level > 0) pos = (pos << 5) + lowest(levels[--level][pos]);
      return pos;
    },
    take(pos) {
      for (let level = 0; level < levels.length; level++) {
        const word = pos >>> 5;
        levels[level][word] &= ~(1 << (pos & 31));
        if (levels[level][word]) return;
        pos = word;
      }
    },
  };
}

/**
 * For each hunk { line, last }, the index of the first of `notices` whose lines (from its line, `lines` of
 * them, at least 1) touch line to last, else -1: what notices.find gives, without a pass over every notice
 * per hunk. noteReport's hunks come in source order, each after the one before: unitsOf's units do not
 * overlap and come in order, and two hunks have an unchanged unit between them. So the
 * hunks a notice touches are one run of them, looked up by line in two tables as long as the lines the hunks
 * span. Each notice, first to last, takes the hunks of its run no notice before it took, so each hunk is taken
 * once, and the notices stop once every hunk has one, as find stops at the first.
 */
function firstNotices(hunks, notices) {
  const count = hunks.length;
  const first = hunks.map(() => -1);
  if (!count) return first;
  // For each line from the first hunk's to the last hunk's last (no more than the note's lines): the first
  // hunk ending at or after it, and the last hunk starting at or before it.
  const low = hunks[0].line;
  const high = hunks[count - 1].last;
  const endsBy = new Int32Array(Math.max(0, high - low + 1));
  const startsBy = new Int32Array(endsBy.length);
  for (let v = low, a = 0, b = -1; v <= high; v++) {
    while (hunks[a].last < v) a++;
    while (b + 1 < count && hunks[b + 1].line <= v) b++;
    endsBy[v - low] = a;
    startsBy[v - low] = b;
  }
  // The run of hunks a notice from `line` to `end` touches: those whose last is at or after line and whose line is at or before end.
  const from = (line) => (line <= hunks[0].last ? 0 : line > high ? count : endsBy[line - low]);
  const to = (end) => (end < low ? -1 : end >= hunks[count - 1].line ? count - 1 : startsBy[Math.floor(end) - low]);
  const free = freeSlots(count);
  const bad = new Set();
  let left = count;
  for (let k = 0; k < notices.length && left; k++) {
    const n = notices[k];
    let line;
    let end;
    // A notice notices.find cannot read throws for each hunk it reaches: kept as one that touches every
    // line it can, read again below when it is a hunk's first, so it throws there as find did.
    if (n === null || n === undefined) (line = -Infinity), (end = Infinity), bad.add(k);
    else {
      if (!Number.isInteger(n.line)) continue;
      line = n.line;
      try {
        end = n.line + Math.max(1, n.lines ?? 1) - 1;
      } catch {
        (end = Infinity), bad.add(k);
      }
      if (Number.isNaN(end)) continue;
    }
    const last = to(end);
    for (let at = free.first(from(line)); at !== -1 && at <= last; at = free.first(at + 1)) {
      first[at] = k;
      free.take(at);
      left--;
    }
  }
  // The first hunk, in order, whose first notice cannot be read throws as find threw there.
  for (let k = 0; k < count; k++) {
    if (!bad.has(first[k])) continue;
    const n = notices[first[k]];
    void (n.line + Math.max(1, n.lines ?? 1));
  }
  return first;
}

const side = (mark, text) => (text === '' ? '' : text.split('\n').map((l) => `      ${mark} ${l}`.trimEnd() + '\n').join(''));

/** A note's hunks as text: grouped under each notice in the order they come, then other; each by its line. */
export function hunkText(hunks) {
  const groups = new Map();
  for (const h of [...hunks.filter((x) => x.notice), ...hunks.filter((x) => !x.notice)]) {
    const name = h.notice ?? 'other';
    const group = groups.get(name);
    if (group) group.push(h);
    else groups.set(name, [h]);
  }
  return [...groups].map(([name, hs]) => `  ${name}\n${hs.map((h) => `    line ${h.line}\n${side('-', h.before)}${side('+', h.after)}`).join('')}`).join('');
}

/**
 * Print the report rows ({ file, same, hunks }, or { ok: false, file, error } for a note that failed,
 * whose error went to stderr already): one row per note, `file: same` or `file: n changes`, its hunks
 * when `verbose`; with `json` the one row (`one`) or { ok, files }. The exit: 2 when a note failed,
 * 1 with `strict` when one is not the same, else 0.
 */
export function printReport(rows, { json, verbose, strict }, io, one = false) {
  if (json) io.stdout(jsonText(one ? rows[0] : { ok: rows.every((r) => r.ok !== false), files: rows }));
  for (const r of json ? [] : rows.filter((x) => x.ok !== false)) {
    const n = r.hunks.length;
    io.stdout(`${r.file}: ${r.same ? 'same' : `${n} change${n === 1 ? '' : 's'}`}\n${verbose ? hunkText(r.hunks) : ''}`);
  }
  return rows.some((r) => r.ok === false) ? 2 : strict && rows.some((r) => r.same === false) ? 1 : 0;
}
