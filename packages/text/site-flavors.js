// SPDX-License-Identifier: Apache-2.0
// toMarkdown's callouts: 'mkdocs' and 'docusaurus': callouts as each site's admonitions, and tabs
// and code tabs as its content tabs. admonition-import.js reads the MkDocs forms back.
//   mkdocs       !!! note "Title" (??? folded, ???+ open), then the content and body indented four;
//                === "Label" per tab, its body indented four
//   docusaurus   :::note[Title] ... :::, with more colons around one that holds another;
//                <Tabs><TabItem value="label" label="Label"> with a blank line around each body
// Both name tones note, tip, warning and danger: info, neutral and peace are note, loss is danger.

import { slug } from './heading-anchors.js';
import { indent, paras, parasOf, str } from './util.js';

export const SITE_FLAVORS = ['mkdocs', 'docusaurus'];

const TYPES = { success: 'tip', warning: 'warning', danger: 'danger', loss: 'danger' };
export const siteType = (tone) => TYPES[tone] ?? 'note';

// A title or label as one line of literal text. MkDocs ends it at a ", so one inside is a '.
const oneLine = (s) => str(s).replace(/\s+/g, ' ').trim();
const quoted = (s) => `"${oneLine(s).replace(/"/g, "'")}"`;
// A JSX attribute value: & " < > as entities.
const attr = (s) => oneLine(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * A callout in `flavor`: `title` its literal title, `escTitle` the same as Markdown (Docusaurus reads
 * it so), `parts` its rendered content and body (narrowed by four for mkdocs) and `fold` its
 * { collapsible, collapsed }, which only MkDocs can show.
 */
export function siteCallout(flavor, { tone, title, fold, parts, escTitle }) {
  const inner = parasOf(parts);
  const type = siteType(tone);
  if (flavor === 'mkdocs') {
    const mark = fold.collapsed ? '???' : fold.collapsible ? '???+' : '!!!';
    const head = `${mark} ${type}${oneLine(title) ? ` ${quoted(title)}` : ''}`;
    return inner === '' ? head : `${head}\n${indent(inner, 4)}`;
  }
  // As many colons as any line inside opens with, and one more: a callout in this one's body closes first.
  const deepest = Math.max(2, ...inner.split('\n').map((l) => /^:{3,}/.exec(l)?.[0].length ?? 0));
  const colons = ':'.repeat(deepest + 1);
  const head = `${colons}${type}${escTitle ? `[${escTitle}]` : ''}`;
  return inner === '' ? `${head}\n${colons}` : `${head}\n\n${inner}\n\n${colons}`;
}

/** Tabs in `flavor`: each { label, body } with its body rendered as Markdown. */
export function siteTabs(flavor, tabs) {
  if (flavor === 'mkdocs') return parasOf(tabs.map(({ label, body }) => paras(`=== ${quoted(label)}`, indent(body, 4))));
  // Docusaurus asks each tab of a set for its own value: a repeat takes -2, -3.
  const seen = new Set();
  const items = tabs.map(({ label, body }, i) => {
    const base = slug(oneLine(label)) || `tab-${i + 1}`;
    let value = base;
    for (let n = 2; seen.has(value); n++) value = `${base}-${n}`;
    seen.add(value);
    const open = `<TabItem value="${attr(value)}" label="${attr(label) || `Tab ${i + 1}`}">`;
    return body === '' ? `${open}\n</TabItem>` : `${open}\n\n${body}\n\n</TabItem>`;
  });
  return ['<Tabs>', ...items, '</Tabs>'].join('\n');
}
