import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createServer } from '../examples/node-server/src/server.mjs';

// The node-server example over real HTTP, run against the workspace packages so the example cannot
// rot. Its docs are copied into a folder in the OS temp dir, beside a secret it must not serve.

const samples = new URL('../examples/node-server/docs/', import.meta.url);

test('a folder of docs served as HTML, Markdown and text by the Accept header', { timeout: 2000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-node-server-'));
  const dir = path.join(tmp, 'docs');
  fs.mkdirSync(dir);
  for (const f of ['guide.json', 'changelog.json']) fs.copyFileSync(new URL(f, samples), path.join(dir, f));
  fs.writeFileSync(path.join(tmp, 'secret.json'), JSON.stringify({ title: 'Secret', blocks: [] }));
  fs.writeFileSync(path.join(dir, 'broken.json'), JSON.stringify({ blocks: [{ type: 'not-a-block' }] }));

  const server = createServer({ dir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const html = await fetch(`${base}/guide`);
    assert.equal(html.status, 200);
    assert.match(html.headers.get('content-type'), /^text\/html; charset=utf-8$/);
    const page = await html.text();
    assert.match(page, /<h1[^>]* id="getting-started"/, 'the h1 has its id');
    assert.match(page, /<title>Getting started<\/title>/);
    assert.match(page, /<meta name="description" content="Install the tool and write a first doc\.">/);

    const md = await fetch(`${base}/guide`, { headers: { accept: 'text/markdown' } });
    assert.match(md.headers.get('content-type'), /^text\/markdown/);
    assert.match(await md.text(), /^# Getting started \{#getting-started\}$/m);
    const q = await fetch(`${base}/guide?format=md`);
    assert.match(q.headers.get('content-type'), /^text\/markdown/);

    const txt = await fetch(`${base}/guide`, { headers: { accept: 'text/plain' } });
    assert.match(txt.headers.get('content-type'), /^text\/plain/);
    const text = await txt.text();
    assert.match(text, /Add the package to your project\./);
    assert.doesNotMatch(text, /</);

    const index = await (await fetch(`${base}/`)).text();
    assert.match(index, /<a href="\/guide">Getting started<\/a>/);
    assert.match(index, /<a href="\/changelog">Changelog<\/a>/);

    for (const p of ['/..%2Fsecret', '/nope', '/.%2E%2Fsecret']) {
      const r = await fetch(`${base}${p}`);
      assert.equal(r.status, 404, p);
      await r.text();
    }

    const bad = await fetch(`${base}/broken`);
    assert.equal(bad.status, 500);
    assert.match(await bad.text(), /unknown_block_type/);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  assert.equal(server.listening, false, 'the server closed');
});
