// The tags tool lists the tags across the docs sent, in meta.tags and as #tag nodes, groups the
// near-duplicates, and renames or removes one in all of them, on copies. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const text = (value) => ({ type: 'text', value });
const tag = (name) => ({ type: 'tag', name });
const para = (id, ...content) => ({ id, type: 'paragraph', content });

// Three docs: ops in meta and as a node, Ops in meta, and #ops/oncall nested; notes is a bare list of blocks.
const DOCS = [
  { name: 'pager.json', doc: { title: 'Pager', meta: { tags: ['ops', 'oncall'] }, blocks: [para('p1', text('Paged by '), tag('ops/oncall'))] } },
  { name: 'runbook.json', doc: { title: 'Runbook', meta: { tags: ['Ops'] }, blocks: [para('r1', text('Owned by '), tag('ops'))] } },
  { name: 'notes.json', doc: [para('n1', tag('ops'), text(' notes'))] },
];

const call = async (args) => (await callTool({}, 'tags', args)).structuredContent;
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('with no op, each tag in meta.tags and #tag nodes with its count and docs, most used first', async () => {
  assert.deepEqual(await call({ docs: DOCS }), {
    tags: [
      { tag: 'ops', count: 3, names: ['pager.json', 'runbook.json', 'notes.json'] },
      { tag: 'Ops', count: 1, names: ['runbook.json'] },
      { tag: 'oncall', count: 1, names: ['pager.json'] },
      { tag: 'ops/oncall', count: 1, names: ['pager.json'] },
    ],
  });
});

test('similar groups the tags that differ only by case, a plural s or a hyphen', async () => {
  assert.deepEqual(await call({ docs: DOCS, similar: true }), { groups: [{ uses: 4, tags: [{ tag: 'ops', count: 3 }, { tag: 'Ops', count: 1 }] }] });
});

test('op rename ops to operations rewrites meta.tags and each #tag node, the nested one too, on copies', async () => {
  const sent = structuredClone(DOCS);
  const reply = await call({ docs: sent, op: 'rename', from: 'ops', to: 'operations' });
  assert.deepEqual(sent, DOCS, 'the docs sent are left as they were');
  const [pager, runbook, notes] = reply.docs.map((d) => d.doc);
  assert.deepEqual(reply.docs.map((d) => d.name), ['pager.json', 'runbook.json', 'notes.json']);
  assert.deepEqual(pager.meta.tags, ['operations', 'oncall']);
  assert.deepEqual(pager.blocks[0].content[1], tag('operations/oncall'));
  assert.deepEqual(runbook.meta.tags, ['Ops'], 'a tag differing by case is a tag of its own');
  assert.deepEqual(runbook.blocks[0].content[1], tag('operations'));
  assert.deepEqual(notes[0].content[0], tag('operations'));
  assert.deepEqual(reply.changed, [
    { name: 'pager.json', path: '/meta/tags', from: 'ops', to: 'operations' },
    { name: 'pager.json', path: '/blocks/0/content/1', from: '#ops/oncall', to: '#operations/oncall' },
    { name: 'runbook.json', path: '/blocks/0/content/1', from: '#ops', to: '#operations' },
    { name: 'notes.json', path: '/0/content/0', from: '#ops', to: '#operations' },
  ]);
});

test('a rename onto a tag the doc already has keeps meta.tags without a repeat', async () => {
  const docs = [{ name: 'a.json', doc: { meta: { tags: ['Ops', 'ops', 'operations'] }, blocks: [] } }];
  const reply = await call({ docs, op: 'rename', from: 'ops', to: 'operations' });
  assert.deepEqual(reply.docs[0].doc.meta.tags, ['Ops', 'operations']);
});

test('op remove drops the tag and the tags nested under it from meta.tags and the text', async () => {
  const reply = await call({ docs: DOCS, op: 'remove', tag: 'ops' });
  const [pager, runbook, notes] = reply.docs.map((d) => d.doc);
  assert.deepEqual(pager.meta.tags, ['oncall']);
  assert.deepEqual(pager.blocks[0].content, [text('Paged by ')]);
  assert.deepEqual(runbook.blocks[0].content, [text('Owned by ')]);
  assert.deepEqual(notes[0].content, [text(' notes')]);
  assert.deepEqual(reply.changed.map((c) => [c.name, c.from, c.to]), [
    ['pager.json', 'ops', null],
    ['pager.json', '#ops/oncall', null],
    ['runbook.json', '#ops', null],
    ['notes.json', '#ops', null],
  ]);
  assert.deepEqual((await call({ docs: reply.docs })).tags.map((t) => t.tag), ['Ops', 'oncall']);
});

test('a doc that would not validate after the change is a tool error with its errors, and nothing is changed', async () => {
  const broken = { name: 'broken.json', doc: { blocks: [para('same', tag('ops')), para('same', text('again'))] } };
  const reply = await callTool({}, 'tags', { docs: [DOCS[0], broken], op: 'remove', tag: 'ops' });
  assert.equal(reply.isError, true);
  assert.equal(reply.structuredContent.name, 'broken.json');
  assert.ok(reply.structuredContent.errors.length > 0);
  assert.equal(reply.structuredContent.docs, undefined);
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-tags-tool-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** portable-doc tags with `args` on `docs` written as files named name: its exit, stdout and the docs after. */
async function cli(docs, args) {
  const dir = fs.mkdtempSync(path.join(tmp, 'run-'));
  const files = docs.map(({ name, doc }) => path.join(dir, name));
  docs.forEach(({ doc }, i) => fs.writeFileSync(files[i], JSON.stringify(doc)));
  let stdout = '';
  const io = { stdout: (x) => void (stdout += x), stderr: () => {}, readStdin: async () => '', stdinIsTTY: true };
  const status = await main(['tags', ...args, ...files], io);
  return { status, stdout, docs: files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8'))) };
}

test('the listing, the groups and a rename match portable-doc tags on the same docs written as files', async () => {
  const two = DOCS.slice(0, 2);
  const listed = await cli(two, ['--json']);
  assert.equal(listed.status, 0);
  const rows = JSON.parse(listed.stdout).map(({ docs, ...rest }) => ({ ...rest, names: docs.map((f) => path.basename(f)) }));
  assert.deepEqual((await call({ docs: two })).tags, rows);
  const grouped = await cli(two, ['--similar', '--json']);
  assert.deepEqual((await call({ docs: two, similar: true })).groups, JSON.parse(grouped.stdout));
  assert.notDeepEqual(JSON.parse(grouped.stdout), []);
  const renamed = await cli(two, ['--write', '--rename', 'ops', 'operations']);
  assert.equal(renamed.status, 0);
  assert.deepEqual((await call({ docs: two, op: 'rename', from: 'ops', to: 'operations' })).docs.map((d) => d.doc), renamed.docs);
  const removed = await cli(two, ['--write', '--remove', 'ops']);
  assert.equal(removed.status, 0);
  assert.deepEqual((await call({ docs: two, op: 'remove', tag: 'ops' })).docs.map((d) => d.doc), removed.docs);
});

test('a tag with its #, the same tag twice, an argument without its op or similar with an op is InvalidParams', async () => {
  await assert.rejects(call({ docs: DOCS, op: 'remove', tag: '#ops' }), invalid(/tag "#ops": give the tag without its #/));
  await assert.rejects(call({ docs: DOCS, op: 'rename', from: 'ops', to: 'ops' }), invalid(/same tag/));
  await assert.rejects(call({ docs: DOCS, op: 'rename', from: 'ops' }), invalid(/^.*to must be a non-empty string/));
  await assert.rejects(call({ docs: DOCS, tag: 'ops' }), invalid(/tag goes with op remove/));
  await assert.rejects(call({ docs: DOCS, op: 'remove', tag: 'ops', similar: true }), invalid(/similar/));
  await assert.rejects(call({ docs: [DOCS[0], DOCS[0]] }), invalid(/docs\[1\]\.name "pager\.json" is already the name/));
});
