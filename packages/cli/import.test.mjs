// SPDX-License-Identifier: Apache-2.0
// import reads a .html or .htm page as HTML: one file to a doc that passes validate, its <title> the
// doc's title; a folder imports its pages beside its Markdown notes, and a note's link to a page names its doc.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-html-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const put = (rel, text) => {
  const file = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const PAGE = `<html><head><title>Guide</title></head><body>
<h2>Install</h2>
<p>Run <code>npm i</code>, then read <a href="https://example.com">the <b>docs</b></a>.</p>
<ol><li>one</li><li>two<ul><li><input type="checkbox" checked> nested</li></ul></li></ol>
<blockquote>A quote.</blockquote>
<pre class="language-sh">npm test</pre>
<hr><img src="https://example.com/a.png" alt="Logo">
</body></html>`;

test('import page.html writes a doc with its title and blocks that passes validate', async () => {
  const page = put('page.html', PAGE);
  const out = path.join(tmp, 'page.json');
  const r = await call(['import', page, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const doc = read(out);
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(doc.title, 'Guide');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'blockquote', 'code', 'divider', 'image']);
  assert.deepEqual(doc.blocks[1].content[3], { type: 'link', href: 'https://example.com', children: [{ type: 'text', value: 'the ' }, { type: 'strong', children: [{ type: 'text', value: 'docs' }] }] });
  assert.deepEqual(doc.blocks[2].items[1].children, [{ type: 'list', ordered: false, task: true, items: [{ content: [{ type: 'text', value: 'nested' }], checked: true }] }]);
  assert.deepEqual(doc.blocks[4], { type: 'code', value: 'npm test', lang: 'sh' });

  const json = JSON.parse((await call(['import', put('page.htm', PAGE), '--json'])).stdout);
  assert.equal(json.ok, true);
  assert.deepEqual(json.doc, doc);
});

test('a folder imports its .html pages beside its Markdown, and a link to a page names its doc', async () => {
  put('notes/a.md', '# A\n\nSee [the page](./sub/b.html).\n');
  put('notes/sub/b.html', '<h1>B</h1><p>Back to <a href="../a.md">A</a>.</p>');
  const docs = path.join(tmp, 'docs');
  const r = await call(['import', path.join(tmp, 'notes'), '-o', docs]);
  assert.equal(r.status, 0, r.stderr);
  const a = read(path.join(docs, 'a.json'));
  const b = read(path.join(docs, 'sub', 'b.json'));
  for (const doc of [a, b]) assert.deepEqual(validate(doc), { ok: true });
  assert.equal(a.blocks[1].content[1].href, './sub/b.json');
  assert.deepEqual(b.blocks[0], { type: 'heading', level: 1, content: [{ type: 'text', value: 'B' }] });
  assert.equal(b.blocks[1].content[1].href, '../a.json');
});
