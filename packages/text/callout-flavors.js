// SPDX-License-Identifier: Apache-2.0
// toMarkdown's callouts: 'mkdocs' and 'docusaurus': callouts as those sites' admonitions and tabs
// as their content tabs, the forms admonition-import.js reads back.
//   mkdocs       !!! note "Title"   (??? folded, ???+ open)   === "Label"
//                    body, four spaces in                         body, four spaces in
//   docusaurus   :::note[Title]  body  :::  (an outer one takes more colons than any inside)
//                <Tabs><TabItem value label> body </TabItem></Tabs>, a blank line around each body

import { slug } from './heading-anchors.js';
import { indent, maxOf, nonblank, paras, parasOf } from './util.js';

/** Whether toMarkdown writes callouts and tabs for MkDocs or Docusaurus. */
export const flavorOf = (ctx) => (ctx.md && (ctx.options.callouts === 'mkdocs' || ctx.options.callouts === 'docusaurus') ? ctx.options.callouts : null);

// Each tone's admonition type; info, neutral and peace are note, loss is danger.
const TYPES = { success: 'tip', warning: 'warning', danger: 'danger', loss: 'danger' };

// A title or label on one line, in MkDocs' double quotes, which it cannot escape.
const quoted = (ctx, raw) => `"${ctx.text(raw, { oneLine: true }).replace(/"/g, "'")}"`;

/** A callout as an admonition: `tone` its tone, `content` its rendered text, `blocks` its body's blocks. */
export function flavoredCallout(b, ctx, tone, content, blocks) {
  const type = TYPES[tone] ?? 'note';
  const title = nonblank(b.title);
  if (flavorOf(ctx) === 'mkdocs') {
    const inner = ctx.narrow(4);
    const sign = b.collapsible === true || b.collapsed === true ? (b.collapsed === true ? '???' : '???+') : '!!!';
    const head = `${sign} ${type}${title ? ` ${quoted(ctx, title)}` : ''}`;
    const text = paras(inner.wrap(content), inner.blocks(blocks));
    return text === '' ? head : `${head}\n${indent(text, 4)}`;
  }
  const text = paras(ctx.wrap(content), ctx.blocks(blocks));
  // More colons than any admonition inside, so this one's close is not taken for theirs.
  const colons = ':'.repeat(Math.max(3, maxOf((text.match(/^ *:{3,}/gm) ?? []).map((m) => m.trim().length), 0) + 1));
  const head = `${colons}${type}${title ? `[${ctx.text(title, { oneLine: true })}]` : ''}`;
  return text === '' ? `${head}\n${colons}` : `${head}\n\n${text}\n\n${colons}`;
}

// A JSX attribute's value: in double quotes, or as a string expression when it holds what they cannot.
const attr = (s) => (/^[^"{}<>&\\\n]*$/.test(s) ? `"${s}"` : `{${JSON.stringify(s)}}`);

/** Tabs as content tabs: `tabs` each { label, body } with the body already rendered at `narrow`. */
export function flavoredTabs(ctx, tabs) {
  if (flavorOf(ctx) === 'mkdocs') return parasOf(tabs.map((t) => (t.body === '' ? `=== ${quoted(ctx, t.label)}` : `=== ${quoted(ctx, t.label)}\n\n${indent(t.body, 4)}`)));
  // Docusaurus: each tab's value unique, a slug of its label.
  const seen = new Set();
  const items = tabs.map((t, i) => {
    const label = t.label.replace(/\s+/g, ' ').trim();
    let value = slug(label) || `tab-${i + 1}`;
    for (let n = 2; seen.has(value); n++) value = `${slug(label) || `tab-${i + 1}`}-${n}`;
    seen.add(value);
    const open = `<TabItem value=${attr(value)} label=${attr(label)}>`;
    return t.body === '' ? `${open}\n</TabItem>` : `${open}\n\n${t.body}\n\n</TabItem>`;
  });
  ctx.state.tabsImport = true;
  return `<Tabs>\n${items.join('\n')}\n</Tabs>`;
}

/** The MDX imports a page with Docusaurus tabs needs, before its first block. */
export const TABS_IMPORT = "import Tabs from '@theme/Tabs';\nimport TabItem from '@theme/TabItem';";

/** The width a tab's body is rendered at: four columns in for MkDocs. */
export const tabWidth = (ctx) => (flavorOf(ctx) === 'mkdocs' ? ctx.narrow(4) : ctx);
