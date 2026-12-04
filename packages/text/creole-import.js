// SPDX-License-Identifier: Apache-2.0
// fromCreole: a WikiCreole 1.0 page (a .creole file) as a doc. Read line by line:
//   = One = to ====== Six                    headings, the closing = optional
//   **b** //i// __u__ ^^sup^^ ,,sub,, ##m##   strong, em, underline, sup and sub marks, code; the // of http:// is no em
//   [[Page|words]] [[https://x|words]]       a page as ./Page.json beside this one; an address through safeUrl, never
//                                            fetched; a bare http(s) address a link too
//   {{image.png|alt}}                        an image as written, through safeImageUrl; never read
//   * and # items, ** and ## nested          lists, nested by repeating the marker (8 levels)
//   |= head | cell |                         table rows, a first row of |= cells the head
//   {{{ … }}} inline; on lines of their own  code; a verbatim code block
//   \\  ----  ~x                             a hard break, a divider, x as written
//   <<plugin …>>                             its words, one markup_kept_as_text notice per plugin name
// A page name or image path with a .. step, a slash, a scheme or led by ~ keeps only its words: nothing outside
// the page's folder is named. Every line is charged to the import's work meter (import-work.js) before it is read,
// every inline run and table cell as it is read; where the work passes the budget the rest is one plain paragraph
// with the budget's notice. Each closer is found by one pass over the run's tokens.

import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const ITEM = /^[ \t]*([*#]+)[ \t]*(.*)$/;
const FIRST_ITEM = /^[ \t]*[*#](?![*#])/;
const DIVIDER = /^[ \t]*----[ \t]*$/;
const URL = '(?:https?|ftp)://[^\\s|\\[\\]{}<>"\']+';
const TOKEN = new RegExp(`~(?:${URL}|\\S)|${URL}|\\{\\{\\{|\\}\\}\\}|\\[\\[|\\]\\]|\\{\\{|\\}\\}|<<|>>|\\*\\*|//|__|\\^\\^|,,|##|\\\\\\\\`, 'gu');
const CLOSE = { '{{{': '}}}', '[[': ']]', '{{': '}}', '<<': '>>', '**': '**', '//': '//', __: '__', '^^': '^^', ',,': ',,', '##': '##' };
const NODE = { '**': 'strong', '//': 'em', __: 'underline' };
const LEAF = { '^^': 'sup', ',,': 'sub' };
const MOST_MARKERS = 8;
const PUNCT = '.,;:!?)';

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
// A name or path kept as written: no .. step, no slash or backslash led part, no scheme, no ~ lead, no control.
const inFolder = (p) => p !== '' && !/^[/\\~]|^[a-z][a-z0-9+.-]*:|(?:^|[/\\])\.\.(?:[/\\]|$)|[\x00-\x1f\x7f]/i.test(p);
const WEB = /^[a-z][a-z0-9+.-]*:\/\/|^mailto:/i;
// A heading line's level and words, or null: 1 to 6 = first, the closing = optional.
function heading(line) {
  const t = line.trim();
  let a = 0;
  while (t[a] === '=') a++;
  if (a === 0 || a > 6) return null;
  let b = t.length;
  while (b > a && t[b - 1] === '=') b--;
  const words = t.slice(a, b).trim();
  return words ? { level: a, words } : null;
}
// A table row's cells as written: split at | outside [[ ]] and {{ }}, a ~ escaping the next character.
function rowCells(line) {
  const s = line.trim().slice(1);
  const cells = [];
  let at = 0;
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    if (s[i] === '~') i++;
    else if (two === '[[' || two === '{{') (depth++, i++);
    else if ((two === ']]' || two === '}}') && depth) (depth--, i++);
    else if (s[i] === '|' && !depth) (cells.push(s.slice(at, i)), (at = i + 1));
  }
  const last = s.slice(at);
  if (last.trim() || !cells.length) cells.push(last);
  return cells.map((c) => (c.startsWith('=') ? { head: true, words: c.slice(1) } : { head: false, words: c }));
}

/** A WikiCreole 1.0 page as { doc, notices }, read by the rules above. `limits`: the import's limits or meter. Never throws. */
export function fromCreole(creole, limits) {
  const meter = meterFor(limits);
  const all = (typeof creole === 'string' ? creole : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const notices = [];
  const kinds = new Set();

  function link(inner, linked) {
    const bar = inner.indexOf('|');
    const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
    const words = (bar < 0 ? '' : inner.slice(bar + 1).trim()) || target;
    let href = null;
    if (linked) return text(words);
    if (WEB.test(target)) href = safeUrl(target);
    else {
      const [name, part] = target.split('#');
      if (name === '' && part) href = `#${encodeURI(part)}`;
      else if (inFolder(name) && !/[/\\]/.test(name)) href = `./${encodeURI(name)}.json${part ? `#${encodeURI(part)}` : ''}`;
    }
    return href ? { type: 'link', href, children: [text(words)] } : text(words);
  }

  function image(inner, linked) {
    const bar = inner.indexOf('|');
    const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
    const alt = bar < 0 ? '' : inner.slice(bar + 1).trim();
    const src = /^[a-z][a-z0-9+.-]*:/i.test(target) ? safeImageUrl(target) : inFolder(target) ? target : null;
    if (!src || linked) return text(alt || target);
    return { type: 'file', image: { type: 'image', src, ...(alt ? { alt } : {}) } };
  }

  // Inline nodes of `s`; `linked` inside a link's words, where links and images are their words. One pass makes the
  // tokens, one more finds each opener's closer: the first of its kind after it, or none.
  function inline(s, linked = false) {
    if (!meter.spend(s.length + 1)) return [text(s)];
    const toks = [];
    const re = new RegExp(TOKEN.source, 'gu');
    for (let m = re.exec(s); m; m = re.exec(s)) {
      let end = re.lastIndex;
      // An address ends before the punctuation that closes a sentence around it, and before a // that closes italic.
      if (/^~?[a-z]/.test(m[0])) {
        for (;;) {
          if (end > m.index + 9 && s[end - 1] === '/' && s[end - 2] === '/') end -= 2;
          else if (end > m.index + 8 && PUNCT.includes(s[end - 1])) end--;
          else break;
        }
      }
      re.lastIndex = end;
      toks.push({ at: m.index, end, v: s.slice(m.index, end) });
    }
    const next = new Array(toks.length).fill(-1);
    const seen = {};
    for (let t = toks.length - 1; t >= 0; t--) {
      const close = CLOSE[toks[t].v];
      if (close) next[t] = seen[close] ?? -1;
      seen[toks[t].v] = t;
    }
    const build = (a, b, from, to) => {
      const out = [];
      let pos = from;
      for (let t = a; t < b; t++) {
        const k = toks[t];
        const v = k.v;
        const c = next[t];
        const body = c > t && c < b ? s.slice(k.end, toks[c].at) : null;
        out.push(text(s.slice(pos, k.at)));
        pos = k.end;
        if (v[0] === '~') out.push(text(v.slice(1)));
        else if (v === '\\\\') {
          out.push(text('\n'));
          while (s[pos] === ' ' && pos < to) pos++;
        } else if (/^[a-z]/.test(v)) {
          const href = linked ? null : safeUrl(v);
          out.push(href ? { type: 'link', href, children: [text(v)] } : text(v));
        } else if (body === null || body === '') {
          out.push(text(v));
          continue;
        } else if (v === '{{{') out.push({ type: 'code', value: body });
        else if (v === '[[') out.push(link(body, linked));
        else if (v === '{{') out.push(image(body, linked));
        else if (v === '##') out.push({ type: 'code', value: plain(build(t + 1, c, k.end, toks[c].at)) });
        else if (v === '<<') {
          const name = /^[ \t]*([\w.-]+)/.exec(body)?.[1] ?? 'plugin';
          if (!kinds.has(name)) {
            kinds.add(name);
            notices.push({ code: 'markup_kept_as_text', importer: 'creole', path: `/blocks/${blocks.length}`, line: here + 1, kind: name, fix: `the <<${name}>> plugin has no doc form; its words are kept` });
          }
          out.push(text(body.trim()));
        } else if (NODE[v]) out.push({ type: NODE[v], children: unfile(build(t + 1, c, k.end, toks[c].at)) });
        else if (LEAF[v]) out.push({ type: 'text', value: plain(build(t + 1, c, k.end, toks[c].at)), marks: [LEAF[v]] });
        else out.push(text(v));
        if (body !== null && CLOSE[v]) [t, pos] = [c, toks[c].end];
      }
      out.push(text(s.slice(pos, to)));
      return merge(out);
    };
    return build(0, toks.length, 0, s.length);
  }

  // Charge lines up to j to the meter, a list line once per level it sits in; false once the meter is over.
  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) {
      const levels = Math.min(MOST_MARKERS, ITEM.exec(all[charged])?.[1].length ?? 0);
      meter.spend((levels + 1) * (all[charged].length + 2));
    }
    return !meter.over;
  };
  const isTable = (l) => /^[ \t]*\|/.test(l);
  const starter = (l) => BLANK.test(l) || heading(l) || l.trim() === '{{{' || DIVIDER.test(l) || isTable(l) || FIRST_ITEM.test(l);
  let missingCode = false;
  // The line after k that closes a {{{ block opened at k, or -1; looked for once when missing.
  const closer = () => {
    if (missingCode) return -1;
    let c = k + 1;
    while (c < all.length && pay(c) && all[c].trimEnd() !== '}}}') c++;
    if (c < all.length && !meter.over) return c;
    missingCode = !meter.over;
    return -1;
  };
  const own = (b) => blocks.push(b);
  let k = 0;
  let here = 0;
  let cut = null;
  while (k < all.length) {
    if (!pay(k)) {
      const words = all.slice(k).join('\n').trim();
      if (words) own({ type: 'paragraph', content: [text(words)] });
      cut = budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, k + 1, all.length - k);
      break;
    }
    const l = all[k];
    here = k;
    let h;
    let c;
    if (BLANK.test(l)) k++;
    else if ((h = heading(l))) {
      const content = trim(inline(h.words));
      if (content.length) own({ type: 'heading', level: h.level, content });
      k++;
    } else if (DIVIDER.test(l)) (own({ type: 'divider' }), k++);
    else if (l.trim() === '{{{' && (c = closer()) !== -1) {
      own({ type: 'code', value: all.slice(k + 1, c).map((x) => x.replace(/^ (\s*\}\}\})/, '$1')).join('\n') });
      k = c + 1;
    } else if (isTable(l)) {
      const rows = [];
      for (; k < all.length && pay(k) && isTable(all[k]); k++) {
        here = k;
        const cells = rowCells(all[k]);
        if (!meter.spend(CELL_WORK * cells.length)) break;
        rows.push(cells.map((x) => ({ head: x.head, content: trim(inline(x.words.trim())) })));
      }
      if (rows.length) {
        const width = rows.reduce((most, r) => (r.length > most ? r.length : most), 0);
        const fill = (r) => r.map((x) => x.content).concat(Array.from({ length: width - r.length }, () => []));
        const head = rows.length > 1 && rows[0].every((x) => x.head);
        own({ type: 'table', ...(head ? { head: fill(rows[0]) } : {}), rows: rows.slice(head ? 1 : 0).map(fill) });
      }
    } else if (FIRST_ITEM.test(l)) {
      const lists = [];
      const stack = [];
      let m;
      for (; k < all.length && pay(k) && (m = ITEM.exec(all[k])); ) {
        here = k;
        const levels = Math.min(MOST_MARKERS, m[1].length);
        const ordered = m[1].at(-1) === '#';
        const words = [m[2]];
        for (k++; k < all.length && pay(k) && !ITEM.test(all[k]) && !starter(all[k]); k++) words.push(all[k].trim());
        while (stack.length && stack.at(-1).levels > levels) stack.pop();
        let top = stack.at(-1);
        if (!top || top.levels < levels || top.list.ordered !== ordered) {
          const list = { type: 'list', ordered, items: [] };
          if (top && top.levels === levels) stack.pop();
          const parent = stack.at(-1)?.list.items;
          if (!parent) lists.push(list);
          else {
            if (Array.isArray(parent.at(-1))) parent[parent.length - 1] = { content: parent.at(-1) };
            (parent.at(-1).children ??= []).push(list);
          }
          stack.push((top = { levels, list }));
        }
        top.list.items.push(trim(inline(words.join(' '))));
      }
      for (const list of lists) own(list);
    } else {
      const words = [l.trim()];
      for (k++; k < all.length && pay(k) && !starter(all[k]); k++) words.push(all[k].trim());
      // A paragraph; each image in it a block of its own, where it stands.
      let run = [];
      const flush = () => {
        const content = trim(run);
        if (content.length) own({ type: 'paragraph', content });
        run = [];
      };
      for (const n of inline(words.join(' '))) {
        if (n.type !== 'file') run.push(n);
        else (flush(), own(n.image));
      }
      flush();
    }
  }
  if (cut) notices.push(cut);
  return { doc: { blocks }, notices };
}
