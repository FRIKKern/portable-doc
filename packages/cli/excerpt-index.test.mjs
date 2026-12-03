// SPDX-License-Identifier: Apache-2.0
// excerpt --index: one folder's listing for a site's index and tag pages, newest first, drafts left out
// unless --drafts, tags grouped with --by-tag, and the same bytes on every run.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const doc = (title, text, meta) => ({ title, ...(meta ? { meta } : {}), blocks: [{ id: 'p', type: 'paragraph', text }] });

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excerpt-index-'));
  fs.mkdirSync(path.join(dir, 'posts'));
  const files = {
    'posts/winter.json': doc('Winter mooring', 'Moor at the fuel dock before the ice comes in.', { date: '2026-01-05', tags: ['harbour', 'winter'] }),
    'spring.json': doc('Spring tides', 'Check the tides before you sail out.', { date: '2026-03-01T08:30:00Z', tags: ['harbour'] }),
    'about.json': doc('About', 'Notes on the harbour.'),
    'draft.json': doc('Half done', 'Not ready yet.', { date: '2026-06-01', draft: true, tags: ['winter'] }),
  };
  for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  return dir;
}

const row = (p, title, excerpt, date, tags, words, draft = false) => ({ path: p, title, excerpt, date, updated: null, tags, words, minutes: 1, draft });
const SPRING = row('spring.json', 'Spring tides', 'Check the tides before…', '2026-03-01T08:30:00Z', ['harbour'], 7);
const WINTER = row('posts/winter.json', 'Winter mooring', 'Moor at the fuel…', '2026-01-05T00:00:00Z', ['harbour', 'winter'], 10);
const ABOUT = row('about.json', 'About', 'Notes on the harbour.', null, [], 4);
const DRAFT = row('draft.json', 'Half done', 'Not ready yet.', '2026-06-01T00:00:00Z', ['winter'], 3, true);

test('excerpt --index writes the folder listing newest first, undated last, the draft left out', async () => {
  const dir = folder();
  const out = path.join(dir, 'index.json');
  const r = await call(['excerpt', dir, '--index', out, '--words', '4']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, `${out}: 3 docs\n`);
  assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), { items: [SPRING, WINTER, ABOUT] });
  fs.rmSync(dir, { recursive: true });
});

test('excerpt --index --drafts keeps the draft; --by-tag maps each tag to its paths', async () => {
  const dir = folder();
  const drafts = await call(['excerpt', dir, '--index', '-', '--words', '4', '--drafts']);
  assert.equal(drafts.status, 0, drafts.stderr);
  assert.deepEqual(JSON.parse(drafts.stdout), { items: [DRAFT, SPRING, WINTER, ABOUT] });

  const tagged = await call(['excerpt', dir, '--index', '-', '--words', '4', '--by-tag']);
  assert.equal(tagged.status, 0, tagged.stderr);
  assert.deepEqual(JSON.parse(tagged.stdout), { items: [SPRING, WINTER, ABOUT], tags: { harbour: ['spring.json', 'posts/winter.json'], winter: ['posts/winter.json'] } });
  fs.rmSync(dir, { recursive: true });
});

test('excerpt --index gives identical bytes on a second run and does not read its own listing back', async () => {
  const dir = folder();
  const out = path.join(dir, 'index.json');
  const first = await call(['excerpt', dir, '--index', out, '--by-tag']);
  assert.equal(first.status, 0, first.stderr);
  const bytes = fs.readFileSync(out);
  const second = await call(['excerpt', dir, '--index', out, '--by-tag']);
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(fs.readFileSync(out), bytes);
  fs.rmSync(dir, { recursive: true });
});

test('excerpt --index refuses a file, --section and --json; --drafts and --by-tag need --index', async () => {
  const dir = folder();
  const one = path.join(dir, 'about.json');
  for (const [args, message] of [
    [[one, '--index', '-'], '--index reads one folder of docs'],
    [[dir, '--index', '-', '--section', 'intro'], '--index lists whole docs; leave out --section'],
    [[dir, '--index', '-', '--json'], '--index writes JSON already; leave out --json'],
    [[dir, '--drafts'], '--drafts goes with --index <file>'],
    [[dir, '--by-tag'], '--by-tag goes with --index <file>'],
  ]) {
    const r = await call(['excerpt', ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '');
    assert.match(r.stderr, new RegExp(message.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  fs.rmSync(dir, { recursive: true });
});
