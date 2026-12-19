// SPDX-License-Identifier: Apache-2.0
// fromZim: a Zim desktop wiki page (a notebook's .txt led by Content-Type: text/x-zim-wiki) as a doc. Read line by line:
//   Key: value lines up to the first blank   the header; Creation-Date the doc's meta.date
//   ====== Title ====== to == Five ==        headings, six = level 1, two level 5; a level 1 before any block the title
//   **b** //i// __h__ ~~s~~ ''mono''        strong, em, highlight, strike, code; ^{sup} and _{sub} marks; the
//                                            // of a web address in //i// is no closer, so the address stays in it
//   [[Page:Sub#part|words]] [[+Child]]       a link to that page's doc beside this one, ./Page/Sub.json#part and
//                                            ./<page>/Child.json, as the folder import names them; [[https://x]]
//                                            kept when safeUrl keeps it, never fetched
//   {{./image.png?width=200}}                an image as written, with its width and height; never read
//   * item, 1. item, [ ] [*] [x] [>] item    lists nested by tab, a first number other than 1 its start; boxes a
//                                            checklist, [*] checked, [x] struck out, [>] moved kept unchecked with
//                                            one notice
//   ''' … ''' and {{{code: lang="python" … }}}   code; any other {{{object keeps its words, one notice per kind
//   a tab-indented run                       a blockquote; a last line "— name" under its words its cite
//   @tag                                     a tag, and the doc's meta.tags
// A path with a .. step, or led by / or ~, keeps only its words: nothing outside the page's folder is named.
// Every line is charged to the import's work meter (import-work.js) before it is read, and every inline run as it
// is read; where the work passes the budget the rest is one plain paragraph with the budget's notice. Each closer
// is searched once: a closer missing from a point is missing from every later one.

import { importMeta } from './import-meta.js';
import { budgetNotice, meterFor } from './import-work.js';
import { safeImageUrl, safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const BLANK = /^[ \t]*$/;
const HEADER = /^([A-Za-z][\w-]*):[ \t]*(.*)$/;
const ITEM = /^(\t*)(?:(\*|\d+\.|[a-zA-Z]\.)|\[([ *x>])\])[ \t]+(.*)$/;
const OBJECT = /^\{\{\{([\w.-]+):?(.*)$/;
const TOKEN = /(?:https?|ftp):\/\/[^\s[\]{}|<>"']+|\[\[|\{\{|\*\*|\/\/|__|~~|''|\^\{|_\{|(?<!\S)@[\p{L}\p{N}_-]+/gu;
const CLOSE = { '[[': ']]', '{{': '}}', '**': '**', '//': '//', __: '__', '~~': '~~', "''": "''", '^{': '}', '_{': '}' };
const NODE = { '**': 'strong', '//': 'em', '~~': 'strike' };
const LEAF = { __: 'highlight', '^{': 'sup', '_{': 'sub' };
const IMAGE = /\.(?:png|jpe?g|gif|svg|webp|avif|bmp)$/i;
// The // of a web address the scan links (https://x) closes no //em//: Zim's own rule leaves a // after a : open.
const SCHEME = /(?:https?|ftp):$/;
const ADDRESS_CHAR = /[^\s[\]{}|<>"']/;
const inAddress = (s, i) => SCHEME.test(s.slice(Math.max(0, i - 6), i)) && ADDRESS_CHAR.test(s[i + 2] ?? '\n');
// Where the closer of `tok` opened before `from` stands in s, or -1.
function closeOf(s, tok, from) {
  let end = s.indexOf(CLOSE[tok], from);
  if (tok === '//') while (end !== -1 && inAddress(s, end)) end = s.indexOf('//', end + 1);
  return end;
}
const MOST_TABS = 8;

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
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : n.type === 'tag' ? `@${n.name}` : plain(n.children ?? []))).join('');
// A page name's part as Zim names its file: spaces as _, no slash; '' for none.
const clean = (part) => part.trim().replace(/\s+/g, '_').replace(/[/\\]/g, '_');
// A relative path kept as written: led by ./ or a name, with no .. step and no scheme.
const inFolder = (p) => !/^[/\\~]|^[a-z][a-z0-9+.-]*:|(?:^|[/\\])\.\.(?:[/\\]|$)|[\x00-\x1f\x7f]/i.test(p);

/**
 * A Zim wiki page as { doc, notices }, read by the rules above. `limits`: the import's limits or meter; `page`: the
 * page's file name without .txt, whose folder holds its child pages ([[+Child]]). Never throws.
 */
export function fromZim(zim, limits, { page } = {}) {
  const meter = meterFor(limits);
  const self = typeof page === 'string' ? clean(page.replace(/^.*[/\\]/, '')) : '';
  const all = (typeof zim === 'string' ? zim : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (all.at(-1) === '') all.pop();
  const blocks = [];
  const starts = [];
  const notices = [];
  const tags = new Set();
  const kinds = new Set();
  const meta = {};
  let title;
  const own = (b, line) => (blocks.push(b), starts.push(line));
  const kept = (kind, line, fix, at = blocks.length) => kinds.has(kind) || (kinds.add(kind), notices.push({ code: 'markup_kept_as_text', importer: 'zim', path: `/blocks/${at}`, line, kind, fix }));

  function link(inner, linked) {
    const bar = inner.indexOf('|');
    const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
    const words = (bar < 0 ? '' : inner.slice(bar + 1).trim()) || target;
    let href = null;
    if (linked || target.includes('?')) href = null;
    else if (/^[a-z][a-z0-9+.-]*:\/\/|^mailto:/i.test(target)) href = safeUrl(target);
    else if (/^\.{0,2}[/\\]|^~/.test(target)) href = inFolder(target) ? target : null;
    else {
      const [id, part] = target.split('#');
      const child = id.startsWith('+');
      const parts = id.replace(/^[+:]/, '').split(':').map(clean);
      if (id === '' && part) href = `#${part}`;
      else if (parts.every((p) => p && p !== '.' && p !== '..')) href = `./${child && self ? `${self}/` : ''}${parts.join('/')}.json${part ? `#${part}` : ''}`;
    }
    return href === null ? [text(words)] : [{ type: 'link', href, children: [text(words)] }];
  }

  function media(inner, linked) {
    const [target, opts = ''] = inner.trim().split('?');
    const web = /^[a-z][a-z0-9+.-]*:\/\//i.test(target);
    const src = web ? safeImageUrl(target) : inFolder(target) && target ? target : null;
    if (src === null || linked) return [text(target)];
    if (!IMAGE.test(target)) return [{ type: 'link', href: src, children: [text(target)] }];
    const size = (key) => Number(new RegExp(`(?:^|&)${key}=(\\d+)(?:&|$)`).exec(opts)?.[1]) || undefined;
    const [width, height] = [size('width'), size('height')];
    return [{ type: 'file', image: { type: 'image', src, ...(width ? { width } : {}), ...(height ? { height } : {}) } }];
  }

  // Inline nodes; `linked` inside a link's words, where links and images are their words.
  function inline(s, linked = false) {
    if (!meter.spend(s.length + 1)) return [text(s)];
    const out = [];
    const missing = new Set();
    const re = new RegExp(TOKEN.source, 'gu');
    let at = 0;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      const tok = m[0];
      if (!(tok in CLOSE)) {
        const tag = tok.startsWith('@') ? tok.slice(1) : null;
        if (tag) tags.add(tag);
        const href = tag || linked ? null : safeUrl(tok);
        out.push(text(s.slice(at, m.index)), tag ? { type: 'tag', name: tag } : href ? { type: 'link', href, children: [text(tok)] } : text(tok));
        at = re.lastIndex;
        continue;
      }
      const end = missing.has(tok) ? -1 : closeOf(s, tok, re.lastIndex);
      if (end === -1 || end === re.lastIndex) {
        if (end === -1) missing.add(tok);
        re.lastIndex = m.index + 1;
        continue;
      }
      const body = s.slice(re.lastIndex, end);
      out.push(text(s.slice(at, m.index)));
      at = re.lastIndex = end + CLOSE[tok].length;
      const nodes =
        tok === '[[' ? link(body, linked)
        : tok === '{{' ? media(body, linked)
        : tok === "''" ? [{ type: 'code', value: body }]
        : NODE[tok] ? [{ type: NODE[tok], children: unfile(inline(body, linked)) }]
        : [{ type: 'text', value: plain(inline(body, true)), marks: [LEAF[tok]] }];
      for (const n of nodes) out.push(n);
    }
    out.push(text(s.slice(at)));
    return merge(out);
  }

  // Charge lines up to j to the meter, each by its tabs; false once the meter is over.
  let charged = 0;
  const pay = (j) => {
    for (; charged <= j && charged < all.length; charged++) {
      const l = all[charged];
      let tabs = 0;
      while (tabs < MOST_TABS && l[tabs] === '\t') tabs++;
      meter.spend((tabs + 1) * (l.length + 2));
    }
    return !meter.over;
  };

  let k = 0;
  if (/^Content-Type:/i.test(all[0] ?? '')) {
    for (; k < all.length && pay(k) && !BLANK.test(all[k]); k++) {
      const h = HEADER.exec(all[k]);
      if (h && h[1].toLowerCase() === 'creation-date' && h[2].trim()) meta.date = h[2].trim();
    }
  }
  const isHeading = (t) => t.length > 4 && t.startsWith('==') && t.endsWith('==');
  const heading = (t) => {
    let a = 0;
    let b = t.length;
    while (t[a] === '=') a++;
    while (b > a && t[b - 1] === '=') b--;
    return { open: a, words: t.slice(a, b).trim() };
  };
  const starter = (l) => BLANK.test(l) || isHeading(l.trim()) || l.trim() === "'''" || OBJECT.test(l) || ITEM.test(l) || l.startsWith('\t');
  const missingClose = {};
  // The line after k that closes a block opened at k (its trimmed text `close`), or -1; each closer looked for once.
  const closer = (close) => {
    if (missingClose[close]) return -1;
    let c = k + 1;
    while (c < all.length && pay(c) && all[c].trim() !== close) c++;
    if (c < all.length && !meter.over) return c;
    missingClose[close] = !meter.over;
    return -1;
  };
  let cut = null;
  while (k < all.length) {
    if (!pay(k)) {
      const words = all.slice(k).join('\n').trim();
      if (words) own({ type: 'paragraph', content: [text(words)] }, k + 1);
      cut = budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, k + 1, all.length - k);
      break;
    }
    const l = all[k];
    const t = l.trim();
    const line = k + 1;
    let m;
    let c;
    if (BLANK.test(l)) k++;
    else if (isHeading(t) && heading(t).words) {
      const { open, words } = heading(t);
      const content = trim(inline(words));
      const level = Math.max(1, 7 - Math.min(6, open));
      // Only a level 1 heading before any block is the page's title: one after words stays a heading where it is.
      if (level === 1 && title === undefined && !blocks.length) title = plain(content);
      else if (content.length) own({ type: 'heading', level, content }, line);
      k++;
    } else if (t === "'''" && (c = closer("'''")) !== -1) {
      own({ type: 'code', value: all.slice(k + 1, c).join('\n') }, line);
      k = c + 1;
    } else if ((m = OBJECT.exec(t)) && (c = closer('}}}')) !== -1) {
      const body = all.slice(k + 1, c).join('\n');
      if (m[1] === 'code') {
        const lang = /\blang="?([\w+#.-]{1,40})/.exec(m[2])?.[1];
        own({ type: 'code', value: body, ...(lang ? { lang } : {}) }, line);
      } else {
        kept(m[1], line, `the {{{${m[1]}: object has no doc form; its words are kept`);
        if (body.trim()) own({ type: 'paragraph', content: [text(body.trim())] }, line);
      }
      k = c + 1;
    } else if (ITEM.test(l)) {
      const lists = [];
      const stack = [];
      for (; k < all.length && pay(k) && (m = ITEM.exec(all[k])); k++) {
        const tabs = Math.min(MOST_TABS, m[1].length);
        const box = m[3];
        const ordered = /^[\da-z]/i.test(m[2] ?? '');
        while (stack.length && stack.at(-1).tabs > tabs) stack.pop();
        let top = stack.at(-1);
        if (!top || top.tabs < tabs || top.list.ordered !== ordered) {
          // A first number other than 1 is the list's start, as toZim writes it.
          const start = /^\d+\.$/.test(m[2] ?? '') ? Number(m[2].slice(0, -1)) : 1;
          const list = { type: 'list', ordered, ...(Number.isSafeInteger(start) && start !== 1 ? { start } : {}), items: [] };
          if (top && top.tabs === tabs) stack.pop();
          const parent = stack.at(-1)?.list.items;
          if (!parent) lists.push(list);
          else {
            if (Array.isArray(parent.at(-1))) parent[parent.length - 1] = { content: parent.at(-1) };
            (parent.at(-1).children ??= []).push(list);
          }
          stack.push((top = { tabs, list }));
        }
        let content = trim(inline(m[4]));
        if (box === '>') kept('moved', k + 1, 'a [>] moved item has no doc form; it is kept unchecked', blocks.length + lists.length - 1);
        if (box === 'x') content = [{ type: 'strike', children: content }];
        const items = top.list.items;
        if (box && !top.list.task) {
          top.list.task = true;
          for (let i = 0; i < items.length; i++) items[i] = { ...(Array.isArray(items[i]) ? { content: items[i] } : items[i]), checked: false };
        }
        items.push(top.list.task ? { content, checked: box === '*' } : content);
      }
      for (const list of lists) own(list, line);
    } else if (l.startsWith('\t')) {
      const words = [];
      for (; k < all.length && pay(k) && all[k].startsWith('\t') && !ITEM.test(all[k]); k++) words.push(all[k].slice(1));
      // A last line "— name" under the quote's words is its cite, as toZim writes it.
      const said = words.length > 1 && /^— +\S/.test(words.at(-1)) ? words.pop().slice(2) : '';
      const content = trim(inline(words.join('\n')));
      const cite = said && plain(trim(inline(said))).trim();
      if (content.length) own({ type: 'blockquote', content, ...(cite ? { cite } : {}) }, line);
    } else {
      const words = [l];
      for (k++; k < all.length && pay(k) && !starter(all[k]); k++) words.push(all[k]);
      // A paragraph; each image in it a block of its own, where it stands.
      let run = [];
      const flush = () => {
        const content = trim(run);
        if (content.length) own({ type: 'paragraph', content }, line);
        run = [];
      };
      for (const n of inline(words.join('\n'))) {
        if (n.type !== 'file') run.push(n);
        else {
          flush();
          own(n.image, line);
        }
      }
      flush();
    }
  }
  if (cut) notices.push(cut);
  if (tags.size) meta.tags = [...tags];
  const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks });
  return { doc, notices };
}
