// SPDX-License-Identifier: Apache-2.0
// import of a Notion export folder: docs named without Notion's id, links between pages to those
// names, <aside> callouts as callout blocks, titles without ids; --no-notion keeps the names.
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
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const SETUP = '0123456789abcdef0123456789abcdef';
const GUIDE = 'fedcba9876543210fedcba9876543210';
const CHILD = '00112233445566778899aabbccddeeff';
const exported = path.join(tmp, 'Export');
put(`Export/Setup ${SETUP}.md`, '# Setup\n\nInstall it.\n\n<aside>\n⚠️\n\n**Careful** with the key.\n\nKeep a copy.\n\n</aside>\n');
put(`Export/Guide ${GUIDE}.md`, [
  '# Guide', '',
  '| Status | Owner |', '| --- | --- |', '|  |  |', '',
  `Read [Setup](Setup%20${SETUP}.md) first, then [Child](Guide%20${GUIDE}/Child%20${CHILD}.md#start).`, '',
  '<aside>', '💡 Keep the key safe.', '', '</aside>', '',
].join('\n'));
put(`Export/Guide ${GUIDE}/Child ${CHILD}.md`, `# Child\n\nBack to [Guide](../Guide%20${GUIDE}.md).\n`);
put(`Export/Tasks ${SETUP}.csv`, 'Name,Status\nShip,Done\n');

test('a Notion export imports to docs named without ids, linked by those names, with asides as callouts', async () => {
  const docs = path.join(tmp, 'docs');
  const r = await call(['import', exported, '-o', docs]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /notion_databases_left_out: 1 \.csv file/);
  assert.match(r.stderr, /notion_properties_dropped at \/blocks\/1/);
  assert.deepEqual(fs.readdirSync(docs).sort(), ['guide', 'guide.json', 'setup.json']);

  const guide = read(path.join(docs, 'guide.json'));
  assert.equal(guide.title, 'Guide');
  assert.deepEqual(guide.blocks.map((b) => b.type), ['heading', 'paragraph', 'callout']);
  const hrefs = JSON.stringify(guide.blocks[1]).match(/"href":"[^"]*"/g);
  assert.deepEqual(hrefs, ['"href":"./setup.json"', '"href":"./guide/child.json#start"']);
  assert.deepEqual(guide.blocks[2], { type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Keep the key safe.' }] });

  const setup = read(path.join(docs, 'setup.json'));
  assert.equal(setup.title, 'Setup');
  const callout = setup.blocks[2];
  assert.equal(callout.tone, 'warning');
  assert.match(JSON.stringify(callout.content), /Careful/);
  assert.doesNotMatch(JSON.stringify(callout), /⚠/);
  assert.equal(callout.slots.body.length, 1);

  const child = read(path.join(docs, 'guide', 'child.json'));
  assert.equal(child.title, 'Child');
  assert.match(JSON.stringify(child.blocks), /"href":"\.\.\/guide\.json"/);
  assert.equal((await call(['validate', docs])).status, 0);

  const json = JSON.parse((await call(['import', exported, '-o', docs, '--json'])).stdout);
  assert.equal(json.ok, true);
  const renamed = json.files.map((f) => [path.basename(f.renamed.from), path.relative(docs, f.renamed.to)]);
  // Sorted as the notes are: Guide ….md before the Guide …/ folder ('.' before '/').
  assert.deepEqual(renamed, [[`Guide ${GUIDE}.json`, 'guide.json'], [`Child ${CHILD}.json`, path.join('guide', 'child.json')], [`Setup ${SETUP}.json`, 'setup.json']]);
  assert.equal(json.notices[0].code, 'notion_databases_left_out');
});

test('--no-notion keeps the names, --notion forces the pass, and both go with a folder', async () => {
  const kept = path.join(tmp, 'kept');
  const r = await call(['import', exported, '-o', kept, '--no-notion', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(kept, `Setup ${SETUP}.json`)));
  assert.ok(fs.existsSync(path.join(kept, `Guide ${GUIDE}`, `Child ${CHILD}.json`)));
  assert.equal(read(path.join(kept, `Guide ${GUIDE}.json`)).title, undefined);
  assert.equal(JSON.parse(r.stdout).files.some((f) => f.renamed), false);

  put('plain/Notes.md', '# Notes\n');
  const forced = path.join(tmp, 'forced');
  assert.equal((await call(['import', path.join(tmp, 'plain'), '-o', forced, '--notion'])).status, 0);
  assert.ok(fs.existsSync(path.join(forced, 'Notes.json')));
  assert.equal(read(path.join(forced, 'Notes.json')).title, undefined);

  assert.equal((await call(['import', path.join(tmp, 'plain', 'Notes.md'), '--notion'])).status, 2);
  assert.equal((await call(['import', exported, '-o', kept, '--notion', '--no-notion'])).status, 2);
});
