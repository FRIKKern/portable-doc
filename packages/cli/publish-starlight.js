// SPDX-License-Identifier: Apache-2.0
// publish --to starlight: each doc as an Astro Starlight page, src/content/docs/<path>.mdx, with its front matter,
// callouts as asides, tabs, code tabs, cards and steps as Starlight's components, and the sidebar as a snippet.

import crypto from 'node:crypto';
import { toMarkdown } from '@portable-doc/text';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const asList = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' ? v : '');
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const isIndex = (id) => /^index$/i.test(id.split('/').pop());

/** A doc's page in the site folder. */
export const starlightPage = (id) => `src/content/docs/${id}.mdx`;

// A doc's slug as Starlight makes it: its path lowercased, spaces as -, an index doc as its folder's.
const slugOf = (id) => {
  const parts = id.split('/');
  if (isIndex(id)) parts.pop();
  return parts.map((p) => p.toLowerCase().replace(/\s+/g, '-')).join('/');
};

/** A doc's route on the site: /guide/setup/, an index doc as its folder, /guide/ (the top's as /). */
export function starlightRoute(id) {
  const slug = slugOf(id);
  return slug === '' ? '/' : `/${slug.split('/').map(encodeURIComponent).join('/')}/`;
}

/** The sidebar for astro.config.mjs's starlight({ sidebar }), from the nav tree: a page as { label, slug }, a folder as a group. */
export function starlightSidebar(nav) {
  const items = (list) => list.map((n) => (n.folder === undefined ? (slugOf(n.id) === '' ? { label: n.title, link: '/' } : { label: n.title, slug: slugOf(n.id) }) : { label: n.folder, items: items(n.items) }));
  return `${JSON.stringify(items(nav), null, 2)}\n`;
}

// Each tone (and the aliases the text package reads) as Starlight's aside type; any other is a note.
const ASIDES = { success: 'tip', tip: 'tip', warning: 'caution', warn: 'caution', danger: 'danger', loss: 'danger', caution: 'danger', error: 'danger' };
// A JSX attribute's value: in double quotes, or as a string expression when it holds what they cannot.
const attr = (s) => (/^[^"{}<>&\\\n]*$/.test(s) ? `"${s}"` : `{${JSON.stringify(s)}}`);
const COMPONENTS = new Set(['callout', 'tabs', 'code-tabs', 'cards', 'steps']);
const isCode = (m) => m === 'code' || (isMap(m) && m.type === 'code');
// Blocks whose `content` string is words (on others, such as code or maths, it is source).
const PROSE = new Set(['paragraph', 'heading', 'quote', 'blockquote', 'callout', 'list-item']);
// Keys whose string is words on any block (an image's alt, a stat's body, label and unit), and arrays whose strings are (table cells).
const WORDS = new Set(['alt', 'caption', 'body', 'label', 'unit', 'denom']);
const WORD_LISTS = new Set(['content', 'items', 'rows', 'head', 'header', 'columns']);

/**
 * A doc's page: YAML front matter (title, meta.description, sidebar.order, meta.draft), the components' import
 * once, then its blocks as the Markdown writer writes them, each callout, tabs, code tabs, cards and steps block
 * (at any depth) as Starlight's. Every { } < > of the doc's words is written \{ \} \< \>, so none of it runs as JSX.
 */
export function starlightMdx(doc, title, order) {
  const meta = isMap(doc.meta) ? doc.meta : {};
  // Words and components go through the Markdown writer as tokens no doc holds, and come out as written here.
  const key = `M${crypto.randomBytes(8).toString('hex')}`;
  const esc = (s) => s.replace(/[{}<>]/g, (c) => `${key}${'abcd'['{}<>'.indexOf(c)]}`);
  const parts = [];
  const used = new Set();
  const placed = (text) => ({ type: 'paragraph', content: [{ type: 'text', value: `${key}x${parts.push(text) - 1}y` }] });

  // The doc's words escaped and each component swapped for a placeholder paragraph.
  const walk = (node, parent) => {
    if (Array.isArray(node)) return node.map((n) => (typeof n === 'string' && WORD_LISTS.has(parent) ? esc(n) : walk(n, parent)));
    if (!isMap(node)) return node;
    if (COMPONENTS.has(node.type)) return placed(component(node));
    const out = {};
    // A stat's figure, on a stat block or an item of stats, is words too; a code block's value is not.
    const figure = node.type === 'stat' || (parent === 'items' && node.type === undefined);
    for (const [k, v] of Object.entries(node)) {
      const words = (k === 'value' && ((node.type === 'text' && !asList(node.marks).some(isCode)) || figure)) || (k === 'content' && PROSE.has(node.type)) || WORDS.has(k);
      out[k] = typeof v === 'string' ? (words ? esc(v) : v) : walk(v, k);
    }
    return out;
  };
  // Blocks as Markdown, each placeholder line replaced by its component, indented as the line was.
  const write = (blocks) =>
    toMarkdown({ blocks }).trimEnd().replace(new RegExp(`^(.*?)${key}x(\\d+)y$`, 'gm'), (m, lead, n) => {
      const rest = lead.replace(/[^\s>]/g, ' ');
      return parts[Number(n)].split('\n').map((line, i) => (i === 0 ? lead + line : line === '' ? rest.trimEnd() : rest + line)).join('\n');
    });
  const md = (blocks) => write(walk(asList(blocks), 'blocks'));
  const words = (s) => md([{ type: 'paragraph', content: [{ type: 'text', value: s }] }]);

  function component(b) {
    if (b.type === 'callout') {
      const content = Array.isArray(b.content) && b.content.length ? b.content : str(b.text) === '' ? [] : [{ type: 'text', value: str(b.text) }];
      const inner = md([...(content.length ? [{ type: 'paragraph', content }] : []), ...(isMap(b.slots) ? asList(b.slots.body) : [])]);
      // More colons than any aside inside, so this one's close is not taken for theirs.
      const colons = ':'.repeat((inner.match(/^[ >]*:{3,}/gm) ?? []).reduce((most, m) => Math.max(most, m.replace(/[ >]/g, '').length + 1), 3));
      const head = `${colons}${ASIDES[str(b.tone).trim().toLowerCase()] ?? 'note'}${oneLine(b.title) ? `[${words(oneLine(b.title))}]` : ''}`;
      return inner === '' ? `${head}\n${colons}` : `${head}\n\n${inner}\n\n${colons}`;
    }
    if (b.type === 'tabs' || b.type === 'code-tabs') {
      used.add('Tabs').add('TabItem');
      const items = asList(b.tabs).filter(isMap).map((t) => {
        const body = b.type === 'tabs' ? md(t.blocks) : str(t.value ?? t.code).trim() === '' ? '' : write([{ type: 'code', value: str(t.value ?? t.code), lang: str(t.language ?? t.lang) }]);
        return `<TabItem label=${attr(oneLine(t.label))}>\n${body === '' ? '' : `\n${body}\n\n`}</TabItem>`;
      });
      return `<Tabs>\n${items.join('\n')}\n</Tabs>`;
    }
    if (b.type === 'cards') {
      used.add('Card').add('CardGrid');
      const items = asList(b.items).filter(isMap).map((c) => {
        const body = str(c.text).trim() === '' ? '' : words(c.text);
        return `<Card title=${attr(oneLine(c.title))}>\n${body === '' ? '' : `\n${body}\n\n`}</Card>`;
      });
      return `<CardGrid>\n${items.join('\n')}\n</CardGrid>`;
    }
    // steps: Starlight's <Steps> around the numbered list the Markdown writer makes of them.
    const list = write([{ ...b, steps: asList(b.steps).map((s) => (isMap(s) ? walk({ ...s, title: esc(str(s.title)) }, 'steps') : s)) }]);
    if (list === '') return '';
    used.add('Steps');
    return `<Steps>\n\n${list}\n\n</Steps>`;
  }

  const body = md(Array.isArray(doc) ? doc : doc.blocks).replace(new RegExp(`${key}([abcd])`, 'g'), (m, c) => `\\${'{}<>'['abcd'.indexOf(c)]}`);
  const front = [`title: ${JSON.stringify(title)}`];
  if (str(meta.description).trim() !== '') front.push(`description: ${JSON.stringify(oneLine(meta.description))}`);
  front.push(`sidebar:\n  order: ${order}`);
  if (meta.draft === true) front.push('draft: true');
  const imports = used.size ? `import { ${[...used].sort().join(', ')} } from '@astrojs/starlight/components';\n\n` : '';
  return `---\n${front.join('\n')}\n---\n${imports}${body}${body === '' ? '' : '\n'}`;
}
