// SPDX-License-Identifier: Apache-2.0
// The inventory tool gives the rows portable-doc inventory --format json --no-config writes for the same docs written
// as files, without the git columns.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-inventory-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const t = (value) => ({ type: 'text', value });
const link = (href, value) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
// a links b, c and a #name it lacks; c links b, a doc not there and a #name b lacks; guides/d links back up to a, and its image is no file.
const docs = [
  { name: 'a.json', doc: { title: 'Tides', meta: { owner: 'Ops', tags: ['tides', 'boats'], summary: 'When the water turns.' }, blocks: [{ type: 'heading', level: 1, text: 'Tides' }, { type: 'paragraph', content: [t('See '), link('./b.json', 'the dock'), t(', '), link('./c.json', 'the fuel'), t(' and '), link('#moon', 'the moon')] }, { type: 'heading', level: 2, text: 'Ebb' }] } },
  { name: 'b.json', doc: { title: 'Dock', blocks: [{ type: 'paragraph', text: 'Diesel is sold at the north pier from six in the morning.' }] } },
  { name: 'c.json', doc: { title: 'Fuel', meta: { owner: ['Ops', 'Harbour'] }, blocks: [{ type: 'paragraph', content: [link('./b.json', 'The dock'), t(', '), link('./gone.json', 'a page that left'), t(' and '), link('./b.json#prices', 'its prices')] }] } },
  { name: 'guides/d.json', doc: { title: 'Pier', meta: { kind: 'guide' }, blocks: [{ type: 'heading', level: 1, text: 'Pier' }, { type: 'paragraph', content: [link('../a.json', 'Tides')] }, { type: 'image', src: './pier.png' }] } },
];
const dir = path.join(tmp, 'docs');
fs.mkdirSync(path.join(dir, 'guides'), { recursive: true });
for (const { name, doc } of docs) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));

async function cliRows() {
  let stdout = '';
  const io = { stdout: (x) => void (stdout += x), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  assert.equal(await main(['inventory', dir, '--format', 'json', '--no-config'], io), 0);
  return JSON.parse(stdout);
}

const tool = async (args) => (await callTool({}, 'inventory', args)).structuredContent;

test('four docs give four rows equal to portable-doc inventory on a folder of the same docs, without the git columns', async () => {
  const theirs = (await tool({ docs })).rows;
  const mine = new Map((await cliRows()).map(({ last_change, last_author, ...row }) => [path.relative(dir, row.path).split(path.sep).join('/'), row]));
  assert.equal(theirs.length, 4);
  for (const row of theirs) assert.deepEqual(row, { ...mine.get(row.path), path: row.path }, row.path);
  const by = Object.fromEntries(theirs.map((r) => [r.path, r]));
  // The counts the sample is built for: links both ways (each link counts, b's from c twice, d's image too), a dead link of each kind, owners, tags and kind.
  assert.deepEqual([by['a.json'].links_out, by['a.json'].links_in, by['b.json'].links_in, by['guides/d.json'].links_out], [3, 1, 3, 2]);
  assert.ok(by['a.json'].problems >= 1 && by['c.json'].problems >= 2 && by['guides/d.json'].problems >= 1);
  assert.deepEqual([by['a.json'].owner, by['c.json'].owner, by['a.json'].tags, by['guides/d.json'].kind], ['Ops', 'Ops, Harbour', ['tides', 'boats'], 'guide']);
  for (const row of theirs) for (const key of ['last_change', 'last_author']) assert.ok(!Object.hasOwn(row, key), `${row.path} has ${key}`);
});

test('columns keeps just those keys, in its order', async () => {
  const { rows } = await tool({ docs, columns: ['problems', 'path', 'words'] });
  assert.deepEqual(Object.keys(rows[0]), ['problems', 'path', 'words']);
  assert.deepEqual(rows.map((r) => r.path), docs.map((d) => d.name));
});

test('a git column, an unknown column, a name that is not a relative .json path and a name used twice are InvalidParams', async () => {
  for (const [args, words] of [
    [{ docs, columns: ['last_change'] }, /no column last_change;/],
    [{ docs, columns: ['colour'] }, /no column colour;/],
    [{ docs: [{ name: '../a.json', doc: docs[0].doc }] }, /not a relative \.json path/],
    [{ docs: [docs[0], docs[0]] }, /already the name/],
  ]) await assert.rejects(callTool({}, 'inventory', args), (e) => e.code === ErrorCode.InvalidParams && words.test(e.message));
});
