// SPDX-License-Identifier: Apache-2.0
// The Formats page lists every row of packages/cli/formats.js and of import's table, so a new format is
// on it with no edit; each text format's sample equals that writer's output for the sample doc; the
// header and the Command line page link to it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { generateDocsSite } from './generate-docs-site.mjs';
import { SAMPLE_DOC, endingOf, formatsBody, inputId, playgroundOpens, textRows } from './lib/docs-formats.mjs';
import { IMPORT_FORMATS, TEXT_ENDINGS } from '../packages/cli/commands/import.js';
import { FORMATS } from '../packages/cli/formats.js';
import { TEXT_FORMATS } from '../packages/cli/text-formats.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-formats-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const unescape = (html) => html.replaceAll('&quot;', '"').replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&');
const out = path.join(tmp, 'site');
generateDocsSite(out);
const html = fs.readFileSync(path.join(out, 'formats.html'), 'utf8');

test('the Formats page has a row for every output format and every import format', () => {
  assert.ok(FORMATS.length > 10 && IMPORT_FORMATS.length > 10);
  for (const row of FORMATS) {
    const cells = new RegExp(`<tr id="out-${row.name}">([\\s\\S]*?)</tr>`).exec(html)?.[1];
    assert.ok(cells, `formats.html: no row for ${row.name}`);
    assert.ok(cells.includes(`<code>.${endingOf(row)}</code>`), `${row.name}: ending not shown`);
    for (const flag of row.flags) assert.ok(cells.includes(`<code>${flag}</code>`), `${row.name}: flag ${flag} not shown`);
    for (const option of row.options) assert.ok(cells.includes(`<code>${option}</code>`), `${row.name}: option ${option} not shown`);
  }
  for (const row of IMPORT_FORMATS) {
    const cells = new RegExp(`<tr id="in-${inputId(row)}">([\\s\\S]*?)</tr>`).exec(html)?.[1];
    assert.ok(cells, `formats.html: no row for ${row.name}`);
    for (const end of row.ends) assert.ok(cells.includes(`<code>.${end}</code>`), `${row.name}: .${end} not shown`);
    assert.ok(cells.endsWith(`<td>${playgroundOpens(row.ends)}</td>`), `${row.name}: playground column`);
  }
  assert.equal(html.match(/<tr id="out-/g).length, FORMATS.length);
  assert.equal(html.match(/<tr id="in-/g).length, IMPORT_FORMATS.length);
});

test('a row added to either table is on the page with no edit, and an output row with no ending fails naming it', () => {
  const body = formatsBody([...FORMATS, { name: 'braille', about: 'braille', ending: 'brf', flags: ['--cells'], options: [] }], [...IMPORT_FORMATS, { name: 'Troff', ends: ['roff'] }]);
  assert.match(body, /<tr id="out-braille">.*?<code>\.brf<\/code>.*?<code>--cells<\/code>/);
  assert.match(body, /<tr id="in-roff"><td>Troff<\/td><td><code>\.roff<\/code><\/td><td>no<\/td><\/tr>/);
  assert.throws(() => formatsBody([{ name: 'braille', about: 'braille', flags: [], options: [] }], []), /formats\.js: braille has no file ending/);
});

test("each text format's sample equals that writer's output for the sample doc", () => {
  const rows = textRows();
  assert.deepEqual(rows.map((row) => row.name), TEXT_FORMATS.map((row) => row.name));
  for (const row of rows) {
    const shown = new RegExp(`<section class="format-sample" id="sample-${row.name}">[\\s\\S]*?<pre class="source"><code>([\\s\\S]*?)</code></pre>`).exec(html)?.[1];
    assert.ok(shown !== undefined, `formats.html: no sample for ${row.name}`);
    const fresh = row.write(structuredClone(SAMPLE_DOC));
    assert.ok(fresh.length > 0, `${row.name}: empty sample`);
    assert.equal(unescape(shown), fresh, `${row.name}: the sample shown is not the writer's output`);
  }
});

test('the import table is what import tells text files by', () => {
  assert.deepEqual(TEXT_ENDINGS, IMPORT_FORMATS.filter((row) => row.text).flatMap((row) => row.ends.map((end) => `.${end}`)));
  assert.ok(TEXT_ENDINGS.includes('.md') && TEXT_ENDINGS.includes('.rst') && !TEXT_ENDINGS.includes('.docx'));
});

test('the header on every page and the Command line page link to the Formats page, and the manifest lists it', () => {
  for (const file of ['index.html', 'cli.html', 'formats.html']) {
    assert.match(fs.readFileSync(path.join(out, file), 'utf8'), /<nav>.*<a href="mcp\.html">MCP server<\/a><a href="formats\.html">Formats<\/a>/, `${file}: nav misses Formats`);
  }
  assert.match(fs.readFileSync(path.join(out, 'cli.html'), 'utf8'), /<main>[\s\S]*<p class="lede"><a href="formats\.html">Formats<\/a>/);
  const manifest = JSON.parse(fs.readFileSync(path.join(out, 'build-manifest.json'), 'utf8'));
  assert.deepEqual(manifest.formats, { page: 'formats.html', outputs: FORMATS.map((row) => row.name), inputs: IMPORT_FORMATS.map((row) => row.name) });
});
