// SPDX-License-Identifier: Apache-2.0
// `diff --html`: the changes diff lists, as one self-contained HTML page for a writer to read: a
// summary line, then each added, removed, moved and changed block in doc order, changed text with
// word-level <del> and <ins>, added and removed blocks whole. Inline CSS, no script, light and dark.

import fs from 'node:fs';
import { toPlainText } from '@portable-doc/text';
import { writeWords } from './shared.js';
import { shown } from './words.js';

/** Text from a doc or a file name, safe inside HTML text and attribute values. */
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// A field value as diff prints it: a string bare, anything else as JSON, an absent side as (none).
const value = (v) => (v === undefined ? '(none)' : typeof v === 'string' ? v : typeof v === 'number' && !Number.isFinite(v) ? String(v) : JSON.stringify(v));

// A block whole, as a reader sees it; a block the text writer has no words for shows as its JSON.
function wholeBlock(blk) {
  let text = '';
  try {
    text = toPlainText({ blocks: [blk] }).trim();
  } catch {
    // Not a block the text writer reads: the JSON below.
  }
  return text || JSON.stringify(blk, null, 2);
}

function fieldHtml(f) {
  const path = `<code class="path">${esc(f.path || '(value)')}</code>`;
  if (!f.words) return `<li>${path} <del>${esc(value(f.from))}</del> → <ins>${esc(value(f.to))}</ins></li>`;
  const words = f.words.map((w) => (w.op === '=' ? esc(w.text) : w.op === '-' ? `<del>${esc(w.text)}</del>` : `<ins>${esc(w.text)}</ins>`));
  return `<li>${path} <span class="text">${words.join('')}</span></li>`;
}

const SIGN = { added: '+', removed: '−', moved: '↕', changed: '~', doc: '~' };

/** One change as an <article>: its kind, type and id or position, then its fields, or the block whole. */
function changeHtml(c, a, b) {
  const at = c.kind === 'removed' ? c.from : c.to;
  const label = c.kind === 'doc' ? 'doc keys' : `${esc(c.type)} ${c.id === null ? `at [${at}]` : `<code>${esc(c.id)}</code>`}`;
  const where = c.kind === 'moved' ? ` <span class="where">moved [${c.from}] → [${c.to}]</span>` : '';
  const head = `<h3><span class="sign">${SIGN[c.kind]}</span> <span class="kind">${c.kind === 'doc' ? 'changed' : c.kind}</span> ${label}${where}</h3>`;
  let body = '';
  if (c.kind === 'added') body = `<pre class="whole"><ins>${esc(wholeBlock(b.blocks[c.to]))}</ins></pre>`;
  else if (c.kind === 'removed') body = `<pre class="whole"><del>${esc(wholeBlock(a.blocks[c.from]))}</del></pre>`;
  else if (c.fields.length) body = `<ul class="fields">${c.fields.map(fieldHtml).join('')}</ul>`;
  return `<article class="${c.kind}">\n${head}\n${body}\n</article>\n`;
}

/**
 * One doc's changes as a <section>: a heading naming the two sides (or `title`), its counts line,
 * then each change in doc order. `result` is a diffDocs result of `a` and `b`; without one, `note` alone.
 */
export function docSection({ title, counts, result, a, b, kind = 'changed' }) {
  const changes = result ? result.changes.map((c) => changeHtml(c, a, b)).join('') : '';
  return `<section class="doc ${kind}">\n<h2>${esc(shown(title))}</h2>\n<p class="counts">${esc(counts)}</p>\n${changes}</section>\n`;
}

const css = `
:root { color-scheme: light dark; --del: #ffebe9; --ins: #dafbe1; --del-text: #82071e; --ins-text: #116329; --line: #d0d7de; --muted: #59636e; }
@media (prefers-color-scheme: dark) {
  :root { --del: #4c1d1d; --ins: #12361e; --del-text: #ffc1bc; --ins-text: #aff5b4; --line: #3d444d; --muted: #9198a1; }
}
body { margin: 0; padding: 2rem 1rem; background: Canvas; color: CanvasText; font: 16px/1.5 system-ui, sans-serif; }
main { max-width: 52rem; margin: 0 auto; }
h1 { font-size: 1.4rem; margin: 0 0 .25rem; overflow-wrap: anywhere; }
h2 { font-size: 1.15rem; margin: 2rem 0 .25rem; overflow-wrap: anywhere; }
h3 { font-size: 1rem; font-weight: 600; margin: 0 0 .5rem; overflow-wrap: anywhere; }
.summary, .counts, .where { color: var(--muted); }
article { border: 1px solid var(--line); border-left-width: 4px; border-radius: 6px; padding: .75rem 1rem; margin: .75rem 0; }
article.added { border-left-color: var(--ins-text); }
article.removed { border-left-color: var(--del-text); }
.fields { list-style: none; margin: 0; padding: 0; }
.fields li { margin: .25rem 0; }
.path { color: var(--muted); margin-right: .5rem; }
.text, .whole { white-space: pre-wrap; overflow-wrap: anywhere; }
.whole { font: inherit; margin: 0; }
del { background: var(--del); color: var(--del-text); }
ins { background: var(--ins); color: var(--ins-text); text-decoration: none; }
`;

/** The whole page: a title, the summary line, then the sections. Loads nothing and runs no script. */
export const page = ({ title, summary, sections }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(shown(title))}</title>
<style>${css}</style>
</head>
<body>
<main>
<h1>${esc(shown(title))}</h1>
<p class="summary">${esc(summary)}</p>
${sections.join('')}</main>
</body>
</html>
`;

/** Write the page to `output` ("-" or none: stdout). Resolves to `code`, or 2 when the file cannot be written. */
export function writePage(html, output, io, code) {
  if (output === undefined || output === '-') return io.stdout(html), code;
  try {
    fs.writeFileSync(output, html);
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  return code;
}
