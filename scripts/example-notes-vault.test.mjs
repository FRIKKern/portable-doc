import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { vault } from '../examples/notes-vault/src/vault.mjs';

// The notes-vault example, run against the workspace packages into a temporary folder, with no
// network: import, links --check, images --check and book over its four sample notes.

const notes = fileURLToPath(new URL('../examples/notes-vault/vault/', import.meta.url));
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-notes-vault-'));
after(() => fs.rmSync(out, { recursive: true, force: true }));
let result;
before(async () => {
  result = await vault({ notes, out });
});

test('the import writes four docs, front matter as title and meta.tags, wikilinks kept with their alias', () => {
  assert.deepEqual(result.docs, ['Beans.json', 'Brewing.json', 'Grinding.json', 'Roasting.json']);
  const brewing = JSON.parse(fs.readFileSync(path.join(out, 'docs', 'Brewing.json'), 'utf8'));
  assert.equal(brewing.title, 'Brewing');
  assert.deepEqual(brewing.meta.tags, ['coffee', 'method']);
  const text = JSON.stringify(brewing.blocks);
  assert.match(text, /"type":"wikilink","target":"Grinding#Burr grinders"/);
  assert.match(text, /burr grinder/);
  assert.ok(fs.existsSync(path.join(out, 'docs', 'attachments', 'cone.svg')), 'attachments copied beside the docs');
});

test('links --check reports the one dead wikilink with did-you-mean; aliases and #headings resolve', () => {
  const { code, out: text } = result.steps.links;
  assert.equal(code, 1);
  const missing = text.split('\n').filter((l) => l.includes(': missing '));
  assert.equal(missing.length, 1, text);
  assert.match(missing[0], /Beans\.json: missing \[\[Grindng\]\] at \/blocks\/\d+; did you mean \[\[Grinding\]\]\?$/);
});

test('images --check finds the picture', () => {
  assert.equal(result.steps.images.code, 0, result.steps.images.out + result.steps.images.err);
});

test('the EPUB has four chapters and the picture packed in', () => {
  const bytes = fs.readFileSync(result.epub);
  assert.equal(bytes.subarray(30, 38).toString('latin1'), 'mimetype', 'mimetype is the first entry');
  // The entry names, read from the central directory the end record points at.
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const names = [];
  for (let i = 0, at = bytes.readUInt32LE(end + 16); i < bytes.readUInt16LE(end + 10); i++) {
    const [name, extra, comment] = [28, 30, 32].map((k) => bytes.readUInt16LE(at + k));
    names.push(bytes.toString('latin1', at + 46, at + 46 + name));
    at += 46 + name + extra + comment;
  }
  assert.deepEqual(names.filter((n) => /chapter-\d+\.xhtml$/.test(n)), [1, 2, 3, 4].map((n) => `EPUB/chapter-${n}.xhtml`));
  assert.ok(names.includes('EPUB/images/image-1.svg'), names.join(', '));
});
