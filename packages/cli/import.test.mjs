// SPDX-License-Identifier: Apache-2.0
// import reads an HTML page: page.html (or .htm) to a doc that passes validate, its <title> the
// doc's title; a folder imports its pages beside its Markdown, a link to another page renamed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-html-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const PAGE = `<html><head><title>Guide</title></head><body>
<h1>Guide</h1><p>Read <a href="./other.htm">the other page</a> and <b>this</b>.</p>
<ul><li>one<ol start="2"><li>two</li></ol></li></ul><blockquote>Quoted</blockquote>
<pre><code class="language-sh">npm test</code></pre><hr><img src="https://example.com/a.png" alt="A">
</body></html>`;

test('import page.html writes a doc that passes validate, with its title and the page read as blocks', async () => {
  const file = path.join(tmp, 'page.html');
  fs.writeFileSync(file, PAGE);
  const out = path.join(tmp, 'page.json');
  const r = await call(['import', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal((await call(['validate', out])).status, 0);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Guide');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'blockquote', 'code', 'divider', 'image']);
  assert.deepEqual(doc.blocks[4], { type: 'code', value: 'npm test', lang: 'sh' });
  assert.equal(doc.blocks[2].items[0].children[0].start, 2);
});

test('a folder imports each .html and .htm page beside its Markdown, a link to another page renamed to its doc', async () => {
  const notes = path.join(tmp, 'site');
  fs.mkdirSync(notes);
  fs.writeFileSync(path.join(notes, 'index.html'), PAGE);
  fs.writeFileSync(path.join(notes, 'other.htm'), '<p>Other</p>');
  fs.writeFileSync(path.join(notes, 'note.md'), '# Note\n');
  const out = path.join(tmp, 'docs');
  const r = await call(['import', notes, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(out).sort(), ['index.json', 'note.json', 'other.json']);
  const index = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8'));
  assert.equal(index.blocks[1].content[1].href, './other.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'other.json'), 'utf8')), { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Other' }] }] });
});
