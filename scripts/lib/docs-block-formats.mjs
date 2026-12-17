// SPDX-License-Identifier: Apache-2.0
// A block page's Formats section: the block's golden input as every text format in packages/cli/formats.js
// writes it (textRows, the rows the Formats page shows samples of), run at build time, side by side. A row
// added to the table is on every block page with no edit here. A format that drops a word of the input is
// marked with the words, found by the word test's rule (packages/text/writers-keep-words.test.mjs): every
// word of each string field, but a node's type, a field the schema gives as a const or enum, and the
// settings and addresses that test excuses.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBlockSchema } from '../../packages/validate/spec-schema.js';
import { textRows } from './docs-formats.mjs';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const { blocks, aliases } = readBlockSchema(path.join(root, 'spec')).definitions;
const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];

// The word test's LISTED rows for the readable writers (a setting, a name or a reference), and those for
// HTML that the email body shares (math written as math, an address in an attribute); plain text writes math as math too.
const SETTINGS = ['tone', 'verdict', 'lang', 'kind', 'align', 'mode', 'role', 'id', 'source', 'sourceDefault', 'posterAt', 'style'];
const EXCUSED = { text: ['tex'], email: ['tex', 'href', 'src'] };

/** True when the schema gives `key` of a node typed `owner` as a const or an enum: a label, not words. */
function isEnum(owner, key) {
  const prop = (blocks[owner] ?? aliases[owner])?.properties?.[key];
  return Boolean(prop && (prop.const !== undefined || prop.enum || prop.anyOf?.some((a) => a.enum)));
}

/** The words a writer owes for `input`: those of each string field the word test reads, once each. */
export function owedWords(input, format = '') {
  const skip = new Set(['type', '_type', ...SETTINGS, ...(EXCUSED[format] ?? [])]);
  const out = new Set();
  const visit = (x, key, owner) => {
    if (typeof x === 'string') {
      if (!skip.has(key) && !isEnum(owner, key)) for (const w of wordsIn(x)) out.add(w);
    } else if (Array.isArray(x)) x.forEach((y) => visit(y, key, owner));
    else if (x && typeof x === 'object') for (const k of Object.keys(x)) visit(x[k], k, x.type);
  };
  visit(input, '', null);
  return [...out];
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
/** An HTML body's text, its images' alt text too, as the word test reads HTML. */
const htmlText = (html) => html
  .replace(/<[^>]*\balt="([^"]*)"[^>]*>/g, ' $1 ')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ENTITIES[e]);

/** The words of `input` that `row`'s output `text` does not hold. */
export function droppedWords(row, input, text) {
  const written = new Set(wordsIn(row.name === 'email' ? htmlText(text) : text));
  return owedWords(input, row.name).filter((w) => !written.has(w));
}

/** One block as a one-block doc, written by `row`: { text } or, when the writer throws, { error }. */
export function writeBlockAs(row, input) {
  try {
    return { text: String(row.write({ blocks: [structuredClone(input)] })) };
  } catch (error) {
    return { error: String(error?.message ?? error).split('\n')[0] };
  }
}

/** The section's style, for the page's head. */
export const blockFormatsCss = '<style>.block-formats { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 10px; align-items: start; } .block-format summary { cursor: pointer; font-weight: 650; } .block-format .drops { font-weight: 400; color: #a33a1f; } .block-format pre { margin: 6px 0 0; } @media (prefers-color-scheme: dark) { .block-format .drops { color: #ffb4a3; } }</style>';

/** The section: one open details element per text format, in the table's order. */
export function blockFormats(input, rows = textRows()) {
  const entries = rows.map((row) => {
    const { text = '', error } = writeBlockAs(row, input);
    const dropped = droppedWords(row, input, text);
    const mark = dropped.length ? ` <span class="drops">drops ${dropped.map((w) => `<code>${escapeHtml(w)}</code>`).join(', ')}</span>` : '';
    const shown = error !== undefined
      ? `<p>The writer stops with an error: ${escapeHtml(error)}</p>`
      : text === '' ? '<p>Writes nothing for this block.</p>' : `<pre class="source"><code>${escapeHtml(text)}</code></pre>`;
    return `<details class="block-format" id="format-${escapeHtml(row.name)}" open><summary>${escapeHtml(row.label ?? row.name)}${mark}</summary>${shown}</details>`;
  }).join('');
  return `<h2 id="formats">Formats</h2><p>The input above as each text format in <a href="../formats.html">the formats table</a> writes it, run when this site was built. One marked <em>drops</em> leaves out those words of the input.</p><div class="block-formats">${entries}</div>`;
}
