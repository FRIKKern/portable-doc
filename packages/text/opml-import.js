// SPDX-License-Identifier: Apache-2.0
// fromOpml: an outline exported as OPML (Workflowy, Dynalist, OmniOutliner) as a doc.
//   <head><title>, <dateCreated>     the doc's title and meta.date
//   <outline> at the first two levels  an h2 or h3 when it has children or _heading="true" (toOpml's
//                                     mark on a heading with no children), else a list item
//   deeper <outline>                  a nested list item
//   _note="…"                         a paragraph under its outline
//   type="link" url="…"               a link, the address kept as text (never fetched)
//   _status="checked", complete,      a checklist item, checked when "checked" or "true"
//   checked, checkbox
//   text="a <b>bold</b> word"         entities decoded, inline HTML read as marks (inline-html.js), the
//                                     HTML's own references (&amp;lt; &amp;amp;) read as their characters
// A small XML reader gives the tree; each step (a tag and the text before it) is charged on the
// import's meter (import-work.js) by its bytes times its depth, and an <outline> tag OUTLINE_WORK
// more, so a deep, huge or many-item file is cut where the work passes the budget: the rest of the
// outline's words are one paragraph, with the meter's notice. Past LIMIT levels an outline's children
// are its siblings, with one notice. The tree is written as Markdown and read with readMarkdown on the
// same meter. A file whose root is not <opml> is refused with { failure }. Nothing is fetched and no other file is read.

import { rootSaid } from './docbook-import.js';
import { parser } from './from-markdown-inline.js';
import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { meterFor } from './import-work.js';

/** The code of the one notice that outlines nested past LIMIT levels were read as siblings. */
export const OPML_NESTING_FLATTENED = 'nesting_flattened';

/**
 * The work one <outline> costs over its bytes: it is made a list item, read as Markdown, made a doc
 * node and checked, about what 1 to 2 kB of text cost. So an outline of more items than the budget
 * holds (about 7,500) is cut, however short they are.
 */
const OUTLINE_WORK = 2048;

const LIMIT = 16;
const OPEN = /<outline[\s/>]/iy;
const ENTITY = /&([a-z#][a-z0-9]{1,31});/gi;
const NAME = /<(\/?)([A-Za-z_][\w.:-]*)/y;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
const REST = /\s(?:text|_note)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const MARK = /^<\/?(?:a|b|strong|i|em|del|s|strike|code)(?:[\s/][^<>]*)?>$/i;
const PUNCT = /[!-/:-@[-`{-~]/g;

const decode = (s) => s.replace(ENTITY, (ref) => parser.utils.unescapeAll(ref));
// White space as XML has it (space, tab, CR, LF): a no-break space is a word character, never folded or trimmed.
const squash = (s) => s.replace(/[ \t\n\r]+/g, ' ').replace(/^ | $/g, '');
const plain = (s) => squash(s).replace(PUNCT, '\\$&');
// An outline's text, inline HTML: mark tags kept for readMarkdown, <br> a space, other tags dropped, the
// words between them with their references (&lt; &amp; &copy;) read, then escaped as Markdown text.
const html = (s) =>
  squash(s)
    .split(/(<\/?[A-Za-z][^<>]*>)/)
    .map((part, i) => (i % 2 ? (MARK.test(part) ? part : /^<br/i.test(part) ? ' ' : '') : decode(part).replace(PUNCT, '\\$&')))
    .join('');
const newlines = (s, from, to) => {
  let n = 0;
  for (let k = from; k < to; k++) if (s.charCodeAt(k) === 10) n++;
  return n;
};

// The file as { root, title, date, outlines, cut, deep }: each outline { attrs, kids, line }; `cut` the
// source line and words where the meter ran out; `deep` the first line past LIMIT.
function parse(s, meter) {
  const top = { name: '#doc', kids: [] };
  const stack = [top];
  const out = { root: null, title: '', date: '', outlines: null, cut: null, deep: 0 };
  let i = 0;
  let line = 1;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    const stop = lt === -1 ? s.length : lt;
    let end = stop;
    if (lt !== -1) {
      const close = s.startsWith('<![CDATA[', lt) ? ']]>' : s.startsWith('<!--', lt) ? '-->' : '';
      if (close) {
        const at = s.indexOf(close, lt + 1);
        end = at === -1 ? s.length : at + close.length;
      } else {
        // A tag ends at its first > outside quotes; one never closed runs to the end.
        let j = lt + 1;
        for (let q = ''; j < s.length && (q || s[j] !== '>'); j++) if (q ? s[j] === q : s[j] === '"' || s[j] === "'") q = q ? '' : s[j];
        end = Math.min(j + 1, s.length);
      }
    }
    // The step's work: its bytes, once for each element it sits in and once at the top, and an outline's own.
    OPEN.lastIndex = lt;
    const item = lt !== -1 && OPEN.test(s) ? OUTLINE_WORK : 0;
    const mark = meter.mark();
    if (!meter.spend(stack.length * (end - i + 2) + item)) {
      meter.undo(mark);
      const words = [...s.slice(i).matchAll(REST)].map((m) => decode(m[1] ?? m[2]).replace(/<[^<>]*>/g, ' '));
      out.cut = { line: line + newlines(s, i, i + Math.max(0, s.slice(i).search(/\S/))), words: squash(words.join(' ')) };
      break;
    }
    const here = stack.at(-1);
    const text = s.slice(i, stop);
    const head = ['title', 'datecreated'].includes(here.name) && stack.at(-2)?.name === 'head';
    if (head) here.text += decode(text);
    line += newlines(s, i, stop);
    i = end;
    if (lt === -1) break;
    const tag = s.slice(lt, end);
    const at = line;
    line += newlines(s, lt, end);
    if (tag.startsWith('<![CDATA[')) {
      if (head) here.text += tag.slice(9, tag.endsWith(']]>') ? -3 : undefined);
      continue;
    }
    NAME.lastIndex = 0;
    const m = NAME.exec(tag);
    if (!m) continue; // <?xml?>, <!DOCTYPE>, a comment or a stray <
    const name = m[2].toLowerCase();
    if (m[1]) {
      const k = stack.findLastIndex((e) => e.name === name);
      if (k > 0) {
        for (const e of stack.slice(k)) if (e.name === 'title' || e.name === 'datecreated') out[e.name === 'title' ? 'title' : 'date'] ||= squash(e.text);
        stack.length = k;
      }
      continue;
    }
    if (!out.root) {
      out.root = name;
      if (name !== 'opml') break;
    }
    const closed = /\/\s*>$/.test(tag);
    if (name !== 'outline') {
      const entry = { name, kids: here.kids, text: '' };
      if (name === 'body' && here.name === 'opml') out.outlines = entry.kids = [];
      if (!closed) stack.push(entry);
      continue;
    }
    const attrs = new Map([...tag.slice(NAME.lastIndex).matchAll(ATTR)].map((a) => [a[1].toLowerCase(), decode(a[2] ?? a[3] ?? '')]));
    const node = { attrs, kids: [], line: at };
    here.kids.push(node);
    const depth = stack.filter((e) => e.name === 'outline').length;
    if (depth >= LIMIT && !out.deep) out.deep = at;
    if (!closed) stack.push({ name, kids: depth >= LIMIT ? here.kids : node.kids });
  }
  out.outlines ??= [];
  return out;
}

const task = (n) => {
  const said = ['_status', '_complete', 'complete', 'checked', 'checkbox'].find((k) => n.attrs.has(k));
  if (!said) return null;
  const v = n.attrs.get(said).trim().toLowerCase();
  return { checked: said === '_status' ? v === 'checked' : said !== 'checkbox' && v === 'true' };
};

// An outline's line of Markdown: its text, as a link when it is one.
function words(n) {
  const text = html(n.attrs.get('text') ?? '');
  const url = (n.attrs.get('type') ?? '').toLowerCase() === 'link' ? squash(n.attrs.get('url') ?? '') : '';
  return url ? `[${text || plain(url)}](<${url.replace(/[\\<>]/g, '\\$&')}>)` : text;
}

// The paragraphs of an outline's note.
const notes = (n) => (n.attrs.get('_note') ?? '').split(/\n[ \t]*\n/).map(plain).filter(Boolean);

/**
 * An OPML outline's text as { doc, notices }: the doc { title?, meta?, blocks } as read by the rules
 * above, or { doc: null, notices: [], failure: { kind, message } } when its root is not <opml>.
 * `limits` are readMarkdown's; the parse and the read draw on the import's one meter. Never throws.
 */
export function fromOpml(text, limits) {
  const s = typeof text === 'string' ? text : '';
  const meter = meterFor(limits);
  let file;
  try {
    file = parse(s, meter);
  } catch {
    file = { root: null };
  }
  if (file.root !== 'opml') {
    const message = file.root ? `not an OPML file: its root element is ${rootSaid(file.root)}, not <opml>` : 'not an OPML file: it has no <opml> root element';
    return { doc: null, notices: [], failure: { kind: 'opml', message } };
  }
  const out = [];
  const push = (md, at) => out.push({ md, at });
  const gap = (at) => out.length && out.at(-1).md !== '' && push('', at);
  const list = (nodes, pad) => {
    let run = 0;
    let kind = null;
    for (const n of nodes) {
      const box = task(n);
      const said = words(n);
      const paras = notes(n);
      // An empty item could not interrupt the line before it: an empty outline with nothing under it is left out.
      if (!said && !box && !paras.length && !n.kids.length) continue;
      if (kind !== null && kind !== !!box) run++;
      kind = !!box;
      // An item with no words starts with its note: an empty first line then a blank one would end the item
      // there, its note a paragraph after the list and its children a list of their own.
      const rest = said ? paras : paras.slice(1);
      push(`${pad}${run % 2 ? '*' : '-'} ${box ? `[${box.checked ? 'x' : ' '}] ` : ''}${said || (paras[0] ?? '')}`, n.line);
      for (const p of rest) {
        push('', n.line);
        push(`${pad}  ${p}`, n.line);
      }
      if (rest.length && n.kids.length) push('', n.line);
      list(n.kids, `${pad}  `);
    }
  };
  const blocks = (nodes, level) => {
    let leaves = [];
    const flush = () => {
      if (!leaves.length) return;
      gap(leaves[0].line);
      list(leaves, '');
      leaves = [];
    };
    for (const n of nodes) {
      // A leaf with a _note is a list item, as outliners write one; only toOpml's mark makes it a heading,
      // so a heading with only paragraphs under it reads back as both, not "Summary All done." in one item.
      // An outline with no words is an item too, as toOpml writes an empty item over a nested list: as a
      // heading it had nothing to say and its children moved up a level.
      const said = words(n);
      if ((!n.kids.length && (n.attrs.get('_heading') ?? '').trim().toLowerCase() !== 'true') || task(n) || !said) {
        leaves.push(n);
        continue;
      }
      flush();
      gap(n.line);
      push(`${'#'.repeat(level + 1)} ${said}`, n.line);
      for (const p of notes(n)) {
        gap(n.line);
        push(p, n.line);
      }
      if (level === 1) blocks(n.kids, 2);
      else {
        gap(n.line);
        list(n.kids, '');
      }
    }
    flush();
  };
  blocks(file.outlines, 1);
  const notices = [];
  if (file.deep) notices.push({ code: OPML_NESTING_FLATTENED, importer: 'opml', path: '/blocks', line: file.deep, fix: `outlines nested past ${LIMIT} levels are read as siblings; every word is kept` });
  if (file.cut?.words) {
    gap(file.cut.line);
    meter.stop = out.length;
    push(plain(file.cut.words), file.cut.line);
  }
  const read = readMarkdown(out.map((o) => o.md).join('\n'), meter);
  const back = (n) => (typeof n.line === 'number' && out[n.line - 1] ? { ...n, line: out[n.line - 1].at } : n);
  const meta = file.date ? { meta: { date: /^(?:[A-Za-z]{3},\s*)?(\d{1,2}\s+[A-Za-z]{3,}\s+\d{4})\b/.exec(file.date)?.[1] ?? file.date } } : {};
  const doc = importMeta({ ...(file.title ? { title: file.title } : {}), ...meta, blocks: read.blocks });
  return { doc, notices: [...notices, ...read.notices.map(back)] };
}
