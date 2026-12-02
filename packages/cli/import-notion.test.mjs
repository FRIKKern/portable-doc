// SPDX-License-Identifier: Apache-2.0
// import of a Notion export folder: docs named without Notion's id, links renamed to them,
// <aside> callouts as callouts, titles without the id; --no-notion keeps the names as written.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-notion-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const put = (rel, text) => {
  const file = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
const load = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const SETUP = 'Setup 0123456789abcdef0123456789abcdef';
const GUIDE = 'Guide fedcba9876543210fedcba9876543210';
const CHILD = 'Child 00112233445566778899aabbccddeeff';
const notes = path.join(tmp, 'export');
put(`export/${SETUP}.md`, '# Setup\n\nTags:\nOwner:\n\n<aside>\n💡 Install the tool first.\n\n</aside>\n\nRead the [guide](Guide%20fedcba9876543210fedcba9876543210.md).\n');
put(`export/${GUIDE}.md`, '# Guide\n\nStart with [setup](Setup%200123456789abcdef0123456789abcdef.md#install).\n\n<aside>\n⚠️ Mind the version.\n\n- one\n- two\n\n</aside>\n');
put(`export/${SETUP}/${CHILD}.md`, '# Child\n\nBack to [setup](../Setup%200123456789abcdef0123456789abcdef.md).\n');
put('export/Tasks 11112222333344445555666677778888.csv', 'Name,Status\nA,Done\n');

test('a Notion export imports to docs without the id hash, links renamed and asides as callouts', async () => {
  const docs = path.join(tmp, 'docs');
  const r = await call(['import', notes, '-o', docs]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(docs).sort(), ['guide.json', 'setup', 'setup.json']);
  assert.deepEqual(fs.readdirSync(path.join(docs, 'setup')), ['child.json']);

  const setup = load(path.join(docs, 'setup.json'));
  assert.equal(setup.title, 'Setup');
  assert.deepEqual(setup.blocks.map((b) => b.type), ['heading', 'callout', 'paragraph']);
  assert.deepEqual(setup.blocks[1], { type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Install the tool first.' }] });
  assert.doesNotMatch(JSON.stringify(setup), /💡|Tags:/);
  assert.match(JSON.stringify(setup.blocks[2]), /"\.\/guide\.json"/);
  assert.match(r.stderr, /Setup 0123456789abcdef0123456789abcdef\.md:3: notion_properties_dropped at \/blocks/);

  const guide = load(path.join(docs, 'guide.json'));
  assert.equal(guide.title, 'Guide');
  assert.match(JSON.stringify(guide.blocks[1]), /"\.\/setup\.json#install"/);
  assert.doesNotMatch(JSON.stringify(guide), /%20|0123456789abcdef/);
  const warn = guide.blocks[2];
  assert.equal(warn.type, 'callout');
  assert.equal(warn.tone, 'warning');
  assert.deepEqual(warn.content, [{ type: 'text', value: 'Mind the version.' }]);
  assert.deepEqual(warn.slots.body.map((b) => b.type), ['list']);

  const child = load(path.join(docs, 'setup', 'child.json'));
  assert.equal(child.title, 'Child');
  assert.match(JSON.stringify(child), /"\.\.\/setup\.json"/);
  assert.match(r.stderr, /Tasks 11112222333344445555666677778888\.csv: notion_database_left: /);

  const checked = await call(['validate', docs]);
  assert.equal(checked.status, 0, checked.stdout);
  assert.equal((await call(['import', notes, '-o', docs, '--check'])).status, 0);

  const json = JSON.parse((await call(['import', notes, '-o', path.join(tmp, 'docs-json'), '--json'])).stdout);
  assert.equal(json.ok, true);
  assert.deepEqual(json.notion.renamed.map((f) => path.relative(path.join(tmp, 'docs-json'), f.output)).sort(), ['guide.json', 'setup.json', path.join('setup', 'child.json')]);
  assert.deepEqual(json.notion.notices.map((n) => n.code), ['notion_database_left']);
});

test('--no-notion keeps the names and reads an aside as its words; --notion with it is a usage error', async () => {
  const plain = path.join(tmp, 'plain');
  const r = await call(['import', notes, '-o', plain, '--no-notion']);
  assert.equal(r.status, 0, r.stderr);
  const setup = load(path.join(plain, `${SETUP}.json`));
  assert.equal(setup.title, undefined);
  assert.equal(setup.blocks.some((b) => b.type === 'callout'), false);
  assert.ok(fs.existsSync(path.join(plain, SETUP, `${CHILD}.json`)));
  assert.equal((await call(['import', notes, '-o', plain, '--notion', '--no-notion'])).status, 2);
});
