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

const text = (value) => [{ type: 'text', value }];
const plain = (content) => content.map((n) => n.value).join('');

const runbook = {
  title: 'Runbook: Cache restart',
  meta: { owner: 'ops' },
  blocks: [
    { type: 'heading', level: 1, id: 'top', content: text('Runbook: Cache restart') },
    { type: 'toc', id: 'contents', depth: 2, items: [{ text: 'Old entry' }] },
    { type: 'paragraph', id: 'about', content: text('Restart the cache when it stops answering.') },
    { type: 'heading', level: 2, id: 'before', content: text('Before you start') },
    { type: 'callout', id: 'warn', tone: 'warning', content: text('Tell the on-call channel first.') },
    { type: 'list', id: 'checks', task: true, items: [{ checked: true, content: text('Page the owner') }, { checked: false, content: text('Open a ticket') }] },
    { type: 'heading', level: 2, id: 'steps', content: text('Steps') },
    { type: 'list', ordered: true, items: [text('Stop it'), text('Start it')] },
    { type: 'section', blocks: [{ type: 'heading', level: 3, content: text('Check it') }, { type: 'code', language: 'sh', code: 'cache ping' }] },
  ],
};

function withTemp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-new-like-'));
  return Promise.resolve(fn(dir)).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

test('new --like keeps headings at their levels, the toc and an empty checklist and callout, with new ids and no paragraphs; it validates and lints clean', () =>
  withTemp(async (dir) => {
    const from = path.join(dir, 'runbook.json');
    const out = path.join(dir, 'failover.json');
    fs.writeFileSync(from, JSON.stringify(runbook));
    const r = await call(['new', out, '--like', from, '--title', 'DB failover']);
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
    const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(doc.title, 'DB failover');
    assert.equal(doc.meta, undefined);
    assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'toc', 'heading', 'callout', 'list', 'heading', 'heading']);
    const headings = doc.blocks.filter((b) => b.type === 'heading');
    assert.deepEqual(headings.map((h) => [h.level, plain(h.content), h.id]), [[1, 'DB failover', 'db-failover'], [2, 'Before you start', 'before-you-start'], [2, 'Steps', 'steps'], [3, 'Check it', 'check-it']]);
    const toc = doc.blocks[1];
    assert.equal(toc.depth, 2);
    assert.equal(toc.items, undefined, 'the stored toc items are not copied');
    const callout = doc.blocks[3];
    assert.equal(callout.tone, 'warning');
    assert.equal(plain(callout.content), 'Write this note.');
    const list = doc.blocks[4];
    assert.equal(list.task, true);
    assert.deepEqual(list.items.map((i) => [i.checked, plain(i.content)]), [[false, 'Write this step.'], [false, 'Write this step.']]);
    const ids = doc.blocks.map((b) => b.id);
    assert.ok(ids.every((id) => typeof id === 'string' && id !== ''), 'every block has an id');
    assert.equal(new Set(ids).size, ids.length, 'the ids are unique');
    for (const old of ['top', 'contents', 'warn', 'checks', 'before']) assert.ok(!ids.includes(old), `the source id ${old} is not kept`);
    assert.deepEqual(validate(doc), { ok: true });
    const valid = await call(['validate', out]);
    assert.equal(valid.status, 0, valid.stdout + valid.stderr);
    const lint = await call(['lint', out]);
    assert.equal(lint.status, 0, lint.stdout + lint.stderr);
  }));

test('new --like --keep-text keeps paragraphs and the callout and checklist words, items open', () =>
  withTemp(async (dir) => {
    const from = path.join(dir, 'runbook.json');
    fs.writeFileSync(from, JSON.stringify(runbook));
    const r = await call(['new', '--like', from, '--keep-text']);
    assert.equal(r.status, 0, r.stderr);
    const doc = JSON.parse(r.stdout);
    assert.equal(doc.title, 'Runbook: Cache restart');
    assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'toc', 'paragraph', 'heading', 'callout', 'list', 'heading', 'heading']);
    assert.equal(plain(doc.blocks[2].content), 'Restart the cache when it stops answering.');
    assert.equal(plain(doc.blocks[4].content), 'Tell the on-call channel first.');
    assert.deepEqual(doc.blocks[5].items.map((i) => [i.checked, plain(i.content)]), [[false, 'Page the owner'], [false, 'Open a ticket']]);
    assert.deepEqual(validate(doc), { ok: true });
  }));

test('new --like on a doc without headings exits 2 and writes nothing', () =>
  withTemp(async (dir) => {
    const from = path.join(dir, 'flat.json');
    const out = path.join(dir, 'out.json');
    fs.writeFileSync(from, JSON.stringify({ title: 'Flat', blocks: [{ type: 'paragraph', content: text('No headings here.') }] }));
    const r = await call(['new', out, '--like', from]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /no headings/);
    assert.equal(fs.existsSync(out), false);
  }));

test('new --like with --from, and --keep-text without --like, are usage errors', async () => {
  const both = await call(['new', '--like', 'a.json', '--from', 'b.json']);
  assert.equal(both.status, 2);
  assert.match(both.stderr, /--like, --from or --template/);
  const alone = await call(['new', '--keep-text']);
  assert.equal(alone.status, 2);
  assert.match(alone.stderr, /--keep-text is for --like/);
});
