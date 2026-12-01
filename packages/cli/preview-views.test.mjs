import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { startPreview } from './preview.js';
import { load } from './shared.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-preview-views-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const doc = JSON.stringify({ blocks: [{ type: 'heading', level: 1, text: 'Tom <b> Jerry' }, { type: 'paragraph', text: 'Plain words here.' }] });
const renderHtml = async () => ({ html: '<p>Rendered.</p>' });
const io = { stdout() {}, stderr() {} };
const get = async (url) => {
  const res = await fetch(url);
  return { status: res.status, csp: res.headers.get('content-security-policy'), html: await res.text() };
};
const current = (html) => /<a href="([^"]*)" aria-current="page">([^<]*)<\/a>/.exec(html)?.slice(1);

test('preview serves Markdown and text views', async () => {
  const file = path.join(tmp, 'notes.json');
  fs.writeFileSync(file, doc);
  const session = await startPreview({ file, port: 0, load, renderHtml, io });
  try {
    const render = await get(session.url);
    assert.equal(render.status, 200);
    assert.match(render.html, /<p>Rendered\.<\/p>/);
    assert.deepEqual(current(render.html), ['/', 'Render']);
    assert.match(render.html, /<a href="\/\?view=markdown">Markdown<\/a> <a href="\/\?view=text">Text<\/a>/);

    const markdown = await get(new URL('/?view=markdown', session.url));
    assert.equal(markdown.status, 200);
    assert.match(markdown.csp, /script-src 'nonce-[^']+';.*frame-ancestors 'none'/, 'the same Content-Security-Policy as the render');
    assert.match(markdown.html, /<pre class="pd-source"># Tom [^<]*&#60;b[^<]*Jerry/, 'the Markdown, escaped in a pre');
    assert.doesNotMatch(markdown.html, /<b>|<p>Rendered/);
    assert.deepEqual(current(markdown.html), ['/?view=markdown', 'Markdown']);
    assert.match(markdown.html, /addEventListener\('reload', \(\) => location\.reload\(\)\)/, 'a reload keeps the URL, so the view');

    const text = await get(new URL('/?view=text', session.url));
    assert.equal(text.status, 200);
    assert.match(text.html, /<pre class="pd-source">Tom &#60;b&#62; Jerry\n[\s\S]*Plain words here\./);
    assert.doesNotMatch(text.html, /# Tom/);
    assert.deepEqual(current(text.html), ['/?view=text', 'Text']);

    for (const target of ['/?view=nope', '/?view=', '/?view=text&x=1', '/?view=Text', '/paper-surface.css?view=text']) {
      assert.equal((await get(new URL(target, session.url))).status, 404, target);
    }
  } finally {
    await session.close();
  }

  const folder = fs.mkdtempSync(path.join(tmp, 'docs-'));
  fs.writeFileSync(path.join(folder, 'one doc.json'), doc);
  const many = await startPreview({ file: folder, port: 0, load, renderHtml, io });
  try {
    const one = await get(new URL('/doc/one%20doc.json?view=markdown', many.url));
    assert.equal(one.status, 200);
    assert.match(one.html, /<pre class="pd-source"># Tom /);
    assert.deepEqual(current(one.html), ['/doc/one%20doc.json?view=markdown', 'Markdown']);
    assert.match((await get(new URL('/doc/one%20doc.json?view=text', many.url))).html, /Plain words here\./);
    assert.equal((await get(new URL('/doc/one%20doc.json?view=nope', many.url))).status, 404);
    assert.equal((await get(new URL('/?view=text', many.url))).status, 404, 'the index has no views');
  } finally {
    await many.close();
  }
});
