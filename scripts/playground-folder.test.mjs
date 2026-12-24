// The playground's Open folder (folder.js): a folder of docs, a Markdown one imported, lists each with its
// Check count; a link to another doc in the preview opens it at its heading; edits and undo stay with
// each doc; Download all zips every doc as JSON; and a folder past the file limit says what it left out.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unzip } from '../packages/cli/zip.js';
import { checkTabOf } from './playground/check.js';
import { edit, folderZip, linkIn, readFolder, switchTo, undoIn } from './playground/folder.js';

// A file as the folder picker gives it: its path under the folder picked, its size and its text.
const file = (path, text) => ({ name: path.split('/').at(-1), webkitRelativePath: `notes/${path}`, size: Buffer.byteLength(text), text: async () => text });
const json = (doc) => JSON.stringify(doc, null, 2);

const A = { title: 'A', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'See ' }, { type: 'text', value: 'setup', marks: [{ type: 'link', href: './b.json#setup' }] }] }] };
const B = { title: 'B', blocks: [{ type: 'heading', level: 2, text: 'Intro' }, { type: 'heading', level: 2, text: 'Setup' }] };
const THREE = () => [file('b.json', json(B)), file('a.json', json(A)), file('c.md', '# C\n\nSome *words*.\n'), file('photo.png', 'not a doc')];

test('a folder of three docs, one Markdown, gives three entries in path order, each with its Check count', async () => {
  const folder = await readFolder(THREE());
  assert.deepEqual(folder.docs.map((d) => d.path), ['a.json', 'b.json', 'c.md']);
  assert.equal(folder.open, 0);
  assert.equal(folder.message, 'Left out 1 picture or other media file.');
  const c = JSON.parse(folder.docs[2].text);
  assert.equal(c.blocks[0].type, 'heading', 'the Markdown is imported as Open file imports it');
  for (const doc of folder.docs) assert.equal(doc.problems, checkTabOf(JSON.parse(doc.text)).rows.length, doc.path);
});

test("following ./b.json#setup in a's preview opens b at its Setup heading; other links are not the folder's", async () => {
  const folder = await readFolder(THREE());
  const hit = linkIn(folder, './b.json#setup');
  assert.equal(hit.index, 1);
  assert.deepEqual({ id: hit.heading.id, text: hit.heading.text }, { id: 'setup', text: 'Setup' });
  assert.equal(linkIn(folder, 'c.json').index, 2, 'a link by the .json name finds the imported Markdown');
  assert.equal(linkIn(folder, 'b.json#nowhere').heading, null);
  for (const href of ['#setup', 'https://example.com/b.json', '/b.json', '../b.json', 'missing.json']) assert.equal(linkIn(folder, href), null, href);
});

test('edits to a survive switching to b and back, and undo steps back in each doc on its own', async () => {
  let folder = await readFolder(THREE());
  const edited = json({ ...A, title: 'A edited' });
  folder = edit(folder, edited);
  folder = switchTo(folder, 1, edited);
  assert.equal(folder.docs[folder.open].text, json(B));
  folder = edit(folder, json({ ...B, title: 'B edited' }));
  folder = switchTo(folder, 0, folder.docs[1].text);
  assert.equal(folder.docs[0].text, edited);
  assert.equal(JSON.parse(folder.docs[1].text).title, 'B edited');
  const back = undoIn(folder, edited);
  assert.equal(back.text, json(A));
  assert.equal(back.folder.docs[1].text, folder.docs[1].text, "undo in a leaves b's edit");
  assert.equal(undoIn(back.folder, json(A)), null, 'nothing more to undo in a');
  assert.equal(switchTo(folder, 1, 'typed, not settled').docs[0].text, 'typed, not settled', 'the editor text at the switch is kept');
});

test('Download all gives a zip of the three docs, each as JSON', async () => {
  const folder = await readFolder(THREE());
  const zip = await folderZip(folder);
  assert.equal(zip.name, 'docs.zip');
  const entries = unzip(Buffer.from(zip.text));
  assert.deepEqual(entries.map((e) => e.name), ['a.json', 'b.json', 'c.json']);
  for (const [i, e] of entries.entries()) assert.deepEqual(JSON.parse(e.data.toString('utf8')), JSON.parse(folder.docs[i].text), e.name);
});

test('a 600-file folder lists 500 and names what it left out; 20 MB in all is the other limit', async () => {
  const many = Array.from({ length: 600 }, (_, n) => file(`doc-${String(n).padStart(3, '0')}.json`, '{"blocks":[]}'));
  const folder = await readFolder(many);
  assert.equal(folder.docs.length, 500);
  assert.equal(folder.docs.at(-1).path, 'doc-499.json');
  assert.equal(folder.message, 'Left out 100 files past the 500-file limit (doc-500.json, doc-501.json, doc-502.json and 97 more). Open those past the limit as a folder of their own.');
  const small = await readFolder(THREE(), { maxBytes: Buffer.byteLength(json(A)) + Buffer.byteLength(json(B)) });
  assert.deepEqual(small.docs.map((d) => d.path), ['a.json', 'b.json']);
  assert.match(small.message, /^Left out 1 file past [\d.]+ MB in all \(c\.md\); 1 picture or other media file\. Open those past the limit as a folder of their own\.$/);
});
