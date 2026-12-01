import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { startPreview } from './preview.js';
import { load } from './shared.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-preview-anchors-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const doc = JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Install' }] });
const io = { stdout() {}, stderr() {} };

/** A renderHtml that records the options each call gets and gives the heading an id only when asked. */
const recorder = () => {
  const calls = [];
  const renderHtml = async (input, options) => {
    calls.push(options);
    return { html: options?.headingIds ? '<h2 id="install">Install</h2>' : '<h2>Install</h2>' };
  };
  return { calls, renderHtml };
};

test('preview renders a doc with heading ids, so a #link on the page reaches its heading', async () => {
  const file = path.join(tmp, 'guide.json');
  fs.writeFileSync(file, doc);
  const { calls, renderHtml } = recorder();
  const session = await startPreview({ file, port: 0, load, renderHtml, io });
  try {
    assert.ok(calls.length > 0, 'the doc was rendered');
    for (const options of calls) assert.equal(options?.headingIds, true);
    assert.match(await (await fetch(session.url)).text(), /<h2 id="install">Install<\/h2>/);
  } finally {
    await session.close();
  }
});

test('a folder preview renders each doc page with heading ids too', async () => {
  const folder = fs.mkdtempSync(path.join(tmp, 'docs-'));
  fs.writeFileSync(path.join(folder, 'guide.json'), doc);
  const { calls, renderHtml } = recorder();
  const session = await startPreview({ file: folder, port: 0, load, renderHtml, io });
  try {
    assert.ok(calls.length > 0, 'the doc was rendered');
    for (const options of calls) assert.equal(options?.headingIds, true);
    assert.match(await (await fetch(new URL('/doc/guide.json', session.url))).text(), /<h2 id="install">Install<\/h2>/);
  } finally {
    await session.close();
  }
});
