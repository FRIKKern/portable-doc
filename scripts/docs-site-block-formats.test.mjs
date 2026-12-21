// SPDX-License-Identifier: Apache-2.0
// Each block page's Formats section has one entry per text format in packages/cli/formats.js, in the
// table's order, each equal to a fresh run of that writer on the page's golden input; a format added to
// the table is in every section with no edit; a format that drops a word of the input is marked with it.
// The last test builds the site, which needs @portable-doc/react's build (npm run react:build).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { blockFormats, droppedWords, owedWords, writeBlockAs } from './lib/docs-block-formats.mjs';
import { textRows } from './lib/docs-formats.mjs';
import { FORMATS } from '../packages/cli/formats.js';
import { TEXT_FORMATS } from '../packages/cli/text-formats.js';
import { MIN_BLOCK_GOLDENS } from './lib/pack.mjs';

const goldenDir = path.join(import.meta.dirname, '..', 'goldens', 'blocks');
const goldens = fs.readdirSync(goldenDir).filter((file) => file.endsWith('.golden.json')).sort()
  .map((file) => [file.slice(0, -'.golden.json'.length), JSON.parse(fs.readFileSync(path.join(goldenDir, file), 'utf8')).input]);
const callout = goldens.find(([type]) => type === 'callout')[1];

const unescape = (html) => html.replaceAll('&quot;', '"').replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&');
/** The section's entries, name to the details element's inside, in page order. */
const entriesOf = (html) => new Map([...html.matchAll(/<details class="block-format" id="format-([^"]+)" open>([\s\S]*?)<\/details>/g)].map((m) => [m[1], m[2]]));

/** Every text row has one entry, in order, showing what a fresh run of its writer gives, marked when it drops words. */
function holdsEveryFormat(type, html, input, rows = textRows()) {
  const entries = entriesOf(html);
  assert.deepEqual([...entries.keys()], rows.map((row) => row.name), `${type}: one entry per text format, in the table's order`);
  for (const row of rows) {
    const inside = entries.get(row.name);
    const { text = '', error } = writeBlockAs(row, input);
    if (error !== undefined) assert.ok(inside.includes('The writer stops with an error'), `${type}: ${row.name} threw but the page does not say so`);
    else if (text === '') assert.ok(inside.includes('Writes nothing for this block.'), `${type}: ${row.name}`);
    else assert.equal(unescape(/<pre class="source"><code>([\s\S]*?)<\/code><\/pre>/.exec(inside)?.[1] ?? ''), text, `${type}: ${row.name} is not the writer's output`);
    const dropped = droppedWords(row, input, text);
    assert.equal(inside.includes('<span class="drops">'), dropped.length > 0, `${type}: ${row.name}'s drops mark`);
    for (const word of dropped) assert.ok(inside.includes(`<code>${word}</code>`), `${type}: ${row.name} drops ${word} unmarked`);
  }
}

test('the callout section has an entry for every text format in the table, each that writer\'s output for the callout golden', () => {
  assert.deepEqual(textRows().map((row) => row.name), TEXT_FORMATS.map((row) => row.name));
  assert.ok(TEXT_FORMATS.length >= 10);
  const html = blockFormats(callout);
  holdsEveryFormat('callout', html, callout);
  assert.equal(unescape(/id="format-markdown" open>[\s\S]*?<code>([\s\S]*?)<\/code>/.exec(html)[1]), TEXT_FORMATS[0].write({ blocks: [callout] }));
});

test('every golden\'s section holds every text format, each equal to a fresh run of its writer', () => {
  assert.ok(goldens.length >= MIN_BLOCK_GOLDENS, `${goldens.length} goldens`);
  for (const [type, input] of goldens) holdsEveryFormat(type, blockFormats(input), input);
});

test('a format added to the table is in every section with no edit', () => {
  const braille = { name: 'braille', label: 'Braille', file: ['brf', 'text/plain'], write: (doc) => `${JSON.stringify(doc.blocks)}\n` };
  const rows = textRows([...FORMATS, braille]);
  assert.equal(rows.at(-1), braille);
  for (const [type, input] of goldens) holdsEveryFormat(type, blockFormats(input, rows), input, rows);
});

test('a format that drops words is marked with them; settings and the type are not owed', () => {
  assert.deepEqual(owedWords(callout).sort(), ['Heads', 'This', 'a', 'body', 'callout', 'is', 'up', 'warning'].sort());
  const silent = { name: 'silent', file: ['txt', 'text/plain'], write: () => '' };
  const half = { name: 'half', file: ['txt', 'text/plain'], write: () => 'Heads up\n' };
  const broken = { name: 'broken', file: ['txt', 'text/plain'], write: () => { throw new Error('no <writer>\nsecond line'); } };
  const html = blockFormats(callout, [silent, half, broken]);
  const entries = entriesOf(html);
  assert.match(entries.get('silent'), /<span class="drops">drops .*<code>Heads<\/code>.*<\/span><\/summary><p>Writes nothing for this block\.<\/p>$/);
  assert.match(entries.get('half'), /<summary>half <span class="drops">drops <code>This<\/code>, <code>is<\/code>, <code>a<\/code>, <code>warning<\/code>, <code>callout<\/code>, <code>body<\/code><\/span><\/summary>/);
  assert.ok(!entries.get('half').includes('<code>Heads</code>') && !entries.get('half').includes('warn<'), 'kept words and the tone are not marked');
  assert.match(entries.get('broken'), /<p>The writer stops with an error: no &lt;writer&gt;<\/p>$/);
  assert.ok(!blockFormats(callout, [{ name: 'all', file: ['txt', 'text/plain'], write: (doc) => JSON.stringify(doc) }]).includes('class="drops"'));
});

test('the built site gives every block page with a golden the section, after the Renderers table, linking to the Formats page', async (t) => {
  const { generateDocsSite } = await import('./generate-docs-site.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-block-formats-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  assert.ok(fs.existsSync(path.join(out, 'formats.html')), 'the section links to formats.html');
  for (const [type, input] of goldens) {
    const page = fs.readFileSync(path.join(out, 'blocks', `${type}.html`), 'utf8');
    assert.ok(page.includes(blockFormats(input)), `${type}.html: no Formats section`);
    assert.ok(page.indexOf('<h2 id="formats">') > page.indexOf('<h2>Renderers</h2>'), `${type}.html: the section follows the Renderers table`);
    holdsEveryFormat(type, page, input);
  }
  const withGolden = new Set(goldens.map(([type]) => type));
  for (const file of fs.readdirSync(path.join(out, 'blocks'))) {
    if (!withGolden.has(file.replace(/\.html$/, ''))) assert.ok(!fs.readFileSync(path.join(out, 'blocks', file), 'utf8').includes('id="formats"'), `${file}: a section with no golden`);
  }
});
