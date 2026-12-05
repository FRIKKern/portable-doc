// SPDX-License-Identifier: Apache-2.0
// publish --to gitbook: each doc's page in a GitBook space synced from git: GitHub-flavoured Markdown with
// GitBook's blocks, the forms liquid-import.js reads back, and SUMMARY.md, the space's table of contents.
//   a callout             {% hint style="info|warning|danger|success" %} … {% endhint %}, its title a bold line
//   tabs and code tabs    {% tabs %}{% tab title="…" %} … {% endtab %}…{% endtabs %}
//   an expandable         <details><summary>…</summary> … </details>
// GitBook reads {% and {{ anywhere in a page's text, so gitbookText escapes each one the doc's words hold.

import crypto from 'node:crypto';
import path from 'node:path';
import { toMarkdown } from '@portable-doc/text';
import { docsifyPage } from './publish-docsify.js';

/** A doc's page: <id>.md, and a folder's index doc as its README.md (the folder's own page; the top one is the space's). */
export const gitbookPage = docsifyPage;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const asList = (v) => (Array.isArray(v) ? v : []);
const isIndex = (n) => n.folder === undefined && /^index$/i.test(n.id.split('/').pop());
const STYLES = { success: 'success', warning: 'warning', danger: 'danger', loss: 'danger' };
const html = (s) => s.replace(/[&<>"{}]/g, (c) => `&#${c.charCodeAt(0)};`);
// A tag's title="…" on one line: GitBook's tags have no escape for " and end at the first %}.
const attr = (s) => `"${s.replace(/\s+/g, ' ').trim().replace(/"/g, "'").replace(/\{(?=[{%])|%(?=\})/g, '$& ')}"`;
const words = (s) => s.replace(/\s+/g, ' ').trim().replace(/[\\`*_[\]<>|~!&{}]/g, '\\$&');
const text = (value, marks) => [{ type: 'text', value, ...(marks ? { marks } : {}) }];

/** A page path as an address from page `from` (#anchor kept): ./ or ../ first, each part encoded. */
export function gitbookHref(from, to, anchor = '') {
  const rel = path.posix.relative(path.posix.dirname(from), to);
  return `${(rel.startsWith('../') ? rel : `./${rel}`).split('/').map((s) => (s === '.' || s === '..' ? s : encodeURIComponent(s))).join('/')}${anchor}`;
}

/** Markdown the writer wrote with each {% and {{ outside code escaped, so GitBook shows it as words. */
export function gitbookText(md) {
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
      return line.replace(/(`+)[\s\S]*?(?<!`)\1(?!`)|\{(?=[{%])/g, (m) => (m === '{' ? '\\{' : m));
    })
    .join('\n');
}

/** Blocks as a GitBook page's Markdown: callouts, tabs and expandables in GitBook's forms, at any depth. */
export function gitbookMarkdown(blocks) {
  const mark = `gitbook${crypto.randomBytes(8).toString('hex')}x`;
  const held = [];
  const swap = (v) => {
    if (Array.isArray(v)) return v.map(swap);
    if (!isMap(v)) return v;
    if (['callout', 'tabs', 'code-tabs', 'expandable'].includes(v.type)) return { type: 'paragraph', content: text(`${mark}${held.push(v) - 1}`) };
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)]));
  };
  const md = gitbookText(toMarkdown({ blocks: swap(blocks) }));
  return md.replace(new RegExp(`^([ \\t>]*(?:(?:[-*+]|\\d{1,9}[.)])[ \\t]+)?)${mark}(\\d+)[ \\t]*$`, 'gm'), (_, lead, i) => {
    const pad = lead.replace(/[-*+]|\d+[.)]/g, (s) => ' '.repeat(s.length));
    return gitbookBlock(held[Number(i)])
      .split('\n')
      .map((l, k) => (k === 0 ? lead : l === '' ? pad.trimEnd() : pad) + l)
      .join('\n');
  });
}

function gitbookBlock(b) {
  const body = (list) => gitbookMarkdown(list).replace(/\n+$/, '');
  if (b.type === 'callout') {
    const title = typeof b.title === 'string' && b.title.trim() !== '' ? [{ type: 'paragraph', content: text(b.title.trim(), [{ type: 'strong' }]) }] : [];
    const own = asList(b.content).length ? [{ type: 'paragraph', content: b.content }] : [];
    return `{% hint style="${STYLES[b.tone] ?? 'info'}" %}\n${body([...title, ...own, ...asList(isMap(b.slots) ? b.slots.body : [])])}\n{% endhint %}`;
  }
  if (b.type === 'expandable') {
    const summary = html(typeof b.summary === 'string' ? b.summary.replace(/\s+/g, ' ').trim() : '');
    return `<details${b.open === true ? ' open' : ''}>\n<summary>${summary}</summary>\n\n${body(asList(b.blocks ?? b.children))}\n\n</details>`;
  }
  const tabs = asList(b.tabs)
    .filter(isMap)
    .map((t) => {
      const code = typeof t.value === 'string' ? t.value : typeof t.code === 'string' ? t.code : '';
      const inner = b.type === 'code-tabs' ? [{ type: 'code', lang: t.language, value: code }] : asList(t.blocks);
      return `{% tab title=${attr(typeof t.label === 'string' ? t.label : '')} %}\n${body(inner)}\n{% endtab %}`;
    });
  return `{% tabs %}\n${tabs.join('\n\n')}\n{% endtabs %}`;
}

/** A doc's page: its title as the # heading GitBook names the page by (unless it opens with one), then its blocks. */
export const gitbookDoc = (blocks, title) =>
  gitbookMarkdown(isMap(blocks[0]) && blocks[0].type === 'heading' && blocks[0].level === 1 ? blocks : [{ type: 'heading', level: 1, content: text(title) }, ...blocks]);

/**
 * SUMMARY.md from the outline (navTree): a bullet link per page by its title, the top index doc first; a folder
 * with an index doc is that page with the folder's other pages nested under it, one with none lists them in its place.
 */
export function gitbookSummary(nav) {
  const link = (n, pad) => `${pad}* [${words(n.title)}](${gitbookPage(n.id).split('/').map(encodeURIComponent).join('/')})\n`;
  const walk = (items, pad) =>
    [...items.filter(isIndex), ...items.filter((n) => !isIndex(n))]
      .map((n) => {
        if (n.folder === undefined) return link(n, pad);
        const index = n.items.find(isIndex);
        return index ? link(index, pad) + walk(n.items.filter((x) => x !== index), `${pad}  `) : walk(n.items, pad);
      })
      .join('');
  return `# Table of contents\n\n${walk(nav, '')}`;
}
