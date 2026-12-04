// SPDX-License-Identifier: Apache-2.0
// Every file is claimed by exactly one import format. fixtures/import-claims/ holds one sample per file row
// of import's table (import-formats.js), named <row id>.<ending>. Each goes through formatOf, the chooser
// import uses, and must be its own row's, and still its own row's with any other row of that ending moved
// first, so a new row whose root rule overlaps an old row's (more rows share .xml, .txt and .json as they
// land) fails by name, and a row with no sample fails by name too.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { INPUT_FORMATS, endingOf, formatOf } from './import-formats.js';

const DIR = new URL('./fixtures/import-claims/', import.meta.url);
const SAMPLES = fs.readdirSync(DIR).sort().map((file) => [file, fs.readFileSync(new URL(file, DIR), 'utf8')]);
const sample = (file) => SAMPLES.find(([name]) => name === file)[1];

/** What is wrong with `rows` against `samples` ([file, text] pairs), one line each, naming the rows; [] when each file row has a sample that row alone claims. */
function claimProblems(rows, samples) {
  const files = rows.filter((row) => !row.folder);
  const out = files.filter((row) => !samples.some(([file]) => file.slice(0, file.lastIndexOf('.')) === row.id)).map((row) => `${row.id}: no sample in fixtures/import-claims/ (add ${row.id}.${row.ends[0]})`);
  for (const [file, text] of samples) {
    const own = file.slice(0, file.lastIndexOf('.'));
    const end = endingOf(file);
    const row = files.find((r) => r.id === own);
    if (!row?.ends.includes(end)) {
      out.push(`${file}: no file row ${own} reads .${end}`);
      continue;
    }
    const picked = formatOf(file, text, rows);
    if (picked !== row) out.push(`${file}: import picks ${picked?.id ?? 'Markdown'}, not ${own}`);
    for (const other of files.filter((r) => r !== row && r !== picked && r.ends.includes(end))) {
      const first = formatOf(file, text, [other, ...rows.filter((r) => r !== other)]);
      if (first === other) out.push(`${file}: ${other.id} takes it when its row comes first, not ${own}`);
    }
  }
  return out;
}

test('every file row has a sample, claimed by its own row and by no other row of its ending, whatever the order', () => {
  assert.deepEqual(claimProblems(INPUT_FORMATS, SAMPLES), []);
  const shared = ['xml', 'txt'].map((end) => SAMPLES.filter(([file]) => endingOf(file) === end).map(([file]) => file));
  assert.deepEqual(shared, [['confluence.xml', 'docbook.xml', 'feed.xml'], ['text.txt', 'zim.txt']]);
});

test('a DocBook .xml is not claimed by the feed, Confluence or DITA rule, even first', () => {
  for (const id of ['feed', 'confluence', 'dita']) {
    const row = INPUT_FORMATS.find((r) => r.id === id);
    assert.equal(formatOf('docbook.xml', sample('docbook.xml'), [row, ...INPUT_FORMATS.filter((r) => r !== row)])?.id, 'docbook', id);
  }
});

test('a plain .json doc, a .txt with no header and an .xml with an unknown root go where they go today', () => {
  assert.equal(formatOf('doc.json', '{ "title": "Packing list", "blocks": [] }\n'), undefined);
  assert.equal(formatOf('notes.txt', 'Packing list\n\nBring water and a map.\n')?.id, 'text');
  assert.equal(formatOf('data/pages/trip/list.txt', 'Packing list\n')?.id, 'text');
  assert.equal(formatOf('page.xml', '<?xml version="1.0"?>\n<catalog><book/></catalog>\n'), undefined);
});

test('a row with no sample, a sample no row reads, and a rule that takes another row\'s file each fail by name', () => {
  assert.deepEqual(claimProblems(INPUT_FORMATS, SAMPLES.filter(([file]) => file !== 'opml.opml')), ['opml: no sample in fixtures/import-claims/ (add opml.opml)']);
  assert.deepEqual(claimProblems(INPUT_FORMATS, [...SAMPLES, ['opml.xml', sample('opml.opml')]]), ['opml.xml: no file row opml reads .xml']);
  const anyTxt = INPUT_FORMATS.map((row) => (row.id === 'zim' ? { ...row, root: () => true } : row));
  assert.deepEqual(claimProblems(anyTxt, SAMPLES), ['text.txt: import picks zim, not text']);
  const bareXml = INPUT_FORMATS.map((row) => (row.id === 'confluence' ? { ...row, root: () => true } : row));
  assert.deepEqual(claimProblems(bareXml, SAMPLES), ['docbook.xml: import picks confluence, not docbook', 'feed.xml: confluence takes it when its row comes first, not feed']);
});
