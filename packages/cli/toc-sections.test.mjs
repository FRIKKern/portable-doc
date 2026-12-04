import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { toMarkdown } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';
import { writeToc } from './commands/toc.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const h = (level, text) => ({ type: 'heading', level, text });
// A title, then two top sections: Install with four subsections, Use with two.
const guide = () => ({
  blocks: [h(1, 'Guide'), h(2, 'Install'), h(3, 'Mac'), h(3, 'Linux'), h(3, 'Windows'), h(3, 'BSD'), h(2, 'Use'), h(3, 'Read'), h(3, 'Write')],
});

async function withDoc(doc, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toc-sections-'));
  const file = path.join(dir, 'guide.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  try {
    await fn(file, () => JSON.parse(fs.readFileSync(file, 'utf8')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const tocs = (doc) => doc.blocks.flatMap((b, i) => (b.type === 'toc' ? [{ at: i, ...b }] : []));
const link = (text) => ({ text, level: 3, anchor: text.toLowerCase() });

test('--sections gives the section of four one contents under its heading, listing its four links, and no main toc', () =>
  withDoc(guide(), async (file, doc) => {
    const r = await call(['toc', file, '--sections', '--write']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, `${file}: wrote the toc at /blocks/2\n`);
    assert.deepEqual(tocs(doc()), [{ at: 2, type: 'toc', id: 'install-contents', scope: 'section', heading: 'install', items: ['Mac', 'Linux', 'Windows', 'BSD'].map(link) }]);
    assert.ok(validate(doc()).ok);
    // Run again, nothing changes; plain toc --check agrees.
    assert.equal((await call(['toc', file, '--sections', '--check'])).status, 0);
    assert.equal((await call(['toc', file, '--check'])).status, 0);
  }));

test('--min 2 adds one under the section of two as well', () =>
  withDoc(guide(), async (file, doc) => {
    assert.equal((await call(['toc', file, '--sections', '--write'])).status, 0);
    const missing = await call(['toc', file, '--sections', '--min', '2', '--check']);
    assert.equal(missing.status, 1);
    assert.match(missing.stdout, /toc out of date at \/blocks\/8; run portable-doc toc --sections --min 2 --write/);
    assert.equal((await call(['toc', file, '--sections', '--min', '2', '--write'])).status, 0);
    assert.deepEqual(
      tocs(doc()).map((t) => [t.at, t.id, t.heading, t.items.map((it) => it.anchor)]),
      [
        [2, 'install-contents', 'install', ['mac', 'linux', 'windows', 'bsd']],
        [8, 'use-contents', 'use', ['read', 'write']],
      ],
    );
  }));

test('renaming a subsection makes toc --check fail until toc --sections refreshes it', () =>
  withDoc(guide(), async (file, doc) => {
    assert.equal((await call(['toc', file, '--sections', '--write'])).status, 0);
    const renamed = doc();
    renamed.blocks[4].text = 'GNU Linux';
    fs.writeFileSync(file, JSON.stringify(renamed));
    const stale = await call(['toc', file, '--check']);
    assert.equal(stale.status, 1);
    assert.equal(stale.stdout, `${file}: toc out of date at /blocks/2; run portable-doc toc --write\n`);
    assert.equal((await call(['toc', file, '--sections', '--check'])).status, 1);
    assert.equal((await call(['toc', file, '--sections', '--write'])).status, 0);
    assert.deepEqual(tocs(doc())[0].items[1], { text: 'GNU Linux', level: 3, anchor: 'gnu-linux' });
    assert.equal((await call(['toc', file, '--check'])).status, 0);
    // No main toc was added along the way.
    assert.equal(tocs(doc()).length, 1);
  }));

test('a section whose subsections drop below the minimum loses its contents', () =>
  withDoc(guide(), async (file, doc) => {
    assert.equal((await call(['toc', file, '--sections', '--write'])).status, 0);
    const cut = doc();
    cut.blocks.splice(4, 2);
    fs.writeFileSync(file, JSON.stringify(cut));
    assert.equal((await call(['toc', file, '--sections', '--check'])).status, 1);
    const r = await call(['toc', file, '--sections', '--write']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(tocs(doc()), []);
    assert.deepEqual(doc().blocks.map((b) => b.text), ['Guide', 'Install', 'Mac', 'BSD', 'Use', 'Read', 'Write']);
  }));

test('a main toc and section contents are kept apart: each gets its own items', () => {
  const blocks = [h(1, 'Guide'), { type: 'toc' }].concat(guide().blocks.slice(1));
  assert.equal(writeToc(blocks, { sections: { min: 3 } }).changed, true);
  assert.equal(blocks[1].scope, undefined);
  assert.equal(blocks[1].items.length, 9);
  assert.deepEqual([blocks[3].id, blocks[3].items.length], ['install-contents', 4]);
  // Plain toc keeps both in step and changes nothing more.
  assert.equal(writeToc(blocks).changed, false);
});

test('--min goes with --sections', async () => {
  const r = await call(['toc', 'guide.json', '--min', '2']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--min goes with --sections/);
});

test('writers show a section contents titled "In this section"', () =>
  withDoc(guide(), async (file, doc) => {
    assert.equal((await call(['toc', file, '--sections', '--write'])).status, 0);
    const html = await call(['render', file, '--format', 'html']);
    assert.equal(html.status, 0, html.stderr);
    assert.match(html.stdout, /<nav class="bp-toc" aria-label="In this section"><p class="bp-toc__title">In this section<\/p><ol class="bp-toc__list"><li[^>]*><a href="#mac">Mac<\/a>/);
    assert.match(toMarkdown(doc()), /## Install\n\nIn this section\n\n- \[Mac\]\(#mac\)\n/);
  }));
