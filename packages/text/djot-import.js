// SPDX-License-Identifier: Apache-2.0
// fromDjot: a Djot page (djot.net, the light markup after CommonMark) as a doc. Read block by block:
//   # to ######                        headings, run on to the blank line; a lone first # of plain words is the title
//   _em_ *strong* `code` ^sup^ ~sub~   marks, and their {_ _} {* *} {^ ^} {~ ~} forms; {+ ins +} underline,
//                                      {- del -} strikethrough; {= mark =} keeps its words with a notice
//   [words](url) [words][ref] <url>    links through safeUrl, never fetched; ![alt](src) an image, never read,
//                                      a path out of the page's folder its words
//   - * + 1. 1) items, [ ] [x]         lists nested by indent, task items checked or not
//   | cells | then ^ caption           a table, a |---| row making the row above it the head; captioned, a figure
//   ``` lang                           a code block; > lines a quote, a last paragraph "— name" its cite;
//                                      *** or --- alone a divider
//   ::: note|warning|tip … :::         a callout of that tone; any other div a section, one notice per class
//   [^label] and [^label]: words       footnote markers [n], the notes in one footnote block at the end
//   $`tex` $$`tex`                     maths: an equation block when it is the whole paragraph, else code
//   {#id .class key=v}                 the id is the next block's anchor; the rest is dropped with one notice
// Every line is charged to the import's work meter (import-work.js) before it is read, times the divs and
// quote marks it sits in plus one, and every inline run and table cell as it is read; past the budget the
// rest is one plain paragraph with the budget's notice. Each closer is searched for once from where the
// last search for it stopped; a link's address, which holds balanced ( ), ends where one pass pairs them.

import { MAX_DEPTH, MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { TONE_ALIASES, TONE_LABELS, calloutTone } from './callout-tone.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const DIV = /^(:{3,})[ \t]*([A-Za-z][\w-]*)?[ \t]*$/;
const FENCE = /^(`{3,})[ \t]*([^`\s]*)[ \t]*$/;
const HEADING = /^(#{1,6})(?:[ \t]+|$)/;
const RULE = /^(?:[-*][ \t]*){3,}$/;
const ITEM = /^([-*+]|\d{1,9}[.)])(?:[ \t]+|$)/;
const ROW = /^\|.*\|$/;
const SEP = /^\|(?:[ \t]*:?-+:?[ \t]*\|)+$/;
const DEF = /^[ \t]*\[(\^?)([^\]\n]+)\]:[ \t]*(.*)$/;
const ATTRS = /\{(?:[ \t]*(?:[#.][\w:-]+|[\w-]+=(?:"[^"\n]*"|[^\s{}"]+)|%[^%{}]*%)(?=[\s}]))+[ \t]*\}/y;
// Where the { } attributes ATTRS reads from the { at k end (just past the }), or -1, for every k in s: one
// scanner for the inline loop and for the pass that finds where marks end, so both read the same attributes.
// Past a part and its spaces, what follows reads the same whichever { the look came from, so each such place's
// answer is kept and read once. Each part starts at a place only it can start at, so all the looks together
// read each character a few times at most: time linear in s.
const W = /[\w-]/;
function attrEnds(s) {
  const kept = new Int32Array(s.length + 1); // 0 not looked at, 1 no end, else the end + 2
  const word = (i, more) => {
    while (i < s.length && (W.test(s[i]) || (more && s[i] === ':'))) i++;
    return i;
  };
  // Where the part at i ends, or -1: #id or .class, key=value or key="value", %comment%.
  const part = (i) => {
    let j;
    if (s[i] === '#' || s[i] === '.') j = (j = word(i + 1, true)) > i + 1 ? j : -1;
    else if (s[i] === '%') {
      j = i + 1;
      while (j < s.length && s[j] !== '%' && s[j] !== '{' && s[j] !== '}') j++;
      j = s[j] === '%' ? j + 1 : -1;
    } else if (W.test(s[i] ?? '')) {
      j = word(i, false);
      if (s[j] !== '=') return -1;
      if (s[++j] === '"') {
        j++;
        while (j < s.length && s[j] !== '"' && s[j] !== '\n') j++;
        j = s[j] === '"' ? j + 1 : -1;
      } else {
        const v = j;
        while (j < s.length && !/[\s{}"]/.test(s[j])) j++;
        if (j === v) return -1;
      }
    } else return -1;
    return j !== -1 && j < s.length && /[\s}]/.test(s[j]) ? j : -1;
  };
  const skip = (i) => {
    while (s[i] === ' ' || s[i] === '\t') i++;
    return i;
  };
  return (k) => {
    let t = skip(k + 1);
    if (s[t] === '}') return -1; // { } holds at least one part
    const seen = [];
    let end;
    for (;;) {
      if (s[t] === '}') { end = t + 1; break; }
      if (kept[t]) { end = kept[t] - 2; break; }
      seen.push(t);
      const j = part(t);
      if (j === -1) { end = -1; break; }
      t = skip(j);
    }
    for (const at of seen) kept[at] = end + 2;
    return end;
  };
}
const AUTO = /<([a-z][a-z0-9+.-]*:[^\s<>]+|[^\s<>@]+@[^\s<>@]+)>/iy;
const TICKS = /`+/y;
const PUNCT = /[!-/:-@[-`{-~]/;
// A path that leaves the page's folder: a .. step, or led by / or \.
const OUTSIDE = /^[/\\]|(?:^|[/\\])\.\.(?:[/\\]|$)/;
const MARKS = { _: 'em', '*': 'strong', '^': 'sup', '~': 'sub', '+': 'underline', '-': 'strikethrough', '=': 'mark' };
// The most list levels built; a deeper item is an item of the last one.
const MOST_LISTS = 8;

// The runs of backticks in s[from, to): at(i, n) is where the first run of exactly n of them at or past i
// starts, or -1. The runs are found in one pass, on the first look, and each length's next run is looked for
// from where the last look stopped: looks that only move forward take time linear in the text all together.
function tickRuns(s, from = 0, to = s.length) {
  let runs = null;
  return (i, n) => {
    if (!runs) {
      runs = new Map();
      for (let k = from; k < to; k++) {
        if (s[k] !== '`') continue;
        let j = k;
        while (j < to && s[j] === '`') j++;
        if (!runs.has(j - k)) runs.set(j - k, { at: [], next: 0 });
        runs.get(j - k).at.push(k);
        k = j - 1;
      }
    }
    const run = runs.get(n);
    if (!run) return -1;
    while (run.next < run.at.length && run.at[run.next] < i) run.next++;
    return run.next < run.at.length ? run.at[run.next] : -1;
  };
}
// A table row's cells: it splits at each | that is not backslash-escaped and not in a code span. A code span
// closes on the next run of exactly as many backticks as opened it, as inline reads it; unclosed, it runs to the
// row's end. The row's last | ends it only when it splits there: escaped, or in a code span, it is the last
// cell's. A row is read in time linear in its length.
function cells(t) {
  const ticks = tickRuns(t, 1);
  const parts = [];
  let from = 1;
  for (let i = 1; i < t.length; i++) {
    if (t[i] === '\\') i++;
    else if (t[i] === '|') parts.push(t.slice(from, i)), (from = i + 1);
    else if (t[i] === '`') {
      let n = 1;
      while (t[i + n] === '`') n++;
      const close = ticks(i + n, n);
      i = close === -1 ? t.length : close + n - 1;
    }
  }
  if (from < t.length) parts.push(t.slice(from));
  return parts;
}

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && !n.marks && out.at(-1)?.type === 'text' && !out.at(-1).marks) out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
// An image where only words can stand: its alt text, else its address.
const unfile = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.image.alt ?? n.image.src) : n)));
function flat(nodes) {
  const out = merge(nodes);
  if (out[0]?.type === 'text' && !out[0].marks) out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text' && !out.at(-1).marks) out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : n.type === 'file' ? n.image.alt ?? '' : plain(n.children ?? []))).join('');
const label = (s) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const isTone = (cls) => Object.hasOwn(TONE_LABELS, cls) || Object.hasOwn(TONE_ALIASES, cls);
// Attributes beyond an #id: a .class or key=value, comments left out.
const extra = (attrs) => /[.=]/.test(attrs.replace(/%[^%]*%|"[^"]*"|#[\w:-]+/g, ''));

/** A Djot page as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromDjot(djot, limits) {
  const meter = meterFor(limits);
  const all = (typeof djot === 'string' ? djot : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const root = [];
  const frames = [];
  const kept = new Map();
  const maths = new WeakMap();
  const refs = new Map();
  const noteWords = new Map();
  const noteOrder = new Map();
  let dropped = null;
  let pending = null;
  let line = 1;
  // Marks nest within the value depth the deepest divs leave.
  const room = (MAX_VALUE_DEPTH - 3 * MAX_DEPTH) / 2 - 10;
  const here = () => frames.at(-1)?.blocks ?? root;
  const own = (b) => here().push(pending ? { ...b, id: pending } : b) && (pending = null);
  const keep = (kind, fix) => {
    const seen = kept.get(kind);
    if (seen) seen.count++;
    else kept.set(kind, { line, at: root.length, count: 1, fix });
  };
  const drop = () => (dropped ??= { line, at: root.length, count: 0 }).count++;

  // Reference links and footnote labels first: a link may come before its definition.
  for (let k = 0; k < all.length && meter.spend(all[k].length + 2); k++) {
    const m = DEF.exec(all[k]);
    if (m && m[1]) noteWords.set(m[2], null);
    else if (m && !refs.has(label(m[2]))) refs.set(label(m[2]), m[3].trim() || (all[k + 1] ?? '').trim());
  }

  function address(target, image) {
    const t = target.replace(/\s+/g, '');
    if (!/^[a-z][a-z0-9+.-]*:/i.test(t) && OUTSIDE.test(t)) return null;
    if (image) return safeImageUrl(t);
    return safeUrl(t) ?? (/^[\w%-]/.test(t) && !/^[a-z][a-z0-9+.-]*:/i.test(t) ? safeUrl(`./${t}`) : null);
  }

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= room) return [text(s.replace(/\n/g, ' '))];
    const found = new Map();
    // The first place from `from` on where `m` closes and `ok` holds; `from` only grows, so each place is looked at once.
    const closer = (m, from, ok) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(m, from);
        while (at !== -1 && !ok(at)) at = s.indexOf(m, at + 1);
        found.set(m, at);
      }
      return at;
    };
    // A closer is free when an even run of backslashes stands before it: \\ is an escaped backslash, \* a star.
    const free = (at) => {
      let n = 0;
      while (s[at - n - 1] === '\\') n++;
      return n % 2 === 0;
    };
    // A code span closes on the next run of exactly as many backticks as opened it.
    const ticks = tickRuns(s);
    // Where the ( at each place closes: a link's address holds balanced ( ), as djot.js reads it, so
    // [words](https://w.org/a_(b)) ends at the last ). The pairs are found in one pass, on the first look.
    let pairs = null;
    const shut = (at) => {
      if (!pairs) {
        pairs = new Map();
        const open = [];
        for (let k = 0; k < s.length; k++) {
          if (s[k] === '\\') k++;
          else if (s[k] === '(') open.push(k);
          else if (s[k] === ')' && open.length) pairs.set(open.pop(), k);
        }
      }
      return pairs.get(at) ?? -1;
    };
    // The places a mark cannot close: inside a code span and inside a link's ( ) address, both read as written,
    // so *[l](https://w.org/a*b)* is a strong link, not strong "[l](https://w.org/a". Found in one pass, on the
    // first look, the way the loop below reads code spans and addresses: a ( ) is one only after a [ ], and a
    // note's [^ ] opens no link.
    const attrs = attrEnds(s);
    let hidden = null;
    const shown = (at) => {
      if (!hidden) {
        hidden = new Uint8Array(s.length);
        // Its own index of backtick runs: looks into one only move forward, and this pass runs ahead of the loop's.
        const runs = tickRuns(s);
        let opens = 0;
        for (let k = 0; k < s.length; k++) {
          if (s[k] === '\\') k++;
          else if (s[k] === '`') {
            let j = k;
            while (s[j] === '`') j++;
            const end = runs(j, j - k);
            const stop = end === -1 ? s.length : end;
            hidden.fill(1, j, stop);
            k = end === -1 ? s.length : end + (j - k) - 1;
          } else if (s[k] === '{' && !(MARKS[s[k + 1]] && s[k + 2] !== '}')) {
            // Attributes are skipped whole, as the loop skips them: a ` in {title="`"} opens no code span.
            const end = attrs(k);
            if (end !== -1) k = end - 1;
          } else if (s[k] === '[' && s[k + 1] !== '^') opens++;
          else if (s[k] === ']' && opens > 0) {
            opens--;
            const close = s[k + 1] === '(' ? shut(k + 1) : -1;
            if (close !== -1) hidden.fill(1, k + 2, close), (k = close);
          }
        }
      }
      return hidden[at] === 0;
    };
    const out = [];
    let from = 0;
    const put = (i, end, nodes) => {
      out.push(text(s.slice(from, i).replace(/\n/g, ' ')));
      for (const n of nodes) out.push(n);
      from = end;
      return end - 1;
    };
    const kids = (inner) => flat(inline(inner, true, depth + 1));
    const mark = (kind, inner) => {
      const nodes = unfile(inline(inner, linked, depth + 1));
      if (kind === 'mark') return keep('highlight', '{= =} highlights have no doc form; their words are kept'), nodes;
      if (kind === 'sup' || kind === 'sub') return [{ type: 'text', value: plain(nodes), marks: [kind] }];
      return [{ type: kind, children: nodes }];
    };
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      let m;
      if (c === '\\' && i + 1 < s.length && (s[i + 1] === '\n' || PUNCT.test(s[i + 1]))) i = put(i, i + 2, [text(s[i + 1])]);
      else if (c === '`' || (c === '$' && /^\$\$?`/.test(s.slice(i, i + 3)))) {
        const lead = c === '$' ? (s[i + 1] === '$' ? 2 : 1) : 0;
        TICKS.lastIndex = i + lead;
        const n = TICKS.exec(s)[0].length;
        const start = i + lead + n;
        const end = ticks(start, n);
        const raw = s.slice(start, end === -1 ? s.length : end).replace(/\n/g, ' ');
        const node = { type: 'code', value: /^ .*[^ ] $|^ `|` $/.test(raw) ? raw.slice(1, -1) : raw };
        if (lead) maths.set(node, lead === 2);
        i = put(i, end === -1 ? s.length : end + n, [node]);
        // A raw-format tag `x`{=html} after code is the code's.
        if (s.startsWith('{=', i + 1) && /^\{=[\w-]+\}/.test(s.slice(i + 1, i + 40))) i = put(i + 1, s.indexOf('}', i + 1) + 1, []);
      } else if (c === '{' && MARKS[s[i + 1]] && s[i + 2] !== '}') {
        const end = closer(`${s[i + 1]}}`, i + 2, (at) => free(at) && shown(at));
        if (end !== -1) i = put(i, end + 2, mark(MARKS[s[i + 1]], s.slice(i + 2, end).trim()));
      } else if (c === '{') {
        const end = attrs(i);
        if (end !== -1) {
          const got = s.slice(i, end);
          if (extra(got) || got.includes('#')) drop();
          i = put(i, end, []);
        }
      } else if ('_*^~'.includes(c) && s[i + 1] && !/\s/.test(s[i + 1]) && s[i + 1] !== c) {
        const end = closer(c, i + 2, (at) => free(at) && shown(at) && !/\s/.test(s[at - 1]) && s[at + 1] !== '}');
        if (end !== -1) i = put(i, end + 1, mark(MARKS[c], s.slice(i + 1, end)));
      } else if (c === '<' && !linked) {
        AUTO.lastIndex = i;
        const href = (m = AUTO.exec(s)) ? address(m[1].includes(':') ? m[1] : `mailto:${m[1]}`) : null;
        if (href) i = put(i, AUTO.lastIndex, [{ type: 'link', href, children: [text(m[1])] }]);
      } else if (c === '[' && s[i + 1] === '^') {
        const end = closer(']', i + 2, free);
        const name = end === -1 ? '' : s.slice(i + 2, end);
        if (noteWords.has(name)) {
          if (!noteOrder.has(name)) noteOrder.set(name, noteOrder.size + 1);
          i = put(i, end + 1, [text(`[${noteOrder.get(name)}]`)]);
        }
      } else if (c === '[' || (c === '!' && s[i + 1] === '[')) {
        const image = c === '!';
        const open = i + (image ? 2 : 1);
        const end = closer(']', open, free);
        if (end === -1) continue;
        const words = s.slice(open, end);
        let target = null;
        let after = end + 1;
        if (s[after] === '(') {
          const close = shut(after);
          if (close !== -1) (target = s.slice(after + 1, close)), (after = close + 1);
        } else if (s[after] === '[') {
          const close = closer(']', after + 1, free);
          const ref = close === -1 ? undefined : refs.get(label(s.slice(after + 1, close) || words));
          if (ref !== undefined) (target = ref), (after = close + 1);
        } else if (s[after] === '{' && !image) {
          i = put(i, end + 1, kids(words));
          continue;
        }
        if (target === null) continue;
        if (image) {
          const alt = plain(kids(words)).trim();
          const src = linked ? null : address(target, true);
          i = put(i, after, [src === null ? text(alt) : { type: 'file', image: { type: 'image', src, ...(alt ? { alt } : {}) } }]);
        } else {
          const href = linked ? null : address(target);
          const children = unfile(kids(words));
          i = put(i, after, href === null ? children : [{ type: 'link', href, children: children.length ? children : [text(href)] }]);
        }
      }
    }
    out.push(text(s.slice(from).replace(/\n/g, ' ')));
    return merge(out);
  }

  // A paragraph of `words`: one maths span alone is an equation; each image a block of its own, where it stands.
  function paragraph(words) {
    const nodes = flat(inline(words));
    if (nodes.length === 1 && maths.has(nodes[0])) return own({ type: 'equation', tex: nodes[0].value, ...(maths.get(nodes[0]) ? { display: true } : {}) });
    let run = [];
    const flush = () => {
      const content = flat(run);
      if (content.length) own({ type: 'paragraph', content });
      run = [];
    };
    for (const n of nodes) {
      if (n.type !== 'file') run.push(n);
      else flush(), own(n.image);
    }
    flush();
  }

  // Lines 0 to j charged to the meter, each its divs and quote marks plus one times its length; false once over.
  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) meter.spend((frames.length + /^(?:[ \t]*>)*/.exec(all[charged])[0].length + 1) * (all[charged].length + 2));
    return !meter.over;
  };
  // A line of colons that closes an open div: as many colons as one of them opened with, or more.
  const closes = (l) => frames.length > 0 && /^[ \t]*:{3,}[ \t]*$/.test(l) && l.trim().length >= frames.at(-1).least;
  const ends = (l) => BLANK.test(l) || closes(l);

  function closeDiv(f) {
    frames.pop();
    if (f.flat) return;
    const tone = f.cls && isTone(f.cls);
    const id = f.id ? { id: f.id } : {};
    if (tone) {
      const lead = f.blocks[0]?.type === 'paragraph' ? f.blocks.shift().content : [];
      here().push({ type: 'callout', ...id, tone: calloutTone(f.cls), content: lead, ...(f.blocks.length ? { slots: { body: f.blocks } } : {}) });
    } else here().push({ type: 'section', ...id, blocks: f.blocks });
  }

  function list(k) {
    const stack = [];
    const items = [];
    let blank = false;
    const open = (sym, start, ind) => {
      const made = { type: 'list', ordered: sym !== '-' && sym !== '*' && sym !== '+', items: [], ...(start !== 1 ? { start } : {}) };
      const parent = stack.at(-1)?.list.items.at(-1);
      if (parent) (parent.children ??= []).push(made);
      else own(made);
      stack.push({ ind, sym, list: made });
    };
    for (; k < all.length && pay(k); k++) {
      const l = all[k];
      if (BLANK.test(l)) {
        blank = true;
        continue;
      }
      const ind = l.length - l.trimStart().length;
      const m = closes(l) ? null : ITEM.exec(l.slice(ind));
      if (!m) {
        if (closes(l) || (blank && ind <= stack[0].ind)) break;
        items.at(-1).words += `\n${l.trim()}`;
        continue;
      }
      if (blank && ind < stack[0].ind) break;
      blank = false;
      const num = /\d/.test(m[1]) ? Number(m[1].slice(0, -1)) : 1;
      const sym = /\d/.test(m[1]) ? m[1].at(-1) : m[1];
      while (stack.length > 1 && stack.at(-1).ind > ind) stack.pop();
      const top = stack.at(-1);
      if (!top || (ind > top.ind && stack.length < MOST_LISTS)) open(sym, num, ind);
      else if (top.sym !== sym) stack.pop(), open(sym, num, top.ind);
      const item = { words: l.slice(ind + m[0].length) };
      const box = /^\[([ xX])\](?:[ \t]+|$)/.exec(item.words);
      if (box) (item.checked = box[1] !== ' '), (item.words = item.words.slice(box[0].length)), (stack.at(-1).list.task = true);
      stack.at(-1).list.items.push(item);
      items.push(item);
    }
    for (const item of items) item.content = flat(unfile(inline(item.words)));
    return k;
  }
  // Each list's items as the spec holds them: words alone, or an object with its checkbox and sublists.
  const shapeLists = (blocks) => {
    for (const b of blocks) {
      if (b.type === 'section') shapeLists(b.blocks);
      if (b.type === 'callout') shapeLists([...(b.slots?.body ?? [])]);
      if (b.type !== 'list') continue;
      b.items = b.items.map((it) => {
        if (it.children) shapeLists(it.children);
        return it.children || b.task ? { content: it.content, ...(b.task ? { checked: it.checked ?? false } : {}), ...(it.children ? { children: it.children } : {}) } : it.content;
      });
    }
  };

  function table(k) {
    const first = k;
    const rows = [];
    let head;
    for (; k < all.length && pay(k) && ROW.test(all[k].trim()); k++) {
      const t = all[k].trim();
      if (SEP.test(t)) {
        if (!head && rows.length) head = rows.pop();
        continue;
      }
      const parts = cells(t);
      if (!meter.spend(parts.length * CELL_WORK)) break;
      rows.push(parts.map((p) => flat(unfile(inline(p)))));
    }
    let width = head?.length ?? 0;
    for (const r of rows) width = Math.max(width, r.length);
    // The table as built, every row as wide as the widest, charged before it is: else it is cut where it starts.
    if (!meter.spend(width * (rows.length + 1) * CELL_WORK)) return first;
    const fill = (r) => r.concat(Array.from({ length: width - r.length }, () => []));
    const made = { type: 'table', ...(head ? { head: fill(head) } : {}), rows: rows.map(fill) };
    let c = k < all.length && BLANK.test(all[k]) ? k + 1 : k;
    if (c < all.length && pay(c) && /^[ \t]*\^[ \t]/.test(all[c])) {
      const words = [all[c].trim().slice(1)];
      for (c++; c < all.length && pay(c) && !ends(all[c]); c++) words.push(all[c]);
      const caption = plain(flat(unfile(inline(words.join('\n'))))).trim();
      own(caption ? { type: 'figure', caption, child: made } : made);
      return c;
    }
    own(made);
    return k;
  }

  let cut = null;
  for (let k = 0; k < all.length;) {
    line = k + 1;
    if (!pay(k)) {
      const words = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
      if (words) here().push({ type: 'paragraph', content: [text(words)] });
      cut = budgetNotice(meter, '', k + 1, all.length - k);
      cut.at = frames.length ? frames[0].at : root.length - 1;
      break;
    }
    const l = all[k];
    const t = l.trim();
    let m;
    if (t === '') k++;
    else if ((m = DIV.exec(t))) {
      k++;
      if (!m[2] && closes(t)) {
        let at = 0;
        while (meter.spend(1) && frames[at].colons > m[1].length) at++;
        while (frames.length > at) closeDiv(frames.at(-1));
      } else {
        const real = frames.at(-1)?.real ?? 0;
        const past = real >= MAX_DEPTH - MOST_LISTS - 4;
        const cls = m[2]?.toLowerCase();
        if (past) keep('nesting', 'divs nested past the limit are read one level up; every word is kept');
        else if (cls && !isTone(cls)) keep(cls, `::: ${m[2]} has no doc form; it is read as a plain section`);
        const least = Math.min(m[1].length, frames.at(-1)?.least ?? Infinity);
        frames.push({ colons: m[1].length, least, cls, id: pending ?? undefined, at: frames.length ? frames[0].at : root.length, flat: past, real: real + (past ? 0 : 1), blocks: past ? here() : [] });
        pending = null;
      }
    } else if ((m = FENCE.exec(t))) {
      const shut = new RegExp(`^[ \\t]*\`{${m[1].length},}[ \\t]*$`);
      let c = k + 1;
      while (c < all.length && pay(c) && !closes(all[c]) && !shut.test(all[c])) c++;
      if (meter.over) continue;
      own({ type: 'code', value: all.slice(k + 1, c).join('\n'), ...(m[2] ? { lang: m[2].replace(/^=/, '') } : {}) });
      k = c < all.length && !closes(all[c]) ? c + 1 : c;
    } else if ((m = HEADING.exec(t))) {
      const words = [t.slice(m[0].length)];
      const again = new RegExp(`^#{${m[1].length}}(?:[ \\t]+|$)`);
      for (k++; k < all.length && pay(k) && !ends(all[k]); k++) words.push(all[k].trim().replace(again, ''));
      const content = flat(unfile(inline(words.join('\n'))));
      if (content.length) own({ type: 'heading', level: m[1].length, content });
    } else if (RULE.test(t)) {
      own({ type: 'divider' });
      k++;
    } else if (/^>(?:[ \t]|$)/.test(t)) {
      const paras = [[]];
      for (; k < all.length && pay(k) && /^[ \t]*>(?:[ \t]|$)/.test(all[k]); k++) {
        const words = all[k].replace(/^(?:[ \t]*>)+/, '').trim();
        if (words) paras.at(-1).push(words);
        else if (paras.at(-1).length) paras.push([]);
      }
      const kept = paras.filter((p) => p.length);
      // toDjot writes a quote's source as its own last paragraph, one line "— name": that line is its cite.
      const by = kept.length > 1 && kept.at(-1).length === 1 ? /^—[ \t]+(\S.*)$/.exec(kept.at(-1)[0]) : null;
      const cite = by ? plain(flat(unfile(inline(by[1])))).trim() : '';
      if (cite) kept.pop();
      const content = flat(unfile(inline(kept.map((p) => p.join('\n')).join('\\\n'))));
      if (content.length) own({ type: 'blockquote', content, ...(cite ? { cite } : {}) });
    } else if (ROW.test(t)) k = table(k);
    else if (ITEM.test(t)) k = list(k);
    else if ((m = DEF.exec(l))) {
      const words = [m[3]];
      for (k++; k < all.length && pay(k) && (/^[ \t]+\S/.test(all[k]) || (BLANK.test(all[k]) && /^[ \t]+\S/.test(all[k + 1] ?? ''))); k++) words.push(all[k].trim());
      if (m[1]) noteWords.set(m[2], plain(flat(unfile(inline(words.join('\n'))))).trim());
    } else if (/^\{[^{}]*\}$/.test(t) && ((ATTRS.lastIndex = 0), (m = ATTRS.exec(t))) && m[0].length === t.length) {
      const id = /[{\s]#([A-Za-z][\w:-]*)/.exec(t)?.[1];
      if (id) pending = id;
      if (extra(t)) drop();
      k++;
    } else {
      const words = [l];
      for (k++; k < all.length && pay(k) && !ends(all[k]); k++) words.push(all[k]);
      paragraph(words.join('\n'));
    }
  }
  while (frames.length) closeDiv(frames.at(-1));
  shapeLists(root);

  let title;
  let shift = 0;
  const h1s = root.filter((b) => b.type === 'heading' && b.level === 1);
  // A lone first level 1 heading of plain words, with no id, is the page's title.
  if (root[0]?.type === 'heading' && root[0].level === 1 && !root[0].id && h1s.length === 1 && root[0].content.every((n) => n.type === 'text' && !n.marks)) {
    title = plain(root.shift().content);
    shift = 1;
  }
  const path = (at) => `/blocks/${Math.max(0, at - shift)}`;
  const notes = [...noteOrder.keys()].map((name) => ({ text: noteWords.get(name) ?? '' }));
  if (notes.length) root.push({ type: 'footnote', notes });
  const notices = [...kept].map(([kind, k]) =>
    kind === 'nesting' ? { code: 'nesting_flattened', importer: 'djot', path: path(k.at), line: k.line, count: k.count, fix: k.fix } : { code: 'markup_kept_as_text', importer: 'djot', path: path(k.at), line: k.line, kind, count: k.count, fix: k.fix });
  if (dropped) notices.push({ code: 'djot_attributes_dropped', importer: 'djot', path: path(dropped.at), line: dropped.line, count: dropped.count, fix: 'Djot attributes other than an #id have no doc form and are left out' });
  if (cut) {
    const { at, ...notice } = cut;
    notices.push({ ...notice, path: path(at) });
  }
  return { doc: { ...(title ? { title } : {}), blocks: root }, notices };
}
