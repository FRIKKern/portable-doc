// SPDX-License-Identifier: Apache-2.0
// import reads an HTML page (.html or .htm), alone or in a folder, into a doc that passes validate.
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

const PAGE = `<!doctype html><html><head><title>Trip</title></head><body>
<h2>Plan</h2>
<p>Pack <strong>light</strong>, see <a href="https://example.com/map">the map</a>.</p>
<ol><li>train</li><li>boat</li></ol>
<blockquote>Go early.</blockquote>
<pre><code class="language-sh">ls -la</code></pre>
<img src="https://example.com/p.png" alt="Pier">
</body></html>`;

test('import page.html -o writes a doc with the page title and its blocks, and the doc passes validate', async () => {
  const page = put('page.html', PAGE);
  const out = path.join(tmp, 'page.json');
  const r = await call(['import', page, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Trip');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'blockquote', 'code', 'image']);
  assert.deepEqual(doc.blocks[1].content[3], { type: 'link', href: 'https://example.com/map', children: [{ type: 'text', value: 'the map' }] });
  assert.equal(doc.blocks[4].lang, 'sh');
  const v = validate(doc);
  assert.ok(v.ok, JSON.stringify(v.errors));
});

test('import page.htm prints the doc on stdout, and a .md file still reads as Markdown', async () => {
  const htm = await call(['import', put('old.htm', '<p>Hi <em>there</em></p>')]);
  assert.equal(htm.status, 0, htm.stderr);
  assert.deepEqual(JSON.parse(htm.stdout).blocks, [{ type: 'paragraph', content: [{ type: 'text', value: 'Hi ' }, { type: 'em', children: [{ type: 'text', value: 'there' }] }] }]);
  const md = await call(['import', put('note.md', '<p>Hi</p>\n\n*there*\n')]);
  assert.equal(md.status, 0, md.stderr);
  assert.equal(JSON.parse(md.stdout).blocks.at(-1).content[0].type, 'em');
});

test('import of a folder writes a doc for each .html and .htm page beside its Markdown notes', async () => {
  const notes = path.join(tmp, 'site');
  put('site/a.md', '# A\n');
  put('site/b/page.html', PAGE);
  put('site/c.htm', '<h1>C</h1>');
  const docs = path.join(tmp, 'docs');
  const r = await call(['import', notes, '-o', docs, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).files.map((f) => path.relative(docs, f.output)), ['a.json', path.join('b', 'page.json'), 'c.json']);
  const page = JSON.parse(fs.readFileSync(path.join(docs, 'b', 'page.json'), 'utf8'));
  assert.equal(page.title, 'Trip');
  assert.ok(validate(page).ok);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(docs, 'c.json'), 'utf8')).blocks, [{ type: 'heading', level: 1, content: [{ type: 'text', value: 'C' }] }]);
});

const BLOG = `<!doctype html><html><head><title>Rye | Crumb</title></head><body>
<nav><a href="/">Home</a> <a href="/posts">Posts</a></nav>
<div id="cookie-consent"><p>We use cookies.</p></div>
<main><h1>Rye</h1><p>Rye wants a wet dough and a long, slow rise.</p></main>
<footer><p>Copyright Crumb</p></footer>
</body></html>`;

test('import page.html reads only the page article with one page_parts_left_out notice, and --whole-page keeps all', async () => {
  const page = put('blog.html', BLOG);
  const r = await call(['import', page, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const { doc, notices } = JSON.parse(r.stdout);
  assert.equal(doc.title, 'Rye');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph']);
  assert.deepEqual(notices.map((n) => [n.code, n.line, n.left]), [['page_parts_left_out', 2, { cookie: 1, footer: 1, navigation: 1 }]]);
  const whole = await call(['import', page, '--whole-page', '--json']);
  assert.equal(whole.status, 0, whole.stderr);
  const all = JSON.parse(whole.stdout);
  assert.equal(all.doc.title, 'Rye | Crumb');
  assert.deepEqual(all.doc.blocks.map((b) => b.type), ['paragraph', 'paragraph', 'heading', 'paragraph', 'paragraph']);
  assert.deepEqual(all.notices, []);
  assert.ok(validate(all.doc).ok);
});
