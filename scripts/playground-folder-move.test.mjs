// The playground's Move to… (folder-move.js): in an opened folder, a section of the open doc moves to another
// doc as portable-doc move-section moves it, clashing ids renamed and links in every doc following, as one
// step that undoMove takes back; and the move bundles for the browser with move-section's own code.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from '../packages/cli/index.js';
import { readFolder } from './playground/folder.js';
import { moveAcross, undoMove } from './playground/folder-move.js';
import { browserBuildSync as buildSync } from './playground/build.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const heading = (id, value) => ({ type: 'heading', level: 2, id, content: [{ type: 'text', value }] });
const para = (id, value) => ({ type: 'paragraph', id, content: [{ type: 'text', value }] });
const link = (id, href) => ({ type: 'paragraph', id, content: [{ type: 'text', value: 'See', marks: [{ type: 'link', href }] }] });
const hrefOf = (block) => block.content[0].marks[0].href;
const DOCS = {
  'a.json': { title: 'A', blocks: [heading('intro', 'Intro'), link('see', '#install'), heading('install', 'Install'), para('step', 'Run it.'), para('note', 'Then check.'), heading('use', 'Use')] },
  'b.json': { title: 'B', blocks: [para('note', 'Already here.')] },
  'c.json': { title: 'C', blocks: [link('c1', './a.json#install'), link('c2', './a.json#use')] },
};
const file = (name, text) => ({ name, webkitRelativePath: `docs/${name}`, size: Buffer.byteLength(text), text: async () => text });
const opened = () => readFolder(Object.entries(DOCS).map(([name, doc]) => file(name, JSON.stringify(doc, null, 2))));
const docsOf = (folder) => folder.docs.map((d) => JSON.parse(d.text));

test("moving a.json's Install to b.json moves its blocks, renames the clashing id and rewrites links in a and c; undo takes all three back", async () => {
  const folder = await opened();
  const before = folder.docs.map((d) => d.text);
  const out = moveAcross(folder, '/blocks/2', 1, folder.docs[0].text);
  assert.equal(out.error, undefined, out.error);
  const [a, b, c] = docsOf(out.folder);
  assert.deepEqual(a.blocks.map((x) => x.id), ['intro', 'see', 'use']);
  assert.equal(hrefOf(a.blocks[1]), './b.json#install');
  assert.deepEqual(b.blocks.map((x) => x.id), ['note', 'install', 'step', 'note-2']);
  assert.equal(hrefOf(c.blocks[0]), './b.json#install');
  assert.equal(hrefOf(c.blocks[1]), './a.json#use', 'a link to what stayed is left');
  assert.equal(out.text, out.folder.docs[0].text, 'the editor shows the open doc after the move');
  assert.match(out.message, /^Moved 3 blocks to b\.json; 1 id renamed, 2 links rewritten\.$/);

  const back = undoMove(out.folder);
  assert.deepEqual(back.folder.docs.map((d) => d.text), before, 'one undo takes the move back in all three docs');
  assert.equal(back.text, before[0]);
  assert.equal(back.folder.lastMove, null);
  assert.equal(undoMove(back.folder), null);
});

test('the move in the playground gives the docs portable-doc move-section gives on the same files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folder-move-'));
  try {
    for (const [name, doc] of Object.entries(DOCS)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc, null, 2));
    const said = { out: '', err: '' };
    const io = { stdout: (t) => void (said.out += t), stderr: (t) => void (said.err += t), readStdin: async () => '', stdinIsTTY: false };
    const status = await main(['move-section', path.join(dir, 'a.json'), '#install', path.join(dir, 'b.json'), '--root', dir], io);
    assert.equal(status, 0, said.err);
    const folder = await opened();
    const out = moveAcross(folder, '/blocks/2', 1, folder.docs[0].text);
    assert.deepEqual(docsOf(out.folder), Object.keys(DOCS).map((name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a move into the open doc, of a nested heading, or after an edit to a moved doc changes nothing', async () => {
  const folder = await opened();
  assert.match(moveAcross(folder, '/blocks/2', 0, folder.docs[0].text).error, /in that doc already/);
  assert.match(moveAcross(folder, '/blocks/9', 1, folder.docs[0].text).error, /top-level heading/);
  const out = moveAcross(folder, '/blocks/2', 2, folder.docs[0].text);
  const edited = { ...out.folder, docs: out.folder.docs.map((d, i) => (i === 2 ? { ...d, text: `${d.text} ` } : d)) };
  assert.equal(undoMove(edited), null, 'an edit since the move keeps undo from overwriting it');
});

test('the move bundles for the browser with move-section-core.js, no node: import and no command module, and the playground uses it', () => {
  const { metafile, outputFiles } = buildSync({ absWorkingDir: root, entryPoints: ['scripts/playground/folder-move.js'], bundle: true, format: 'esm', platform: 'browser', metafile: true, write: false, logLevel: 'silent' });
  const inputs = Object.keys(metafile.inputs);
  assert.ok(inputs.includes('packages/cli/move-section-core.js'), "move-section's code is bundled, not copied");
  assert.deepEqual(inputs.filter((f) => f.startsWith('node:') || f.includes('packages/cli/commands/')), []);
  assert.doesNotMatch(Buffer.from(outputFiles[0].contents).toString('utf8'), /\bfrom\s*["']node:/);
  assert.match(fs.readFileSync(path.join(root, 'scripts/playground/main.jsx'), 'utf8'), /from '\.\/folder-move\.js'/);
});
