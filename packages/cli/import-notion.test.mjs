// SPDX-License-Identifier: Apache-2.0
// import of a Notion export folder (Markdown & CSV): docs named without Notion's id hashes, links
// between pages renamed to those docs, <aside> callouts as callout blocks, and --no-notion as before.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { readMarkdown } from '@portable-doc/text';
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
const doc = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const SETUP = 'Setup 0123456789abcdef0123456789abcdef';
const GUIDE = 'Guide fedcba9876543210fedcba9876543210';
const CHILD = 'Child 00112233445566778899aabbccddeeff';
const TASKS = 'Tasks 99999999999999999999999999999999';
const enc = (name) => encodeURIComponent(name);
const exported = path.join(tmp, 'export');
put(`export/${SETUP}.md`, '# Setup\n\n<aside>\n💡 Install **first**.\n\n</aside>\n\nDone.\n');
put(`export/${GUIDE}.md`, `# Guide\n\nStatus:\nOwner:\n\nRead [Setup](${enc(SETUP)}.md) then [Child](${enc(GUIDE)}/${enc(CHILD)}.md).\n`);
put(`export/${GUIDE}/${CHILD}.md`, `# Child\n\nBack to [Setup](../${enc(SETUP)}.md).\n`);
put(`export/${TASKS}.csv`, 'Name,Status\nWrite,Done\n');

const hrefs = (d) => JSON.stringify(d.blocks).match(/"href":"[^"]*"/g);

test('a Notion export imports with its ids gone from names, titles and links, and its asides as callouts', async () => {
  const out = path.join(tmp, 'out');
  const r = await call(['import', exported, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stdout);
  const { ok, files } = JSON.parse(r.stdout);
  assert.equal(ok, true);
  assert.deepEqual(
    files.map((f) => [path.relative(out, f.output), f.renamed]),
    [['guide.json', true], [path.join('guide', 'child.json'), true], ['setup.json', true], ['tasks.json', true]],
  );

  const setup = doc(path.join(out, 'setup.json'));
  assert.equal(setup.title, 'Setup');
  const callout = setup.blocks[1];
  assert.equal(callout.type, 'callout');
  assert.equal(callout.tone, 'info');
  assert.doesNotMatch(JSON.stringify(callout.content), /💡/);
  assert.match(JSON.stringify(callout.content), /Install/);

  const guide = doc(path.join(out, 'guide.json'));
  assert.equal(guide.title, 'Guide');
  assert.equal(guide.blocks.length, 2, 'the empty property list is dropped');
  assert.deepEqual(hrefs(guide), ['"href":"./setup.json"', '"href":"./guide/child.json"']);
  assert.ok(files[0].notices.some((n) => n.code === 'notion_properties_dropped'));

  const child = doc(path.join(out, 'guide', 'child.json'));
  assert.equal(child.title, 'Child');
  assert.deepEqual(hrefs(child), ['"href":"../setup.json"']);

  const tasks = doc(path.join(out, 'tasks.json'));
  assert.equal(tasks.title, 'Tasks');
  assert.equal(tasks.blocks[0].type, 'table');

  const checked = await call(['validate', out]);
  assert.equal(checked.status, 0, checked.stdout);
});

test('--no-notion keeps the names as written; --notion with it is a usage error', async () => {
  const out = path.join(tmp, 'kept');
  const r = await call(['import', exported, '-o', out, '--no-notion', '--json']);
  assert.equal(r.status, 0, r.stdout);
  const { files } = JSON.parse(r.stdout);
  assert.equal(files.length, 3, 'the .csv is not read');
  assert.ok(files.every((f) => f.renamed === undefined));
  assert.ok(fs.existsSync(path.join(out, `${SETUP}.json`)));
  assert.ok(fs.existsSync(path.join(out, GUIDE, `${CHILD}.json`)));
  assert.equal(doc(path.join(out, `${SETUP}.json`)).title, undefined);

  const both = await call(['import', exported, '-o', path.join(tmp, 'both'), '--notion', '--no-notion']);
  assert.equal(both.status, 2);
  assert.match(both.stderr, /--notion and --no-notion do not go together/);
});

test('an <aside> with an emoji alone takes its tone from it and its first paragraph as content', () => {
  const { blocks } = readMarkdown('<aside>\n⚠️\n\nCareful **now**.\n\n- a\n\n</aside>\n');
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, 'callout');
  assert.equal(blocks[0].tone, 'warning');
  assert.match(JSON.stringify(blocks[0].content), /Careful/);
  assert.deepEqual(blocks[0].slots.body.map((b) => b.type), ['list']);
});
