// Every file is claimed by exactly one import format. Each row of the import formats table
// (import-formats.js) has a sample in fixtures/import-claims/, named <row id>.<ending>, and the
// chooser import uses (formatOf: the first row with the file's ending whose root rule takes its text)
// must give that sample to its own row. Order alone must not decide it: every other row with the
// same ending must refuse the sample too, so a new row that also takes .xml, .txt or .json files
// fails here by both rows' names instead of quietly taking files another row read before.
// A row with no sample fails by name; a row on an ending it shares needs a sample on that ending.
// The samples of zip formats (epub, docx, ...) are empty: those rows have no root rule, so the
// chooser tells them by their ending and never reads the bytes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { INPUT_FORMATS, formatOf } from './import-formats.js';

const DIR = new URL('./fixtures/import-claims/', import.meta.url);
const SAMPLES = fs.readdirSync(DIR).sort().map((file) => {
  const [, id, end] = /^(.+)\.([^.]+)$/.exec(file);
  return { file, id, end, text: fs.readFileSync(new URL(file, DIR), 'utf8') };
});

const takes = (row, end, text) => !row.folder && row.ends.includes(end) && (!row.root || row.root(text, end));

/** What is wrong with `rows` against `samples`, one plain line each; [] when every file has exactly one owner. */
function claimProblems(rows, samples) {
  const files = rows.filter((row) => !row.folder);
  const problems = [];
  for (const row of files) {
    const shared = row.ends.filter((end) => files.some((other) => other !== row && other.ends.includes(end)));
    for (const end of shared.length ? shared : row.ends.slice(0, 1)) {
      if (!samples.some((s) => s.id === row.id && s.end === end)) problems.push(`${row.id} has no sample: add fixtures/import-claims/${row.id}.${end}`);
    }
  }
  for (const { file, id, end, text } of samples) {
    const own = files.find((row) => row.id === id);
    if (!own) {
      problems.push(`${file}: no row is named ${id}`);
      continue;
    }
    if (!own.ends.includes(end)) {
      problems.push(`${file}: ${id} does not read .${end}`);
      continue;
    }
    const got = formatOf(file, text, rows);
    if (got !== own) problems.push(`${file} goes to ${got ? got.id : 'no row (Markdown)'}, not ${id}`);
    for (const other of files) {
      if (other !== own && takes(other, end, text)) problems.push(`${file}: ${other.id}'s rule takes it too, so ${id} and ${other.id} overlap on .${end}`);
    }
  }
  return problems;
}

test('every row has a sample, claimed by exactly that row and refused by every other row on its ending', () => {
  assert.deepEqual(claimProblems(INPUT_FORMATS, SAMPLES), []);
});

test('a DocBook .xml is refused by every other .xml row (feed, Confluence and any that lands)', () => {
  const docbook = SAMPLES.find((s) => s.file === 'docbook.xml');
  const others = INPUT_FORMATS.filter((row) => row.id !== 'docbook' && row.ends.includes('xml'));
  assert.ok(others.some((row) => row.id === 'feed'), 'the feed row reads .xml');
  for (const row of others) assert.equal(takes(row, 'xml', docbook.text), false, `${row.id} takes a DocBook .xml`);
  assert.equal(formatOf('book.xml', docbook.text)?.id, 'docbook');
});

test('the files with no special header go where they go today', () => {
  assert.equal(formatOf('note.txt', 'A line.\n\nAnother line.\n')?.id, 'text');
  // A plain .json doc and an .xml with an unknown root are no row's: import reads them as it always has.
  const valid = new URL('../../fixtures/valid/', import.meta.url);
  const doc = fs.readFileSync(new URL(fs.readdirSync(valid).sort().find((f) => f.endsWith('.json')), valid), 'utf8');
  assert.equal(formatOf('doc.json', doc), undefined);
  assert.equal(formatOf('data.xml', '<?xml version="1.0"?>\n<inventory><item>One</item></inventory>\n'), undefined);
});

test('a row whose sample is missing fails by its name', () => {
  const problems = claimProblems(INPUT_FORMATS, SAMPLES.filter((s) => s.id !== 'docbook'));
  assert.deepEqual(problems, ['docbook has no sample: add fixtures/import-claims/docbook.xml']);
});

test('a new row whose rule takes any .txt fails naming both rows, before or after the text row', () => {
  const zim = { id: 'zim', name: 'Zim wiki page', ends: ['zim', 'txt'], root: () => true, read: () => ({}) };
  const zimSample = { file: 'zim.txt', id: 'zim', end: 'txt', text: 'Content-Type: text/x-zim-wiki\n\n====== A page ======\n' };
  const at = INPUT_FORMATS.findIndex((row) => row.id === 'text');
  for (const rows of [[...INPUT_FORMATS.slice(0, at + 1), zim, ...INPUT_FORMATS.slice(at + 1)], [...INPUT_FORMATS.slice(0, at), zim, ...INPUT_FORMATS.slice(at)]]) {
    const problems = claimProblems(rows, [...SAMPLES, zimSample]);
    assert.ok(problems.some((line) => line.includes('text') && line.includes('zim') && line.includes('overlap')), problems.join('\n'));
  }
});
