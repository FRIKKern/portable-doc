// SPDX-License-Identifier: Apache-2.0
// fromTypst: a Typst paper or report as a doc. The markup is read, never run:
//   = to ====== Title <label>       a heading, its trailing label the heading's id
//   *strong* _emph_ `raw`           marks and inline code; $x$ among words is inline code of its source
//   #link("url")[words], https://…  links (safeUrl); #link(<label>)[words] a link to that heading
//   #strike[…] #underline[…]        marks; #text, #box, #align, #block and #[…] keep their content
//   #super[…] #sub[…]               text raised (sup) or lowered (sub), the innermost of the two kept
//   - item, + item, 1. item         lists nested by indent; ☐ and ☒ make a checklist
//   / Term: description             a two-column table
//   #table(columns: n, table.header(…), […], …)    a table, its header the head row
//   ```lang … ```                   code
//   $ … $ on its own                an equation, its Typst source kept as `tex`
//   #figure(image("p"), caption: […]), #image("p")  an image (alt from the caption), a path inside the doc's folder only
//   #footnote[…] <label>, #footnote(<label>)        a [n] marker, the note in a footnote block at the end
//   #quote(attribution: […])[…]     a blockquote; #line(…) a divider
//   #set document(title:, author:)  the doc's title and meta.author; #set text(lang:, region:) meta.lang
// #let, #show, #import, #include, #eval, other #set rules and any other call are never evaluated: the words
// of their [ ] content are kept, with one typst_code_not_run notice per kind; no file is ever read. Maths
// Typst writes unlike TeX (names such as alpha or frac(a, b)) gets one typst_math_kept notice. \# and the
// other escapes read as their character, a \ at a line's end as a line break; // and /* */ comments are
// left out. Every line, every character a bracket match passes (times the brackets open around it) and
// every table cell is charged to the import's work meter (import-work.js); where it runs out, the rest
// keeps its words as one paragraph, with the budget's notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { MAX_DEPTH, safeImageUrl, safeUrl } from './util.js';

const CUT = Symbol('work spent');
const PAIR = { '(': ')', '[': ']', '{': '}' };
const NAME = /(?:[A-Za-z_][\w-]*(?:\.[A-Za-z_][\w-]*)*)?/y;
const LABEL = /[ \t]*<([\p{L}\p{N}_:.-]+)>/uy;
const URL = /https?:\/\/[^\s<>[\]()"]+/y;
const ITEM = /^(?:([-+])|(\d{1,9})\.)(?:[ \t]+|$)/;
const QUIET = new Set(['', 'text', 'box', 'block', 'align', 'pad', 'emph', 'strong', 'smallcaps', 'highlight', 'overline', 'h', 'v', 'linebreak', 'pagebreak', 'colbreak', 'parbreak', 'outline']);
const BLOCK = new Set(['set', 'let', 'show', 'import', 'include', 'eval', 'table', 'figure', 'image', 'line', 'quote', 'block', 'align', 'pagebreak', 'outline', '']);
const KEYWORD = new Set(['let', 'show', 'set', 'import', 'include']);
// The match of the sticky `re` at s[i], else null.
const at = (re, s, i) => ((re.lastIndex = i), re.exec(s));
const isLabel = (v) => /^<[\p{L}\p{N}_:.-]+>$/u.test(v ?? '');
const isWord = (ch) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);
// A web address without the . , ; : ! ? ' it ends with, which end the sentence round it. Walked back by hand:
// a regex anchored at the end would try every run of those inside the address again, a square in its length.
function untilPunct(url) {
  let end = url.length;
  while (end > 0 && ".,;:!?'".includes(url[end - 1])) end--;
  return url.slice(0, end);
}
// A heading's trailing <label>: { id, index }, index where the spaces before it start; null when it has none.
// No character of a label is a <, so it opens at the line's last <, and no run of spaces is searched twice.
// A < after an odd run of \ is escaped, the text toTypst writes for a heading's own <words>: no label.
function labelOf(text) {
  const open = text.lastIndexOf('<');
  const label = open === -1 ? null : /^<([\p{L}\p{N}_:.-]+)>$/u.exec(text.slice(open));
  if (!label) return null;
  let slashes = 0;
  while (text[open - 1 - slashes] === '\\') slashes++;
  if (slashes % 2) return null;
  let index = open;
  while (index > 0 && (text[index - 1] === ' ' || text[index - 1] === '\t')) index--;
  return { id: label[1], index };
}
// A mark turned off (false) is the same as one never on (undefined), so the words on each side of an empty
// ** or __ join into one piece.
const same = (a, b) => !a.code && !b.code && ['b', 'i', 's', 'u', 'sup', 'sub'].every((k) => !a[k] === !b[k]) && a.href === b.href;
const spend = (c, n) => {
  if (!c.meter.spend(n)) throw CUT;
};

// Where the raw opened by a run of n backticks ending at s[from] closes: the first run of n or more after it,
// as s.indexOf('`'.repeat(n), from) finds, but in one pass, as a search for a long run in runs a little
// shorter is not. -1 when none.
function rawEnd(s, from, n) {
  for (let j = s.indexOf('`', from); j !== -1; j = s.indexOf('`', j)) {
    const start = j;
    while (s[j] === '`') j++;
    if (j - start >= n) return start;
  }
  return -1;
}

// The index after the bracket or string opening at s[i]: [ ] content counts only its own brackets, ( ) and
// { } code its brackets and strings. A `raw` span in [ ] content is passed whole, as inline reads it, so
// the ] or [ in #link("u")[`a]b`] is the code's; one that never closes runs to the end, as it does there.
// A #"string" or a call's ( ) in content is code, so the ` in #raw("a`b") opens no raw. Each character
// costs the brackets open around it. -1 when it never closes.
function closer(s, i, c) {
  const want = [s[i] === '"' ? '"' : PAIR[s[i]]];
  for (let j = i + 1; j < s.length; j++) {
    spend(c, want.length);
    const ch = s[j];
    const top = want.at(-1);
    if (ch === '\\') j++;
    else if (ch === '`' && top === ']') {
      let n = 1;
      while (s[j + n] === '`') n++;
      const to = rawEnd(s, j + n, n);
      if (to === -1) return (spend(c, (s.length - j) * want.length), -1);
      spend(c, (to + n - j) * want.length);
      j = to + n - 1;
    } else if (ch === '#' && top === ']') {
      NAME.lastIndex = j + 1;
      const name = NAME.exec(s)[0];
      const k = j + 1 + name.length;
      if ((s[k] === '"' && !name) || (s[k] === '(' && !KEYWORD.has(name))) {
        spend(c, name.length * want.length);
        want.push(s[k] === '"' ? '"' : ')');
        j = k;
      }
    } else if (ch === top) {
      want.pop();
      if (!want.length) return j + 1;
    } else if (top === '"') continue;
    else if (top === ']' ? ch === '[' : PAIR[ch]) want.push(PAIR[ch]);
    else if (ch === '"' && top !== ']') want.push('"');
  }
  return -1;
}

// The code at s[i], a #: its name ('' for #[…] or #(…)), its ( ) arguments and [ ] contents, where it ends.
// A keyword (#let, #show, …) runs to its line's end, past any brackets it opens.
function call(s, i, c) {
  NAME.lastIndex = i + 1;
  const name = NAME.exec(s)[0];
  const args = [];
  const bodies = [];
  let end = i + 1 + name.length;
  if (!name && s[end] !== '[' && s[end] !== '(') return null;
  const keyword = KEYWORD.has(name);
  while (end < s.length && (keyword ? s[end] !== '\n' : s[end] === '(' || s[end] === '[')) {
    spend(c, 1);
    if (!'([{"'.includes(s[end])) end++;
    else {
      const to = closer(s, end, c);
      (s[end] === '[' ? bodies : args).push(s.slice(end + 1, to === -1 ? s.length : to - 1));
      end = to === -1 ? s.length : to;
    }
  }
  return { name, args: args.join(', '), bodies, end, keyword };
}

// Top-level arguments: [{ key?, value }], split at commas outside brackets and strings.
function split(text, c) {
  const out = [];
  let from = 0;
  for (let j = 0; j <= text.length; j++) {
    spend(c, 1);
    if ('([{"'.includes(text[j])) j = closer(text, j, c) - 1;
    if (j < 0) j = text.length;
    if (j < text.length && text[j] !== ',') continue;
    const part = text.slice(from, j).trim();
    const key = /^([A-Za-z_][\w-]*)\s*:(?!\/)\s*/.exec(part);
    if (part) out.push(key ? { key: key[1], value: part.slice(key[0].length) } : { value: part });
    from = j + 1;
  }
  return out;
}
const named = (list, key) => list.find((a) => a.key === key)?.value;
const string = (v) => (/^"[^]*"$/.test(v ?? '') ? v.slice(1, -1).replace(/\\(.)/g, '$1') : undefined);
const content = (v) => (/^\[[^]*\]$/.test(v ?? '') ? v.slice(1, -1) : undefined);

function notice(c, code, once, fields) {
  if (c.seen.has(once)) return;
  c.seen.add(once);
  c.notices.push({ code, path: c.path, line: c.line, ...fields });
}
function maths(c, src) {
  if (/[A-Za-z]{2}|["#]/.test(src)) notice(c, 'typst_math_kept', 'math', { fix: 'Typst maths is kept as written; rewrite it as TeX for the TeX writers' });
}

// Inline code as a piece with the marks and link `m` round it, so #link("u")[`x`] or *`x`* reads back linked or
// strong. Empty code is no piece: it holds no words, and the text on each side of it joins.
const codePiece = (out, m, code) => code !== '' && out.push({ ...m, code });

// Whether a line break's \ is at j: a \ at a line's end. Typst lays out no space on either side of one, so
// toTypst's a \ then b on the next line reads back as a, a break and b, not as a, a space, a break and b.
const breakAt = (s, j) => s[j] === '\\' && (s[j + 1] === '\n' || j + 1 === s.length);
const isGap = (ch) => ch === ' ' || ch === '\t';

// Markup as pieces { text, b, i, s, u, sup, sub, href } or { code, b, i, s, u, sup, sub, href }, read with the marks `m` around it.
function inline(s, c, m = {}, out = [], depth = 0) {
  const add = (text, mm = m) => (out.length && same(out.at(-1), mm) ? (out.at(-1).text += text) : out.push({ ...mm, text }));
  if (depth > MAX_DEPTH / 4) return (add(s.replace(/[[\]#*_]/g, ' ')), out);
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const flank = isWord(s[i - 1]) && isWord(s[i + 1]);
    if (breakAt(s, i)) {
      add('\n');
      for (i++; isGap(s[i + 1]); i++);
    } else if (ch === '\\') add(s[++i]);
    else if (isGap(ch)) {
      // A run of spaces is read once, as written or, before a line break, as nothing.
      let j = i + 1;
      while (isGap(s[j])) j++;
      if (!breakAt(s, j)) add(s.slice(i, j));
      i = j - 1;
    }
    else if (ch === '*' && !flank) m = { ...m, b: !m.b };
    else if (ch === '_' && !flank) m = { ...m, i: !m.i };
    else if (ch === '\n') add(' ');
    else if (ch === '~') add('\u00a0');
    else if (ch === '`') {
      let n = 1;
      while (s[i + n] === '`') n++;
      const to = rawEnd(s, i + n, n);
      spend(c, (to === -1 ? s.length : to) - i);
      const raw = s.slice(i + n, to === -1 ? s.length : to);
      codePiece(out, m, (n >= 3 ? raw.replace(/^\w*\s/, '') : raw).trim());
      i = to === -1 ? s.length : to + n - 1;
    } else if (ch === '$') {
      let j = i + 1;
      for (; j < s.length && s[j] !== '$'; j++) spend(c, 1), s[j] === '\\' && j++;
      maths(c, s.slice(i + 1, j));
      codePiece(out, m, s.slice(i + 1, j).trim());
      i = j;
    } else if (ch === '<' && at(LABEL, s, i)) i = LABEL.lastIndex - 1;
    else if (ch === '/' && s[i + 1] === '/') i = s.indexOf('\n', i) === -1 ? s.length : s.indexOf('\n', i) - 1;
    else if (ch === '/' && s[i + 1] === '*') i = s.indexOf('*/', i) === -1 ? s.length : s.indexOf('*/', i) + 1;
    else if (ch === '-' && s[i + 1] === '-') add(s[i + 2] === '-' ? (i++, '—') : '–'), i++;
    else if (ch === 'h' && !isWord(s[i - 1]) && at(URL, s, i)) {
      const url = untilPunct(at(URL, s, i)[0]);
      add(url, { ...m, href: safeUrl(url) ?? m.href });
      i += url.length - 1;
    } else if (ch === '#' && s[i + 1] === '"') {
      const to = closer(s, i + 1, c);
      add(string(s.slice(i + 1, to === -1 ? s.length : to)) ?? '');
      i = to === -1 ? s.length : to - 1;
    } else if (ch === '#' && call(s, i, c)) {
      const x = call(s, i, c);
      i = x.end - 1;
      code(x, s, c, m, out, depth, add) && (i = LABEL.lastIndex - 1);
    } else add(ch);
  }
  return out;
}

// An inline call's pieces; true when it took the label after it (a footnote's).
function code(x, s, c, m, out, depth, add) {
  const args = split(x.args, c);
  const body = (mm = m) => x.bodies.forEach((b) => inline(b, c, mm, out, depth + 1));
  if (x.name === 'link') {
    const to = args[0]?.value ?? '';
    const href = isLabel(to) ? `#${to.slice(1, -1)}` : safeUrl(string(to) ?? '');
    if (x.bodies.length) body({ ...m, href: href ?? m.href });
    else add(string(to) ?? to, { ...m, href: href ?? m.href });
  } else if (x.name === 'strike' || x.name === 'underline') body({ ...m, [x.name[0]]: true });
  else if (x.name === 'super' || x.name === 'sub') body({ ...m, sup: x.name === 'super', sub: x.name === 'sub' });
  else if (x.name === 'raw') codePiece(out, m, string(args[0]?.value) ?? '');
  else if (x.name === 'footnote') {
    const label = at(LABEL, s, x.end)?.[1];
    if (!x.bodies.length) return add(`[${c.labels.get(args[0]?.value.slice(1, -1)) ?? '?'}]`), false;
    const n = c.notes.push(plain(inline(x.bodies[0], c, {}, [], depth + 1)));
    if (label) c.labels.set(label, n);
    add(`[${n}]`);
    return Boolean(label);
  } else {
    if (!QUIET.has(x.name)) notice(c, 'typst_code_not_run', x.name, { kind: x.name, fix: `#${x.name} is not run; the words of its [ ] content are kept` });
    body();
  }
  return false;
}

const plain = (pieces) => pieces.map((p) => p.text ?? p.code).join('').replace(/\s+/g, ' ').trim();
// Pieces as inline nodes: marks around the text, links around them.
function nodes(pieces) {
  const out = [];
  pieces.forEach((p, k) => {
    const text = p.code ?? (k === 0 ? p.text.trimStart() : p.text);
    let node = p.code !== undefined ? { type: 'code', value: text } : { type: 'text', value: k === pieces.length - 1 ? text.trimEnd() : text, ...(p.sup || p.sub ? { marks: [p.sup ? 'sup' : 'sub'] } : {}) };
    if (node.value === '') return;
    for (const [mark, type] of [['s', 'strikethrough'], ['u', 'underline'], ['i', 'em'], ['b', 'strong']]) if (p[mark]) node = { type, children: [node] };
    out.push(p.href ? { type: 'link', href: p.href, children: [node] } : node);
  });
  return out;
}
const words = (s, c) => nodes(inline(s, c));
// Each of `list` pushed onto `to`.
const append = (to, list) => {
  for (const x of list) to.push(x);
};
const para = (content) => (content.length ? [{ type: 'paragraph', content }] : []);
// A path inside the doc's folder: no scheme, not from / \ or ~, no .. step.
const inFolder = (u) => !/^[a-z][a-z0-9+.-]*:/i.test(u) && !/^[/\\~]/.test(u) && !/(^|[/\\])\.\.([/\\]|$)/.test(u);

function image(argText, caption, c) {
  const args = split(argText, c);
  const src = string(args[0]?.value) ?? '';
  const alt = caption || string(named(args, 'alt')) || '';
  if (src && inFolder(src) && safeImageUrl(src) !== null) return { type: 'image', src, ...(alt ? { alt } : {}) };
  notice(c, 'typst_image_dropped', `image ${src}`, { src, fix: 'only an image inside the doc\'s folder is kept; its caption words stay' });
  return null;
}

// A block-level call as blocks.
function blockCall(x, c, depth) {
  const args = split(x.args, c);
  const kids = () => x.bodies.flatMap((b) => readBlocks(b, c, depth + 1));
  if (x.name === 'table') return table(args, c);
  if (x.name === 'image') return [image(x.args, '', c)].filter(Boolean);
  if (x.name === 'line') return [{ type: 'divider' }];
  if (x.name === 'figure') {
    const caption = plain(inline(content(named(args, 'caption')) ?? '', c));
    const first = args.find((a) => !a.key)?.value ?? '';
    const pic = /^image\s*\(/.test(first) ? image(first.slice(first.indexOf('(') + 1, -1), caption, c) : null;
    if (pic) return [{ type: 'figure', child: pic, ...(caption ? { caption } : {}) }];
    return [...(content(first) === undefined ? [] : readBlocks(content(first), c, depth + 1)), ...kids(), ...para(caption ? nodes([{ text: caption, i: true }]) : [])];
  }
  if (x.name === 'quote') {
    const cite = plain(inline(content(named(args, 'attribution')) ?? string(named(args, 'attribution')) ?? '', c));
    const said = nodes(x.bodies.flatMap((b) => inline(b, c)));
    return said.length ? [{ type: 'blockquote', content: said, ...(cite ? { cite } : {}) }] : [];
  }
  if (!QUIET.has(x.name)) notice(c, 'typst_code_not_run', x.name, { kind: x.name, fix: x.name === 'include' || x.name === 'import' ? `#${x.name} is never followed; import that file on its own` : `#${x.name} is not run; the words of its [ ] content are kept` });
  return kids();
}

function table(args, c) {
  const cols = named(args, 'columns') ?? '1';
  const n = /^\d+$/.test(cols) ? Number(cols) : /^\(/.test(cols) ? split(cols.slice(1, -1), c).length : 1;
  const cell = (v) => words(content(v) ?? string(v) ?? '', c);
  const positional = args.filter((a) => !a.key);
  const headArg = positional.find((a) => /^table\.header\s*\(/.test(a.value));
  const head = headArg ? split(headArg.value.slice(headArg.value.indexOf('(') + 1, -1), c).filter((a) => !a.key).map((a) => cell(a.value)) : null;
  const cells = positional.filter((a) => a !== headArg).map((a) => cell(a.value.replace(/^table\.cell\s*\([^]*?\)(?=\[)/, '')));
  const width = Math.max(1, n);
  const rows = Math.ceil(cells.length / width);
  spend(c, width * (rows + 1) * CELL_WORK);
  const fill = (r) => Array.from({ length: width }, (_, k) => r[k] ?? []);
  const body = Array.from({ length: rows }, (_, r) => fill(cells.slice(r * width, r * width + width)));
  return body.length || head ? [{ type: 'table', ...(head ? { head: fill(head) } : {}), rows: body }] : [];
}

const newList = (m) => ({ type: 'list', ordered: m[1] !== '-', items: [], ...(m[2] && Number(m[2]) !== 1 ? { start: Number(m[2]) } : {}) });

// Markup as blocks, by the rules at the top; `depth` counts the [ ] contents read as blocks around it.
function readBlocks(s, c, depth) {
  if (depth > MAX_DEPTH / 4) return para(nodes([{ text: s.replace(/[[\]#*_]/g, ' ') }]));
  const out = [];
  let lines = null; // the open paragraph: { at, lines }
  let list = null; // { at, stack: [{ indent, block }], items: [{ item, raw, indent, block }] }
  let terms = null; // { at, rows }
  let pos = 0;
  let blank = false;
  const closePara = () => {
    if (lines) append(out, para(words(lines.lines.join('\n'), c)));
    lines = null;
  };
  const closeList = () => {
    if (!list) return;
    for (const p of list.items) {
      const box = /^([☐☒])[ \t]*/u.exec(p.raw);
      p.item.content = words(box ? p.raw.slice(box[0].length) : p.raw, c);
      if (box) (p.item.checked = box[1] === '☒'), (p.block.task = true);
      if (p.more) append((p.item.children ??= []), readBlocks(p.more, c, depth + 1));
    }
    for (const p of list.items) if (p.block.task) p.item.checked ??= false;
    out.push(list.stack[0].block);
    list = null;
  };
  const closeTerms = () => {
    if (terms) out.push({ type: 'table', rows: terms.rows });
    terms = null;
  };
  const flush = () => (closePara(), closeList(), closeTerms());
  const lineEnd = (p) => (s.indexOf('\n', p) === -1 ? s.length : s.indexOf('\n', p));
  try {
    while (pos < s.length) {
      const eol = lineEnd(pos);
      const line = s.slice(pos, eol);
      spend(c, 2 + line.length);
      if (depth === 0) {
        for (; c.at < pos; c.at++) if (s[c.at] === '\n') c.n++;
        [c.line, c.path] = [c.n, `/blocks/${out.length}`];
      }
      const text = line.trim();
      const indent = line.length - line.trimStart().length;
      const start = pos + indent;
      const after = blank;
      blank = text === '';
      let next = eol + 1;
      const heading = /^(=+)[ \t]+(.*)$/.exec(text);
      const fence = /^(`{3,})([A-Za-z][\w+-]*)?/.exec(text);
      const item = ITEM.exec(text);
      const term = /^\/[ \t]+([^:]*):[ \t]*(.*)$/.exec(text);
      const x = text[0] === '#' ? call(s, start, c) : null;
      let close = -1;
      if (text[0] === '$') for (close = start + 1; close < s.length && s[close] !== '$'; close++) spend(c, 1), s[close] === '\\' && close++;
      const last = list?.stack.at(-1).p;
      // An indented line goes on the deepest open item it is indented past, closing the lists below that item.
      // Once an item holds blocks, an item line indented past it is one of them, so the order stays as written.
      let k = list && text && !item ? list.stack.length - 1 : -1;
      while (k >= 0 && indent <= list.stack[k].p.indent) k--;
      const owner = k >= 0 ? list.stack[k].p : item && last?.more !== undefined && indent > last.indent ? last : undefined;
      if (!text) closePara(), closeTerms(), last?.more !== undefined && (last.more += '\n');
      // On the item above; after a blank line, or under a list it holds, it starts the blocks the item holds.
      else if (owner) {
        if (owner !== last) (list.stack.length = k + 1), (owner.more ??= '');
        if (after || owner.more !== undefined) owner.more = `${owner.more ?? ''}${line.slice(Math.min(indent, owner.indent + 2))}\n`;
        else owner.raw += `\n${text}`;
      } else if (heading) {
        flush();
        const label = labelOf(heading[2]);
        const id = label && !c.ids.has(label.id) ? (c.ids.add(label.id), label.id) : undefined;
        out.push({ type: 'heading', level: Math.min(6, heading[1].length), ...(id ? { id } : {}), content: words(label ? heading[2].slice(0, label.index) : heading[2], c) });
      } else if (fence) {
        flush();
        const from = start + fence[0].length;
        const to = s.indexOf(fence[1], from);
        spend(c, (to === -1 ? s.length : to) - from);
        const value = s.slice(from, to === -1 ? s.length : to).replace(/^[ \t]*\n/, '').replace(/\n[ \t]*$/, '');
        if (value.trim()) out.push({ type: 'code', value, ...(fence[2] ? { lang: fence[2].toLowerCase() } : {}) });
        next = to === -1 ? s.length : lineEnd(to + fence[1].length) + 1;
      } else if (item) {
        closePara(), closeTerms();
        if (list && !list.items.length) list = null;
        while (list && list.stack.length > 1 && indent < list.stack.at(-1).indent) list.stack.pop();
        let top = list?.stack.at(-1);
        // A - item after + items, or a + after -, at the same indent starts a list of its own.
        if (top && indent <= top.indent && top.block.ordered !== (item[1] !== '-')) {
          if (list.stack.length === 1) closeList();
          else list.stack.at(-2).block.items.at(-1).children.push((top.block = newList(item)));
          top = list?.stack.at(-1);
        }
        if (top && indent > top.indent && list.stack.length < MAX_DEPTH / 4) {
          const block = newList(item);
          (top.block.items.at(-1).children ??= []).push(block);
          list.stack.push((top = { indent, block }));
        }
        if (!list) list = { at: pos, stack: [(top = { indent, block: newList(item) })], items: [] };
        const it = {};
        top.block.items.push(it);
        list.items.push((top.p = { item: it, raw: text.slice(item[0].length), indent, block: top.block }));
      } else if (term) {
        closePara(), closeList();
        spend(c, 2 * CELL_WORK);
        (terms ??= { at: pos, rows: [] }).rows.push([words(term[1], c), words(term[2], c)]);
      } else if (close < s.length && close > start && !s.slice(close + 1, lineEnd(close)).trim()) {
        flush();
        const tex = s.slice(start + 1, close);
        maths(c, tex);
        if (tex.trim()) out.push({ type: 'equation', tex: tex.trim(), ...(/^\s/.test(tex) && /\s$/.test(tex) ? { display: true } : {}) });
        next = lineEnd(close) + 1;
      } else if (x && BLOCK.has(x.name)) {
        flush();
        if (x.name === 'set') settings(s.slice(start, x.end), x, c);
        else append(out, blockCall(x, c, depth));
        const rest = s.slice(x.end, lineEnd(x.end)).replace(/^[ \t]*<[\p{L}\p{N}_:.-]+>/u, '');
        if (rest.trim()) lines = { at: x.end, lines: [rest] };
        next = lineEnd(x.end) + 1;
      } else {
        closeList(), closeTerms();
        (lines ??= { at: pos, lines: [] }).lines.push(line);
      }
      pos = next;
    }
    flush();
  } catch (e) {
    if (e !== CUT || depth > 0) throw e;
    const from = Math.min(lines?.at ?? pos, list?.at ?? pos, terms?.at ?? pos, pos);
    const rest = s.slice(from).replace(/\s+/g, ' ').trim();
    const line = s.slice(0, from).split('\n').length;
    c.notices.push(budgetNotice(c.meter, rest ? `/blocks/${out.length}` : '/blocks', line, s.split('\n').length - line + 1));
    append(out, para(rest ? [{ type: 'text', value: rest }] : []));
  }
  return out;
}

// #set document(title:, author:) and #set text(lang:, region:) as the doc's; any other #set rule is noticed.
function settings(src, x, c) {
  const args = split(x.args, c);
  const what = /^#set\s+([\w.]+)/.exec(src)?.[1] ?? '';
  const text = (v) => string(v) ?? (content(v) === undefined ? undefined : plain(inline(content(v), c)));
  if (what === 'document') {
    c.title = text(named(args, 'title')) ?? c.title;
    const author = named(args, 'author');
    const list = /^\(/.test(author ?? '') ? split(author.slice(1, -1), c).map((a) => text(a.value)).filter(Boolean) : [text(author)].filter(Boolean);
    if (list.length) c.meta.author = list.length === 1 ? list[0] : list;
  } else if (what === 'text' && string(named(args, 'lang'))) {
    const region = string(named(args, 'region'));
    c.meta.lang = `${string(named(args, 'lang'))}${region ? `-${region.toUpperCase()}` : ''}`;
  } else notice(c, 'typst_code_not_run', 'set', { kind: 'set', fix: '#set rules other than document and text lang are not run' });
}

/**
 * A Typst file's text as { doc, notices }: the doc { title?, meta?, blocks } read by the rules at the top,
 * with { code, path, line, kind?, src?, fix } notices for code not run, maths kept as Typst and images
 * left out. `limits` are the import's (importLimits), or the meter of an import already under way. Never
 * evaluates code, reads a file or fetches an address.
 */
export function fromTypst(text, limits) {
  const src = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const c = { meter: meterFor(limits), notices: [], seen: new Set(), notes: [], labels: new Map(), ids: new Set(), meta: {}, title: undefined, path: '/blocks/0', line: 1, at: 0, n: 1 };
  const blocks = readBlocks(src, c, 0);
  // toTypst shows the title as a centred line: it is the title, not a paragraph.
  const first = blocks[0];
  if (c.title && first?.type === 'paragraph' && plain(first.content.map((n) => ({ text: textOf(n) }))) === c.title.replace(/\s+/g, ' ').trim()) blocks.shift();
  if (c.notes.length) blocks.push({ type: 'footnote', notes: c.notes.map((t) => ({ text: t })) });
  return { doc: importMeta({ ...(c.title ? { title: c.title } : {}), ...(Object.keys(c.meta).length ? { meta: c.meta } : {}), blocks }), notices: c.notices };
}
const textOf = (n) => n.value ?? (n.children ?? []).map(textOf).join('');
