import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { toPlainText } from '@portable-doc/text';
import { HANG_MS } from '../../scripts/lib/hang.mjs';
import { loadPreview } from './commands/preview.js';
import { startPreview } from './preview.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-preview-markdown-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Stands in for render --format html: the doc's plain text, so the page shows what was imported.
const renderHtml = async (doc) => ({ html: `<article>${toPlainText(doc).replace(/[&<>]/g, '')}</article>` });
const io = { stdout() {}, stderr() {} };
const page = async (url) => (await fetch(url)).text();
const waitFor = async (check, ms = HANG_MS) => {
  const end = Date.now() + ms; // hang deadline: only stops a wait that would never end
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out'); // hang deadline
    await new Promise((r) => setTimeout(r, 50));
  }
};

test('preview of a Markdown file serves the import, its notices, and reloads on save', async () => {
  const file = path.join(tmp, 'notes.md');
  fs.writeFileSync(file, '# Field notes\n\n```portabledoc\nnot json\n```\n');
  const session = await startPreview({ file, port: 0, load: loadPreview, renderHtml, io });
  try {
    const first = await page(session.url);
    assert.match(first, /<article>Field notes/, 'the imported heading, rendered');
    assert.match(first, /<section class="pd-problems pd-notices" role="status">\n<h2>\d+ import notices?<\/h2>/, 'the notices, in the problems box');
    assert.match(first, /notes\.md:3: fence_not_json at \/blocks\/\d+: write the fence as a JSON array of blocks/, 'the fence kept as code, as import says it');
    assert.doesNotMatch(first, /so this version is not shown/, 'a notice is not a problem');
    assert.match(await page(new URL('/?view=markdown', session.url)), /# Field notes/);

    fs.writeFileSync(file, '# Second thoughts\n');
    await waitFor(async () => /<article>Second thoughts/.test(await page(session.url)));
    assert.doesNotMatch(await page(session.url), /import notice/, 'a clean import shows no notices');
  } finally {
    await session.close();
  }
});

test('preview loads .markdown through import and .json as a doc', async () => {
  const note = path.join(tmp, 'more.markdown');
  fs.writeFileSync(note, '# Kept\n');
  const imported = await loadPreview(note, io);
  assert.deepEqual(imported.doc.blocks.map((b) => b.type), ['heading']);
  assert.deepEqual(imported.notices, []);

  const json = path.join(tmp, 'doc.json');
  fs.writeFileSync(json, JSON.stringify({ blocks: [] }));
  const loaded = await loadPreview(json, io);
  assert.deepEqual(loaded.doc, { blocks: [] });
  assert.equal(loaded.notices, undefined);
});
