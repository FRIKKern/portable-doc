// SPDX-License-Identifier: Apache-2.0
// diff --html's sections: one doc's changes as HTML, each added, removed, moved and changed block in
// doc order, changed text with word-level <del> and <ins>. Nothing Node-only, so the playground's
// Compare with… bundles the same rendering (scripts/playground/compare.js); diff-html.js wraps it in the page.

import { toPlainText } from '@portable-doc/text';
import { shown } from './shown.js';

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

/** The non-zero counts of a diffDocs summary as one line, "2 added, 1 changed", or "no changes". */
export function countsLine(s) {
  const parts = ['added', 'removed', 'moved', 'changed'].filter((k) => s[k]).map((k) => `${s[k]} ${k}`);
  if (s.doc) parts.push('doc keys changed');
  return parts.join(', ') || 'no changes';
}
