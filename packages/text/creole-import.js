// SPDX-License-Identifier: Apache-2.0
// fromCreole: a WikiCreole 1.0 page, the shared markup of several wiki engines, as a doc. Read line by line:
//   = One = to ====== Six                 headings; the closing = run is optional
//   **b** //i// __u__ ^^sup^^ ,,sub,, ##m##  strong, em, underline, sup, sub, code; the // of http:// is no mark
//   [[target|words]] [[target]]           a link: an address kept when safeUrl keeps it, a page name as ./name.json
//   http://x and https://x                links where they stand
//   {{src|alt}}                           an image, never read: an address safeImageUrl keeps or a path in the folder
//   * and # lines                         lists nested by their marker run (8 levels), ordered by its last marker
//   |= head | cell |                      table rows, a first row of |= cells the head
//   {{{ }}} on its own lines, or inline   code, read as written
//   \\  ----  ~                           a line break, a divider, the escape of the character after it
//   <<plugin>>                            its words kept, one creole_plugin_kept notice per name
// Every line is charged to the import's work meter (import-work.js) before it is read, times its list marker
// run plus one, every inline run once per mark it sits in, and a table's whole grid before it is built; where
// the work passes the budget the rest is one plain paragraph with the budget's notice. A closer missing from a
// point is missing from every later one, so each is searched for once.

import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { barePath, safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const ITEM = /^[ \t]*([*#]+)[ \t]*(.*)$/;
const RULE = /^[ \t]*-{4,}[ \t]*$/;
const ROW = /^[ \t]*\|/;
const URL = String.raw`(?:https?|ftp):\/\/[^\s|[\]{}<>"']+`;
const MARKUP = String.raw`\*\*|\/\/|__|\^\^|,,|##|\[\[|\]\]|\{\{\{|\}\}\}|\{\{|\}\}|<<|>>|\\\\`;
const TOKEN = new RegExp(String.raw`~(?:${URL}|${MARKUP}|[^\s])|${URL}|\[\[|\{\{\{|\{\{|<<|\*\*|\/\/|__|\^\^|,,|##|\\\\`, 'g');
const CLOSE = { '[[': ']]', '{{{': '}}}', '{{': '}}', '<<': '>>', '**': '**', '//': '//', __: '__', '^^': '^^', ',,': ',,', '##': '##' };
const MARK = { '**': 'strong', '//': 'em', __: 'underline' };
const MOST_MARKERS = 8;

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && out.at(-1)?.type === 'text' && !n.marks && !out.at(-1).marks) out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');
// Text leaves marked sup or sub, through any mark around them (marks nest at most once per kind).
const marked = (nodes, mark) => nodes.map((n) => (n.type === 'text' ? { ...n, marks: [mark] } : n.children ? { ...n, children: marked(n.children, mark) } : n));
// An image among words that cannot hold one (a list item, a cell, a link's words): its alt, else its address.
const unfile = (nodes) => nodes.map((n) => (n.type === 'file' ? text(n.image.alt ?? n.image.src) : n));
// Words as a block holds them: spaces run together, a \\ break kept as its "\n", no space at either end.
function flat(nodes) {
  const squeeze = (v) => v.replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n');
  const out = merge(unfile(nodes).map((n) => (n.type === 'text' && !n.marks ? text(squeeze(n.value)) : n)));
  if (out[0]?.type === 'text') out[0].value = out[0].value.trimStart();
  if (out.at(-1)?.type === 'text') out.at(-1).value = out.at(-1).value.trimEnd();
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}

// A page name as the path of its doc beside this one; null for one that leaves the folder or names another wiki.
function page(target) {
  const [name, part] = target.split('#');
  if (name.trim() === '') return part ? `#${part}` : null;
  if (/[:\\]|^[/.]|(?:^|\/)\.\.(?:\/|$)/.test(name.trim())) return null;
  return `./${encodeURI(name.trim())}.json${part ? `#${encodeURIComponent(part)}` : ''}`;
}
// An image's src: an address safeImageUrl keeps, or a path inside the page's folder; null otherwise.
function source(src) {
  const s = src.trim().replace(/^\.\//, '');
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return safeImageUrl(s);
  return barePath(s) && !/(?:^|[/\\])\.\.(?:[/\\]|$)/.test(s) ? s : null;
}

/** A WikiCreole 1.0 page as { doc, notices }. `limits`: the import's limits or meter. Never throws. */
export function fromCreole(creole, limits) {
  const meter = meterFor(limits);
  const all = (typeof creole === 'string' ? creole : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const starts = [];
  const plugins = [];
  const named = new Set();
  let line = 1;
  const own = (b, at) => (blocks.push(b), starts.push(at));

  // The first `close` at or after `from` that no ~ escapes, outside any {{{ }}}, and for // none that ends a
  // scheme (http://). `memo` is one inline run's: where its next {{{ is, and whether a }}} is missing from
  // a point on, so every search moves forward and each string is scanned for them about once.
  function closer(s, close, from, memo) {
    let at = close === '}}}' && memo.noShut ? -1 : s.indexOf(close, from);
    for (;;) {
      while (at > 0 && (s[at - 1] === '~' || (close === '//' && s[at - 1] === ':'))) at = s.indexOf(close, at + 1);
      if (close === '}}}' || at < 0) break;
      if (from < memo.from || (memo.raw >= 0 && memo.raw < from)) Object.assign(memo, { from, raw: s.indexOf('{{{', from) });
      const shut = memo.raw < 0 || at < memo.raw ? -1 : closer(s, '}}}', memo.raw + 3, memo);
      if (shut < 0) break;
      from = shut + 3;
      at = s.indexOf(close, from);
    }
    if (close === '}}}' && at < 0) memo.noShut = true;
    if (close === '}}}' || close === '>>') while (at >= 0 && s[at + close.length] === close[0]) at++;
    return at;
  }

  // Inline nodes; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false) {
    if (!meter.spend(s.length + 1)) return [text(s)];
    const out = [];
    const missing = new Set();
    const memo = { from: Infinity, raw: -1, noShut: false };
    const re = new RegExp(TOKEN.source, 'g');
    let at = 0;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      let tok = m[0];
      if (tok[0] === '~' || tok === '\\\\' || !(tok in CLOSE)) {
        const url = tok[0] !== '~' && tok !== '\\\\';
        if (url) {
          tok = tok.replace(/[.,;:!?)]+$/, '');
          re.lastIndex = m.index + tok.length;
        }
        const href = url && !linked ? safeUrl(tok) : null;
        out.push(text(s.slice(at, m.index)), tok === '\\\\' ? text('\n') : href ? { type: 'link', href, children: [text(tok)] } : text(url ? tok : tok.slice(1)));
        at = re.lastIndex;
        continue;
      }
      // The // of a scheme no URL followed (http:// alone) opens nothing.
      const end = missing.has(tok) || (tok === '//' && s[m.index - 1] === ':') ? -1 : closer(s, CLOSE[tok], re.lastIndex, memo);
      if (end === -1 || (end === re.lastIndex && tok !== '{{{')) {
        if (end === -1 && s[m.index - 1] !== ':') missing.add(tok);
        re.lastIndex = m.index + 1;
        continue;
      }
      const inner = s.slice(re.lastIndex, end);
      out.push(text(s.slice(at, m.index)));
      at = re.lastIndex = end + CLOSE[tok].length;
      for (const n of span(tok, inner, linked)) out.push(n);
    }
    out.push(text(s.slice(at)));
    return merge(out);
  }

  function span(tok, inner, linked) {
    if (tok === '{{{') return inner ? [{ type: 'code', value: inner }] : [];
    if (tok === '##') return [{ type: 'code', value: plain(inline(inner, true)) }];
    if (tok === '^^' || tok === ',,') return marked(inline(inner, linked), tok === '^^' ? 'sup' : 'sub');
    if (MARK[tok]) return [{ type: MARK[tok], children: unfile(inline(inner, linked)) }];
    if (tok === '<<') {
      const words = inner.replace(/^<+|>+$/g, '').trim();
      const name = /^[\w.-]+/.exec(words)?.[0] ?? 'plugin';
      if (!named.has(name)) (named.add(name), plugins.push({ name, line }));
      return [text(words)];
    }
    const bar = inner.indexOf('|');
    const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
    const words = bar < 0 ? '' : inner.slice(bar + 1).trim();
    if (tok === '{{') {
      const src = linked ? null : source(target);
      return src === null ? [text(words || target)] : [{ type: 'file', image: { type: 'image', src, ...(words ? { alt: words } : {}) } }];
    }
    const web = /^[a-z][a-z0-9+.-]*:/i.test(target);
    const href = linked ? null : web ? safeUrl(target) : page(target);
    if (href === null) return [text(words || target)];
    return [{ type: 'link', href, children: words ? unfile(inline(words, true)) : [text(target)] }];
  }

  // Charge lines through j, each (its leading * and # run + 1) × (its length + 2). False once the meter is over.
  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) meter.spend(((/^[ \t]*[*#]*/.exec(all[charged])[0].trim().length) + 1) * (all[charged].length + 2));
    return !meter.over;
  };
  const isCode = (l) => l.trim() === '{{{';
  const isHeading = (l) => /^[ \t]*=/.test(l);
  const starter = (l) => BLANK.test(l) || isHeading(l) || RULE.test(l) || ROW.test(l) || isCode(l) || /^[ \t]*[*#](?![*#])/.test(l);
  let codeClosed = true;
  let cut = null;
  for (let k = 0; k < all.length;) {
    if (!pay(k)) {
      const words = all.slice(k).join(' ').replace(/\s+/g, ' ').trim();
      if (words) own({ type: 'paragraph', content: [text(words)] }, k + 1);
      cut = budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, k + 1, all.length - k);
      break;
    }
    const l = all[k];
    line = k + 1;
    let m;
    if (BLANK.test(l)) k++;
    else if (isHeading(l)) {
      const t = l.trim();
      let a = 0;
      let b = t.length;
      while (t[a] === '=') a++;
      while (b > a && t[b - 1] === '=') b--;
      const content = flat(inline(t.slice(a, b).trim()));
      if (content.length) own({ type: 'heading', level: Math.min(6, a), content }, line);
      k++;
    } else if (RULE.test(l)) {
      own({ type: 'divider' }, line);
      k++;
    } else if (isCode(l) && codeClosed) {
      let c = k + 1;
      while (c < all.length && all[c].trimEnd() !== '}}}') c++;
      if (c === all.length) {
        codeClosed = false;
        continue;
      }
      pay(c);
      own({ type: 'code', value: all.slice(k + 1, c).map((x) => (/^ +\}\}\}[ \t]*$/.test(x) ? x.slice(1) : x)).join('\n') }, line);
      k = c + 1;
    } else if (ROW.test(l)) {
      const from = k;
      const rows = [];
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) rows.push(cells(all[k].trim()));
      const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
      if (!meter.spend(width * rows.length * CELL_WORK)) {
        k = from;
        continue;
      }
      const built = rows.map((r) => r.map((c) => ({ head: c.head, content: flat(inline(c.words.trim())) })));
      const head = built[0].length > 0 && built[0].every((c) => c.head);
      const fill = (r) => r.map((c) => c.content).concat(Array.from({ length: width - r.length }, () => []));
      if (width) own({ type: 'table', ...(head ? { head: fill(built[0]) } : {}), rows: built.slice(head ? 1 : 0).map(fill) }, line);
    } else if ((m = ITEM.exec(l)) && m[1].length === 1) {
      const items = [];
      for (; k < all.length && pay(k); k++) {
        const x = all[k];
        if ((m = ITEM.exec(x)) && !RULE.test(x)) items.push({ depth: Math.min(MOST_MARKERS, m[1].length), ordered: m[1].at(-1) === '#', raw: m[2] });
        else if (!starter(x)) items.at(-1).raw += ` ${x}`;
        else break;
      }
      for (const list of nest(items)) own(list, line);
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
      for (const n of inline(words.join(' '))) {
        if (n.type !== 'file') run.push(n);
        else (flush(), own(n.image, line));
      }
      flush();
    }
  }

  /** List items as lists: each deeper item in a list of the item before it, a change of marker a new list. */
  function nest(items) {
    const lists = [];
    const stack = [];
    for (const { depth, ordered, raw } of items) {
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
      top.list.items.push(flat(inline(raw)));
    }
    return lists;
  }

  /** A table row's cells, split at each | outside [[ ]], {{ }} and {{{ }}} and not after a ~; a cell led by = is a head cell. */
  function cells(row) {
    const out = [];
    let open = '';
    let from = 1;
    for (let i = 1; i <= row.length; i++) {
      if (row[i] === '~' && i + 1 < row.length) i++;
      else if (!open && (row.startsWith('[[', i) || row.startsWith('{{', i))) {
        open = row.startsWith('{{{', i) ? '}}}' : row[i] === '[' ? ']]' : '}}';
        i += open.length - 1;
      } else if (open && row.startsWith(open, i)) {
        i += open.length - 1;
        open = '';
      } else if (i === row.length || (!open && row[i] === '|')) {
        const words = row.slice(from, i);
        if (i < row.length || words.trim()) out.push(words.trimStart()[0] === '=' ? { head: true, words: words.trimStart().slice(1) } : { head: false, words });
        from = i + 1;
      }
    }
    meter.spend(out.length * CELL_WORK);
    return out;
  }

  if (!cut && meter.over) cut = budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, line, 1);
  const pathOf = (at) => `/blocks/${Math.max(0, starts.findLastIndex((s) => s <= at))}`;
  const notices = plugins.map(({ name, line: at }) => ({ code: 'creole_plugin_kept', name, path: pathOf(at), line: at, fix: `<<${name}>> is a wiki plugin with no doc form; its words are kept as text` }));
  if (cut) notices.push(cut);
  return { doc: { blocks }, notices };
}
