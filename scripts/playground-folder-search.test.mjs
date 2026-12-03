// The playground's folder search (folder-search.js): every section of an open folder ranked as
// portable-doc search ranks them, with the same anchors and snippets; an edit indexes only the doc that
// changed; a folder past the folder limits is not indexed; and it bundles for the browser with no node: import.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { main } from '../packages/cli/index.js';
import { MAX_FOLDER_FILES, edit, readFolder, switchTo } from './playground/folder.js';
import { folderIndex, refreshIndex, searchFolder, snippetParts } from './playground/folder-search.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const DOCS = {
  'a.json': {
    title: 'Setup',
    blocks: [
      { type: 'paragraph', text: 'How to get going on each system.' },
      { type: 'heading', level: 2, text: 'Install on Windows' },
      { type: 'paragraph', text: 'Run the installer, then restart Windows once.' },
      { type: 'heading', level: 2, text: 'Install on Linux' },
      { type: 'paragraph', text: 'Use the package manager to install it.' },
    ],
  },
  'b.json': [
    { type: 'heading', level: 2, text: 'Upgrading' },
    { type: 'paragraph', text: 'Install the new release over the old one; Windows keeps your settings.' },
  ],
  'c.json': {
    blocks: [
      { type: 'heading', level: 1, text: 'Keys' },
      { type: 'paragraph', text: 'Rotate keys every quarter.' },
    ],
  },
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folder-search-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
for (const [name, doc] of Object.entries(DOCS)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc, null, 2));
// The files as the folder picker gives them.
const picked = () => Object.keys(DOCS).map((name) => {
  const text = fs.readFileSync(path.join(dir, name), 'utf8');
  return { name, webkitRelativePath: `notes/${name}`, size: Buffer.byteLength(text), text: async () => text };
});

async function cliSearch(words) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  await main(['search', '--json', words, dir], io);
  return JSON.parse(stdout).map((row) => ({ ...row, file: path.relative(dir, row.file) }));
}
const searchRows = (hits) => hits.map(({ index, at, ...row }) => row);

test('for "install windows" a folder of three docs gives the rows, anchors and snippets portable-doc search --json gives', async () => {
  const folder = await readFolder(picked());
  const state = folderIndex();
  assert.deepEqual(refreshIndex(state, folder), ['a.json', 'b.json', 'c.json']);
  const hits = searchFolder(state, folder, 'install windows');
  const cli = await cliSearch('install windows');
  assert.ok(cli.length >= 2, JSON.stringify(cli));
  assert.deepEqual(searchRows(hits), cli);
  assert.deepEqual(hits.slice(0, 1).map((h) => [h.file, h.anchor, h.heading]), [['a.json', 'install-on-windows', 'Install on Windows']]);
  assert.deepEqual(hits.map((h) => folder.docs[h.index].path), hits.map((h) => h.file));
  const b = hits.find((h) => h.file === 'b.json');
  assert.equal(b.at, '/0', 'a bare blocks array points at its heading without /blocks');
  assert.equal(hits[0].at, '/blocks/1');
  assert.deepEqual(snippetParts('Run **install** now').map((p) => p.hit), [false, true, false]);
});

test('an edit adding a matching section is found by the next query, and only that doc is indexed again', async () => {
  const read = await readFolder(picked());
  let folder = switchTo(read, 2, read.docs[0].text);
  const state = folderIndex();
  refreshIndex(state, folder);
  assert.deepEqual(searchFolder(state, folder, 'firewall'), []);
  const blocks = [...DOCS['c.json'].blocks, { type: 'heading', level: 2, text: 'Firewall' }, { type: 'paragraph', text: 'Open the firewall port.' }];
  folder = edit(folder, JSON.stringify({ blocks }, null, 2));
  assert.deepEqual(refreshIndex(state, folder), ['c.json']);
  const hits = searchFolder(state, folder, 'firewall');
  assert.deepEqual(hits.map((h) => [h.file, h.anchor, h.at, h.index]), [['c.json', 'firewall', '/blocks/2', 2]]);
  assert.deepEqual(refreshIndex(state, folder), [], 'nothing changed, nothing indexed again');
});

test('blank or only common words find nothing, and a folder past the file limit is not indexed', async () => {
  const folder = await readFolder(picked());
  const state = folderIndex();
  refreshIndex(state, folder);
  assert.deepEqual(searchFolder(state, folder, '   '), []);
  assert.deepEqual(searchFolder(state, folder, 'the how'), []);
  const many = { open: 0, docs: Array.from({ length: MAX_FOLDER_FILES + 1 }, (_, i) => ({ path: `n${i}.json`, text: '[]' })) };
  assert.deepEqual(refreshIndex(state, many), []);
  assert.equal(state.tooBig, true);
  assert.deepEqual(searchFolder(state, many, 'install'), []);
});

test('the folder search bundles search-index.js for the browser with no node: import', () => {
  const { metafile, outputFiles } = buildSync({
    absWorkingDir: root,
    entryPoints: ['scripts/playground/folder-search.js'],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    jsx: 'automatic',
    loader: { '.md': 'text' },
    external: ['react', 'react/jsx-runtime', 'react-dom'],
    metafile: true,
    write: false,
    logLevel: 'silent',
  });
  const inputs = Object.keys(metafile.inputs);
  assert.ok(inputs.includes('packages/cli/search-index.js'), 'the index code is bundled, not copied');
  assert.deepEqual(inputs.filter((file) => file.startsWith('node:') || file.includes('packages/cli/commands/')), []);
  assert.doesNotMatch(Buffer.from(outputFiles[0].contents).toString('utf8'), /\bfrom\s*["']node:/);
});
