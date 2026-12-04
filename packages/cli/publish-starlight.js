// SPDX-License-Identifier: Apache-2.0
// publish --to starlight: each doc as an Astro Starlight page, src/content/docs/<id>.mdx: front matter,
// callouts as asides, tabs, code tabs, cards and steps as Starlight's components, the rest as the
// Markdown writer writes it, with each { } < > of the doc's text escaped so MDX runs none of it.

import { toMarkdown } from '@portable-doc/text';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' ? v : '');
const q = JSON.stringify; // a JSON string is a YAML double-quoted scalar too
const isIndex = (id) => /^index$/i.test(id.split('/').pop());
const para = (content) => ({ type: 'paragraph', content: Array.isArray(content) ? content : [{ type: 'text', value: str(content) }] });

/** A doc's page under the site folder: src/content/docs/<id>.mdx. */
export const starlightPage = (id) => `src/content/docs/${id}.mdx`;

/** A doc's route as Starlight serves it: lowercased, spaces as -, an index doc as its folder: /guide/setup/. */
export function starlightRoute(id) {
  const parts = id.split('/');
  if (isIndex(id)) parts.pop();
  const path = parts.map((p) => encodeURIComponent(p.toLowerCase().replace(/\s+/g, '-'))).join('/');
  return path === '' ? '/' : `/${path}/`;
}

/** starlight-sidebar.json: the outline (nav tree) as Starlight's sidebar config, a group per folder, a link per page. */
export function starlightSidebar(nav) {
  const items = (nodes) => nodes.map((n) => (n.folder === undefined ? { label: n.title, link: starlightRoute(n.id) } : { label: n.folder, items: items(n.items) }));
  return `${JSON.stringify(items(nav), null, 2)}\n`;
}

// Markdown as MDX reads it: outside code, each { } > and each < the writer did not escape is escaped
// (MDX would run { } and read < as JSX); the writer's own <br> in a table cell closes as JSX wants.
// A line's lead: quote marks, list markers and indent, the writer's own > among them.
const LEAD = /^(?:[ \t]*(?:>|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t])))*[ \t]*/;
export function mdxSafe(md) {
  let fence = null;
  const lines = md.split('\n').map((line) => {
    const lead = LEAD.exec(line)[0];
    const f = /^(`{3,}|~{3,})(.*)$/.exec(line.slice(lead.length));
    if (fence !== null) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && f[2].trim() === '') fence = null;
      return line;
    }
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) return (fence = f[1]), line;
    return lead + line.slice(lead.length).replace(/(`+)(?:[^`]|(?!\1)`+)*?\1(?!`)|\\[\s\S]|<br>|[{}<>]/g, (m) => (m[0] === '`' || m.length === 2 ? m : m === '<br>' ? '<br />' : `\\${m}`));
  });
  return lines.join('\n');
}

// A JSX attribute's value: in double quotes, or as a string expression when it holds what they cannot.
const attr = (s) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return /^[^"{}<>&\\]*$/.test(t) ? `"${t}"` : `{${q(t)}}`;
};
const md = (blocks) => mdxSafe(toMarkdown(blocks)).replace(/\n+$/, '');
const paras = (parts) => parts.filter((p) => p !== '').join('\n\n');
const wrap = (open, body, close) => (body === '' ? `${open}\n${close}` : `${open}\n\n${body}\n\n${close}`);

// Each tone's aside, aliases too: info, neutral and peace are a note.
const ASIDES = { success: 'tip', tip: 'tip', warning: 'caution', warn: 'caution', danger: 'danger', loss: 'danger', caution: 'danger', error: 'danger' };

function blocksOut(blocks, used) {
  const out = [];
  let run = [];
  const flush = () => (run.length && out.push(md(run)), (run = []));
  for (const b of blocks) {
    const own = isMap(b) ? component(b, used) : null;
    if (own === null) run.push(b);
    else flush(), out.push(own);
  }
  flush();
  return paras(out);
}

// A block Starlight has its own form for, else null.
function component(b, used) {
  if (b.type === 'callout') {
    const text = Array.isArray(b.content) && b.content.length ? b.content : str(b.text);
    const body = paras([text.length ? md([para(text)]) : '', blocksOut(list(isMap(b.slots) ? b.slots.body : undefined), used)]);
    // More colons than any aside inside, so this one's close is not taken for theirs.
    const colons = ':'.repeat((body.match(/^ *:{3,}/gm) ?? []).reduce((n, m) => Math.max(n, m.trim().length + 1), 3));
    const title = str(b.title).trim() === '' ? '' : `[${md([para(str(b.title).replace(/\s+/g, ' ').trim())])}]`;
    return wrap(`${colons}${ASIDES[str(b.tone).trim().toLowerCase()] ?? 'note'}${title}`, body, colons);
  }
  if (b.type === 'tabs' || b.type === 'code-tabs') {
    used.add('Tabs').add('TabItem');
    const items = list(b.tabs).filter(isMap).map((t) => {
      const code = str(t.value ?? t.code);
      const body = b.type === 'tabs' ? blocksOut(list(t.blocks), used) : code.trim() === '' ? '' : md([{ type: 'code', language: str(t.language), code }]);
      return wrap(`<TabItem label=${attr(str(t.label))}>`, body, '</TabItem>');
    });
    return `<Tabs>\n${items.join('\n')}\n</Tabs>`;
  }
  if (b.type === 'cards') {
    used.add('Card').add('CardGrid');
    const items = list(b.items).filter(isMap).map((c) => wrap(`<Card title=${attr(str(c.title))}>`, str(c.text).trim() === '' ? '' : md([para(c.text)]), '</Card>'));
    return `<CardGrid>\n${items.join('\n')}\n</CardGrid>`;
  }
  if (b.type === 'steps') {
    used.add('Steps');
    return wrap('<Steps>', md([b]), '</Steps>');
  }
  return null;
}

/**
 * A doc as a Starlight page: front matter (title, meta.description, sidebar.order and meta.draft),
 * the components' import once when it uses any, then its blocks.
 */
export function starlightMdx(doc, title, order) {
  const meta = isMap(doc.meta) ? doc.meta : {};
  const front = [`title: ${q(title)}`];
  if (str(meta.description).trim() !== '') front.push(`description: ${q(meta.description)}`);
  front.push(`sidebar:\n  order: ${order}`);
  if (meta.draft === true) front.push('draft: true');
  const used = new Set();
  const body = blocksOut(list(Array.isArray(doc) ? doc : doc.blocks), used);
  const names = [...used].sort();
  const head = names.length ? `import { ${names.join(', ')} } from '@astrojs/starlight/components';` : '';
  return `---\n${front.join('\n')}\n---\n${paras([head, body])}\n`;
}
