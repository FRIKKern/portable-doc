// SPDX-License-Identifier: Apache-2.0
// fromCreole: a WikiCreole 1.0 page (.creole) as a doc. Read line by line:
//   = One = to ====== Six ======               headings, the closing = optional
//   **b** //i// __u__ ^^sup^^ ,,sub,, ##mono##  strong, em, underline, sup and sub marks, code; the // of
//                                              http:// is no italic
//   [[Page#part|words]] [[https://x|words]]    a page as ./Page.json#part beside this one; an address kept when
//                                              safeUrl keeps it, never fetched; bare http(s) and ftp addresses link
//   {{src|alt}}                                an image, a block of its own where it stands; never read
//   * and # lists nested by repeat             (a line led by ** or ## opens no list: it is bold or code)
//   |= head | cell |                           table rows, a first row of head cells the head
//   {{{ … }}}                                  inline code; on lines of their own a code block
//   \\ ---- ~x                                 a line break, a divider, x as written
//   <<plugin …>>                               its words kept, one markup_kept_as_text notice per kind
// A path with a .. step, or led by / \ or ~, keeps only its words: nothing outside the page's folder is named.
// Every line is charged to the import's work meter (import-work.js) before it is read, and every inline run and
// table cell as it is read; where the work passes the budget the rest is one plain paragraph with the budget's
// notice. Each closer is searched once: a closer missing from a point is missing from every later one.

import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const soft = (value) => text(value.replace(/\n/g, ' '));
const BLANK = /^[ \t]*$/;
const ITEM = /^[ \t]*([*#]+)[ \t]*(.*)$/;
const OPENS_LIST = /^[ \t]*[*#](?![*#])/;
const DIVIDER = /^[ \t]*-{4,}[ \t]*$/;
const ROW = /^[ \t]*\|/;
const URL_TOKEN = '(?:https?|ftp):\\/\\/[^\\s|\\]}<>"]+';
const TOKEN = new RegExp(`~(?:${URL_TOKEN}|\\S)|${URL_TOKEN}|\\[\\[|\\{\\{\\{|\\{\\{|<<|\\*\\*|\\/\\/|__|\\^\\^|,,|##|\\\\\\\\`, 'gu');
const CLOSE = { '[[': ']]', '{{{': '}}}', '{{': '}}', '<<': '>>', '**': '**', '//': '//', __: '__', '^^': '^^', ',,': ',,', '##': '##' };
const NODE = { '**': 'strong', '//': 'em', __: 'underline' };
const LEAF = { '^^': 'sup', ',,': 'sub' };
// The closing // of italic: any // but the one after an address's scheme.
const ITALIC_END = /(?<!(?:https?|ftp):)\/\//g;
const MOST_MARKERS = 8;

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && !n.marks && out.at(-1)?.type === 'text' && !out.at(-1).marks) out.at(-1).value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
const unfile = (nodes) => merge(nodes.map((n) => (n.type === 'file' ? text(n.image.alt ?? n.image.src) : n)));
function trim(nodes) {
  const out = unfile(nodes);
  if (out[0]?.type === 'text' && !out[0].marks) out[0] = text(out[0].value.trimStart());
  if (out.at(-1)?.type === 'text' && !out.at(-1).marks) out[out.length - 1] = text(out.at(-1).value.trimEnd());
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children ?? []))).join('');
// A relative path that stays in the page's folder: not led by / \ or ~, no .. step, no control character.
const inFolder = (p) => p !== '' && !/^[/\\~]|(?:^|[/\\])\.\.(?:[/\\]|$)|[\x00-\x1f\x7f]/.test(p);
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

// A link target's address: a scheme through safeUrl, #part in this doc, a page as ./Page.json#part; null for none.
function address(target) {
  if (SCHEME.test(target)) return safeUrl(target);
  const hash = target.indexOf('#');
  const page = (hash < 0 ? target : target.slice(0, hash)).trim();
  const part = hash < 0 ? '' : target.slice(hash + 1).trim();
  try {
    const anchor = part ? `#${encodeURIComponent(part)}` : '';
    if (page === '') return anchor || null;
    const steps = page.split('/');
    if (!inFolder(page) || steps.some((s) => s === '' || s === '.')) return null;
    return `./${steps.map(encodeURIComponent).join('/')}.json${anchor}`;
  } catch {
    return null; // a lone surrogate
  }
}

/** A WikiCreole 1.0 page as { doc, notices }, read by the rules above. `limits`: the import's limits or meter. Never throws. */
export function fromCreole(creole, limits) {
  const meter = meterFor(limits);
  const all = (typeof creole === 'string' ? creole : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const notices = [];
  const kinds = new Set();
  let here = 1;
  const own = (b) => blocks.push(b);

  function plugin(body) {
    const kind = /^\s*([\w.-]{1,40})/.exec(body)?.[1] ?? 'plugin';
    if (!kinds.has(kind)) {
      kinds.add(kind);
      notices.push({ code: 'markup_kept_as_text', importer: 'creole', path: `/blocks/${blocks.length}`, line: here, kind, fix: `the <<${kind}>> plugin has no doc form; its words are kept` });
    }
    return [soft(body.trim())];
  }

  function link(inner, linked) {
    const bar = inner.indexOf('|');
    const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
    const words = bar < 0 ? [] : unfile(inline(inner.slice(bar + 1), true));
    const shown = words.length ? words : [soft(target)];
    const href = linked ? null : address(target);
    return href === null ? shown : [{ type: 'link', href, children: shown }];
  }

  function media(inner, linked) {
    const bar = inner.indexOf('|');
    const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
    const alt = bar < 0 ? '' : inner.slice(bar + 1).trim();
    const src = SCHEME.test(target) || inFolder(target) ? safeImageUrl(target) : null;
    if (src === null || linked) return [soft(alt || target)];
    return [{ type: 'file', image: { type: 'image', src, ...(alt ? { alt } : {}) } }];
  }

  function closeAt(s, tok, from) {
    if (tok !== '//') return s.indexOf(CLOSE[tok], from);
    ITALIC_END.lastIndex = from;
    return ITALIC_END.exec(s)?.index ?? -1;
  }

  // Inline nodes; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false) {
    if (!meter.spend(s.length + 1)) return [soft(s)];
    const out = [];
    const missing = new Set();
    const re = new RegExp(TOKEN.source, 'gu');
    let at = 0;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      const tok = m[0];
      // The words before the token, cut only where they are used: a token skipped leaves them for the next one.
      const lead = () => soft(s.slice(at, m.index));
      if (tok[0] === '~' || tok === '\\\\') {
        out.push(lead(), text(tok === '\\\\' ? '\n' : tok.slice(1)));
        if (tok === '\\\\') while (s[re.lastIndex] === ' ' || s[re.lastIndex] === '\t' || s[re.lastIndex] === '\n') re.lastIndex++;
        at = re.lastIndex;
        continue;
      }
      if (!(tok in CLOSE)) {
        const url = tok.replace(/[.,;:!?'")]+$/, '');
        const href = linked ? null : safeUrl(url);
        out.push(lead(), href ? { type: 'link', href, children: [text(url)] } : text(url));
        at = re.lastIndex = m.index + url.length;
        continue;
      }
      let end = missing.has(tok) ? -1 : closeAt(s, tok, re.lastIndex);
      if (end === -1 || end === re.lastIndex) {
        if (end === -1) missing.add(tok);
        re.lastIndex = m.index + 1;
        continue;
      }
      if (tok === '{{{') while (s[end + 3] === '}') end++;
      const body = s.slice(re.lastIndex, end);
      out.push(lead());
      at = re.lastIndex = end + CLOSE[tok].length;
      const nodes =
        tok === '[[' ? link(body, linked)
        : tok === '{{' ? media(body, linked)
        : tok === '{{{' ? [{ type: 'code', value: body }]
        : tok === '##' ? [{ type: 'code', value: plain(inline(body, true)) }]
        : tok === '<<' ? plugin(body)
        : NODE[tok] ? [{ type: NODE[tok], children: unfile(inline(body, linked)) }]
        : [{ type: 'text', value: plain(inline(body, true)), marks: [LEAF[tok]] }];
      for (const n of nodes) out.push(n);
    }
    out.push(soft(s.slice(at)));
    return merge(out);
  }

  // A table row's cells, split at each | outside [[ ]], {{ }} and {{{ }}} and not escaped by ~; =cell a head cell.
  function cells(row) {
    const parts = [];
    const gone = new Set();
    let from = 1;
    let i = 1;
    while (i < row.length) {
      if (row[i] === '~') i += 2;
      else if (row[i] === '|') {
        parts.push(row.slice(from, i));
        from = ++i;
      } else {
        const open = row.startsWith('{{{', i) ? '{{{' : row.startsWith('[[', i) ? '[[' : row.startsWith('{{', i) ? '{{' : null;
        const end = open && !gone.has(open) ? row.indexOf(CLOSE[open], i + open.length) : -1;
        if (open && end === -1) gone.add(open);
        i = end === -1 ? i + 1 : end + CLOSE[open].length;
      }
    }
    if (row.slice(from).trim()) parts.push(row.slice(from));
    return parts.map((c) => {
      meter.spend(CELL_WORK);
      const t = c.trim();
      const head = t.startsWith('=');
      return { head, content: trim(inline(head ? t.slice(1) : t)) };
    });
  }

  // Charge lines up to j to the meter, each by its list markers; false once the meter is over.
  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) {
      const l = all[charged];
      let marks = 0;
      while (marks < MOST_MARKERS && (l[marks] === '*' || l[marks] === '#')) marks++;
      meter.spend((marks + 1) * (l.length + 2));
    }
    return !meter.over;
  };
  function heading(l) {
    const t = l.trim();
    let a = 0;
    let b = t.length;
    while (t[a] === '=') a++;
    while (b > a && t[b - 1] === '=') b--;
    const words = t.slice(a, b).trim();
    return a >= 1 && a <= 6 && words ? { level: a, words } : null;
  }
  const isCode = (l) => l.trim() === '{{{';
  const starter = (l) => BLANK.test(l) || heading(l) || DIVIDER.test(l) || isCode(l) || ROW.test(l) || OPENS_LIST.test(l);
  let missingClose = false;
  // The line after k that closes a code block opened at k, or -1; looked for once.
  const closer = () => {
    if (missingClose) return -1;
    let c = k + 1;
    while (c < all.length && pay(c) && all[c].trim() !== '}}}') c++;
    if (c < all.length && !meter.over) return c;
    missingClose = !meter.over;
    return -1;
  };

  let k = 0;
  let cut = null;
  while (k < all.length) {
    if (!pay(k)) {
      const words = all.slice(k).join('\n').trim();
      if (words) own({ type: 'paragraph', content: [text(words)] });
      cut = budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, k + 1, all.length - k);
      break;
    }
    const l = all[k];
    here = k + 1;
    let h;
    let c;
    if (BLANK.test(l)) k++;
    else if ((h = heading(l))) {
      const content = trim(inline(h.words));
      if (content.length) own({ type: 'heading', level: h.level, content });
      k++;
    } else if (DIVIDER.test(l)) {
      own({ type: 'divider' });
      k++;
    } else if (isCode(l) && (c = closer()) !== -1) {
      own({ type: 'code', value: all.slice(k + 1, c).map((x) => x.replace(/^ (?= *\}\}\})/, '')).join('\n') });
      k = c + 1;
    } else if (ROW.test(l)) {
      const rows = [];
      const first = k;
      for (; k < all.length && pay(k) && ROW.test(all[k]); k++) {
        const row = cells(all[k].trim());
        if (row.length) rows.push(row);
      }
      let width = 0;
      for (const r of rows) if (r.length > width) width = r.length;
      const head = rows.length > 1 && rows[0].every((x) => x.head);
      const fill = (r) => r.map((x) => x.content).concat(Array.from({ length: width - r.length }, () => []));
      // A table of more cells than the budget holds is never built: its rows stay as written.
      if (!meter.spend(CELL_WORK * width * rows.length)) own({ type: 'paragraph', content: [text(all.slice(first, k).join('\n'))] });
      else if (rows.length) own({ type: 'table', ...(head ? { head: fill(rows[0]) } : {}), rows: rows.slice(head ? 1 : 0).map(fill) });
    } else if (OPENS_LIST.test(l)) {
      const lists = [];
      const stack = [];
      let m;
      for (; k < all.length && pay(k) && (m = ITEM.exec(all[k])); k++) {
        const level = Math.min(MOST_MARKERS, m[1].length);
        const ordered = m[1].at(-1) === '#';
        while (stack.length && stack.at(-1).level > level) stack.pop();
        let top = stack.at(-1);
        if (!top || top.level < level || top.list.ordered !== ordered) {
          const list = { type: 'list', ordered, items: [] };
          if (top && top.level === level) stack.pop();
          const parent = stack.at(-1)?.list.items;
          if (!parent) lists.push(list);
          else {
            if (Array.isArray(parent.at(-1))) parent[parent.length - 1] = { content: parent.at(-1) };
            (parent.at(-1).children ??= []).push(list);
          }
          stack.push((top = { level, list }));
        }
        top.list.items.push(trim(inline(m[2])));
      }
      for (const list of lists) own(list);
    } else {
      const words = [l];
      for (k++; k < all.length && pay(k) && !starter(all[k]); k++) words.push(all[k]);
      // A paragraph; each image in it a block of its own, where it stands.
      let run = [];
      const flush = () => {
        const content = trim(run);
        if (content.length) own({ type: 'paragraph', content });
        run = [];
      };
      for (const n of inline(words.join('\n'))) {
        if (n.type !== 'file') run.push(n);
        else {
          flush();
          own(n.image);
        }
      }
      flush();
    }
  }
  // The work passed the budget inside the last block read: its words were kept as plain text.
  if (!cut && meter.over) cut = budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, here, 1);
  if (cut) notices.push(cut);
  return { doc: { blocks }, notices };
}
