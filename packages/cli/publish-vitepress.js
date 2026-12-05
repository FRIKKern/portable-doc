// SPDX-License-Identifier: Apache-2.0
// publish --to vitepress: each doc as a VitePress page, <path>.md, with its front matter, callouts as ::: containers,
// code tabs as ::: code-group, the words held by ::: v-pre so Vue reads none of them, and the sidebar as JSON.

import crypto from 'node:crypto';
import { toMarkdown } from '@portable-doc/text';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const asList = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' ? v : '');
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const isIndex = (id) => /^index$/i.test(id.split('/').pop());

/** A doc's page in the site folder: <path>.md, an index doc as its folder's index.md. */
export const vitepressPath = (id) => (isIndex(id) ? `${id.slice(0, -5)}index.md` : `${id}.md`);

/** A doc's clean path on the site: /guide/setup, an index doc as its folder, /guide/ (the top's as /). */
export function vitepressRoute(id) {
  const parts = id.split('/');
  const last = isIndex(id) ? (parts.pop(), '/') : '';
  return `/${parts.map(encodeURIComponent).join('/')}${last}`.replace(/^\/\/$/, '/');
}

/** .vitepress/sidebar.json, for themeConfig.sidebar: a page as { text, link }, a folder as { text, items }. */
export function vitepressSidebar(nav) {
  const items = (list) => list.map((n) => (n.folder === undefined ? { text: n.title, link: vitepressRoute(n.id) } : { text: n.folder, items: items(n.items) }));
  return `${JSON.stringify(items(nav), null, 2)}\n`;
}

// Each tone (and the aliases the text package reads) as VitePress's container; any other is info.
const CONTAINERS = { success: 'tip', tip: 'tip', warning: 'warning', warn: 'warning', danger: 'danger', loss: 'danger', caution: 'danger', error: 'danger' };
// More colons than any container inside `inner`, so this one's close is not taken for theirs.
const colonsFor = (inner) => ':'.repeat((inner.match(/^[ >]*:{3,}/gm) ?? []).reduce((most, m) => Math.max(most, m.replace(/[ >]/g, '').length + 1), 3));

/**
 * A doc's page: YAML front matter (title, meta.description), then its blocks as the Markdown writer writes them
 * (tabs as a section per tab), each callout as ::: tip, info, warning or danger with its title and each code tabs
 * block as ::: code-group, the whole inside ::: v-pre so no {{ }} of the words is read by Vue; < is the writer's \<.
 */
export function vitepressMarkdown(doc, title) {
  const meta = isMap(doc.meta) ? doc.meta : {};
  // Containers go through the Markdown writer as a placeholder paragraph no doc holds, and come out as written here.
  const key = `V${crypto.randomBytes(8).toString('hex')}`;
  const parts = [];
  const placed = (text) => ({ type: 'paragraph', content: [{ type: 'text', value: `${key}x${parts.push(text) - 1}y` }] });
  const walk = (node) => {
    if (Array.isArray(node)) return node.map(walk);
    if (!isMap(node)) return node;
    if (node.type === 'callout' || node.type === 'code-tabs') return placed(container(node));
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v)]));
  };
  const write = (blocks) =>
    toMarkdown({ blocks }).trimEnd().replace(new RegExp(`^(.*?)${key}x(\\d+)y$`, 'gm'), (m, lead, n) => {
      const rest = lead.replace(/[^\s>]/g, ' ');
      return parts[Number(n)].split('\n').map((line, i) => (i === 0 ? lead + line : line === '' ? rest.trimEnd() : rest + line)).join('\n');
    });
  const md = (blocks) => write(walk(asList(blocks)));

  function container(b) {
    if (b.type === 'code-tabs') {
      const fences = asList(b.tabs).filter(isMap).map((t) => {
        // The label in [ ] after the language; what would end or break it is left out.
        const label = oneLine(t.label).replace(/[[\]<>{}&"`]/g, '');
        return write([{ type: 'code', value: str(t.value ?? t.code), lang: str(t.language ?? t.lang) }]).replace(/^([`~]{3,})(\S*)/, (m, fence, lang) => `${fence}${lang || 'txt'} [${label}]`);
      });
      return `::: code-group\n\n${fences.join('\n\n')}\n\n:::`;
    }
    const content = Array.isArray(b.content) && b.content.length ? b.content : str(b.text) === '' ? [] : [{ type: 'text', value: str(b.text) }];
    const inner = md([...(content.length ? [{ type: 'paragraph', content }] : []), ...(isMap(b.slots) ? asList(b.slots.body) : [])]);
    const colons = colonsFor(inner);
    // The title as the writer escapes words, on one line.
    const named = oneLine(b.title) === '' ? '' : ` ${oneLine(toMarkdown({ blocks: [{ type: 'paragraph', content: [{ type: 'text', value: oneLine(b.title) }] }] }))}`;
    const head = `${colons} ${CONTAINERS[str(b.tone).trim().toLowerCase()] ?? 'info'}${named}`;
    return inner === '' ? `${head}\n${colons}` : `${head}\n\n${inner}\n\n${colons}`;
  }

  const body = md(Array.isArray(doc) ? doc : doc.blocks);
  const front = [`title: ${JSON.stringify(title)}`];
  if (str(meta.description).trim() !== '') front.push(`description: ${JSON.stringify(oneLine(meta.description))}`);
  const pre = colonsFor(body);
  return `---\n${front.join('\n')}\n---\n${body === '' ? '' : `${pre} v-pre\n\n${body}\n\n${pre}\n`}`;
}
