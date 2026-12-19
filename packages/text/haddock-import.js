// SPDX-License-Identifier: Apache-2.0
// fromHaddock: Haddock markup (Haskell package docs, a .haddock file) as a doc. Read block by block:
//   = to ====== Words                       headings; a lone first level 1 of plain words is the title
//   /emphasis/ __strong__ @mono@             marks; \ keeps the next character as written
//   'ident' "Module.Name" "Module#anchor"    references: inline code, one notice per kind
//   <https://x words> [words](url)           links through safeUrl; bare http(s) addresses too
//   <<image.png alt>> ![alt](src)            images through safeImageUrl, never read; out of the folder: words
//   * - (1) 1. items, nested by indent      lists; an ordered one starts at its first item's number
//   [term]: definition                       a list of a bold term and its definition
//   > lines, @ ... @ lines                  code in haskell; >>> examples (results kept) in haskell-repl;
//                                            prop> lines in haskell
//   \( \) \[ \]                              maths: an equation alone in its paragraph, else inline code
//   #anchor#                                 the anchor (id) of the block it stands in, or of the next one
// Every line is charged to the import's work meter (import-work.js) before it is read, every inline run as
// it is read; where the work passes the budget the rest is one plain paragraph with the budget's notice.
// Each closer is searched for once from where the last search for it stopped.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { slug } from './heading-anchors.js';
import { budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const HEADING = /^(={1,6})[ \t]+(.*\S)[ \t]*$/;
const ITEM = /^([ \t]*)(?:[*-]|\((\d+)\)|(\d+)\.)(?:[ \t]+|$)/;
const DEF = /^\[([^\]]+)\]:(?:[ \t]+|$)/;
const BIRD = /^>(?!>>)/;
const EXAMPLE = /^[ \t]*>>>/;
const PROP = /^[ \t]*(?:prop|property)>/;
const ANCHOR_LINE = /^[ \t]*#([\w.:-]+)#[ \t]*$/;
const ANCHOR = /#([\w.:-]+)#/y;
const IDENT = /'((?:[A-Z]\w*\.)*(?:[A-Za-z_]\w*'*|\([!#$%&*+./<=>?@\\^|~:-]+\)))'/y;
const MODULE = /"([A-Z]\w*(?:\.[A-Z]\w*)*)(#[\w:'.-]+)?"/y;
const SCHEME = /[ \t]*[a-z][a-z0-9+.-]*:[^\s>]/iy;
const WEB = /https?:\/\/[^\s<>"'[\]{}|]+/y;
const WORD = /[\p{L}\p{N}]/u;
// Marks that open only after a non-word and close before one, so and/or and an e@mail stay words.
const MARKS = { __: 'strong', '/': 'em', '@': 'code' };
const OUTSIDE = /^[/\\]|(?:^|[/\\])\.\.(?:[/\\]|$)/;
const MOST_LISTS = 8;
const KINDS = { identifier: 'a Haskell identifier', module: 'a module', 'module anchor': 'an anchor in a module' };

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && !n.marks && out.at(-1)?.type === 'text' && !out.at(-1).marks) out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
const unblock = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.block.alt ?? n.block.src) : n)));
function flat(nodes) {
  const out = unblock(nodes);
  if (out[0]?.type === 'text') out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text') out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');
function urlEnd(url) {
  let end = url.length;
  while (end > 0 && '.,;:!?'.includes(url[end - 1])) end--;
  if (url[end - 1] === ')' && !url.slice(0, end).includes('(')) end--;
  return url.slice(0, end);
}
// A link's address: a scheme or #anchor through safeUrl; a path in the doc's folder as written.
const address = (t) => (OUTSIDE.test(t) ? null : safeUrl(t));
function image(target, alt) {
  const t = target.trim();
  const src = OUTSIDE.test(t) ? null : safeImageUrl(t);
  return src === null || src.startsWith('#') ? null : { type: 'image', src, ...(alt ? { alt } : {}) };
}

/** Haddock markup as { doc, notices }. `limits`: the import's limits or its work meter. Never throws. */
export function fromHaddock(source, limits) {
  const meter = meterFor(limits);
  const all = (typeof source === 'string' ? source : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  let pending = null;
  const own = (b) => {
    blocks.push(pending ? { ...b, id: pending } : b);
    pending = null;
  };
  const kept = new Map();
  let line = 1;
  const keep = (kind) => {
    const k = kept.get(kind);
    if (k) k.count++;
    else kept.set(kind, { line, at: blocks.length, count: 1 });
  };
  const maths = new WeakMap();

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false, depth = 0) {
    if (!meter.spend(s.length + 1) || depth >= MAX_VALUE_DEPTH) return [text(s)];
    const found = new Map();
    // A \ keeps the next character as written, so a place after an odd run of \ is escaped (\\@ closes).
    const escaped = (p) => {
      let k = p;
      while (k > 0 && s[k - 1] === '\\') k--;
      return (p - k) % 2 === 1;
    };
    // The first place from `from` on where `m` closes, not escaped (a mark's not after a space nor before a word).
    const closer = (m, from) => {
      let at = found.get(m);
      if (at === undefined || (at !== -1 && at < from)) {
        at = s.indexOf(m, from);
        const bad = (p) => escaped(p) || (MARKS[m] && (/\s/.test(s[p - 1]) || WORD.test(s[p + m.length] ?? '')));
        while (at !== -1 && bad(at)) at = s.indexOf(m, at + 1);
        found.set(m, at);
      }
      return at;
    };
    const out = [];
    let from = 0;
    const put = (i, end, nodes) => {
      out.push(text(s.slice(from, i)));
      for (const n of nodes) out.push(n);
      from = end;
      return end - 1;
    };
    const sticky = (re, i) => {
      re.lastIndex = i;
      return re.exec(s);
    };
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      const two = s.slice(i, i + 2);
      const mark = MARKS[two] ? two : c !== '_' && MARKS[c] ? c : null;
      let m;
      if (two === '\\(' || two === '\\[') {
        const shut = two === '\\(' ? '\\)' : '\\]';
        const end = closer(shut, i + 2);
        if (end === -1) {
          i = put(i, i + 2, [text(s[i + 1])]);
          continue;
        }
        const node = { type: 'code', value: s.slice(i + 2, end).trim() };
        maths.set(node, two === '\\[');
        i = put(i, end + 2, node.value ? [node] : []);
      } else if (c === '\\' && i + 1 < s.length) {
        i = put(i, i + 2, [text(s[i + 1])]);
      } else if (mark && !WORD.test(s[i - 1] ?? '') && !/\s/.test(s[i + mark.length] ?? ' ')) {
        const end = closer(mark, i + mark.length);
        if (end === -1 || end === i + mark.length) continue;
        const inner = s.slice(i + mark.length, end);
        const type = MARKS[mark];
        // @monospace@ reads its \ escapes as the words outside do: \* is a *.
        const nodes = type === 'code' ? [{ type, value: inner.replace(/\\([\s\S])/g, '$1') }] : [{ type, children: flat(inline(inner, linked, depth + 1)) }];
        i = put(i, end + mark.length, nodes);
      } else if (c === "'" && !WORD.test(s[i - 1] ?? '') && (m = sticky(IDENT, i))) {
        keep('identifier');
        i = put(i, i + m[0].length, [{ type: 'code', value: m[1] }]);
      } else if (c === '"' && (m = sticky(MODULE, i))) {
        keep(m[2] ? 'module anchor' : 'module');
        i = put(i, i + m[0].length, [{ type: 'code', value: m[1] + (m[2] ?? '') }]);
      } else if (c === '#' && (m = sticky(ANCHOR, i))) {
        pending ??= slug(m[1]) || null;
        i = put(i, i + m[0].length, []);
      } else if (two === '<<') {
        const end = closer('>>', i + 2);
        if (end === -1) continue;
        const [target, ...words] = s.slice(i + 2, end).trim().split(/\s+/);
        const alt = words.join(' ');
        const img = linked ? null : image(target, alt);
        i = put(i, end + 2, [img ? { type: 'file', block: img } : text(alt || target)]);
      } else if (c === '<' && sticky(SCHEME, i + 1)) {
        const end = closer('>', i + 1);
        if (end === -1) continue;
        const [target, ...words] = s.slice(i + 1, end).trim().split(/\s+/);
        const kids = words.length ? flat(inline(words.join(' '), true, depth + 1)) : [text(target)];
        const href = linked ? null : safeUrl(target);
        i = put(i, end + 1, href === null ? kids : [{ type: 'link', href, children: kids }]);
      } else if (c === '[' || two === '![') {
        const at = c === '[' ? i : i + 1;
        const end = closer(']', at + 1);
        if (end === -1 || s[end + 1] !== '(') continue;
        const shut = closer(')', end + 2);
        if (shut === -1) continue;
        const words = s.slice(at + 1, end);
        const target = s.slice(end + 2, shut).trim();
        let nodes;
        if (c === '!') {
          const alt = plain(unblock(inline(words, true, depth + 1))).trim();
          const img = linked ? null : image(target, alt);
          nodes = [img ? { type: 'file', block: img } : text(alt || target)];
        } else {
          const kids = flat(inline(words, true, depth + 1));
          const href = linked ? null : address(target);
          nodes = href === null ? kids : [{ type: 'link', href, children: kids.length ? kids : [text(target)] }];
        }
        i = put(i, shut + 1, nodes);
      } else if (c === 'h' && !linked && !WORD.test(s[i - 1] ?? '') && (m = sticky(WEB, i))) {
        const url = urlEnd(m[0]);
        const href = url.length > url.indexOf('://') + 3 ? safeUrl(url) : null;
        if (href !== null) i = put(i, i + url.length, [{ type: 'link', href, children: [text(url)] }]);
      }
    }
    out.push(text(s.slice(from)));
    return merge(out);
  }

  // A paragraph of `words`: one maths span alone is an equation; each image a block of its own, where it stands.
  function paragraph(words) {
    const nodes = inline(words);
    const [one, ...more] = nodes.filter((n) => n.type !== 'text' || n.value.trim() !== '');
    if (!more.length && maths.has(one)) return own({ type: 'equation', tex: one.value, ...(maths.get(one) ? { display: true } : {}) });
    let run = [];
    const flush = () => {
      const content = flat(run);
      if (content.length) own({ type: 'paragraph', content });
      run = [];
    };
    for (const n of nodes) {
      if (n.type !== 'file') run.push(n);
      else {
        flush();
        own(n.block);
      }
    }
    flush();
  }

  // Lines 0 to j charged to the meter, each twice its length; false once the meter is over.
  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) meter.spend(2 * (all[charged].length + 2));
    return !meter.over;
  };
  let noClose = false;
  const fence = (l) => l.trim() === '@' && !noClose;
  const code = (l) => BIRD.test(l) || EXAMPLE.test(l) || PROP.test(l) || fence(l);
  const opens = (l) => HEADING.test(l) || ITEM.test(l) || DEF.test(l) || ANCHOR_LINE.test(l) || code(l);
  // Lines from k on while `more` holds, as { lines, k }.
  const run = (k, more) => {
    const lines = [];
    for (; k < all.length && pay(k) && more(all[k]); k++) lines.push(all[k]);
    return { lines, k };
  };

  let cut = null;
  let cutAt = null;
  for (let k = 0; k < all.length;) {
    if (!pay(k)) {
      const words = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
      if (words) own({ type: 'paragraph', content: [text(words)] });
      cutAt = blocks.at(-1);
      cut = budgetNotice(meter, '', k + 1, all.length - k);
      break;
    }
    const l = all[k];
    line = k + 1;
    let m;
    if (BLANK.test(l)) k++;
    else if ((m = ANCHOR_LINE.exec(l))) {
      pending = slug(m[1]) || pending;
      k++;
    } else if (fence(l)) {
      // Closed by a line of @; with none to the end, no later @ line opens a block either.
      const r = run(k + 1, (x) => x.trim() !== '@');
      if (r.k >= all.length || meter.over) {
        if (r.k >= all.length) noClose = true;
        continue;
      }
      own({ type: 'code', value: r.lines.join('\n'), lang: 'haskell' });
      k = r.k + 1;
    } else if (EXAMPLE.test(l)) {
      const r = run(k, (x) => !BLANK.test(x));
      own({ type: 'code', value: r.lines.map((x) => x.trim()).join('\n'), lang: 'haskell-repl' });
      k = r.k;
    } else if (PROP.test(l) || BIRD.test(l)) {
      const is = PROP.test(l) ? PROP : BIRD;
      const r = run(k, (x) => is.test(x));
      const value = r.lines.map((x) => (is === BIRD ? x.replace(/^> ?/, '') : x.trim())).join('\n');
      own({ type: 'code', value, lang: 'haskell' });
      k = r.k;
    } else if ((m = HEADING.exec(l))) {
      const content = flat(inline(m[2]));
      if (content.length) own({ type: 'heading', level: m[1].length, content });
      k++;
    } else if (ITEM.test(l)) {
      const lists = [];
      const stack = [];
      const items = [];
      for (; k < all.length && pay(k); k++) {
        const x = all[k];
        const it = ITEM.exec(x);
        if (!it) {
          if (BLANK.test(x) || opens(x) || !/^[ \t]/.test(x)) break;
          items.at(-1).words += ` ${x.trim()}`;
          continue;
        }
        let indent = it[1].replace(/\t/g, '    ').length;
        const ordered = !/^[ \t]*[*-]/.test(x);
        while (stack.length && stack.at(-1).indent > indent) stack.pop();
        if (stack.length >= MOST_LISTS && stack.at(-1).indent < indent) indent = stack.at(-1).indent;
        let last = stack.at(-1);
        if (!last || last.indent < indent || last.list.ordered !== ordered) {
          // An ordered list starts at its first item's number, so the (3) toHaddock writes for start 3 reads back.
          const n = ordered ? Number(it[2] ?? it[3]) : 1;
          const list = { type: 'list', ordered, items: [], ...(Number.isSafeInteger(n) && n !== 1 ? { start: n } : {}) };
          if (last && last.indent === indent) stack.pop();
          const parent = stack.at(-1)?.list.items;
          if (!parent) lists.push(list);
          else (parent.at(-1).children ??= []).push(list);
          stack.push((last = { indent, list }));
        }
        const item = { content: [] };
        last.list.items.push(item);
        items.push({ item, words: x.slice(it[0].length) });
      }
      for (const { item, words } of items) item.content = flat(inline(words));
      const shape = (list) => {
        list.items = list.items.map(({ content, children }) => {
          if (!children) return content;
          for (const c of children) shape(c);
          return { content, children };
        });
        return list;
      };
      for (const list of lists) own(shape(list));
    } else if (DEF.test(l)) {
      const items = [];
      for (; k < all.length && pay(k) && (m = DEF.exec(all[k])); k++) {
        const def = flat(inline(all[k].slice(m[0].length)));
        items.push(merge([{ type: 'strong', children: flat(inline(m[1])) }, ...(def.length ? [text(': '), ...def] : [])]));
      }
      own({ type: 'list', ordered: false, items });
    } else {
      const r = run(k + 1, (x) => !BLANK.test(x) && !opens(x));
      k = r.k;
      paragraph([l, ...r.lines].join(' '));
    }
  }

  // A lone first level 1 heading of plain words, with no anchor, is the doc's title.
  const h1s = blocks.filter((b) => b.type === 'heading' && b.level === 1);
  let title;
  if (blocks[0]?.type === 'heading' && blocks[0].level === 1 && !blocks[0].id && h1s.length === 1 && blocks[0].content.every((n) => n.type === 'text' && !n.marks)) {
    title = plain(blocks.shift().content);
  }
  const notices = [...kept].map(([kind, { line: from, at, count }]) => ({
    code: 'markup_kept_as_text',
    importer: 'haddock',
    path: `/blocks/${Math.max(0, at - (title ? 1 : 0))}`,
    line: from,
    kind,
    count,
    fix: `a Haddock reference to ${KINDS[kind]} has no doc form; it is kept as inline code`,
  }));
  if (cut) {
    cut.path = `/blocks/${Math.max(0, blocks.indexOf(cutAt))}`;
    notices.push(cut);
  }
  return { doc: { ...(title ? { title } : {}), blocks }, notices };
}
