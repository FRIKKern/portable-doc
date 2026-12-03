// SPDX-License-Identifier: Apache-2.0
// portable-doc tags: lists the tags across a folder, groups near-duplicates, and renames or removes one.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

const t = (value) => ({ type: 'text', value });
const DOCS = {
  'pager.json': { title: 'Pager', meta: { tags: ['ops', 'operations'] }, blocks: [{ type: 'heading', level: 1, text: 'Pager' }, { type: 'paragraph', content: [t('Ask '), { type: 'tag', name: 'ops/oncall' }, t(' first.')] }] },
  'deploy.json': { title: 'Deploy', meta: { tags: ['Ops', 'ops'] }, blocks: [{ type: 'paragraph', text: 'Ship it.' }] },
};

/** A temp git root holding DOCS under docs/. */
function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tags-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  for (const [name, doc] of Object.entries(DOCS)) fs.writeFileSync(path.join(dir, 'docs', name), `${JSON.stringify(doc, null, 2)}\n`);
  return dir;
}

async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (x) => void (r.stdout += x), stderr: (x) => void (r.stderr += x), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, 'docs', name), 'utf8'));

test('tags lists each tag in meta.tags and #tag nodes with its count, most used first, and its docs as JSON', async () => {
  const dir = folder();
  const r = await call(dir, ['tags', 'docs']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '2  ops\n1  Ops\n1  operations\n1  ops/oncall\n');
  const json = await call(dir, ['tags', 'docs', '--json']);
  const rows = JSON.parse(json.stdout);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[0], { tag: 'ops', count: 2, docs: ['docs/deploy.json', 'docs/pager.json'] });
  assert.match((await call(dir, ['tags', 'docs', '--docs'])).stdout, /^1 {2}ops\/oncall\n {4}docs\/pager\.json$/m);
});

test('tags --similar groups the tags that differ by case, a plural s or a hyphen', async () => {
  const dir = folder();
  const r = await call(dir, ['tags', 'docs', '--similar', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [{ uses: 3, tags: [{ tag: 'ops', count: 2 }, { tag: 'Ops', count: 1 }] }]);
  assert.equal((await call(dir, ['tags', 'docs', '--similar'])).stdout, 'ops (3 uses)\n  2  ops\n  1  Ops\n');
});

test('tags --rename --write rewrites meta.tags without repeats and nested #tag nodes; --dry-run writes nothing', async () => {
  const dir = folder();
  const before = fs.readFileSync(path.join(dir, 'docs', 'pager.json'), 'utf8');
  const dry = await call(dir, ['tags', '--rename', 'ops', 'operations', 'docs', '--dry-run']);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /docs\/pager\.json: \/blocks\/1\/content\/1: #ops\/oncall -> #operations\/oncall\n/);
  assert.match(dry.stdout, /nothing written/);
  assert.equal(fs.readFileSync(path.join(dir, 'docs', 'pager.json'), 'utf8'), before);
  const r = await call(dir, ['tags', '--rename', 'ops', 'operations', 'docs', '--write']);
  assert.equal(r.status, 0, r.stderr);
  const pager = read(dir, 'pager.json');
  assert.deepEqual(pager.meta.tags, ['operations']);
  assert.equal(pager.blocks[1].content[1].name, 'operations/oncall');
  assert.deepEqual(read(dir, 'deploy.json').meta.tags, ['Ops', 'operations']);
});

test('tags --remove drops the tag, its nested tags and their nodes; a doc that would not validate is not written', async () => {
  const dir = folder();
  const r = await call(dir, ['tags', '--remove', 'ops', 'docs', '--write']);
  assert.equal(r.status, 0, r.stderr);
  const pager = read(dir, 'pager.json');
  assert.deepEqual(pager.meta.tags, ['operations']);
  assert.deepEqual(pager.blocks[1].content, [t('Ask '), t(' first.')]);
  const broken = `${JSON.stringify({ meta: { tags: ['ops'] }, blocks: [{ type: 'no-such-type' }] })}\n`;
  fs.writeFileSync(path.join(dir, 'docs', 'broken.json'), broken);
  const bad = await call(dir, ['tags', '--rename', 'ops', 'operations', 'docs/broken.json', '--write']);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /docs\/broken\.json: not changed, the doc would not validate/);
  assert.equal(fs.readFileSync(path.join(dir, 'docs', 'broken.json'), 'utf8'), broken);
  assert.equal((await call(dir, ['tags', '--rename', 'ops', 'docs'])).status, 2);
});
