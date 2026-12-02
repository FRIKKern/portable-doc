// SPDX-License-Identifier: Apache-2.0
// import reads an AsciiDoc page (.adoc or .asciidoc) into a doc that passes validate.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-adoc-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const GUIDE = `= Guide
:author: Ada

== Setup

* one
* two

[source,sh]
----
ls
----

NOTE: Read first.

include::other.adoc[]
`;

test('import guide.adoc -o writes a doc with its title, meta and blocks that passes validate, and names what it kept as text', async () => {
  const file = path.join(tmp, 'guide.adoc');
  fs.writeFileSync(file, GUIDE);
  const out = path.join(tmp, 'guide.json');
  const r = await call(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /guide\.adoc:16: asciidoc_kept_as_text at \/blocks\/4: kept as text: the import does not read include::/);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Guide');
  assert.deepEqual(doc.meta, { author: 'Ada' });
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'list', 'code', 'callout', 'paragraph']);
  const v = validate(doc);
  assert.ok(v.ok, JSON.stringify(v.errors));
});
