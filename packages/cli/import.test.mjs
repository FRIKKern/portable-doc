// SPDX-License-Identifier: Apache-2.0
// import reads a .html or .htm file as an HTML page: its blocks by fromHtml, its <title> as the doc's
// title, and the doc passes validate; a folder imports its HTML pages beside its Markdown notes.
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
const t = (value) => ({ type: 'text', value });

const PAGE = `<html><head><title>Setup</title></head><body>
<h2>Install</h2>
<p>Run <code>npm i</code>, then read <a href="./usage.html#start">the <em>usage</em></a>.</p>
<ol start="2"><li>Build</li><li>Ship</li></ol>
<blockquote>Keep it small.</blockquote>
<pre><code class="language-sh">npm test</code></pre>
<hr><img src="/logo.png" alt="Logo">
</body></html>`;

test('import page.html writes a doc with its title that passes validate', async () => {
  const page = put('page.html', PAGE);
  const out = path.join(tmp, 'page.json');
  const r = await call(['import', page, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(validate(doc), { ok: true });
  assert.deepEqual(doc, {
    title: 'Setup',
    blocks: [
      { type: 'heading', level: 2, content: [t('Install')] },
      { type: 'paragraph', content: [
        t('Run '), { type: 'code', value: 'npm i' }, t(', then read '),
        { type: 'link', href: './usage.html#start', children: [t('the '), { type: 'em', children: [t('usage')] }] }, t('.'),
      ] },
      { type: 'list', ordered: true, start: 2, items: [[t('Build')], [t('Ship')]] },
      { type: 'blockquote', content: [t('Keep it small.')] },
      { type: 'code', value: 'npm test', lang: 'sh' },
      { type: 'divider' },
      { type: 'image', src: '/logo.png', alt: 'Logo' },
    ],
  });
  const htm = put('old.htm', '<p>Hello <b>there</b></p>');
  const json = JSON.parse((await call(['import', htm, '--json'])).stdout);
  assert.deepEqual(json.doc, { blocks: [{ type: 'paragraph', content: [t('Hello '), { type: 'strong', children: [t('there')] }] }] });
});

test('a folder imports its HTML pages, a link between them renamed to the doc', async () => {
  const site = path.join(tmp, 'site');
  const a = put('site/index.html', '<p>See <a href="./usage.html">usage</a>.</p>');
  const usage = put('site/usage.html', '<h1>Usage</h1>');
  const c = put('site/notes.md', '# Notes\n');
  const docs = path.join(tmp, 'docs');
  const r = await call(['import', site, '-o', docs]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${a} -> ${path.join(docs, 'index.json')}\n${c} -> ${path.join(docs, 'notes.json')}\n${usage} -> ${path.join(docs, 'usage.json')}\n`);
  const index = JSON.parse(fs.readFileSync(path.join(docs, 'index.json'), 'utf8'));
  assert.deepEqual(validate(index), { ok: true });
  assert.equal(index.blocks[0].content[1].href, './usage.json');
  assert.equal((await call(['import', site, '-o', docs, '--check'])).status, 0);
});
