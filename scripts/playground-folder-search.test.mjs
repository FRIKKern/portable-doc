// The playground's folder search (folder-search.js): an Open folder's sections ranked as portable-doc
// search ranks them, with the same anchors and snippets; an edit indexes only the doc it changed; a
// folder past the folder limits is not indexed; and the logic bundles for the browser with no node: import.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from '../packages/cli/index.js';
import { edit, MAX_FOLDER_FILES, readFolder, switchTo } from './playground/folder.js';
import { folderIndex, searchFolder } from './playground/folder-search.js';
import { headingsOf } from './playground/outline.js';
import { browserBuildSync as buildSync } from './playground/build.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const p = (text) => ({ type: 'paragraph', text });
const h = (text) => ({ type: 'heading', level: 2, text });
const DOCS = {
  'guide.json': { title: 'Guide', blocks: [p('A short tour.'), h('Install on Windows'), p('Run the install wizard; Windows asks to allow it.'), h('Install on macOS'), p('Drag the app to Applications.')] },
  'faq.json': { title: 'FAQ', blocks: [h('Upgrading'), p('Install the new release over the old one; Windows keeps your settings.'), h('Fonts'), p('Any font works.')] },
  'notes/keys.json': { title: 'Keys', blocks: [h('Rotate keys'), p('Make a new key, then drop the old one.')] },
};
const json = (doc) => JSON.stringify(doc, null, 2);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folder-search-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
fs.mkdirSync(path.join(dir, 'notes'));
for (const [name, doc] of Object.entries(DOCS)) fs.writeFileSync(path.join(dir, name), json(doc));

// The folder as the picker gives it: each file's path under the folder picked, its size and its text.
const picked = () => Object.entries(DOCS).map(([name, doc]) => ({ name: name.split('/').at(-1), webkitRelativePath: `docs/${name}`, size: Buffer.byteLength(json(doc)), text: async () => json(doc) }));

async function cliSearch(words) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  const status = await main(['search', words, dir, '--json'], io);
  assert.equal(status, 0, `search ${words} finds sections`);
  return JSON.parse(out).map((r) => ({ file: path.relative(dir, r.file).split(path.sep).join('/'), anchor: r.anchor, heading: r.heading, path: r.path, score: r.score, snippet: r.snippet }));
}
const shape = (hits) => hits.map(({ file, anchor, heading, path: at, score, snippet }) => ({ file, anchor, heading, path: at, score, snippet }));

test('"install windows" over a folder of three docs gives the same results, anchors and snippets as portable-doc search --json', async () => {
  const folder = await readFolder(picked());
  const hits = searchFolder(folderIndex(folder), 'install windows');
  assert.deepEqual(shape(hits), await cliSearch('install windows'));
  assert.deepEqual(hits.slice(0, 2).map((r) => `${r.file}#${r.anchor}`), ['guide.json#install-on-windows', 'faq.json#upgrading']);
  assert.equal(hits[0].snippet, 'Run the **install** wizard; **Windows** asks to allow it.');
});

test('a hit opens its doc: its index is that doc, and its pointer is the heading the Outline selects', async () => {
  let folder = await readFolder(picked());
  const [hit] = searchFolder(folderIndex(folder), 'rotate keys');
  assert.equal(folder.docs[hit.index].path, 'notes/keys.json');
  folder = switchTo(folder, hit.index, folder.docs[folder.open].text);
  const heads = headingsOf(JSON.parse(folder.docs[folder.open].text));
  assert.deepEqual(heads.find((x) => x.path === hit.pointer)?.text, 'Rotate keys');
  // A doc that is a bare list of blocks has its heading at /0, not /blocks/0.
  const bare = { docs: [{ path: 'list.json', text: json([h('Rotate keys'), p('Often.')]) }], open: 0 };
  const [onList] = searchFolder(folderIndex(bare), 'rotate');
  assert.equal(onList.pointer, '/0');
  assert.equal(headingsOf(JSON.parse(bare.docs[0].text))[0].path, onList.pointer);
});

test('an edit adding a matching section is found by the next query, and only the edited doc is indexed again', async () => {
  let folder = await readFolder(picked());
  const first = folderIndex(folder);
  assert.equal(searchFolder(first, 'gateway').length, 0);
  const before = new Map(first.index.entries().map((e) => [e, e.file]));
  const guide = folder.docs.findIndex((d) => d.path === 'guide.json');
  folder = switchTo(folder, guide, folder.docs[folder.open].text);
  folder = edit(folder, json({ ...DOCS['guide.json'], blocks: [...DOCS['guide.json'].blocks, h('Gateway setup'), p('Point the gateway at the server.')] }));
  const next = folderIndex(folder, first);
  assert.equal(next.index, first.index, 'the same index, refreshed in place');
  const [hit] = searchFolder(next, 'gateway');
  assert.deepEqual({ file: hit.file, anchor: hit.anchor }, { file: 'guide.json', anchor: 'gateway-setup' });
  for (const e of next.index.entries()) if (e.file !== 'guide.json') assert.ok(before.has(e), `${e.file} kept its entries`);
  assert.equal(folderIndex(folder, next).index, next.index, 'nothing changed, nothing indexed');
});

test('a folder past the folder limits is not indexed, and common words alone find nothing', async () => {
  const many = { docs: Array.from({ length: MAX_FOLDER_FILES + 1 }, (_, i) => ({ path: `d${i}.json`, text: json([h('Install')]) })), open: 0 };
  const state = folderIndex(many);
  assert.equal(state.index, null);
  assert.deepEqual(searchFolder(state, 'install'), []);
  assert.deepEqual(searchFolder(folderIndex(await readFolder(picked())), 'the and how'), []);
  assert.deepEqual(searchFolder(null, 'install'), []);
});

test('the folder search bundles for the browser with no node: import, and the playground uses it', () => {
  const { metafile, outputFiles } = buildSync({ absWorkingDir: root, entryPoints: ['scripts/playground/folder-search.js'], bundle: true, format: 'esm', platform: 'browser', metafile: true, write: false, logLevel: 'silent' });
  const inputs = Object.keys(metafile.inputs);
  assert.ok(inputs.includes('packages/cli/search-index.js'), 'the index code is bundled, not copied');
  assert.deepEqual(inputs.filter((file) => file.startsWith('node:') || file.includes('packages/cli/commands/')), []);
  assert.doesNotMatch(Buffer.from(outputFiles[0].contents).toString('utf8'), /\bfrom\s*["']node:/);
  assert.match(fs.readFileSync(path.join(root, 'scripts/playground/main.jsx'), 'utf8'), /from '\.\/folder-search\.js'/);
});
