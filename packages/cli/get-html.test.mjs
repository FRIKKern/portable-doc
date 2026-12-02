import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: root, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-get-html-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const file = path.join(tmp, 'harbour.json');
fs.writeFileSync(
  file,
  JSON.stringify({
    blocks: [
      { type: 'heading', id: 'intro', level: 2, text: 'Harbour notes' },
      { type: 'paragraph', id: 'tide', text: 'The tide turns at noon.' },
      { type: 'callout', id: 'note', slots: { body: [{ type: 'paragraph', id: 'inside', text: 'Bring fuel.' }] } },
    ],
  }),
);

test('get --format html prints one callout as the React renderer writes it', () => {
  const r = run(['get', file, 'note', '--format', 'html']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /bp-callout/);
  assert.match(r.stdout, /Bring fuel\./);
  assert.doesNotMatch(r.stdout, /Harbour notes|The tide turns/, 'only the one block');
});

test('get --format html of a heading prints its <h2', () => {
  const r = run(['get', file, 'intro', '--format', 'html']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<h2[ >]/);
  assert.match(r.stdout, /Harbour notes/);
  assert.doesNotMatch(r.stdout, /The tide turns/);
});

test('get --format pdf exits 2 naming html among the formats', () => {
  const r = run(['get', file, 'intro', '--format', 'pdf']);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /json, markdown, text, html or csv/);
});
