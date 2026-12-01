// The docs site's Starters page: each starter `portable-doc new --template` writes (TEMPLATES in
// packages/cli/templates.js), with its one line, the command that writes it, the doc drawn by
// @portable-doc/react, its JSON, and the readable Markdown and plain text @portable-doc/text writes
// for it, as `portable-doc render --format markdown|text` would. The starters lived in the CLI only.
import fs from 'node:fs';
import path from 'node:path';
import { renderPortableDocument } from '@portable-doc/react';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { TEMPLATES } from '../../packages/cli/templates.js';

const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

// Each starter is titled with its own name, capitalised, so the command and the doc shown agree.
const titleOf = (name) => name.charAt(0).toUpperCase() + name.slice(1);

/**
 * The page body: one section per entry of `templates` ({ name: { about, make(title) } }), in its
 * order. `render(doc)` gives the doc's HTML; it is the one part not escaped. `markdown(doc)` and
 * `text(doc)` give the doc's Markdown and plain text, shown escaped after the JSON.
 */
export function startersBody(templates, render, markdown, text) {
  const sections = Object.entries(templates).map(([name, { about, make }]) => {
    const title = titleOf(name);
    const doc = make(title);
    const command = `npx portable-doc new --template ${name} --title ${title}`;
    return `<section class="starter" id="${escapeHtml(name)}"><h2><a href="#${escapeHtml(name)}">${escapeHtml(name)}</a></h2><p>${escapeHtml(about)}.</p>`
      + `<pre class="source"><code>${escapeHtml(command)}</code></pre>`
      + `<div class="golden bp-paper-surface bp-paper-article">${render(doc)}</div>`
      + `<h3>JSON</h3><pre class="source"><code>${escapeHtml(JSON.stringify(doc, null, 2))}</code></pre>`
      + `<h3>Markdown</h3><pre class="source"><code>${escapeHtml(markdown(doc))}</code></pre>`
      + `<h3>Plain text</h3><pre class="source"><code>${escapeHtml(text(doc))}</code></pre></section>`;
  }).join('');
  return `<h1>Starters</h1><p class="lede">${Object.keys(templates).length} starters, each shaped for one job. <code>portable-doc new --template NAME</code> prints one (or writes it to a file you name); give <code>--title</code> to name it.</p>`
    + `<p>See <a href="cli.html">Command line</a> for every flag, or paste a starter's JSON into the <a href="playground.html">playground</a>.</p>${sections}`;
}

/**
 * Writes starters.html into `staging` with the site's `page` layout and returns its manifest entry.
 * Each doc's headings sit two levels down (its h1 is an h3, under the starter's h2), so the page's
 * own h1 stays the only one.
 */
export function writeStarters(staging, page, stamp) {
  const body = startersBody(TEMPLATES, (doc) => renderPortableDocument(doc, { headingOffset: 2 }), (doc) => toMarkdown(doc, { frontMatter: true }), (doc) => toPlainText(doc));
  fs.writeFileSync(path.join(staging, 'starters.html'), page('Starters', stamp, body, { htmlAttrs: ' data-theme="light"', head: '<link rel="stylesheet" href="css/paper-surface.css"><link rel="stylesheet" href="css/code-tokens.css">' }));
  return { page: 'starters.html', templates: Object.keys(TEMPLATES) };
}
