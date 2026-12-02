// SPDX-License-Identifier: Apache-2.0
// import reads a .html or .htm file as HTML (fromHtml), its <title> the doc's title, alone or in a
// folder beside Markdown notes, and the doc it writes passes validate.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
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

const PAGE = '<html><head><title>Trip</title></head><body><h2>Plan</h2><p>Go <a href="https://example.com">here</a>.</p>'
  + '<ol><li>pack</li></ol><blockquote>Soon.</blockquote><pre><code class="language-sh">ls</code></pre><hr><p><img src="https://example.com/m.png" alt="Map"></p></body></html>';

test('import page.html writes a doc with its title and blocks, and it passes validate', async () => {
  const page = put('page.html', PAGE);
  const out = path.join(tmp, 'page.json');
  const r = await call(['import', page, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), {
    title: 'Trip',
    blocks: [
      { type: 'heading', level: 2, content: [t('Plan')] },
      { type: 'paragraph', content: [t('Go '), { type: 'link', href: 'https://example.com', children: [t('here')] }, t('.')] },
      { type: 'list', ordered: true, items: [[t('pack')]] },
      { type: 'blockquote', content: [t('Soon.')] },
      { type: 'code', value: 'ls', lang: 'sh' },
      { type: 'divider' },
      { type: 'image', src: 'https://example.com/m.png', alt: 'Map' },
    ],
  });
  const checked = await call(['validate', out]);
  assert.equal(checked.status, 0, checked.stdout);
});

test('a folder imports its .htm pages beside its Markdown notes', async () => {
  const note = put('site/a.md', '# A\n');
  const page = put('site/b/c.htm', '<h1>C</h1>');
  const docs = path.join(tmp, 'docs');
  const r = await call(['import', path.join(tmp, 'site'), '-o', docs]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${note} -> ${path.join(docs, 'a.json')}\n${page} -> ${path.join(docs, 'b', 'c.json')}\n`);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(docs, 'b', 'c.json'), 'utf8')), { blocks: [{ type: 'heading', level: 1, content: [t('C')] }] });
});
