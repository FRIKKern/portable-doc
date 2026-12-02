// SPDX-License-Identifier: Apache-2.0
// import page.xml reads a Confluence page in storage format (fromConfluence); an .xml file with no
// ac: or ri: element imports as before.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-confluence-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const PAGE = `<?xml version="1.0" encoding="UTF-8"?>
<h2>Plan</h2>
<ac:structured-macro ac:name="note"><ac:parameter ac:name="title">Careful</ac:parameter><ac:rich-text-body><p>Check twice.</p></ac:rich-text-body></ac:structured-macro>
<ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">A-1</ac:parameter></ac:structured-macro>
`;

test('import page.xml writes a valid doc of its blocks, a note panel a warning callout, and names the jira macro on stderr', async () => {
  const file = path.join(tmp, 'page.xml');
  fs.writeFileSync(file, PAGE);
  const out = path.join(tmp, 'page.json');
  const r = await call(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /page\.xml:4: confluence_macro_kept_as_text at \/blocks: the jira macro has no PortableDoc form/);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map((b) => [b.type, b.tone ?? b.level]), [['heading', 2], ['callout', 'warning']]);
  assert.equal(doc.blocks[1].title, 'Careful');
});

test('a .confluence file reads the same way, and an .xml file with no ac: or ri: element imports as Markdown, as before', async () => {
  const file = path.join(tmp, 'page.confluence');
  fs.writeFileSync(file, PAGE);
  const r = await call(['import', file, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).doc.blocks.map((b) => b.type), ['heading', 'callout']);
  const plain = path.join(tmp, 'notes.xml');
  fs.writeFileSync(plain, '# Notes\n');
  const md = await call(['import', plain, '--json']);
  assert.deepEqual(JSON.parse(md.stdout).doc.blocks.map((b) => b.type), ['heading']);
});
