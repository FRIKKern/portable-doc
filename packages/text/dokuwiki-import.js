// SPDX-License-Identifier: Apache-2.0
// fromDokuWiki: a DokuWiki page (a .txt file under data/pages/) as a doc. Read line by line:
//   ====== Title ====== to == Five ==        headings, six = level 1, two level 5; a lone first level 1 the title
//   **b** //i// __u__ ''mono'' <del>s</del>  strong, em, underline, code, strike; <sup> <sub> text marked sup, sub
//   %%…%% and <nowiki>…</nowiki>             as written; a mark's closer inside one (**a%%**%%b**) is its words;
//                                            an empty one (%%%%, <nowiki></nowiki>) nothing, as DokuWiki shows it
//   [[ns:page#part|words]]                   a link to that page's doc, ./ns/page.json#part from the page's own
//                                            namespace (`page`); [[https://x|words]] a web link, never fetched
//   {{ns:img.png?200|alt}}                   an image at ./ns/img.png with its width, never read; {{page>x}} its words
//   <code lang> <file lang name>             code; a file's name the caption of a figure around it
//   two spaces then * or -                   list items, nested by indent (8 levels); two spaces else code
//   ^ head ^ and | cell |                    table rows, a first row of ^ cells the head
//   > quote, ----                            a blockquote, a divider; a last > line "— name" the quote's cite
//   ~~NOTOC~~ and other ~~macros~~           dropped, one dokuwiki_macro_dropped notice per name
//   \\ then a space or the line's end      in a paragraph a break, read as a space
//   A macro and a \\ are read by the inline reader in source order with the runs above, so one inside a %% %%
//   or <nowiki> run (as toDokuWiki writes code: ''%%…%%''), even over lines, or inside a link, is its words.
// Every line is charged to the import's work meter (import-work.js) before it is read, and every inline run
// and table cell as it is read; where the work passes the budget the rest is one plain paragraph with the
// budget's notice. A link's, image's, %%'s or <nowiki>'s closer is searched once: one missing from a point is
// missing from every later one. A mark's closer is the first not inside a %% %%, <nowiki>, [[ ]] or {{ }} run
// or a bare web address (DokuWiki reads those whole first); each run's answer is kept, so the searches of one
// text are O(n) in all. A bare address stops before a %% or **, its trailing . , : ; ! ? are words, and in a
// mark a closer at its very end is the mark's (//see https://x//), so the // of https:// never closes one.

import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const ITEM = /^((?: |\t)+)([*-])(?:[ \t]+(.*))?$/;
const CODE = /^[ \t]*<(code|file)\b([^>]*)>(.*)$/i;
// A ~~macro~~ (a page setting, its name then an optional :value) where it stands, sticky.
const MACRO_AT = /~~([A-Z][A-Z_]*)(?::[^~\n]*)?~~/y;
const TOKEN = /\[\[|\{\{|\*\*|\/\/|__|''|<del>|<sup>|<sub>|%%|<nowiki>|~~[A-Z][A-Z_]*(?::[^~\n]*)?~~|\\\\(?=\s|$)|(?:https?|ftp):\/\/(?:[^\s[\]{}|<>"'%*\\]|%(?!%)|\*(?!\*)|\\(?!\\(?:\s|$)))+/g;
const CLOSE = { '[[': ']]', '{{': '}}', '**': '**', '//': '//', __: '__', "''": "''", '<del>': '</del>', '<sup>': '</sup>', '<sub>': '</sub>', '%%': '%%', '<nowiki>': '</nowiki>' };
const MARK = { '**': 'strong', '//': 'em', __: 'underline', '<del>': 'strike' };
const TEXT_MARK = { '<sup>': 'sup', '<sub>': 'sub' };
// Runs DokuWiki reads whole, so no mark closes inside one: each opener, its closer, and whether it may be
// empty. DokuWiki's %% and <nowiki> end at the first closer after them, so %%%% is an empty run and
// ''%%%%%'' (as toDokuWiki writes code of one %) is code holding %.
const RUNS = [['%%', '%%', true], ['<nowiki>', '</nowiki>', true], ['[[', ']]', false], ['{{', '}}', false]];
const MAY_BE_EMPTY = new Set(RUNS.filter((r) => r[2]).map((r) => r[0]));
// A bare address, TOKEN's last match: its schemes, the characters no address holds (nor %%, ** or a \\ break) and the
// punctuation that, trailing, is words.
const SCHEMES = ['https://', 'http://', 'ftp://'];
const NOT_URL = /[\s[\]{}|<>"']/;
// A \\ before a space or the end, where an address stops too (a break, not the address's).
const BREAK_AT = /^\\\\(?:\s|$)/;
const TRAILING = /[.,:;!?]/;
/** A bare address's length in `tok`, TOKEN's match for one, its trailing punctuation left out; 0 when nothing is left past the scheme (the match is then words). */
function addressLength(tok) {
  const body = tok.indexOf('://') + 3;
  let end = tok.length;
  while (end > body && TRAILING.test(tok[end - 1])) end--;
  return end > body ? end : 0;
}
const IMAGE = /\.(?:png|jpe?g|gif|svg|webp|avif|bmp|ico)$/i;
const MOST_INDENTS = 8;

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && !n.marks && out.at(-1)?.type === 'text' && !out.at(-1).marks) out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
const unfile = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.image.alt ?? '') : n)));
function flat(nodes) {
  const out = merge(unfile(nodes).map((n) => (n.type === 'text' ? { ...n, value: n.value.replace(/\s+/g, ' ') } : n)));
  if (out[0]?.type === 'text') out[0].value = out[0].value.trimStart();
  if (out.at(-1)?.type === 'text') out.at(-1).value = out.at(-1).value.trimEnd();
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');
// A DokuWiki id's part as its file name: lowercase, spaces as _, no slash and no leading dot.
const clean = (part) => part.trim().toLowerCase().replace(/\s+/g, '_').replace(/[/\\]/g, '_').replace(/^\.+/, '');
const indent = (s) => s.replace(/\t/g, '  ').length;

/** For text `s`, closerOf(close, from): where the first `close` at or past `from` stands that is not inside a
 * %% %%, <nowiki>, [[ ]] or {{ }} run or a bare address read from `from` on, or -1. A run is one the inline
 * reader would take whole: its closer the first after it, with something between unless it is a %% or <nowiki>
 * run (which may be empty); an address as addressLength
 * reads it, less a `close` at its very end. Each run's answer is kept per closer, so every search walks a run
 * once: O(n) for the text, however many openers ask. */
function closerOf(s) {
  const n = s.length;
  const nextRun = new Int32Array(n + 1).fill(n);
  const runEnd = new Int32Array(n);
  // Where an address at i has its body (0 for none), and where the trailing punctuation that ends at j starts.
  const body = new Int32Array(n);
  const trail = new Int32Array(n + 1);
  for (let j = 1; j <= n; j++) trail[j] = TRAILING.test(s[j - 1]) ? trail[j - 1] : j;
  // Where an address read at i would stop: its first character no address holds, %% or **.
  let stop = n;
  // The nearest three of each closer at or past i: a %% at i is its own nearest, and one may start at i + 1 (%%%).
  const near = RUNS.map(() => [n, n, n]);
  for (let i = n - 1; i >= 0; i--) {
    nextRun[i] = nextRun[i + 1];
    if (NOT_URL.test(s[i]) || s.startsWith('%%', i) || s.startsWith('**', i) || BREAK_AT.test(s.slice(i, i + 3))) stop = i;
    const scheme = SCHEMES.find((p) => s.startsWith(p, i));
    // An address TOKEN matches is a run; one of punctuation only (http://...) is its words, whole, with no body.
    if (scheme && stop > i + scheme.length) {
      const valid = trail[stop] > i + scheme.length;
      (nextRun[i] = i), (runEnd[i] = valid ? trail[stop] : stop), (body[i] = valid ? i + scheme.length : 0);
    }
    RUNS.forEach(([open, close, empty], k) => {
      if (s.startsWith(close, i)) near[k] = [i, near[k][0], near[k][1]];
      if (!s.startsWith(open, i)) return;
      const c = near[k].find((p) => p >= i + open.length) ?? n;
      if (c < n && (empty || c > i + open.length)) (nextRun[i] = i), (runEnd[i] = c + close.length);
    });
  }
  const kept = new Map();
  return (close, from) => {
    let k = kept.get(close);
    if (!k) {
      const at = new Int32Array(n + 1).fill(n);
      for (let i = n - 1; i >= 0; i--) at[i] = s.startsWith(close, i) ? i : at[i + 1];
      kept.set(close, (k = { at, after: new Int32Array(n).fill(-2) }));
    }
    const walked = [];
    let found = -1;
    for (let x = from; x < n; ) {
      const c = k.at[x];
      const r = nextRun[x];
      if (c < r) {
        found = c;
        break;
      }
      if (r === n) break;
      if (k.after[r] !== -2) {
        found = k.after[r];
        break;
      }
      walked.push(r);
      x = runEnd[r];
      // An address ending in this closer, past its body, leaves it to the mark: //see https://x//.
      if (body[r] && x - close.length > body[r] && s.startsWith(close, x - close.length)) x -= close.length;
    }
    for (const r of walked) k.after[r] = found;
    return found;
  };
}

/** A DokuWiki page as { doc, notices }. `limits`: the import's limits or meter; `page`: the page's id (ns:sub:name), whose namespace page links are relative to. Never throws. */
export function fromDokuWiki(dokuwiki, limits, { page } = {}) {
  const meter = meterFor(limits);
  const ns = typeof page === 'string' ? page.split(':').slice(0, -1).map(clean).filter(Boolean) : [];
  const all = (typeof dokuwiki === 'string' ? dokuwiki : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const starts = [];
  const macros = [];
  const named = new Set();
  const own = (b, line) => (blocks.push(b), starts.push(line));

  /** An id's path from this page's namespace, `end` after its last part: ./ns/page.json, ../other/x.png. */
  function address(id, end) {
    const raw = id.trim().split(':');
    // A bare name or one led by . is in this page's namespace; ns:page and :page are from the root.
    const parts = raw.length === 1 || raw[0].trim().startsWith('.') ? ns.slice() : [];
    for (const part of raw) {
      if (part.trim() === '..') parts.pop();
      else if (clean(part)) parts.push(clean(part));
    }
    if (raw.at(-1).trim() === '' && raw.length > 1) parts.push('start');
    if (!parts.length) return null;
    let same = 0;
    while (same < ns.length && same < parts.length - 1 && ns[same] === parts[same]) same++;
    return `${ns.length > same ? '../'.repeat(ns.length - same) : './'}${parts.slice(same).join('/')}${end}`;
  }

  function link(inner, linked, breaks, base) {
    const bar = inner.indexOf('|');
    const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
    const words = bar < 0 ? '' : inner.slice(bar + 1).trim();
    const [id, part] = target.split('#');
    const web = /^[a-z][a-z0-9+.-]*:\/\//i.test(target);
    const href = linked ? null : web ? safeUrl(target) : /^[^\s@]+@[^\s@]+$/.test(target) ? safeUrl(`mailto:${target}`) : /[>\\]/.test(target) ? null : id.trim() === '' ? (part ? `#${part}` : null) : address(id, `.json${part ? `#${part}` : ''}`);
    if (href === null) return [text(words || target)];
    return [{ type: 'link', href, children: words ? unfile(inline(words, true, breaks, base + inner.indexOf(words, bar + 1))) : [text(target)] }];
  }

  function media(inner, linked) {
    const bar = inner.indexOf('|');
    const alt = bar < 0 ? '' : inner.slice(bar + 1).trim();
    const [target, opts = ''] = (bar < 0 ? inner : inner.slice(0, bar)).trim().split('?');
    if (target.includes('>') || target === '') return [text(alt || target)];
    const web = /^[a-z][a-z0-9+.-]*:\/\//i.test(target);
    const src = web ? safeImageUrl(target) : address(target, '');
    if (src === null || linked) return [text(alt || target)];
    if (!IMAGE.test(target)) return [{ type: 'link', href: safeUrl(src) ?? src, children: [text(alt || target)] }];
    const size = /(?:^|&)(\d+)(?:x(\d+))?(?:&|$)/i.exec(opts);
    const image = { type: 'image', src, ...(alt ? { alt } : {}), ...(Number(size?.[1]) > 0 ? { width: Number(size[1]) } : {}), ...(size?.[2] ? { height: Number(size[2]) } : {}) };
    return [{ type: 'file', image }];
  }

  // Inline nodes; `linked` inside a link's words, where links and images are their words; `breaks` in a
  // paragraph, where a \\ before a space is a break. `starved` once a run finds the budget spent: what it read is
  // then its words as written, never a block's whole form. `base` is where `s` starts in the text read() was given.
  let starved = false;
  // The text read() is reading, the line it starts on, and how far its newlines are counted (a macro's line).
  let top = { s: '', line: 1, at: 0, nl: 0 };
  const read = (s, line, breaks = false) => ((top = { s, line, at: 0, nl: 0 }), inline(s, false, breaks, 0));
  // The line of offset `off` in top.s. Macros are met in source order, so the count only moves on: O(n) a text.
  const lineAt = (off) => {
    if (off < top.at) (top.at = 0), (top.nl = 0);
    for (let i = top.s.indexOf('\n', top.at); i !== -1 && i < off; i = top.s.indexOf('\n', i + 1)) top.nl++;
    top.at = off;
    return top.line + top.nl;
  };
  const drop = (tok, off) => {
    const name = /[A-Z_]+/.exec(tok.slice(2))[0];
    if (!named.has(name)) named.add(name), macros.push({ name, line: lineAt(off) });
  };
  function inline(s, linked = false, breaks = false, base = 0) {
    if (!meter.spend(s.length + 1)) {
      starved = true;
      return [text(s)];
    }
    const out = [];
    const missing = new Set();
    let marked;
    const re = new RegExp(TOKEN.source, 'g');
    let at = 0;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      const tok = m[0];
      if (tok[0] === '~' || tok[0] === '\\') {
        // A page setting is left out; a \\ is a space in a paragraph and its words elsewhere.
        if (tok[0] === '~') drop(tok, base + m.index);
        else if (!breaks) continue;
        out.push(text(s.slice(at, m.index)), text(tok[0] === '~' ? '' : ' '));
        at = re.lastIndex;
        continue;
      }
      if (!(tok in CLOSE)) {
        const length = addressLength(tok);
        // Punctuation only past the scheme: the match is words, its // never an italic's.
        if (!length) continue;
        const url = tok.slice(0, length);
        const href = linked ? null : safeUrl(url);
        out.push(text(s.slice(at, m.index)), href ? { type: 'link', href, children: [text(url)] } : text(url));
        at = re.lastIndex = m.index + length;
        continue;
      }
      const isMark = tok === "''" || tok in MARK || tok in TEXT_MARK;
      const end = isMark ? (marked ??= closerOf(s))(CLOSE[tok], re.lastIndex) : missing.has(tok) ? -1 : s.indexOf(CLOSE[tok], re.lastIndex);
      if (end === -1 || (end === re.lastIndex && !MAY_BE_EMPTY.has(tok))) {
        if (end === -1 && !isMark) missing.add(tok);
        re.lastIndex = m.index + 1;
        continue;
      }
      const inner = s.slice(re.lastIndex, end);
      const from = base + re.lastIndex;
      out.push(text(s.slice(at, m.index)));
      at = re.lastIndex = end + CLOSE[tok].length;
      const nodes = tok === '[[' ? link(inner, linked, breaks, from) : tok === '{{' ? media(inner, linked) : tok === "''" ? [{ type: 'code', value: plain(inline(inner, true, breaks, from)) }] : TEXT_MARK[tok] ? [{ type: 'text', value: plain(inline(inner, true, breaks, from)), marks: [TEXT_MARK[tok]] }] : MARK[tok] ? [{ type: MARK[tok], children: unfile(inline(inner, linked, breaks, from)) }] : [text(inner)];
      for (const n of nodes) out.push(n);
    }
    out.push(text(s.slice(at)));
    return merge(out);
  }

  // Lines up to j charged to the meter. False once the meter is over.
  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) {
      const l = all[charged];
      const item = ITEM.exec(l);
      meter.spend((item ? Math.min(MOST_INDENTS, indent(item[1]) >> 1) + 1 : 1) * (l.length + 2));
    }
    return !meter.over;
  };
  const isHeading = (t) => t.length > 4 && t.startsWith('==') && t.endsWith('==');
  // A heading's = run in front and its words, both ends' = runs counted by hand (a regex would retry a long run).
  const heading = (t) => {
    let a = 0;
    let b = t.length;
    while (t[a] === '=') a++;
    while (b > a && t[b - 1] === '=') b--;
    return { open: a, words: t.slice(a, b).trim() };
  };
  const starter = (l) => BLANK.test(l) || isHeading(l.trim()) || /^[ \t]*-{4,}[ \t]*$/.test(l) || CODE.test(l) || /^[ \t]*[\^|>]/.test(l) || /^(?: {2}|\t)/.test(l);
  const missingClose = {};
  let cut = null;
  // Line k and every line after it as one plain paragraph, as written, with the budget's notice.
  const cutAt = (k) => {
    const words = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
    if (words) own({ type: 'paragraph', content: [text(words)] }, k + 1);
    cut = budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, k + 1, all.length - k);
  };
  for (let k = 0; k < all.length;) {
    if (!pay(k)) {
      cutAt(k);
      break;
    }
    // A block whose inline runs ran out of budget is half read: it is dropped, and the cut starts at its first line.
    const first = k;
    const held = blocks.length;
    const l = all[k];
    const t = l.trim();
    const line = k + 1;
    let m;
    if (BLANK.test(l)) k++;
    else if (isHeading(t) && heading(t).words) {
      const { open, words } = heading(t);
      const content = flat(read(words, line));
      if (content.length) own({ type: 'heading', level: Math.max(1, 7 - Math.min(6, open)), content }, line);
      k++;
    } else if (/^[ \t]*-{4,}[ \t]*$/.test(l)) {
      own({ type: 'divider' }, line);
      k++;
    } else if ((m = CODE.exec(l)) && !missingClose[m[1].toLowerCase()]) {
      const tag = m[1].toLowerCase();
      const close = `</${tag}>`;
      let c = k;
      while (c < all.length && !(c === k ? m[3] : all[c]).toLowerCase().includes(close)) c++;
      if (c === all.length) {
        missingClose[tag] = true;
        continue;
      }
      // The lines as written.
      const body = c === k ? [m[3]] : [m[3], ...all.slice(k + 1, c + 1)];
      pay(c);
      const last = body.length - 1;
      body[last] = body[last].slice(0, body[last].toLowerCase().indexOf(close));
      const value = body.join('\n').replace(/^[ \t]*\n|\n[ \t]*$/g, '');
      const [lang, name] = m[2].trim().split(/\s+/);
      const code = { type: 'code', value, ...(lang && lang !== '-' ? { lang: lang.toLowerCase() } : {}) };
      own(tag === 'file' && name ? { type: 'figure', child: code, caption: name } : code, line);
      k = c + 1;
    } else if (/^[ \t]*[\^|]/.test(l)) {
      const rows = [];
      for (; k < all.length && pay(k) && /^[ \t]*[\^|]/.test(all[k]); k++) {
        const row = cells(all[k].trim(), k + 1);
        if (row.length) rows.push(row);
      }
      const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
      const head = rows.length > 0 && rows[0].every((c) => c.head);
      const fill = (r) => r.map((c) => c.content).concat(Array.from({ length: width - r.length }, () => []));
      if (rows.length) own({ type: 'table', ...(head ? { head: fill(rows[0]) } : {}), rows: rows.slice(head ? 1 : 0).map(fill) }, line);
    } else if (ITEM.test(l)) {
      const lists = [];
      const stack = [];
      for (; k < all.length && pay(k) && (m = ITEM.exec(all[k])); k++) {
        const depth = Math.min(MOST_INDENTS, Math.max(1, indent(m[1]) >> 1));
        const ordered = m[2] === '-';
        while (stack.length && stack.at(-1).depth > depth) stack.pop();
        let top = stack.at(-1);
        if (!top || top.depth < depth || top.list.ordered !== ordered) {
          const list = { type: 'list', ordered, items: [] };
          if (top && top.depth === depth) stack.pop();
          const parent = stack.at(-1)?.list.items;
          if (!parent) lists.push(list);
          else {
            if (Array.isArray(parent.at(-1))) parent[parent.length - 1] = { content: parent.at(-1), children: [] };
            parent.at(-1).children.push(list);
          }
          stack.push((top = { depth, list }));
        }
        top.list.items.push(flat(read(m[3] ?? '', k + 1)));
      }
      for (const list of lists) own(list, line);
    } else if (/^[ \t]*>/.test(l)) {
      const words = [];
      for (; k < all.length && pay(k) && /^[ \t]*>/.test(all[k]); k++) words.push(all[k].replace(/^[ \t]*>+[ \t]?/, ''));
      // toDokuWiki writes a quote's source as its last > line, "— name": that line is its cite, read once.
      const by = /^—[ \t]+(\S.*)$/.exec(words.at(-1).trimEnd());
      const cite = by ? plain(unfile(read(by[1], line + words.length - 1))).replace(/\s+/g, ' ').trim() : '';
      if (cite) words.pop();
      const content = words.length ? flat(read(words.join('\n'), line)) : [];
      if (content.length || cite) own({ type: 'blockquote', content, ...(cite ? { cite } : {}) }, line);
    } else if (/^(?: {2}|\t)/.test(l)) {
      const body = [];
      for (; k < all.length && pay(k) && /^(?: {2}|\t)/.test(all[k]) && !ITEM.test(all[k]); k++) body.push(all[k].replace(/^(?: {2}|\t)/, ''));
      own({ type: 'code', value: body.join('\n') }, line);
    } else {
      const words = [l];
      for (k++; k < all.length && pay(k) && !starter(all[k]); k++) words.push(all[k]);
      // A paragraph; each image in it a block of its own, where it stands.
      let run = [];
      const flush = () => {
        const content = flat(run);
        if (content.length) own({ type: 'paragraph', content }, line);
        run = [];
      };
      for (const n of read(words.join('\n'), line, true)) {
        if (n.type !== 'file') run.push(n);
        else {
          flush();
          own(n.image, line);
        }
      }
      flush();
    }
    if (starved) {
      blocks.length = starts.length = held;
      cutAt(first);
      break;
    }
  }

  /**
   * A table row's cells, split at each ^ and | outside [[ ]], {{ }}, %% %%, <nowiki></nowiki> and ~~macros~~ (toDokuWiki
   * wraps a cell's ^ and | in %% %%); a cell after a ^ is a head cell. A %%'s or <nowiki>'s closer is searched
   * once a row: one missing from a point is missing from every later one, so a row is read in O(n).
   */
  function cells(row, line) {
    const out = [];
    let depth = 0;
    let from = 1;
    let pct = true;
    let nowiki = true;
    for (let i = 1; i <= row.length; i++) {
      const two = row.slice(i, i + 2);
      if (depth === 0 && pct && two === '%%') {
        const end = row.indexOf('%%', i + 2);
        if (end < 0) pct = false;
        else i = end + 1;
      } else if (depth === 0 && nowiki && row.startsWith('<nowiki>', i)) {
        const end = row.indexOf('</nowiki>', i + 8);
        if (end < 0) nowiki = false;
        else i = end + 8;
      } else if (depth === 0 && two === '~~' && ((MACRO_AT.lastIndex = i), MACRO_AT.test(row))) {
        i = MACRO_AT.lastIndex - 1;
      } else if (two === '[[' || two === '{{') (depth++, i++);
      else if ((two === ']]' || two === '}}') && depth > 0) (depth--, i++);
      else if (i === row.length || (depth === 0 && (row[i] === '^' || row[i] === '|'))) {
        if (i < row.length || row.slice(from).trim()) out.push({ head: row[from - 1] === '^', words: row.slice(from, i) });
        from = i + 1;
      }
    }
    meter.spend(out.length * CELL_WORK);
    return out.map((c) => ({ head: c.head, content: flat(read(c.words.trim(), line)) }));
  }

  let title;
  if (blocks[0]?.type === 'heading' && blocks[0].level === 1 && blocks.filter((b) => b.type === 'heading' && b.level === 1).length === 1) {
    title = plain(blocks.shift().content);
    starts.shift();
    if (cut) cut.path = `/blocks/${Math.max(0, blocks.length - 1)}`;
  }
  const pathOf = (line) => `/blocks/${Math.max(0, starts.findLastIndex((s) => s <= line))}`;
  const notices = macros.map(({ name, line }) => ({ code: 'dokuwiki_macro_dropped', name, path: pathOf(line), line, fix: `~~${name}~~ is a DokuWiki page setting with no doc form; it is left out` }));
  if (cut) notices.push(cut);
  return { doc: { ...(title ? { title } : {}), blocks }, notices };
}
