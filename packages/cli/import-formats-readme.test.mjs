// SPDX-License-Identifier: Apache-2.0
// packages/text/README.md's import formats table is written from the format files. A pull request that
// adds a format file leaves the README alone (the housekeeping job adds the row on main), so the table
// may lag by whole formats, never by a changed or a removed one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { FILE, block, listed, parts, readme } from './import-formats-readme.mjs';
import { INPUT_FORMATS } from './import-formats.js';

const inside = parts(fs.readFileSync(FILE, 'utf8')).inside;

test("the README's import formats table is what node packages/cli/import-formats-readme.mjs writes, but for formats added since", () => {
  const ids = listed(inside);
  const files = new Set(INPUT_FORMATS.map((row) => row.id));
  assert.deepEqual(ids.filter((id) => !files.has(id)), [], 'the README lists formats with no file: run node packages/cli/import-formats-readme.mjs');
  assert.equal(inside, block(INPUT_FORMATS.filter((row) => ids.includes(row.id))), 'stale: run node packages/cli/import-formats-readme.mjs');
});

test('a format file added since is a row of the table the generator writes, at its place', () => {
  const dummy = { order: 15, id: 'dummy', name: 'Dummy note', ends: ['dummy', 'dmy'], text: true, browser: true, read: () => ({}) };
  const rows = [...INPUT_FORMATS, dummy].sort((a, b) => a.order - b.order);
  const written = parts(readme(fs.readFileSync(FILE, 'utf8'), rows)).inside;
  assert.deepEqual(listed(written), rows.map((row) => row.id));
  assert.match(written, /^\| `dummy` \| Dummy note \| `\.dummy`, `\.dmy` \| `formats\/dummy\.js` \| yes \|$/m);
  assert.match(written, /^\| `notion` \| Notion export folder \| a folder \| `\.\.\/cli\/import-formats\/notion\.js` \| no \|$/m);
});
