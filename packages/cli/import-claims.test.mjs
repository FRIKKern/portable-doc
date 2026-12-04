// SPDX-License-Identifier: Apache-2.0
// Every file is claimed by exactly one import format. Each file row of the import formats table
// (import-formats.js) has a sample in fixtures/import-claims/, named <row id>.<ending>. The chooser
// import uses (formatOf) must give each sample its own row, and no other row on that ending may claim
// it: a root rule that takes another row's sample, or two rows on one ending with no root rule between
// them, fails naming both rows. So a new row that sniffs a shared ending (.xml, .txt, .json) cannot
// silently take files another row read before, and a new row without a sample fails by name.
// The binary rows' samples (a zip, a folder bundle) are empty: the chooser tells them by ending alone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { INPUT_FORMATS, endingOf, formatOf } from './import-formats.js';

const folder = new URL('../../fixtures/import-claims/', import.meta.url);
const SAMPLES = fs.readdirSync(folder).sort().map((name) => ({ name, text: fs.readFileSync(new URL(name, folder), 'utf8') }));

/** What is wrong with `rows` against `samples` ({ name, text }), one line each naming the rows; [] when every file is claimed by exactly its own row. */
function claimErrors(rows, samples) {
  const files = rows.filter((row) => !row.folder);
  const errors = [];
  for (const row of files) if (!samples.some(({ name }) => name.startsWith(`${row.id}.`) && row.ends.includes(endingOf(name)))) errors.push(`${row.id}: no sample; add fixtures/import-claims/${row.id}.${row.ends[0]}`);
  for (const { name, text } of samples) {
    const end = endingOf(name);
    const own = files.find((row) => `${row.id}.${end}` === name && row.ends.includes(end));
    if (!own) {
      errors.push(`${name}: no file row has this id and ending`);
      continue;
    }
    const chosen = formatOf(name, text, rows);
    if (chosen !== own) errors.push(`${name}: import gives it to ${chosen?.id ?? 'Markdown (no row)'}, not ${own.id}`);
    if (own.root && !own.root(text, end)) errors.push(`${name}: ${own.id}'s own rule does not take it`);
    for (const other of files) {
      if (other === own || !other.ends.includes(end)) continue;
      // Had `other` come first: its root rule would take the file, or neither row has a rule to tell them apart.
      if (other.root ? other.root(text, end) : !own.root) errors.push(`${name}: claimed by ${own.id} and by ${other.id}`);
    }
  }
  return errors;
}

test('every file row has a sample, claimed by exactly its own row and by no other row on its ending', () => {
  assert.ok(SAMPLES.length >= 30, `${SAMPLES.length} samples`);
  assert.deepEqual(claimErrors(INPUT_FORMATS, SAMPLES), []);
});

test('a DocBook .xml is not claimed by the feed or Confluence rule, and each .xml sample goes to its own row', () => {
  const xml = SAMPLES.filter(({ name }) => endingOf(name) === 'xml');
  assert.deepEqual(xml.map(({ name }) => name), ['confluence.xml', 'docbook.xml', 'feed.xml']);
  const docbook = xml.find(({ name }) => name === 'docbook.xml').text;
  for (const row of INPUT_FORMATS.filter((r) => r.root && r.ends.includes('xml') && r.id !== 'docbook')) assert.equal(row.root(docbook, 'xml'), false, row.id);
  for (const { name, text } of xml) assert.equal(formatOf(name, text)?.id, name.replace(/\.xml$/, ''));
});

test('a plain .json PortableDoc, a .txt with no header and an .xml with an unknown root go where they go today', () => {
  const doc = JSON.stringify({ title: 'Packing list', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Pack water.' }] }] });
  assert.equal(formatOf('trip.json', doc), undefined);
  assert.equal(formatOf('notes.txt', 'Packing list\n\nPack water.\n')?.id, 'text');
  assert.equal(formatOf('notes.txt', '')?.id, 'text');
  assert.equal(formatOf('page.xml', '<?xml version="1.0"?>\n<inventory><item>water</item></inventory>\n'), undefined);
});

test('a row without a sample fails by name, and a rule that takes another row\'s files fails naming both rows', () => {
  assert.deepEqual(claimErrors(INPUT_FORMATS, SAMPLES.filter(({ name }) => name !== 'zim.txt')), ['zim: no sample; add fixtures/import-claims/zim.txt']);
  const greedy = INPUT_FORMATS.map((row) => (row.id === 'zim' ? { ...row, root: () => true } : row));
  assert.deepEqual(claimErrors(greedy, SAMPLES), ['text.txt: import gives it to zim, not text', 'text.txt: claimed by text and by zim']);
  // A second row on .txt with no root rule: neither can tell the other's files apart.
  const twin = [...INPUT_FORMATS, { id: 'twin', name: 'Twin note', ends: ['txt'], read: () => ({ doc: { blocks: [] }, notices: [] }) }];
  assert.deepEqual(claimErrors(twin, [...SAMPLES, { name: 'twin.txt', text: 'Pack water.\n' }]), [
    'text.txt: claimed by text and by twin',
    'twin.txt: import gives it to text, not twin',
    'twin.txt: claimed by twin and by text',
  ]);
  assert.deepEqual(claimErrors([...INPUT_FORMATS, { id: 'stray', name: 'Stray', ends: ['stray'], read: () => null }], SAMPLES), ['stray: no sample; add fixtures/import-claims/stray.stray']);
});
