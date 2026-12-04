// The playground's Links pane with an Open folder (folder-links.js): links between the folder's docs checked
// as `portable-doc links --check` checks the same files, dead ones with their reason and closest match, live
// ones with the doc and heading a click opens; and the logic bundles for the browser with no node: import.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from '../packages/cli/index.js';
import { edit } from './playground/folder.js';
import { folderLinks, NO_DOC, NO_HEADING } from './playground/folder-links.js';
import { browserBuildSync as buildSync } from './playground/build.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const h = (text) => ({ type: 'heading', level: 2, text });
const p = (text) => ({ type: 'paragraph', text });
const link = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });
const DOCS = {
  'a.json': { title: 'A', blocks: [h('Intro'), link('./b.json#setup'), link('./b.json#nope'), link('./b.json#setp'), link('./gone.json'), link('#intro'), link('#intr'), link('https://example.com'), wiki('B#Install'), wiki('Nowhere'), wiki('B#instal')] },
  'b.json': { title: 'B', blocks: [h('Setup'), p('Run it.'), h('Install'), link('./a.json'), link('./notes/c.json#keys')] },
  'notes/c.json': { title: 'C', blocks: [h('Keys'), link('../b.json#install'), link('../a.json#outro'), link('./d.json')] },
};
const folder = { docs: Object.entries(DOCS).map(([name, doc]) => ({ path: name, text: JSON.stringify(doc, null, 2), base: '', past: [], problems: 0 })), open: 0 };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-folder-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
fs.mkdirSync(path.join(dir, 'notes'));
for (const [name, doc] of Object.entries(DOCS)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc, null, 2));

/** `links --check --json` on the folder's files: its missing rows, each file named by its path in the folder. */
async function cliMissing() {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  const status = await main(['links', '--check', '--json', ...Object.keys(DOCS).map((name) => path.join(dir, name))], io);
  assert.equal(status, 1, 'links --check finds missing links');
  return JSON.parse(out).missing.map((m) => ({ file: path.relative(dir, m.file).split(path.sep).join('/'), href: m.href, near: m.near }));
}

const row = (checked, i, href) => checked.docs[i].list.find((l) => l.href === href);

test('a ./b.json#setup link is live and a click opens b at its Setup heading; ./b.json#nope is dead: no such heading', () => {
  const checked = folderLinks(folder);
  const setup = row(checked, 0, './b.json#setup');
  assert.equal(setup.dead, false);
  assert.deepEqual(setup.to, { index: 1, heading: { id: 'setup', text: 'Setup', path: '/blocks/0' } });
  assert.deepEqual(row(checked, 0, './b.json#nope'), { href: './b.json#nope', text: 'see', path: '/blocks/2', unsafe: false, dead: true, reason: NO_HEADING, near: undefined }, 'no anchor within 2 edits, as links --check says');
  assert.equal(row(checked, 0, './b.json#setp').near, './b.json#setup');
  assert.deepEqual([row(checked, 0, './gone.json').dead, row(checked, 0, './gone.json').reason], [true, NO_DOC]);
  assert.deepEqual([row(checked, 0, '#intr').reason, row(checked, 0, '#intr').near], [NO_HEADING, '#intro']);
  assert.deepEqual(row(checked, 0, 'https://example.com'), { href: 'https://example.com', text: 'see', path: '/blocks/7', unsafe: false, dead: false }, 'a URL is listed, not checked');
  assert.deepEqual(row(checked, 0, '[[B#Install]]').to, { index: 1, heading: { id: 'install', text: 'Install', path: '/blocks/2' } });
  assert.deepEqual([row(checked, 0, '[[Nowhere]]').reason, row(checked, 0, '[[B#instal]]').reason, row(checked, 0, '[[B#instal]]').near], [NO_DOC, NO_HEADING, '[[B#install]]']);
  assert.deepEqual(row(checked, 2, '../b.json#install').to, { index: 1, heading: { id: 'install', text: 'Install', path: '/blocks/2' } }, 'a link up out of notes/');
  assert.deepEqual(row(checked, 1, './notes/c.json#keys').to.index, 2);
});

test('the folder count and every dead link equal links --check on the same files', async () => {
  const checked = folderLinks(folder);
  const ours = checked.docs.flatMap((d, i) => d.list.filter((l) => l.dead).map((l) => ({ file: folder.docs[i].path, href: l.href, near: l.near ?? null })));
  const cli = await cliMissing();
  assert.equal(checked.dead, cli.length);
  assert.deepEqual(ours, cli);
  assert.ok(checked.dead >= 8, 'the folder has dead links to count');
});

test('an edit reads again only the doc it changed, and a fixed heading makes its links live', () => {
  const first = folderLinks(folder);
  const fixed = JSON.parse(folder.docs[0].text);
  fixed.blocks[0] = h('Outro');
  const next = edit({ ...folder, open: 0 }, JSON.stringify(fixed));
  const again = folderLinks(next, first);
  assert.equal(again.read.get('b.json'), first.read.get('b.json'), 'b.json is not read again');
  assert.notEqual(again.read.get('a.json'), first.read.get('a.json'));
  assert.equal(row(again, 2, '../a.json#outro').dead, false);
  assert.equal(row(again, 0, '#intro').dead, true);
});

test('a doc that does not parse has no list; the folder is still counted', () => {
  const broken = { ...folder, docs: [...folder.docs, { path: 'bad.json', text: '{ nope', base: '', past: [], problems: 1 }] };
  const checked = folderLinks(broken);
  assert.equal(checked.docs[3], null);
  assert.equal(checked.dead, folderLinks(folder).dead);
});

test('folder-links.js bundles for the browser with the links --check code, not a copy, and the Links pane reads it', () => {
  const { metafile, outputFiles } = buildSync({ absWorkingDir: root, entryPoints: ['scripts/playground/folder-links.js'], bundle: true, format: 'esm', platform: 'browser', metafile: true, write: false, logLevel: 'silent' });
  const inputs = Object.keys(metafile.inputs);
  for (const file of ['packages/cli/wikilinks.js', 'packages/cli/link-list.js', 'packages/cli/doc-anchors.js', 'packages/cli/closest.js']) assert.ok(inputs.includes(file), `${file} is bundled`);
  assert.deepEqual(inputs.filter((file) => file.startsWith('node:') || file.includes('packages/cli/commands/')), []);
  assert.doesNotMatch(Buffer.from(outputFiles[0].contents).toString('utf8'), /\bfrom\s*["']node:/);
  assert.match(fs.readFileSync(path.join(root, 'scripts/playground/main.jsx'), 'utf8'), /from '\.\/folder-links\.js'/);
});
