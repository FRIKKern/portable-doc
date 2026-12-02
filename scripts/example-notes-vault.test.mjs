import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildVault, pictures } from '../examples/notes-vault/src/vault.mjs';

// The notes-vault example over its sample vault, run against the workspace CLI so the example cannot
// rot: four notes in, one dead wikilink reported with its did-you-mean, one EPUB of four chapters out.
// It writes only to a temp folder.

const vault = fileURLToPath(new URL('../examples/notes-vault/vault', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-vault-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let once;
const built = () => (once ??= buildVault(vault, tmp));

// The entry names of a zip, read from its local headers.
function zipNames(bytes) {
  const names = [];
  for (let at = 0; bytes.readUInt32LE(at) === 0x04034b50;) {
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    names.push(bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8'));
    at += 30 + nameLength + bytes.readUInt16LE(at + 28) + size;
  }
  return names;
}

test('the import writes four docs, each with its front matter title and tags, and copies the picture beside them', async () => {
  const r = await built();
  assert.deepEqual(r.docs, ['daily-notes.json', 'glossary.json', 'setup.json', 'welcome.json']);
  assert.deepEqual(r.attachments, ['img/map.svg']);
  const welcome = JSON.parse(fs.readFileSync(path.join(tmp, 'docs', 'welcome.json'), 'utf8'));
  assert.equal(welcome.title, 'Welcome');
  assert.deepEqual(welcome.meta, { tags: ['notes', 'start'] });
  assert.equal(r.pictures, 1);
  assert.deepEqual(welcome.blocks.filter((b) => b.type === 'image'), [{ type: 'image', src: './img/map.svg', alt: 'Map of the vault' }]);
  assert.ok(fs.existsSync(path.join(tmp, 'docs', 'img', 'map.svg')));
});

test('links --check reports the one dead wikilink, with did-you-mean, and every other link resolves', async () => {
  const r = await built();
  assert.equal(r.links.status, 1, r.links.report);
  const missing = r.links.report.split('\n').filter((l) => l.includes(': missing '));
  assert.equal(missing.length, 1, r.links.report);
  assert.match(missing[0], /welcome\.json: missing \[\[Glosary\]\] at \/blocks\/\d+; did you mean \[\[Glossary\]\]\?$/);
  assert.match(r.links.report, /wikilink checked, 1 missing;/);
});

test('images --check finds the picture beside its doc', async () => {
  const r = await built();
  assert.equal(r.images.status, 0, r.images.report);
  assert.match(r.images.report, /^1 local image checked, 0 missing;/m);
});

test('the EPUB has four chapters, one per note, and packs the picture', async () => {
  const r = await built();
  assert.match(r.book.report, /: 4 chapters, 1 image packed\n$/);
  const names = zipNames(fs.readFileSync(r.book.file));
  assert.equal(names[0], 'mimetype');
  assert.equal(names.filter((n) => /chapter-\d+\.xhtml$/.test(n)).length, 4, names.join('\n'));
  assert.ok(names.some((n) => /images\/image-1\.svg$/.test(n)), names.join('\n'));
});

test('pictures makes only a paragraph that is one link to a picture an image block', () => {
  const link = (href, value) => ({ type: 'link', href, children: [{ type: 'text', value }] });
  const doc = {
    blocks: [
      { type: 'paragraph', content: [link('a/b.PNG?v=2', 'A b')] },
      { type: 'paragraph', content: [link('notes.json', 'Notes')] },
      { type: 'paragraph', content: [{ type: 'text', value: 'See ' }, link('c.png', 'C')] },
      { type: 'heading', level: 2, text: 'Kept' },
    ],
  };
  const [, ...rest] = structuredClone(doc.blocks);
  assert.equal(pictures(doc), 1);
  assert.deepEqual(doc.blocks, [{ type: 'image', src: 'a/b.PNG?v=2', alt: 'A b' }, ...rest]);
});
