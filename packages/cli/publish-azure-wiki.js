// SPDX-License-Identifier: Apache-2.0
// publish --to azure-devops-wiki: a folder of docs as an Azure DevOps wiki's git tree, as the wiki keeps one:
//   a page              <Page-Name>.md, its title with spaces as hyphens and - % # encoded (%2D, %25, %23)
//   a page's subpages   in a folder of the page's own name beside it, a subfolder's index doc as that page
//   the order           a .order file per folder, its pages' names one per line, in the outline's order
//   a contents block    [[_TOC_]], filled by the wiki from the page's headings
//   a diagram           ::: mermaid … :::
//   an image            under /.attachments/, a link to a page its wiki path, /Parent/Child-Page#anchor
// Azure's Markdown reads a line that opens with ::: as a block and #<digits> as a work item, so azureText
// escapes each one the doc's words hold.

import crypto from 'node:crypto';
import { toMarkdown } from '@portable-doc/text';
import { notionPages } from './publish-notion.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const hex = (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`;

/** A name (one with no / \ : * ? " < > |) as the wiki's file name for it: - % # encoded, spaces as hyphens. */
export const azureName = (name) => name.replace(/[-%#]/g, hex).replace(/ /g, '-');

/**
 * Each doc's page file by id, docs [{ id, title }] and the outline (navTree): { pages, orders }, orders being
 * each .order file's path and text. Names and nesting as publish --to notion makes them (a title, ' 2' on a
 * clash, a subfolder as its index doc's page), each part then named as the wiki names it.
 */
export function azurePages(docs, nav) {
  const tree = notionPages(docs).pages;
  const pages = new Map([...tree].map(([id, p]) => [id, p.file.split('/').map(azureName).join('/')]));
  // The wiki's folders as a tree, each step one name, so a deep folder's path is built and looked up once, not once
  // per page under it. Two steps that join to one path ('' and the top, as an empty name would) share one folder.
  // A folder's entries are a Set, in the order they came; folders are kept in the order first met.
  const folders = new Map(); // a folder's path -> its entries
  const root = { path: '', kids: new Map() };
  const add = (file) => {
    let at = root;
    file
      .replace(/\.md$/, '')
      .split('/')
      .forEach((name, i, parts) => {
        if (i > 0) {
          const step = parts[i - 1];
          at = at.kids.get(step) ?? at.kids.set(step, { path: i === 1 ? step : `${at.path}/${step}`, kids: new Map() }).get(step);
        }
        at.names ??= folders.get(at.path) ?? folders.set(at.path, new Set()).get(at.path);
        at.names.add(name);
      });
  };
  // A folder's index doc first: the top one is the wiki's home page, a subfolder's is the folder's own page.
  const isIndex = (n) => n.folder === undefined && /^index$/i.test(n.id.split('/').pop());
  const walk = (items) => [...items.filter(isIndex), ...items.filter((n) => !isIndex(n))].forEach((n) => (n.folder === undefined ? add(pages.get(n.id)) : walk(n.items)));
  walk(nav);
  return { pages, orders: new Map([...folders].map(([dir, names]) => [dir === '' ? '.order' : `${dir}/.order`, `${[...names].join('\n')}\n`])) };
}

/** A page file as its wiki path, /Parent/Child-Page, for a link from another page. */
export const azureHref = (file, anchor = '') => `/${file.replace(/\.md$/, '')}${anchor}`;

const SPACE_OR_PAREN = /[\s(]/;

/**
 * `line` with a \ before each #<digits> outside its inline code spans: a # at the line's start or after a space
 * or (, never a link's own #anchor, ](#1-intro). A code span opens at a run of backticks and closes at the first
 * later run of the same length; an opener with no such run takes the longest shorter length that has one, and
 * one with no later run of its length or shorter is words. That is what
 * /(`+)[\s\S]*?(?<!`)\1(?!`)|(?<=^|[\s(])(?<!\]\()#(?=\d)/g found, cubic on a long run of backticks; read here in
 * linear time: the run lengths sorted, an opener's length found by binary search, and a length with no run left
 * skipped for good (union-find, as the scan only moves right).
 */
function escapeHashes(line) {
  if (!line.includes('#')) return line;
  const starts = [];
  const lens = [];
  for (let i = 0; i < line.length; ) {
    if (line.charCodeAt(i) !== 96) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < line.length && line.charCodeAt(j) === 96) j++;
    starts.push(i);
    lens.push(j - i);
    i = j;
  }
  // Each run length, ascending: the runs of that length (in order), a cursor into them, and the last of them.
  const byLen = new Map();
  lens.forEach((n, k) => (byLen.get(n) ?? byLen.set(n, []).get(n)).push(k));
  const sizes = [...byLen.keys()].sort((a, b) => a - b);
  const runs = sizes.map((n) => byLen.get(n));
  const cursor = sizes.map(() => 0);
  const parent = sizes.map((_, x) => x); // x, or a smaller length index once x has no run left after the scan
  // The largest length index <= x with a run after run k, or -1.
  const live = (x, k) => {
    let r = x;
    for (;;) {
      while (r >= 0 && parent[r] !== r) r = parent[r];
      if (r < 0 || runs[r][runs[r].length - 1] > k) break;
      parent[r] = r - 1;
    }
    while (x !== r) {
      const next = parent[x];
      parent[x] = r;
      x = next;
    }
    return r;
  };
  // The largest length index whose length is <= n, or -1.
  const atMost = (n) => {
    let lo = 0;
    let hi = sizes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sizes[mid] <= n) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  };
  let out = '';
  let from = 0;
  let k = 0;
  for (let p = 0; p < line.length; ) {
    if (k < starts.length && starts[k] === p) {
      const x = live(atMost(lens[k]), k);
      if (x < 0) {
        p += lens[k++];
        continue;
      }
      const at = runs[x];
      while (at[cursor[x]] <= k) cursor[x]++;
      const m = at[cursor[x]];
      p = starts[m] + lens[m];
      k = m + 1;
      continue;
    }
    if (line.charCodeAt(p) === 35 && (p === 0 || SPACE_OR_PAREN.test(line[p - 1])) && !(p >= 2 && line[p - 2] === ']' && line[p - 1] === '(')) {
      const d = line.charCodeAt(p + 1);
      if (d >= 48 && d <= 57) out += `${line.slice(from, p)}\\`, (from = p);
    }
    p++;
  }
  return out + line.slice(from);
}

/** Markdown the writer wrote with each line-leading ::: and each #<digits> outside code escaped, so Azure shows them as words. */
export function azureText(md) {
  let fence = '';
  return md
    .split('\n')
    .map((line) => {
      const f = /^[ \t>]*(`{3,})/.exec(line)?.[1];
      if (fence !== '') {
        if (f !== undefined && f.length >= fence.length && /^[ \t>]*`+\s*$/.test(line)) fence = '';
        return line;
      }
      if (f !== undefined) return (fence = f), line;
      return escapeHashes(line.replace(/^([ \t>]*):(?=::)/, '$1\\:'));
    })
    .join('\n');
}

/** `s` without its trailing \n run, in linear time (/\n+$/ retries from each \n of a long run inside it). */
const trimLineEnds = (s) => {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return s.slice(0, end);
};

/** Blocks as a wiki page: the GitHub-flavoured writer's Markdown, each contents block [[_TOC_]] and each diagram ::: mermaid. */
export function azureDoc(blocks) {
  const mark = `azure${crypto.randomBytes(8).toString('hex')}x`;
  const held = [];
  const swap = (v) => {
    if (Array.isArray(v)) return v.map(swap);
    if (!isMap(v)) return v;
    if (v.type === 'toc' || v.type === 'diagram') return { type: 'paragraph', content: [{ type: 'text', value: `${mark}${held.push(v) - 1}` }] };
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)]));
  };
  const md = azureText(toMarkdown({ blocks: swap(blocks) }));
  return md.replace(new RegExp(`^([ \\t>]*(?:(?:[-*+]|\\d{1,9}[.)])[ \\t]+)?)${mark}(\\d+)[ \\t]*$`, 'gm'), (_, lead, i) => {
    const b = held[Number(i)];
    const pad = lead.replace(/[-*+]|\d+[.)]/g, (s) => ' '.repeat(s.length));
    const blank = pad.trimEnd();
    if (b.type === 'toc') return `${lead}[[_TOC_]]`;
    // The source as written, its lines never read as Markdown; a line of its own that is ::: would end the block early.
    const source = trimLineEnds(typeof b.source === 'string' ? b.source : '').replace(/^([ \t]*):::/gm, '$1 :::');
    const words = typeof b.caption === 'string' ? b.caption.replace(/\s+/g, ' ').trim() : '';
    const caption = words === '' ? '' : `\n\n${azureText(toMarkdown({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: words, marks: [{ type: 'em' }] }] }] })).trim()}`;
    return `::: mermaid\n${source}\n:::${caption}`
      .split('\n')
      .map((l, k) => (k === 0 ? lead : l === '' ? blank : pad) + l)
      .join('\n');
  });
}
