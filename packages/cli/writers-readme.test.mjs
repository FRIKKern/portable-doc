// SPDX-License-Identifier: Apache-2.0
// packages/text/README.md's render formats table is written from the writer files. A pull request that
// adds a writer file leaves the README alone (the housekeeping job adds the row on main), so the table
// may lag by whole formats, never by a changed or a removed one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { FORMATS } from './formats.js';
import { FILE, block, listed, parts, readme } from './writers-readme.mjs';

const inside = parts(fs.readFileSync(FILE, 'utf8')).inside;

test("the README's render formats table is what node packages/cli/writers-readme.mjs writes, but for formats added since", () => {
  const names = listed(inside);
  const files = new Set(FORMATS.map((row) => row.name));
  assert.deepEqual(names.filter((name) => !files.has(name)), [], 'the README lists formats with no writer file: run node packages/cli/writers-readme.mjs');
  assert.equal(inside, block(FORMATS.filter((row) => names.includes(row.name))), 'stale: run node packages/cli/writers-readme.mjs');
});

test('a writer file added since is a row of the table the generator writes, at its place', () => {
  const dummy = { name: 'dummy', writer: '@portable-doc/text toDummy', about: 'a dummy | note', key: 'dummy', ending: 'dmy', mcp: true, options: [], flags: [], write: () => '' };
  const rows = [FORMATS[0], dummy, ...FORMATS.slice(1)];
  const written = parts(readme(fs.readFileSync(FILE, 'utf8'), rows)).inside;
  assert.deepEqual(listed(written), rows.map((row) => row.name));
  assert.match(written, /^\| `dummy` \| a dummy \\\| note \| `\.dmy` \| `writers\/dummy\.js` \| no \| yes \|$/m);
  assert.match(written, /^\| `docx` \| a Word file \| `\.docx` \| `\.\.\/cli\/render-formats\/docx\.js` \| no \| yes \|$/m);
  assert.match(written, /^\| `markdown` \| Markdown \| `\.md` \| `writers\/markdown\.js` \| Markdown \| yes \|$/m);
});
