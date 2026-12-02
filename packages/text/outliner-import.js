// SPDX-License-Identifier: Apache-2.0
// fromOutliner: a Logseq or Roam page (Markdown written as one outline) as a doc. Read as plain
// Markdown a whole page is one deep list; read as an outline:
//   title:: Page, tags:: a, [[b]]    leading key:: value lines (or a first bullet of only them): title, meta.tags,
//                                    alias:: meta.aliases, any other key meta under its name (as importMeta reads it)
//   - # Heading, heading:: true      a heading (its level the # count, else heading:: n, else 2); its children
//                                    read as the page's own blocks, its section
//   - words                          a top-level bullet a paragraph; its children a nested list under it
//   - ```lang …```                   a code block
//   - TODO / DONE words              a checklist item, DONE checked (DOING, NOW, LATER, WAITING unchecked;
//                                    Roam's {{[[TODO]]}} and {{[[DONE]]}} too)
//   id:: uuid                        a paragraph's or heading's id; ((uuid)) a #link to it, its words the
//                                    target's first words
//   [[Page]] #Page #[[Long page]]    wikilinks and tags, as fromMarkdown reads Obsidian's ([[…]] for #[[…]])
//   collapsed:: true                 dropped
// The page is written out as Markdown and read with readMarkdown, so marks, links and nesting limits
// are its rules; each notice's line is the page's own.

import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { meterFor } from './import-work.js';

/** The code of the notice that a ((uuid)) block ref names a block that has no id in the doc: it keeps the words, or the ref, as text. */
export const OUTLINER_REF_KEPT_AS_TEXT = 'outliner_ref_kept_as_text';
/** The code of the one notice that block properties other than id, heading and collapsed were left out, `keys` naming them. */
export const OUTLINER_PROPERTIES_DROPPED = 'outliner_properties_dropped';

const PROP = /^([A-Za-z][\w-]*)::(?:[ \t]+(.*))?$/;
const BULLET = /^([ \t]*)[-*+](?:[ \t]+(.*))?$/;
const FENCE = /^[ \t]*(`{3,}|~{3,})/;
const HEADING = /^(#{1,6})[ \t]+(.*)$/;
const TASK = /^(?:(TODO|DOING|NOW|LATER|WAITING|WAIT|DONE)|\{\{\[\[(TODO|DONE)\]\]\}\})[ \t]+/;
const REF = /\(\(([A-Za-z0-9-]+)\)\)/g;

const indentOf = (s) => [...s].reduce((n, c) => n + (c === '\t' ? 4 : 1), 0);
const isFence = (line) => FENCE.test(line);

/** True when `text` reads as an outliner page: a key:: value line leads it, or it opens with a bullet, more than half its lines are "- " bullets with an outliner sign (a key:: line, a ((ref)), a # heading bullet or a TODO/DONE). */
export function isOutliner(text) {
  if (typeof text !== 'string') return false;
  const lines = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim() !== '');
  if (!lines.length || lines[0].startsWith('---')) return false;
  if (PROP.test(lines[0])) return true;
  const bullets = lines.filter((l) => BULLET.test(l)).length;
  if (!BULLET.test(lines[0]) || bullets * 2 <= lines.length || bullets < 2) return false;
  return lines.some((l) => /^[ \t]+[A-Za-z][\w-]*::[ \t]/.test(l) || /\(\([A-Za-z0-9-]{6,}\)\)/.test(l) || /^[ \t]*-[ \t]+(?:#{1,6}[ \t]|(?:TODO|DONE)[ \t])/.test(l));
}

// The page as a tree of bullets { indent, line, text: [lines], props, children }, and the lines before the first.
function outline(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const root = { indent: -1, children: [] };
  const stack = [root];
  const head = [];
  let open = null; // the bullet whose fence is open
  let last = null;
  lines.forEach((raw, i) => {
    const m = BULLET.exec(raw);
    if (last && (open === last || !m)) {
      const cut = Math.min(indentOf(/^[ \t]*/.exec(raw)[0]), last.indent + 2);
      let col = 0;
      let at = 0;
      while (at < raw.length && col < cut) col += raw[at++] === '\t' ? 4 : 1;
      const line = raw.slice(at);
      if (isFence(line)) open = open === last ? null : last;
      last.text.push({ line, at: i + 1 });
      return;
    }
    if (!m) {
      head.push({ line: raw, at: i + 1 });
      return;
    }
    const indent = indentOf(m[1]);
    while (stack.at(-1).indent >= indent) stack.pop();
    const node = { indent, line: i + 1, text: [{ line: m[2] ?? '', at: i + 1 }], props: {}, children: [] };
    stack.at(-1).children.push(node);
    stack.push(node);
    last = node;
    open = isFence(node.text[0].line) ? node : null;
  });
  return { head, bullets: root.children };
}

// A bullet's property lines (outside its fences, after its first line) taken into node.props; blank lines dropped.
function takeProps(node, dropped) {
  let fenced = isFence(node.text[0].line);
  const kept = [node.text[0]];
  for (const t of node.text.slice(1)) {
    const m = fenced ? null : PROP.exec(t.line.trim());
    if (isFence(t.line)) fenced = !fenced;
    if (m) {
      const key = m[1].toLowerCase();
      if (['id', 'heading', 'collapsed'].includes(key)) node.props[key] = (m[2] ?? '').trim();
      else if (!dropped.keys.includes(m[1])) {
        dropped.keys.push(m[1]);
        dropped.line ??= t.at;
      }
    } else if (fenced || t.line.trim() !== '') kept.push(t);
  }
  node.text = kept;
  for (const c of node.children) takeProps(c, dropped);
}

// A property value's list: comma-separated, [[…]] and a leading # taken off each.
const listOf = (value) =>
  (value.match(/(?:\[\[[^\]]*\]\]|[^,])+/g) ?? []).map((s) => s.trim().replace(/^#/, '').replace(/^\[\[(.*)\]\]$/, '$1').trim()).filter(Boolean);

// The page's properties as { title?, meta }.
function pageProps(props) {
  const out = { meta: {} };
  for (const [key, value] of props) {
    const k = key.toLowerCase();
    if (k === 'title') out.title = value.trim();
    else if (k === 'tags') out.meta.tags = listOf(value);
    else if (k === 'alias') out.meta.aliases = listOf(value);
    else out.meta[key] = value.trim();
  }
  return out;
}

// A bullet's kind: heading (with its level), task (with checked), code, or paragraph; its first line without the marker.
function kindOf(node) {
  const first = node.text[0].line;
  const h = HEADING.exec(first);
  if (h) return { kind: 'heading', level: h[1].length, first: h[2] };
  const heading = node.props.heading;
  if (heading && heading !== 'false') return { kind: 'heading', level: /^[1-6]$/.test(heading) ? Number(heading) : 2, first };
  const t = TASK.exec(first);
  if (t) return { kind: 'task', checked: (t[1] ?? t[2]) === 'DONE', first: first.slice(t[0].length) };
  if (isFence(first)) return { kind: 'code', first };
  return { kind: 'paragraph', first };
}

// A bullet's first words as plain text, for a ((ref)) to it.
const wordsOf = (node) =>
  node.text[0].line
    .replace(TASK, '')
    .replace(/^#{1,6}[ \t]+/, '')
    .replace(/\(\([A-Za-z0-9-]+\)\)|[[\]#*_`~\\]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6)
    .join(' ');

/**
 * A Logseq or Roam page's Markdown as { doc, notices }: the doc { title?, meta?, blocks } as read by
 * the rules above. `limits` are readMarkdown's, and its read draws on the import's one meter
 * (import-work.js). Never throws.
 */
export function fromOutliner(text, limits) {
  const { head, bullets } = outline(typeof text === 'string' ? text : '');
  const notices = [];
  // Page properties: key:: lines before the first bullet, else a first bullet of nothing but them.
  const pair = (line) => {
    const m = PROP.exec(line.trim());
    return m && [m[1], m[2] ?? ''];
  };
  const props = head.map((h) => pair(h.line)).filter(Boolean);
  const first = bullets[0];
  if (!props.length && first && !first.children.length && first.text.every((t) => pair(t.line))) {
    for (const t of first.text) props.push(pair(t.line));
    bullets.shift();
  }
  const page = pageProps(props);
  const dropped = { keys: [], line: undefined };
  for (const b of bullets) takeProps(b, dropped);

  // Which ids a block can carry: a paragraph's or heading's at the page's own level (a heading's section counts).
  const placed = new Map();
  const all = new Map();
  const visit = (nodes, top) => {
    for (const n of nodes) {
      const k = kindOf(n);
      if (n.props.id) all.set(n.props.id, n);
      // A paragraph with a fence in it, or a heading over more than one line, is more than one block: its id would land on the wrong one.
      const one = k.kind === 'paragraph' ? !n.text.some((t) => isFence(t.line)) : k.kind === 'heading' && n.text.length === 1;
      if (n.props.id && top && one && !placed.has(n.props.id)) placed.set(n.props.id, n);
      // A heading's children, and an empty bullet's, are read at the page's level too.
      visit(n.children, top && (k.kind === 'heading' || (k.kind === 'paragraph' && n.text.length === 1 && k.first.trim() === '')));
    }
  };
  visit(bullets, true);

  // A target's first words, read once however many refs name it (its line may be long).
  const firstWords = new Map();
  const wordsFor = (node) => {
    if (!firstWords.has(node)) firstWords.set(node, wordsOf(node));
    return firstWords.get(node);
  };
  // One line's text: ((ref)) as a #link or words, #[[Long page]] as [[Long page]]; code spans as written.
  const inline = (line, at) =>
    line
      .split(/(`+[^`]*`+)/)
      .map((part, i) =>
        i % 2
          ? part
          : part
              .replace(/#\[\[([^[\]\n]+)\]\]/g, '[[$1]]')
              .replace(REF, (ref, id) => {
                const target = placed.get(id);
                const words = all.has(id) ? wordsFor(all.get(id)) : '';
                if (target) return `[${(words || id).replace(/[[\]\\]/g, '\\$&')}](#${id})`;
                notices.push({ code: OUTLINER_REF_KEPT_AS_TEXT, path: '/blocks', line: at, id, fix: all.has(id) ? 'the block has no id here; link a paragraph or heading at the page level' : 'no block of this page has that id' });
                return words || ref;
              }),
      )
      .join('');

  // The Markdown, one { md, at } per line, `at` the page's line; lines before the first bullet that are not properties first.
  const out = [];
  const push = (md, at) => out.push({ md, at });
  for (const h of head) if (!pair(h.line)) push(inline(h.line, h.at), h.at);
  const gap = () => out.length && out.at(-1).md !== '' && push('', out.at(-1).at);
  // A bullet's lines with `lead` before the first and `pad` before the rest (code as written).
  const lines = (node, first, lead, pad, tail = '') => {
    let fenced = isFence(node.text[0].line);
    node.text.forEach((t, i) => {
      const raw = i === 0 ? first : t.line;
      if (i > 0 && isFence(raw)) fenced = !fenced;
      const said = (fenced && i > 0) || isFence(raw) ? raw : inline(raw, t.at);
      push(`${i === 0 ? lead : pad}${said}${i === node.text.length - 1 ? tail : ''}`, t.at);
    });
  };
  const list = (nodes, pad) => {
    for (const n of nodes) {
      const k = kindOf(n);
      const box = k.kind === 'task' ? `[${k.checked ? 'x' : ' '}] ` : '';
      const first = k.kind === 'heading' ? `${'#'.repeat(k.level)} ${k.first}` : k.first;
      lines(n, first, `${pad}- ${box}`, `${pad}  `);
      list(n.children, `${pad}  `);
    }
  };
  const blocks = (nodes) => {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const k = kindOf(n);
      if (k.kind === 'task') {
        // A run of tasks is one checklist.
        gap();
        let j = i;
        while (j < nodes.length && kindOf(nodes[j]).kind === 'task') j++;
        list(nodes.slice(i, j), '');
        i = j - 1;
        continue;
      }
      const tail = n.props.id && placed.get(n.props.id) === n ? ` ^${n.props.id}` : '';
      if (k.kind === 'heading') {
        gap();
        lines(n, `${'#'.repeat(k.level)} ${k.first}`, '', '', tail);
        blocks(n.children);
        continue;
      }
      if (n.text.length === 1 && k.first.trim() === '' && k.kind === 'paragraph') {
        blocks(n.children);
        continue;
      }
      gap();
      lines(n, k.first, '', '', tail);
      if (n.children.length) {
        gap();
        list(n.children, '');
      }
    }
  };
  blocks(bullets);
  if (dropped.keys.length) notices.push({ code: OUTLINER_PROPERTIES_DROPPED, path: '/blocks', line: dropped.line, keys: dropped.keys, fix: 'block properties other than id, heading and collapsed are not kept; write what matters as text' });

  const read = readMarkdown(out.map((o) => o.md).join('\n'), meterFor(limits));
  const back = (n) => (typeof n.line === 'number' && out[n.line - 1] ? { ...n, line: out[n.line - 1].at } : n);
  const meta = Object.keys(page.meta).length ? { meta: page.meta } : {};
  const doc = importMeta({ ...(page.title ? { title: page.title } : {}), ...meta, blocks: read.blocks });
  return { doc, notices: [...notices, ...read.notices.map(back)] };
}
