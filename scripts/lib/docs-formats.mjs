// SPDX-License-Identifier: Apache-2.0
// The docs site's Formats page: every output format from packages/cli/formats.js (its ending, whether
// it is a binary file, whether MCP render takes it, its flags and MCP options) and every input format
// from import's table (its endings, whether the playground opens it, from scripts/playground/file-types.js),
// then each text format's writing of the paragraph golden, computed at build time, never pasted. A row
// added to either table is on the page with no edit here; an output row with no ending fails the build.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IMPORT_FORMATS } from '../../packages/cli/commands/import.js';
import { FORMATS } from '../../packages/cli/formats.js';
import { fileTypeOf } from '../playground/file-types.js';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');
const codes = (words) => (words.length ? words.map((word) => `<code>${escapeHtml(word)}</code>`).join(' ') : 'none');

/** The sample doc: the paragraph golden's block, alone. */
export const SAMPLE_DOC = { blocks: [JSON.parse(fs.readFileSync(path.join(root, 'goldens', 'blocks', 'paragraph.golden.json'), 'utf8')).input] };

/** A row's file ending: its `ending`, else a text row's download ending; none fails the build naming it. */
export function endingOf(row) {
  const ending = row.ending ?? row.file?.[0];
  if (!ending) throw new Error(`packages/cli/formats.js: ${row.name} has no file ending`);
  return ending;
}

/** The rows written as one text file: those with a `file` (text-formats.js), whose writer gives a string. */
export const textRows = (rows = FORMATS) => rows.filter((row) => row.file && typeof row.write === 'function');

/** A sample as the page shows it: the writer's output for SAMPLE_DOC. */
export const sampleOf = (row) => row.write(structuredClone(SAMPLE_DOC));

/** Which of an import row's endings the playground opens: 'yes', 'no', or the ones it opens. */
export function playgroundOpens(ends) {
  const opened = ends.filter((end) => { const type = fileTypeOf(`file.${end}`); return type && !type.cli; });
  return opened.length === ends.length ? 'yes' : opened.length === 0 ? 'no' : opened.map((end) => `.${end}`).join(', ');
}

/** An input row's anchor on the page: its first ending, or its id when an earlier row has that ending first (a Zim page's .txt). */
export const inputId = (row, inputs = IMPORT_FORMATS) => (inputs.find((other) => other.ends[0] === row.ends[0]) === row ? row.ends[0] : row.id);

/** The page's body. */
export function formatsBody(outputs = FORMATS, inputs = IMPORT_FORMATS) {
  const out = outputs.map((row) => `<tr id="out-${escapeHtml(row.name)}"><td><code>${escapeHtml(row.name)}</code></td><td>${escapeHtml(row.about)}</td><td><code>.${escapeHtml(endingOf(row))}</code></td><td>${row.binary ? 'yes' : 'no'}</td><td>${row.mcp ? 'yes' : 'no'}</td><td>${codes(row.flags)}</td><td>${codes(row.options)}</td></tr>`).join('');
  const into = inputs.map((row) => `<tr id="in-${escapeHtml(inputId(row, inputs))}"><td>${escapeHtml(row.name)}</td><td>${codes(row.ends.map((end) => `.${end}`))}</td><td>${escapeHtml(playgroundOpens(row.ends))}</td></tr>`).join('');
  const samples = textRows(outputs).map((row) => `<section class="format-sample" id="sample-${escapeHtml(row.name)}"><h3>${escapeHtml(row.label ?? row.name)}</h3><pre class="source"><code>${escapeHtml(sampleOf(row))}</code></pre></section>`).join('');
  return `<h1>Formats</h1><p class="lede">Every format <code>portable-doc</code> writes and reads, from the tables the command line itself runs on: <code>packages/cli/formats.js</code> and import's table.</p>`
    + `<h2 id="outputs">Writes</h2><p><code>portable-doc render --format &lt;name&gt;</code>; MCP render takes the same names where it says yes. A binary format needs <code>-o</code>.</p>`
    + `<table><thead><tr><th>Name</th><th>What</th><th>Ending</th><th>Binary</th><th>MCP render</th><th>Flags</th><th>MCP options</th></tr></thead><tbody>${out}</tbody></table>`
    + `<h2 id="inputs">Reads</h2><p><code>portable-doc import &lt;file&gt;</code> tells the format by the file's ending; any other file reads as Markdown.</p>`
    + `<table><thead><tr><th>Format</th><th>Endings</th><th>Playground opens it</th></tr></thead><tbody>${into}</tbody></table>`
    + `<h2 id="samples">Samples</h2><p>The paragraph golden as each text format writes it.</p>${samples}`;
}

/** Write formats.html; its build manifest entry. */
export function writeFormats(staging, page, stamp) {
  fs.writeFileSync(path.join(staging, 'formats.html'), page('Formats', stamp, formatsBody()));
  return { page: 'formats.html', outputs: FORMATS.map((row) => row.name), inputs: IMPORT_FORMATS.map((row) => row.name) };
}
