import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { startPreview } from './preview.js';
import { load } from './shared.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-preview-anchors-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const doc = JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Install' }, { type: 'paragraph', text: 'See #install.' }] });
const io = { stdout() {}, stderr() {} };

/** A renderHtml that records the options each call gets, as render --heading-ids would take them. */
const recording = () => {
  const calls = [];
  const renderHtml = async (d, options) => (calls.push(options), { html: `<h2${options?.headingIds ? ' id="install"' : ''}>${d.blocks?.[0]?.text}</h2>` });
  return { calls, renderHtml };
};

test('preview renders a doc with heading ids, so a #link on the page jumps to its heading', async () => {
  const file = path.join(tmp, 'guide.json');
  fs.writeFileSync(file, doc);
  const { calls, renderHtml } = recording();
  const session = await startPreview({ file, port: 0, load, renderHtml, io });
  try {
    assert.match(await (await fetch(session.url)).text(), /<h2 id="install">Install<\/h2>/);
    assert.ok(calls.length > 0);
    for (const options of calls) assert.equal(options?.headingIds, true);
  } finally {
    await session.close();
  }
});

test('a folder preview renders each doc page with heading ids, so ./guide.json#install lands on the heading', async () => {
  const folder = fs.mkdtempSync(path.join(tmp, 'docs-'));
  fs.writeFileSync(path.join(folder, 'guide.json'), doc);
  const { calls, renderHtml } = recording();
  const session = await startPreview({ file: folder, port: 0, load, renderHtml, io });
  try {
    assert.match(await (await fetch(new URL('/doc/guide.json', session.url))).text(), /<h2 id="install">Install<\/h2>/);
    assert.ok(calls.length > 0);
    for (const options of calls) assert.equal(options?.headingIds, true);
  } finally {
    await session.close();
  }
});
