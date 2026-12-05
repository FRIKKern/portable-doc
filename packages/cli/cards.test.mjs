// SPDX-License-Identifier: Apache-2.0
// portable-doc cards: a folder's landing cards block, written, refreshed in place and checked for CI.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-cards-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['cards', ...args], io);
  return r;
}

const para = (text) => ({ type: 'paragraph', text });
const put = (dir, name, doc) => {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
};
let n = 0;
/** A folder of three docs (one with a summary and image), a draft and a subfolder with an index doc. */
function site() {
  const dir = path.join(root, `site-${n++}`);
  put(dir, 'start.json', { title: 'Get started', meta: { summary: 'Install it and write a first doc.', image: './img/start.png', order: 1 }, blocks: [para('Long words here.')] });
  put(dir, 'guides.json', { title: 'Guides', meta: { order: 2 }, blocks: [para('How to moor at the fuel dock.')] });
  put(dir, 'api.json', { title: 'API', meta: { order: 3 }, blocks: [para('Every call the harbour answers.')] });
  put(dir, 'wip.json', { title: 'Half done', meta: { draft: true }, blocks: [para('Not yet.')] });
  put(dir, 'boats/index.json', { title: 'Boats', meta: { order: 4 }, blocks: [para('Each boat in the harbour.')] });
  put(dir, 'boats/ferry.json', { title: 'Ferry', blocks: [para('The ferry.')] });
  return dir;
}
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const cardsIn = (doc) => doc.blocks.find((b) => b.type === 'cards' && b.meta?.generated === true);

test('a folder with three docs and a subfolder with an index writes four cards with titles, summaries and links; a draft is left out', async () => {
  const dir = site();
  const r = await call([dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /4 cards, written/);
  const doc = read(path.join(dir, 'index.json'));
  assert.equal(doc.title, path.basename(dir));
  assert.deepEqual(cardsIn(doc).items, [
    { title: 'Get started', text: 'Install it and write a first doc.', href: './start.json', image: './img/start.png' },
    { title: 'Guides', text: 'How to moor at the fuel dock.', href: './guides.json' },
    { title: 'API', text: 'Every call the harbour answers.', href: './api.json' },
    { title: 'Boats', text: 'Each boat in the harbour.', href: './boats/index.json' },
  ]);
  assert.ok(!JSON.stringify(doc).includes('Half done'), 'the draft is left out');
});

test('adding a doc makes --check fail until a refresh adds its card', async () => {
  const dir = site();
  assert.equal((await call([dir])).status, 0);
  assert.equal((await call([dir, '--check'])).status, 0);
  put(dir, 'faq.json', { title: 'FAQ', blocks: [para('Questions people ask.')] });
  const stale = await call([dir, '--check']);
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /cards out of date/);
  assert.equal(cardsIn(read(path.join(dir, 'index.json'))).items.length, 4, '--check writes nothing');
  assert.equal((await call([dir])).status, 0);
  assert.equal((await call([dir, '--check'])).status, 0);
  assert.ok(cardsIn(read(path.join(dir, 'index.json'))).items.some((c) => c.title === 'FAQ' && c.href === './faq.json'));
});

test('a hand-written block elsewhere in index.json is kept on refresh', async () => {
  const dir = site();
  put(dir, 'index.json', { title: 'Docs', blocks: [{ type: 'heading', level: 1, text: 'Welcome' }, para('Written by hand.')] });
  assert.equal((await call([dir])).status, 0);
  put(dir, 'faq.json', { title: 'FAQ', blocks: [para('Questions.')] });
  assert.equal((await call([dir])).status, 0);
  const doc = read(path.join(dir, 'index.json'));
  assert.equal(doc.title, 'Docs');
  assert.deepEqual(doc.blocks.slice(0, 2), [{ type: 'heading', level: 1, text: 'Welcome' }, para('Written by hand.')]);
  assert.equal(doc.blocks.filter((b) => b.type === 'cards').length, 1, 'one generated block, replaced');
  assert.equal(cardsIn(doc).items.length, 5);
});

test('--sort title orders the cards by title; -o elsewhere links back into the folder', async () => {
  const dir = site();
  const out = path.join(root, `landing-${n++}.json`);
  assert.equal((await call([dir, '--sort', 'title', '-o', out])).status, 0);
  const items = cardsIn(read(out)).items;
  assert.deepEqual(items.map((c) => c.title), ['API', 'Boats', 'Get started', 'Guides']);
  assert.equal(items.find((c) => c.title === 'API').href, `./${path.basename(dir)}/api.json`);
  assert.equal(items.find((c) => c.title === 'Get started').image, `./${path.basename(dir)}/img/start.png`);
});

test('--depth 2 lists the docs inside subfolders; a bad --sort or a file for the folder is a usage error', async () => {
  const dir = site();
  assert.equal((await call([dir, '--depth', '2'])).status, 0);
  const titles = cardsIn(read(path.join(dir, 'index.json'))).items.map((c) => c.title);
  assert.ok(titles.includes('Ferry') && titles.includes('Boats'), titles.join(', '));
  assert.equal((await call([dir, '--sort', 'date'])).status, 2);
  assert.equal((await call([path.join(dir, 'api.json')])).status, 2);
});

test('a doc that is bad JSON is named and nothing is written', async () => {
  const dir = site();
  fs.writeFileSync(path.join(dir, 'broken.json'), '{ "blocks": [ }');
  const r = await call([dir]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /broken\.json/);
  assert.ok(!fs.existsSync(path.join(dir, 'index.json')));
});
