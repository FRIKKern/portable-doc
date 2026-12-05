// SPDX-License-Identifier: Apache-2.0
// publish --to vitepress: each doc as a page of a VitePress site source, <path>.md (index.md its folder's page):
// GitHub-flavoured Markdown with title and description front matter, VitePress's containers, and
// .vitepress/sidebar.json, the sidebar in outline order.
//   a callout             ::: tip|info|warning|danger <its title> … :::
//   code tabs             ::: code-group, each fence ```lang [label]
//   tabs                  each tab as its bold label and its blocks
//   an expandable         ::: details <its summary> … :::
// VitePress reads a page as a Vue template, and before that runs each <!--@include: --> (even in code) and a line's
// <<< as a file import. So a page's body sits in a ::: v-pre container (Vue reads no {{ }} or directive in it), and
// vitepressText writes each < of the words as &lt;, escapes a line's leading ::: or <<<, and writes code that holds
// an include as HTML.

import crypto from 'node:crypto';
import { toMarkdown } from '@portable-doc/text';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const asList = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' ? v : '');
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const text = (value, marks) => [{ type: 'text', value, ...(marks ? { marks } : {}) }];
const html = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// A JSON string is a YAML double-quoted scalar; its < as < so no include reads it.
const yaml = (s) => JSON.stringify(s).replace(/</g, '\\u003c');
const INCLUDE = /<!--\s*@include:/;
// What may lead a line before a block opens: indents, quote marks and list markers.
const LEAD = String.raw`^([ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*)`;
const TYPES = { success: 'tip', tip: 'tip', warning: 'warning', warn: 'warning', danger: 'danger', loss: 'danger', caution: 'danger', error: 'danger' };
const SWAPPED = new Set(['callout', 'tabs', 'code-tabs', 'expandable']);

/** A doc's page in the site folder: its path as .md, so index.md is its folder's page (the top one the home page). */
export const vitepressPage = (id) => `${id}.md`;

/** A doc's clean route: /guide/setup, an index doc as its folder's, /guide/ (the top one's /), each part encoded. */
export function vitepressRoute(id) {
  const parts = id.split('/');
  const index = parts.at(-1) === 'index';
  const route = `/${(index ? parts.slice(0, -1) : parts).map(encodeURIComponent).join('/')}`;
  return index && route !== '/' ? `${route}/` : route;
}

/**
 * .vitepress/sidebar.json from the outline: a page as { text, link }, a folder as { text, items }, an index page first
 * in its list; text HTML-escaped, as VitePress shows it as HTML.
 */
export function vitepressSidebar(nav) {
  const isIndex = (n) => n.folder === undefined && n.id.split('/').at(-1) === 'index';
  const items = (list) =>
    [...list.filter(isIndex), ...list.filter((n) => !isIndex(n))].map((n) => (n.folder === undefined ? { text: html(n.title), link: vitepressRoute(n.id) } : { text: html(n.folder), items: items(n.items) }));
  return `${JSON.stringify(items(nav), null, 2)}\n`;
}

/**
 * Markdown the writer wrote, made safe for VitePress: outside code each escaped < as &lt;, a code span holding an
 * include as a <code> element, and a line's leading ::: or <<< escaped; a fence holding an include as one <pre> line.
 */
export function vitepressText(md) {
  const out = [];
  let fence = null;
  // A fence as written, or as one <pre> line when its body (less a closing line) holds an include.
  const flush = (closed) => {
    const body = fence.lines.slice(1, closed ? -1 : undefined).map((l) => (l.startsWith(fence.pad) ? l.slice(fence.pad.length) : l.trimStart()));
    if (body.some((l) => INCLUDE.test(l))) out.push(`${fence.lead}<pre><code>${body.map(html).join('&#10;')}</code></pre>`);
    else for (const l of fence.lines) out.push(l);
    fence = null;
  };
  for (const line of md.split('\n')) {
    if (fence !== null) {
      const close = /^[ \t>]*(`{3,})\s*$/.exec(line)?.[1];
      fence.lines.push(line);
      if (close !== undefined && close.length >= fence.ticks) flush(true);
      continue;
    }
    const open = new RegExp(`${LEAD}(\`{3,})[^\`]*$`).exec(line);
    if (open) {
      fence = { lead: open[1], pad: open[1].replace(/[-*+]|\d+[.)]/g, (s) => ' '.repeat(s.length)), ticks: open[2].length, lines: [line] };
      continue;
    }
    out.push(
      line
        .replace(/(`+)([\s\S]*?)(?<!`)\1(?!`)|\\[\s\S]/g, (m, ticks, code) => {
          if (ticks === undefined) return m === '\\<' ? '&lt;' : m;
          if (!INCLUDE.test(code)) return m;
          return `<code>${html(code.length > 2 && code.startsWith(' ') && code.endsWith(' ') ? code.slice(1, -1) : code)}</code>`;
        })
        .replace(new RegExp(`${LEAD}(:{3}|<{3})`), (m, lead, run) => `${lead}\\${run}`),
    );
  }
  // A fence left open runs to the end of the page.
  if (fence !== null) flush(false);
  return out.join('\n');
}

// A container around `inner`, its colons more than any container's inside, so its close is not taken for theirs.
function container(head, inner) {
  const colons = ':'.repeat((inner.match(new RegExp(`${LEAD}:{3,}`, 'gm')) ?? []).reduce((most, m) => Math.max(most, m.replace(/[^:]/g, '').length + 1), 3));
  return inner === '' ? `${colons} ${head}\n${colons}` : `${colons} ${head}\n\n${inner}\n\n${colons}`;
}

/** Blocks as a VitePress page's Markdown: callouts, tabs, code tabs and expandables in VitePress's forms, at any depth. */
export function vitepressMarkdown(blocks) {
  const mark = `vitepress${crypto.randomBytes(8).toString('hex')}x`;
  const held = [];
  const swap = (v) => {
    if (Array.isArray(v)) return v.map(swap);
    if (!isMap(v)) return v;
    if (SWAPPED.has(v.type)) return { type: 'paragraph', content: text(`${mark}${held.push(v) - 1}`) };
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)]));
  };
  const md = vitepressText(toMarkdown({ blocks: swap(asList(blocks)) }));
  return md.replace(new RegExp(`${LEAD}${mark}(\\d+)[ \\t]*$`, 'gm'), (_, lead, i) => {
    const pad = lead.replace(/[-*+]|\d+[.)]/g, (s) => ' '.repeat(s.length));
    return vitepressBlock(held[Number(i)])
      .split('\n')
      .map((l, k) => (k === 0 ? lead : l === '' ? pad.trimEnd() : pad) + l)
      .join('\n');
  });
}

function vitepressBlock(b) {
  const body = (list) => vitepressMarkdown(list).replace(/\n+$/, '');
  const words = (s) => body([{ type: 'paragraph', content: text(oneLine(s)) }]);
  const titled = (kind, title) => (oneLine(title) === '' ? kind : `${kind} ${words(title)}`);
  if (b.type === 'callout') {
    const content = asList(b.content).length ? b.content : str(b.text) === '' ? [] : text(str(b.text));
    const inner = [...(content.length ? [{ type: 'paragraph', content }] : []), ...asList(isMap(b.slots) ? b.slots.body : [])];
    return container(titled(TYPES[str(b.tone).trim().toLowerCase()] ?? 'info', b.title), body(inner));
  }
  if (b.type === 'expandable') return container(titled('details', b.summary), body(asList(b.blocks ?? b.children)));
  const tabs = asList(b.tabs).filter(isMap);
  if (b.type === 'tabs') return body(tabs.flatMap((t) => [{ type: 'paragraph', content: text(oneLine(t.label), [{ type: 'strong' }]) }, ...asList(t.blocks)]));
  // Code tabs: each fence's label in [ ] after its language; a label keeps no [ ] ` < > & or ".
  const fences = tabs.map((t, i) => {
    const label = oneLine(t.label).replace(/[[\]`<>&"]/g, '') || `Tab ${i + 1}`;
    const fence = body([{ type: 'code', lang: str(t.language ?? t.lang), value: str(t.value ?? t.code) }]);
    return fence.replace(/^(`{3,})(.*)/, (m, ticks, info) => `${ticks}${info.trim() || 'txt'} [${label}]`);
  });
  return container('code-group', fences.join('\n\n'));
}

/**
 * A doc's page: front matter with its title and meta.description, then its blocks in a ::: v-pre container, led by
 * its title as a # heading (unless it opens with one).
 */
export function vitepressDoc(doc, title) {
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const blocks = asList(Array.isArray(doc) ? doc : doc.blocks);
  const top = isMap(blocks[0]) && blocks[0].type === 'heading' && blocks[0].level === 1 ? blocks : [{ type: 'heading', level: 1, content: text(title) }, ...blocks];
  const front = [`title: ${yaml(title)}`];
  if (oneLine(meta.description) !== '') front.push(`description: ${yaml(oneLine(meta.description))}`);
  return `---\n${front.join('\n')}\n---\n\n${container('v-pre', vitepressMarkdown(top).replace(/\n+$/, ''))}\n`;
}
