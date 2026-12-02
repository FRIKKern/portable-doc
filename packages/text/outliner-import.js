// SPDX-License-Identifier: Apache-2.0
// fromOutliner: a Logseq or Roam Markdown page as a doc, not one deep list. Read line by line:
//   key:: value lines leading the page        title:: the title, tags:: and alias:: meta.tags and
//                                             meta.aliases, any other key meta.<key>
//   - top-level bullet                        its text as Markdown: a paragraph, a # heading, code
//   heading:: true (or 1 to 6) on a bullet    a heading; the bullets under a heading follow it as blocks
//   bullets under a paragraph                 a nested list
//   TODO / DONE (Roam {{[[TODO]]}})           checklist items
//   id:: uuid on a bullet, ((uuid))           the block's id, and a #link to it with its first words
//   [[Page]], #Page, #[[Long page]]           wikilinks and tags, as the Obsidian rules read them
//   collapsed:: lines                         dropped
// A page whose blocks do not validate reads as Markdown, with one outliner_read_as_markdown notice.

import { validate } from '@portable-doc/validate';
import { readMarkdown } from './heading-attrs.js';

const BULLET = /^([ \t]*)-(?:[ \t]+(.*))?$/;
const PROPERTY = /^([A-Za-z][\w.-]*)::(?:[ \t]+(.*))?$/;
// A fence's opener: ``` with no backtick after it on the line (so ```x``` is inline code), or ~~~.
const FENCE = /^[ \t]*(`{3,}(?!.*`)|~{3,})/;
const REF = /\(\(([A-Za-z0-9_-]{6,64})\)\)/g;
const TASK = /^(?:(TODO|LATER|NOW|DOING|WAITING|DONE)|\{\{\[\[(TODO|DONE)\]\]\}\})(?:[ \t]+|$)/;
// A bullet's own properties, read and not kept as its words.
const OWN = new Set(['id', 'heading', 'collapsed', 'background-color']);
const META = { tags: 'tags', alias: 'aliases' };

const blank = (l) => /^[ \t]*$/.test(l);
const width = (pad) => pad.replace(/\t/g, '    ').length;

/** Whether `text` reads as an outliner page: key:: lines lead it, or most lines are "- " bullets and one carries a key:: property or a ((ref)). */
export function looksLikeOutliner(text) {
  const lines = normal(text).split('\n').filter((l) => !blank(l));
  if (!lines.length || /^(?:---|\+\+\+)[ \t]*$/.test(lines[0])) return false;
  if (PROPERTY.test(lines[0])) return true;
  const bullets = lines.filter((l) => BULLET.test(l)).length;
  const marked = lines.some((l) => PROPERTY.test(l.trim())) || /\(\([A-Za-z0-9_-]{6,64}\)\)/.test(text);
  return bullets * 3 >= lines.length * 2 && marked;
}

const normal = (text) => (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

// The page's lines as a tree of bullets: { pad, lines, props, children }, lines dedented to the bullet's text.
function outline(lines) {
  const root = { depth: -1, children: [] };
  const stack = [root];
  let open = null;
  let fence = null;
  for (const line of lines) {
    const m = fence ? null : BULLET.exec(line);
    if (m) {
      const node = { depth: width(m[1]), pad: m[1], lines: [m[2] ?? ''], props: {}, children: [] };
      while (stack.length > 1 && stack.at(-1).depth >= node.depth) stack.pop();
      stack.at(-1).children.push(node);
      stack.push(node);
      open = node;
      fence = FENCE.exec(node.lines[0])?.[1] ?? null;
      continue;
    }
    if (!open) {
      // Words before the first bullet read as a top-level bullet of their own.
      open = { depth: 0, pad: '', lines: [], props: {}, children: [] };
      root.children.push(open);
      stack.push(open);
    }
    // A continuation line sits under its bullet's text: past the bullet's indent and the two columns of "- ".
    const l = (line.startsWith(open.pad) ? line.slice(open.pad.length) : line.trimStart()).replace(/^ {0,2}/, '');
    if (fence) {
      if (new RegExp(`^[ \\t]*${fence[0]}{${fence.length},}[ \\t]*$`).test(l)) fence = null;
      open.lines.push(l);
      continue;
    }
    const f = FENCE.exec(l);
    if (f) fence = f[1];
    const p = !f && PROPERTY.exec(l.trim());
    if (p && OWN.has(p[1].toLowerCase())) open.props[p[1].toLowerCase()] = (p[2] ?? '').trim();
    else open.lines.push(l);
  }
  return root.children;
}

// A bullet's first words, for a ((ref)) to it: its first line with markup and refs taken off.
function wordsOf(node) {
  const words = (node.lines[0] ?? '').replace(TASK, '').replace(REF, '').replace(/#?\[\[([^\]]*)\]\]/g, '$1').replace(/^#+[ \t]+/, '').replace(/[*_~`]/g, '').trim().split(/\s+/).filter(Boolean);
  return words.length > 6 ? `${words.slice(0, 6).join(' ')}…` : words.join(' ');
}

const escaped = (s) => s.replace(/[\\`*_[\]<>!#|~&]/g, '\\$&');

/**
 * An outliner page's text as { doc, notices }: the doc { title?, meta?, blocks } and, when its
 * blocks would not validate (an outline nested past the limit), the page read as Markdown and
 * one { code: 'outliner_read_as_markdown', path: '/blocks', line: 1, fix } notice. Never throws.
 */
export function fromOutliner(text) {
  const lines = normal(text).split('\n');
  let title;
  const meta = {};
  const setProp = (key, value) => {
    const k = key.toLowerCase();
    if (k === 'title') title = value;
    else if (Object.hasOwn(META, k)) meta[META[k]] = value.split(',').map((t) => t.trim().replace(/^#/, '').replace(/^\[\[(.*)\]\]$/, '$1').trim()).filter(Boolean);
    else if (!OWN.has(k)) meta[k] = value;
  };
  // Page properties: key:: lines leading the page, or a first bullet of only key:: lines.
  let start = 0;
  while (start < lines.length && (blank(lines[start]) || PROPERTY.test(lines[start]))) {
    const p = PROPERTY.exec(lines[start++]);
    if (p) setProp(p[1], (p[2] ?? '').trim());
  }
  const tree = outline(lines.slice(start));
  const first = tree[0];
  if (start === 0 && first && !first.children.length && first.lines.filter((l) => !blank(l)).every((l) => PROPERTY.test(l.trim()))) {
    for (const l of first.lines) {
      const p = PROPERTY.exec(l.trim());
      if (p) setProp(p[1], (p[2] ?? '').trim());
    }
    for (const [k, v] of Object.entries(first.props)) setProp(k, v);
    tree.shift();
  }

  // Every bullet with an id::, for a ((ref)) to it; the ids a block took, after.
  const targets = new Map();
  for (const todo = [...tree]; todo.length;) {
    const n = todo.pop();
    if (n.props.id && !targets.has(n.props.id)) targets.set(n.props.id, wordsOf(n));
    todo.push(...n.children);
  }
  const placed = new Set();

  // A bullet's blocks; `own` gives the first its id:: (a list item has no id to take).
  const body = (node, own = true) => {
    let source = node.lines.join('\n');
    const task = TASK.exec(source);
    if (task) source = source.slice(task[0].length);
    source = source
      .replace(/#\[\[([^[\]\n]+)\]\]/g, '[[$1]]')
      .replace(REF, (all, id) => (targets.has(id) ? `[${escaped(targets.get(id) || id)}](#${id})` : all));
    let blocks = source.trim() ? readMarkdown(source).blocks : [];
    const level = node.props.heading;
    if (blocks[0]?.type === 'paragraph' && level && level !== 'false') {
      const n = /^[1-6]$/.test(level) ? Number(level) : 2;
      blocks = [{ type: 'heading', level: n, content: blocks[0].content }, ...blocks.slice(1)];
    }
    const id = node.props.id;
    if (own && id && blocks.length && !Object.hasOwn(blocks[0], 'id') && !placed.has(id)) {
      placed.add(id);
      blocks = [{ ...blocks[0], id }, ...blocks.slice(1)];
    }
    return { blocks, checked: task ? (task[1] ?? task[2]) === 'DONE' : undefined };
  };

  const item = (node) => {
    const { blocks, checked } = body(node, false);
    const content = ['paragraph', 'heading'].includes(blocks[0]?.type) ? blocks.shift().content : [];
    const children = [...blocks, ...list(node.children)];
    return { content, checked, children };
  };

  function list(nodes) {
    const items = nodes.map(item).filter((it) => it.content.length || it.children.length || it.checked !== undefined);
    if (!items.length) return [];
    const kids = (it) => (it.children.length ? { children: it.children } : {});
    if (items.some((it) => it.checked !== undefined)) {
      return [{ type: 'list', ordered: false, task: true, items: items.map((it) => ({ content: it.content, checked: it.checked ?? false, ...kids(it) })) }];
    }
    return [{ type: 'list', ordered: false, items: items.map((it) => (it.children.length ? { content: it.content, children: it.children } : it.content)) }];
  }

  function section(nodes) {
    const out = [];
    for (let i = 0; i < nodes.length; i++) {
      if (TASK.test(nodes[i].lines[0] ?? '')) {
        // A run of TODO and DONE bullets is one checklist.
        let j = i;
        while (j + 1 < nodes.length && TASK.test(nodes[j + 1].lines[0] ?? '')) j++;
        out.push(...list(nodes.slice(i, j + 1)));
        i = j;
        continue;
      }
      const { blocks } = body(nodes[i]);
      out.push(...blocks);
      const kids = nodes[i].children;
      if (!kids.length) continue;
      // Under a heading (or a bullet with no words) the bullets are the section's blocks; under a paragraph, a list.
      out.push(...(!blocks.length || blocks.at(-1).type === 'heading' ? section(kids) : list(kids)));
    }
    return out;
  }

  try {
    const blocks = unlinked(section(tree), placed, targets);
    if (validate({ blocks }).ok) {
      const doc = { ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks };
      return { doc, notices: [] };
    }
  } catch {
    // fall through: the page as Markdown
  }
  const doc = { ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: readMarkdown(lines.slice(start).join('\n')).blocks };
  return { doc, notices: [{ code: 'outliner_read_as_markdown', path: '/blocks', line: 1, fix: 'nest the outline less deeply' }] };
}

// A #link to a ref's target that took no block id (a list item has none) keeps its words, not the link.
function unlinked(value, placed, targets) {
  if (Array.isArray(value)) {
    const out = [];
    for (const v of value) {
      const id = v?.type === 'link' && typeof v.href === 'string' && v.href.startsWith('#') ? v.href.slice(1) : null;
      for (const n of id !== null && targets.has(id) && !placed.has(id) ? unlinked(v.children ?? [], placed, targets) : [unlinked(v, placed, targets)]) {
        // The words joined to the text around them, as the reader gives one run.
        const last = out.at(-1);
        if (n?.type === 'text' && last?.type === 'text' && Object.keys(n).length === 2 && Object.keys(last).length === 2) out[out.length - 1] = { type: 'text', value: last.value + n.value };
        else out.push(n);
      }
    }
    return out;
  }
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, unlinked(v, placed, targets)]));
  return value;
}
