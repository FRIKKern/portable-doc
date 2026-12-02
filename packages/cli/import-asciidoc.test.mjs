// SPDX-License-Identifier: Apache-2.0
// import reads an AsciiDoc file (.adoc or .asciidoc) into a doc that passes validate.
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

const GUIDE = '= Guide\n:version: 2\n\n== Install {version}\n\n* one\n** two\n\n[source,sh]\n----\nmake\n----\n\nTIP: Read the https://example.com[docs].\n\nifdef::env-site[]\n';

test('import guide.adoc -o writes a valid doc with its title, meta and blocks, and names what it kept as text', async () => {
  for (const name of ['guide.adoc', 'guide.asciidoc']) {
    const file = path.join(tmp, name);
    fs.writeFileSync(file, GUIDE);
    const out = path.join(tmp, `${name}.json`);
    const r = await call(['import', file, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /asciidoc_kept_as_text at \/blocks\/4/);
    const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(doc.title, 'Guide');
    assert.deepEqual(doc.meta, { version: '2' });
    assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'list', 'code', 'callout', 'paragraph']);
    assert.deepEqual(doc.blocks[0].content, [{ type: 'text', value: 'Install 2' }]);
    assert.equal(doc.blocks[2].lang, 'sh');
    assert.equal(doc.blocks[3].tone, 'success');
    const v = validate(doc);
    assert.ok(v.ok, JSON.stringify(v.errors));
  }
});
