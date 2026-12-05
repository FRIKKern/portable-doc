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
  const orders = new Map(); // a folder of the wiki -> its entries, in order
  const add = (file) => {
    const parts = file.replace(/\.md$/, '').split('/');
    parts.forEach((name, i) => {
      const dir = parts.slice(0, i).join('/');
      const list = orders.get(dir) ?? orders.set(dir, []).get(dir);
      if (!list.includes(name)) list.push(name);
    });
  };
  // A folder's index doc first: the top one is the wiki's home page, a subfolder's is the folder's own page.
  const isIndex = (n) => n.folder === undefined && /^index$/i.test(n.id.split('/').pop());
  const walk = (items) => [...items.filter(isIndex), ...items.filter((n) => !isIndex(n))].forEach((n) => (n.folder === undefined ? add(pages.get(n.id)) : walk(n.items)));
  walk(nav);
  return { pages, orders: new Map([...orders].map(([dir, list]) => [dir === '' ? '.order' : `${dir}/.order`, `${list.join('\n')}\n`])) };
}

/** A page file as its wiki path, /Parent/Child-Page, for a link from another page. */
export const azureHref = (file, anchor = '') => `/${file.replace(/\.md$/, '')}${anchor}`;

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
      // Outside each inline code span: a run of backticks to the next run as long.
      // #<digits> after a space or ( (never a link's own #anchor, ](#1-intro)).
      return line.replace(/^([ \t>]*):(?=::)/, '$1\\:').replace(/(`+)[\s\S]*?(?<!`)\1(?!`)|(?<=^|[\s(])(?<!\]\()#(?=\d)/g, (m) => (m === '#' ? '\\#' : m));
    })
    .join('\n');
}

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
    if (b.type === 'toc') return `${lead}[[_TOC_]]`;
    // The source as written, its lines never read as Markdown; a line of its own that is ::: would end the block early.
    const source = (typeof b.source === 'string' ? b.source : '').replace(/\n+$/, '').replace(/^([ \t]*):::/gm, '$1 :::');
    const words = typeof b.caption === 'string' ? b.caption.replace(/\s+/g, ' ').trim() : '';
    const caption = words === '' ? '' : `\n\n${azureText(toMarkdown({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: words, marks: [{ type: 'em' }] }] }] })).trim()}`;
    return `::: mermaid\n${source}\n:::${caption}`
      .split('\n')
      .map((l, k) => (k === 0 ? lead : l === '' ? pad.trimEnd() : pad) + l)
      .join('\n');
  });
}
