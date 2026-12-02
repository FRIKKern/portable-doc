import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildVault } from '../examples/notes-vault/src/vault.mjs';

// The notes-vault example: four Obsidian-style notes imported to docs, their links and images
// checked (one [[wikilink]] is dead on purpose), and one EPUB. It writes only to a temporary folder;
// importing the module writes nothing. No network: links --check runs without --external.

const example = new URL('../examples/notes-vault/', import.meta.url);
const vault = fileURLToPath(new URL('vault/', example));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-notes-vault-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The entry names of a zip, read from its local headers (book writes each entry's sizes there).
function zipNames(bytes) {
  const names = [];
  let at = 0;
  while (bytes.readUInt32LE(at) === 0x04034b50) {
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    names.push(bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8'));
    at += 30 + nameLength + bytes.readUInt16LE(at + 28) + size;
  }
  return names;
}

test('the vault imports to four docs, reports its one dead wikilink with did-you-mean, and makes a four-chapter EPUB', async () => {
  const out = path.join(tmp, 'docs');
  const epub = path.join(tmp, 'vault.epub');
  const r = await buildVault({ vault, out, epub });

  assert.deepEqual(r.docs.map((f) => path.basename(f)).sort(), ['compost.json', 'garden.json', 'mulch.json', 'soil.json']);
  for (const name of ['compost', 'garden', 'mulch', 'soil']) {
    const doc = JSON.parse(fs.readFileSync(path.join(out, `${name}.json`), 'utf8'));
    assert.equal(doc.title.toLowerCase(), name, `${name}: front matter title`);
    assert.ok(Array.isArray(doc.meta.tags) && doc.meta.tags.length > 0, `${name}: front matter tags under meta`);
  }
  const garden = fs.readFileSync(path.join(out, 'garden.json'), 'utf8');
  assert.match(garden, /"target": "Compost#Turning the pile"/, 'a [[target#heading|alias]] stays a wikilink');
  assert.ok(fs.existsSync(path.join(out, 'attachments', 'beds.svg')), 'the attachment is copied beside the docs');

  assert.equal(r.deadLinks.length, 1, 'only the dead link on purpose');
  const [dead] = r.deadLinks;
  assert.equal(path.basename(dead.file), 'garden.json');
  assert.equal(dead.href, '[[Mulsh]]');
  assert.equal(dead.near, '[[Mulch]]');
  assert.deepEqual(r.missingImages, []);

  assert.equal(r.chapters, 4);
  const names = zipNames(fs.readFileSync(epub));
  assert.equal(names[0], 'mimetype');
  assert.equal(names.filter((n) => /(?:^|\/)chapter-\d+\.xhtml$/.test(n)).length, 4, 'four chapter pages');
  assert.ok(names.some((n) => /(?:^|\/)images\/image-1\.svg$/.test(n)), 'the image is packed into the book');
});

test('importing the module writes nothing', async () => {
  const list = () => fs.readdirSync(example, { recursive: true }).sort();
  const before = list();
  await import('../examples/notes-vault/src/vault.mjs?fresh');
  assert.deepEqual(list(), before);
});
