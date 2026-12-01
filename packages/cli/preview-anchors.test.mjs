import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { startPreview } from './preview.js';
import { load } from './shared.js';

// preview renders as render --format html --heading-ids does, so a #link in
// the doc, or ./other.json#id in a folder, jumps to its heading on the page.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-preview-anchors-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const doc = JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Install' }] });
const io = { stdout() {}, stderr() {} };

/** A renderHtml stub that records the options of every call. */
const recorder = () => {
  const calls = [];
  const renderHtml = async (d, options) => (calls.push(options), { html: `<h2 id="install">${d.blocks?.[0]?.text}</h2>` });
  return { calls, renderHtml };
};

test('a single doc preview renders with heading ids', async () => {
  const file = path.join(tmp, 'guide.json');
  fs.writeFileSync(file, doc);
  const { calls, renderHtml } = recorder();
  const session = await startPreview({ file, port: 0, load, renderHtml, io });
  try {
    assert.match(await (await fetch(session.url)).text(), /<h2 id="install">Install<\/h2>/);
    assert.ok(calls.length > 0, 'the doc was rendered');
    for (const options of calls) assert.equal(options?.headingIds, true);
  } finally {
    await session.close();
  }
});

test("a folder preview renders each doc's page with heading ids", async () => {
  const folder = fs.mkdtempSync(path.join(tmp, 'docs-'));
  fs.writeFileSync(path.join(folder, 'guide.json'), doc);
  const { calls, renderHtml } = recorder();
  const session = await startPreview({ file: folder, port: 0, load, renderHtml, io });
  try {
    const page = await fetch(new URL('/doc/guide.json', session.url));
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<h2 id="install">Install<\/h2>/);
    assert.ok(calls.length > 0, 'the doc was rendered');
    for (const options of calls) assert.equal(options?.headingIds, true);
  } finally {
    await session.close();
  }
});
