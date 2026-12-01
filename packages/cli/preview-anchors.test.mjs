import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { startPreview } from './preview.js';
import { load } from './shared.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-preview-anchors-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const guide = JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Install' }] });
const io = { stdout() {}, stderr() {} };

/** A renderHtml stub that records the options each call gets. */
const recorder = () => {
  const calls = [];
  const renderHtml = async (doc, options) => (calls.push(options), { html: `<h2>${doc.blocks[0].text}</h2>` });
  return { calls, renderHtml };
};

test('preview renders a doc with heading ids, so a #link on the page jumps to its heading', async () => {
  const file = path.join(fs.mkdtempSync(path.join(tmp, 'one-')), 'guide.json');
  fs.writeFileSync(file, guide);
  const { calls, renderHtml } = recorder();
  const session = await startPreview({ file, port: 0, load, renderHtml, io });
  try {
    assert.match(await (await fetch(session.url)).text(), /<h2>Install<\/h2>/);
    assert.ok(calls.length > 0, 'the page was rendered');
    for (const options of calls) assert.deepEqual(options, { headingIds: true });
  } finally {
    await session.close();
  }
});

test("a folder preview renders each doc's page with heading ids too", async () => {
  const folder = fs.mkdtempSync(path.join(tmp, 'folder-'));
  fs.writeFileSync(path.join(folder, 'guide.json'), guide);
  const { calls, renderHtml } = recorder();
  const session = await startPreview({ file: folder, port: 0, load, renderHtml, io });
  try {
    assert.match(await (await fetch(new URL('/doc/guide.json', session.url))).text(), /<h2>Install<\/h2>/);
    assert.ok(calls.length > 0, 'the doc page was rendered');
    for (const options of calls) assert.deepEqual(options, { headingIds: true });
  } finally {
    await session.close();
  }
});
