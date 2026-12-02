import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildVault } from '../examples/notes-vault/src/vault.mjs';

// The notes vault example end to end, run against the workspace CLI so the example cannot rot:
// import, links --check, images --check and book over the sample vault, writing only to a temp
// folder. No network: every link checked is a wikilink or a local file. book needs the built
// renderer, which npm run check builds first.

const vault = fileURLToPath(new URL('../examples/notes-vault/vault/', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-vault-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const result = buildVault(vault, tmp);
result.catch(() => {}); // each test awaits it and fails with its error

test('the import writes four docs, each with its title and front matter tags', async () => {
  const r = await result;
  assert.deepEqual(r.docs, ['harbour-guide.json', 'harbour-map.json', 'packing-list.json', 'tide-tables.json']);
  const doc = (name) => JSON.parse(fs.readFileSync(path.join(tmp, 'docs', name), 'utf8'));
  assert.equal(doc('harbour-guide.json').title, 'Harbour guide');
  assert.deepEqual(doc('harbour-guide.json').meta, { tags: ['harbour', 'start'] });
  assert.deepEqual(doc('packing-list.json').meta, { tags: ['trip'] });
  assert.ok(JSON.stringify(doc('harbour-guide.json').blocks).includes('"type":"wikilink"'), 'wikilinks stay links');
});

test('links --check reports the one dead wikilink with did-you-mean; aliases, #headings and file names resolve', async () => {
  const r = await result;
  assert.deepEqual(r.deadLinks.map((l) => [path.basename(l.file), l.href, l.near]), [['harbour-guide.json', '[[Harbor map]]', '[[Harbour map]]']]);
});

test('images --check finds the attachment, and the EPUB has four chapters and the image packed', async () => {
  const r = await result;
  assert.deepEqual(r.missingImages, []);
  assert.deepEqual([r.book.chapters, r.book.images], [4, 1]);
  const epub = fs.readFileSync(r.book.file);
  assert.equal(epub.subarray(0, 2).toString('latin1'), 'PK');
  const chapters = new Set(epub.toString('latin1').match(/EPUB\/chapter-\d+\.xhtml/g));
  assert.equal(chapters.size, 4);
});
