import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

async function call(args, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

async function inTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-toc-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const docs = {
  'install.json': { title: 'Install', blocks: [{ type: 'heading', level: 1, text: 'Getting it' }, { type: 'heading', level: 2, text: 'Steps' }, { type: 'paragraph', text: 'Run the setup.' }] },
  'use.json': { title: 'Use it', blocks: [{ type: 'paragraph', text: 'Open a doc.' }, { type: 'heading', level: 1, text: 'Open', id: 'open' }, { type: 'heading', level: 3, text: 'Deep' }] },
  'faq.json': { blocks: [{ type: 'heading', level: 1, text: 'Questions' }, { type: 'heading', level: 2, text: 'Steps' }] },
};

const write = (dir) => Object.entries(docs).map(([n, d]) => (fs.writeFileSync(path.join(dir, n), JSON.stringify(d)), path.join(dir, n)));
const link = (value, href) => [{ type: 'text', value, marks: [{ type: 'link', href }] }];

test('merge --title-page --toc --depth 2 opens with an h1, links to each part and a toc block as toc --write writes it', () =>
  inTmp(async (dir) => {
    const files = write(dir);
    const r = await call(['merge', ...files, '--title-page', 'Handbook', '--toc', '--depth', '2']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    const merged = JSON.parse(r.stdout);
    assert.deepEqual(merged.blocks[0], { type: 'heading', id: 'handbook', level: 1, content: [{ type: 'text', value: 'Handbook' }] });
    assert.deepEqual(merged.blocks[1], { type: 'list', items: [link('Install', '#getting-it'), link('Use it', '#open'), link('faq', '#questions')] });
    assert.equal(merged.blocks[2].type, 'toc');
    assert.equal(merged.blocks[2].depth, 2);
    assert.deepEqual(validate(merged), { ok: true });
    // The links land: each is an anchor of the toc block's items.
    const anchors = merged.blocks[2].items.map((i) => i.anchor);
    for (const item of merged.blocks[1].items) assert.ok(anchors.includes(item[0].marks[0].href.slice(1)), item[0].marks[0].href);
    assert.deepEqual(anchors, ['handbook', 'getting-it', 'steps', 'open', 'deep', 'questions', 'steps-2']);

    // toc --write on the merged doc changes nothing.
    const out = path.join(dir, 'handbook.json');
    fs.writeFileSync(out, r.stdout);
    const again = await call(['toc', out, '--depth', '2', '--write']);
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stdout, /toc up to date/);
    assert.equal(fs.readFileSync(out, 'utf8'), r.stdout);
  }));

test('merge -o writes the same doc; --headings --nest links each part to its heading and the toc lists those headings first', () =>
  inTmp(async (dir) => {
    const files = write(dir);
    const out = path.join(dir, 'book.json');
    const r = await call(['merge', ...files, '--headings', '--nest', '--title-page', 'Handbook', '--toc', '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
    const merged = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.deepEqual(merged.blocks[1].items, [link('Install', '#install'), link('Use it', '#use-it'), link('faq', '#faq')]);
    const items = merged.blocks[2].items;
    assert.deepEqual(items.filter((i) => i.level === 2).map((i) => i.anchor), ['install', 'use-it', 'faq']);
    assert.deepEqual(validate(merged), { ok: true });
    const check = await call(['toc', out, '--check']);
    assert.equal(check.status, 0, check.stdout);
  }));

test('merge --toc alone puts the toc after the first top-level heading', () =>
  inTmp(async (dir) => {
    const files = write(dir);
    const r = await call(['merge', ...files, '--toc']);
    assert.equal(r.status, 0, r.stderr);
    const merged = JSON.parse(r.stdout);
    assert.equal(merged.blocks[0].text, 'Getting it');
    assert.equal(merged.blocks[1].type, 'toc');
    assert.equal(merged.blocks[1].depth, undefined);
    assert.deepEqual(validate(merged), { ok: true });
  }));

test('without the flags the output is unchanged; --depth needs --toc and an empty --title-page is refused', () =>
  inTmp(async (dir) => {
    const files = write(dir);
    const r = await call(['merge', ...files]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout).blocks, Object.values(docs).flatMap((d) => d.blocks));
    for (const bad of [['--depth', '2'], ['--toc', '--depth', '7'], ['--title-page', ' ']]) {
      const u = await call(['merge', ...files, ...bad]);
      assert.equal(u.status, 2, bad.join(' '));
      assert.equal(u.stdout, '');
    }
  }));
