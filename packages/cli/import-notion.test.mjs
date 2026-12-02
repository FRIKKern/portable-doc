// SPDX-License-Identifier: Apache-2.0
// import of a Notion export folder: docs named without Notion's id hashes, links between pages
// pointing at them, titles without ids, <aside> callouts as callouts; --no-notion keeps the names.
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
const readDoc = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const SETUP = 'Setup 0123456789abcdef0123456789abcdef';
const GUIDE = 'Guide fedcba9876543210fedcba9876543210';
const CHILD = 'Child 00112233445566778899aabbccddeeff';
const enc = (name) => name.replace(/ /g, '%20');
const notes = path.join(tmp, 'export');
put(`export/${SETUP}.md`, '# Setup\n\n<aside>\n💡 Run the installer first.\n\n</aside>\n\nDone.\n');
put(`export/${GUIDE}.md`, `# Guide\n\n| Property | Value |\n| --- | --- |\n| Status | |\n\nStart with [Setup](${enc(SETUP)}.md).\n\nThen [Child](${enc(GUIDE)}/${enc(CHILD)}.md).\n`);
put(`export/${GUIDE}/${CHILD}.md`, `# Child\n\nBack to [Guide](../${enc(GUIDE)}.md).\n`);
put('export/Tasks 0123456789abcdef0123456789abcdef.csv', 'Name,Status\nWrite,Done\n');

test('a Notion export imports with names, links and titles without ids, and asides as callouts', async () => {
  const out = path.join(tmp, 'docs');
  const r = await call(['import', notes, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const json = JSON.parse(r.stdout);
  assert.equal(json.ok, true);
  assert.deepEqual(json.files.map((f) => path.relative(out, f.output)).sort(), ['guide.json', path.join('guide', 'child.json'), 'setup.json', 'tasks.json']);
  const setupEntry = json.files.find((f) => f.output === path.join(out, 'setup.json'));
  assert.deepEqual(setupEntry.notices.find((n) => n.code === 'notion_renamed'), { code: 'notion_renamed', path: '', from: `${SETUP}.md`, to: 'setup.json' });

  const setup = readDoc(path.join(out, 'setup.json'));
  assert.equal(setup.title, 'Setup');
  assert.deepEqual(setup.blocks[1], { type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Run the installer first.' }] });
  assert.equal(setup.blocks[2].type, 'paragraph');

  const guide = readDoc(path.join(out, 'guide.json'));
  assert.equal(guide.title, 'Guide');
  assert.equal(guide.blocks.some((b) => b.type === 'table'), false, 'the empty property table is dropped');
  const guideEntry = json.files.find((f) => f.output === path.join(out, 'guide.json'));
  assert.ok(guideEntry.notices.some((n) => n.code === 'notion_properties_dropped'));
  const text = JSON.stringify(guide);
  assert.match(text, /"href":"\.\/setup\.json"/);
  assert.match(text, /"href":"\.\/guide\/child\.json"/);
  assert.doesNotMatch(text, /[0-9a-f]{32}/);
  assert.match(JSON.stringify(readDoc(path.join(out, 'guide', 'child.json'))), /"href":"\.\.\/guide\.json"/);
  assert.equal(readDoc(path.join(out, 'tasks.json')).title, 'Tasks');

  const checked = await call(['validate', out]);
  assert.equal(checked.status, 0, checked.stdout);
});

test('--no-notion keeps the names as the export wrote them', async () => {
  const out = path.join(tmp, 'kept');
  const r = await call(['import', notes, '-o', out, '--no-notion']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(out, `${SETUP}.json`)));
  assert.ok(fs.existsSync(path.join(out, GUIDE, `${CHILD}.json`)));
  assert.equal(fs.existsSync(path.join(out, 'setup.json')), false);
  assert.equal((await call(['import', notes, '-o', path.join(tmp, 'both'), '--notion', '--no-notion'])).status, 2);
});

test('an <aside> led by a warning emoji on its own line is a warning callout, the next paragraph its content', () => {
  const { blocks } = readMarkdown('<aside>\n\u26A0\uFE0F\n\nMind the gap.\n\nMore.\n\n</aside>\n');
  assert.deepEqual(blocks, [{ type: 'callout', tone: 'warning', content: [{ type: 'text', value: 'Mind the gap.' }], slots: { body: [{ type: 'paragraph', content: [{ type: 'text', value: 'More.' }] }] } }]);
  assert.deepEqual(readMarkdown('<aside>✅ Shipped.</aside>\n').blocks, [{ type: 'callout', tone: 'success', content: [{ type: 'text', value: 'Shipped.' }] }]);
});
