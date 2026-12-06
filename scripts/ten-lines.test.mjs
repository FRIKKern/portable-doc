import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// F05: a new app renders a doc with one `npm i` and 10 lines. examples/ten-lines is that app; this
// holds both limits, runs it against the built @portable-doc/react (the root test run builds it
// first), and checks the README's F05 section shows the same code.

const dir = fileURLToPath(new URL('../examples/ten-lines/', import.meta.url));
const render = path.join(dir, 'render.mjs');
const source = fs.readFileSync(render, 'utf8');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-ten-lines-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const run = (...args) => execFileSync(process.execPath, [render, ...args], { cwd: dir, encoding: 'utf8', timeout: 10000 });

test('render.mjs is at most 10 non-blank lines', () => {
  const lines = source.split('\n').filter((line) => line.trim());
  assert.ok(lines.length > 0, 'render.mjs is empty');
  assert.ok(lines.length <= 10, `render.mjs has ${lines.length} non-blank lines, the cap is 10`);
});

test('package.json needs one npm i: exactly one dependency, @portable-doc/react, and no build step', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}), ['@portable-doc/react']);
  for (const key of ['devDependencies', 'peerDependencies', 'optionalDependencies']) assert.equal(pkg[key], undefined, `package.json has ${key}`);
  assert.deepEqual(pkg.scripts, { start: 'node render.mjs' });
});

test('running it prints an HTML page holding the heading and the paragraph of doc.json', () => {
  const doc = JSON.parse(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8'));
  const heading = doc.blocks.find((b) => b.type === 'heading');
  const paragraph = doc.blocks.find((b) => b.type === 'paragraph');
  assert.ok(heading && paragraph, 'doc.json holds a heading and a paragraph');
  const html = run();
  assert.match(html, /^<!doctype html>/);
  assert.match(html, new RegExp(`<h1[^>]*>${heading.text}</h1>`));
  assert.ok(html.includes(`<p>${paragraph.content.map((t) => t.value).join('')}</p>`), 'the paragraph is in the page');
});

test('doc text holding < > & { } stays text in the page', () => {
  const hostile = '<script>alert({ x: 1 })</script> & <b>{{ y }}</b>';
  const file = path.join(tmp, 'hostile.json');
  fs.writeFileSync(file, JSON.stringify({
    title: '</title><script>t()</script>',
    blocks: [
      { type: 'heading', level: 1, text: '<img src=x onerror=h()>' },
      { type: 'paragraph', content: [{ type: 'text', value: hostile }] },
    ],
  }));
  const html = run(file);
  assert.ok(!/<script|<img|<b>/i.test(html), 'no markup from the doc text reaches the page');
  assert.ok(html.includes('&lt;script&gt;alert({ x: 1 })&lt;/script&gt; &amp; &lt;b&gt;{{ y }}&lt;/b&gt;'), 'the paragraph is escaped text, braces kept');
  assert.ok(html.includes('&lt;img src=x onerror=h()&gt;'), 'the heading is escaped text');
  assert.ok(html.includes('<title>&lt;/title&gt;&lt;script&gt;t()&lt;/script&gt;</title>'), 'the title is escaped text');
});

test('the README F05 section shows the npm i line and exactly render.mjs', () => {
  const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const section = readme.split(/^## /m).find((part) => part.startsWith('F05'));
  assert.ok(section, 'README.md has a "## F05" section');
  assert.match(section, /`npm i @portable-doc\/react`/);
  assert.match(section, /\(examples\/ten-lines\/\)/);
  assert.match(section, /GIF/);
  const block = section.match(/^```js\n([^]*?)^```$/m);
  assert.ok(block, 'the F05 section has a ```js code block');
  assert.equal(block[1], source);
});
