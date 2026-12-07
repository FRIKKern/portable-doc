// SPDX-License-Identifier: Apache-2.0
// Every file is claimed by exactly one import format. Rows share endings (.xml for a feed, Confluence and
// DocBook; .txt for plain text and Zim; .json for Slack) and tell them apart by a root rule, so a new row
// could quietly take files another row read before. Each file row has a sample in
// fixtures/import-claims/<row id>.<one of its endings>; each sample must be claimed by its own row and by
// no other row's rule, whatever the order. A row with no sample fails by name, so a new row adds one.
// The zip formats are told by name alone, so their sample is the smallest zip there is, an empty one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { INPUT_FORMATS, endingOf, formatOf } from './import-formats.js';

const FOLDER = new URL('./fixtures/import-claims/', import.meta.url);
const FILES = INPUT_FORMATS.filter((row) => !row.folder);

/** The samples on disk, as { file, id, text }: `id` is the file name before its first dot. */
const samples = () =>
  fs.readdirSync(FOLDER).filter((file) => !file.startsWith('.')).sort().map((file) => ({ file, id: file.split('.')[0], text: fs.readFileSync(new URL(file, FOLDER), 'utf8') }));

/**
 * The rows of `rows` that claim `text` under `name`, whatever their order: the rows with its ending whose
 * root rule takes the text; when none does, the rows with its ending and no root rule (formatOf's fallback).
 */
function claimsOf(name, text, rows = FILES) {
  let s = String(name ?? '');
  if (s.endsWith('/') || s.endsWith('\\')) s = s.slice(0, -1);
  const slash = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  const base = (slash === -1 ? s : s.slice(slash + 1)).toLowerCase();
  const named = base ? rows.filter((row) => !row.folder && row.names?.includes(base)) : [];
  if (named.length) return named;
  const end = endingOf(name);
  const fits = rows.filter((row) => !row.folder && row.ends.includes(end));
  const rooted = fits.filter((row) => row.root && row.root(text, end));
  return rooted.length ? rooted : fits.filter((row) => !row.root);
}

/** What is wrong with the samples for `rows`, one line each: a row with no sample, a sample no row owns, a sample claimed by the wrong rows. */
function claimErrors(rows = FILES, files = samples()) {
  const errors = [];
  for (const row of rows.filter((r) => !r.folder)) {
    if (!files.some((s) => s.id === row.id)) errors.push(`${row.id}: no sample; add fixtures/import-claims/${row.id}.${row.ends[0]}`);
  }
  for (const sample of files) {
    const row = rows.find((r) => r.id === sample.id && !r.folder);
    if (!row) {
      errors.push(`${sample.file}: no file row has the id ${sample.id}`);
      continue;
    }
    if (!row.ends.includes(endingOf(sample.file))) {
      errors.push(`${sample.file}: .${endingOf(sample.file)} is not one of ${row.id}'s endings (${row.ends.join(', ')})`);
      continue;
    }
    const claims = claimsOf(sample.file, sample.text, rows).map((r) => r.id);
    if (claims.length !== 1 || claims[0] !== row.id) errors.push(`${sample.file}: claimed by ${claims.join(' and ') || 'no row'}, not by ${row.id} alone`);
    else if (formatOf(sample.file, sample.text, rows) !== row) errors.push(`${sample.file}: import's chooser picks ${formatOf(sample.file, sample.text, rows)?.id ?? 'no row'}, not ${row.id}`);
  }
  return errors;
}

test('every file row has a sample, and each sample is claimed by its own row and no other', () => {
  assert.ok(FILES.length >= 30, `${FILES.length} file rows`);
  assert.deepEqual(claimErrors(), []);
  // Each sample is read by the import it is claimed by, where that import reads text.
  for (const { file, id, text } of samples()) {
    const row = FILES.find((r) => r.id === id);
    if (row.read) assert.equal(row.read(text, { name: file }).failure, undefined, `${file}: ${row.id} cannot read its own sample`);
  }
});

test('a shared ending is told by its root: DocBook is not a feed or Confluence, a Zim page is not plain text', () => {
  const byId = Object.fromEntries(samples().map((s) => [s.id, s.text]));
  const rule = (id, text, end) => FILES.find((r) => r.id === id).root(text, end);
  assert.equal(rule('feed', byId.docbook, 'xml'), false);
  assert.equal(rule('confluence', byId.docbook, 'xml'), false);
  assert.deepEqual(claimsOf('guide.xml', byId.docbook).map((r) => r.id), ['docbook']);
  // DITA has its own ending; it never takes a .xml.
  assert.equal(formatOf('guide.dita', byId.docbook)?.id, 'dita');
  assert.equal(rule('docbook', byId.feed, 'xml'), false);
  assert.equal(rule('zim', byId.text, 'txt'), false);
  assert.equal(rule('slack', byId.canvas, 'json'), false);
});

test('a plain .json doc, a .txt with no header and a .xml with an unknown root go where they went', () => {
  const doc = JSON.stringify({ title: 'Packing list', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Pack water.' }] }] });
  // No row takes a doc's .json: import reads it as a Portable Doc, not as a Slack export.
  assert.deepEqual(claimsOf('doc.json', doc), []);
  assert.equal(formatOf('doc.json', doc), undefined);
  assert.equal(formatOf('notes.txt', 'Pack water before noon.\n')?.id, 'text');
  assert.deepEqual(claimsOf('notes.txt', 'Pack water before noon.\n').map((r) => r.id), ['text']);
  // A .xml no rooted row takes falls to Markdown (no row).
  assert.deepEqual(claimsOf('page.xml', '<?xml version="1.0"?>\n<recipe><step>Boil water.</step></recipe>\n'), []);
  assert.equal(formatOf('page.xml', '<?xml version="1.0"?>\n<recipe><step>Boil water.</step></recipe>\n'), undefined);
});

test('the check fails by name: a row with no sample, and a rule that takes another row\'s sample', () => {
  const all = samples();
  assert.deepEqual(claimErrors(FILES, all.filter((s) => s.id !== 'zim')), ['zim: no sample; add fixtures/import-claims/zim.txt']);
  // A Zim rule that takes any .txt claims the plain text sample, so both rows are named.
  const greedy = FILES.map((row) => (row.id === 'zim' ? { ...row, root: () => true } : row));
  assert.deepEqual(claimErrors(greedy, all), ['text.txt: claimed by zim, not by text alone']);
  // Two rooted rows that both take a sample are named together.
  const feedy = FILES.map((row) => (row.id === 'feed' ? { ...row, root: () => true } : row));
  assert.ok(claimErrors(feedy, all).includes('docbook.xml: claimed by feed and docbook, not by docbook alone'), claimErrors(feedy, all).join('\n'));
  assert.deepEqual(claimErrors(FILES, [...all, { file: 'nothing.txt', id: 'nothing', text: '' }]), ['nothing.txt: no file row has the id nothing']);
});
