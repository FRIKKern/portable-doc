// SPDX-License-Identifier: Apache-2.0
// import of a Notion export folder: names without Notion's id hashes, links between its pages to
// those docs, <aside> callouts as callout blocks, and --no-notion keeping the names as written.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { readMarkdown } from '@portable-doc/text';
import { main } from './index.js';
import { addresses } from './link-list.js';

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
const STEP = '00112233445566778899aabbccddeeff';
put(`export/Setup ${SETUP}.md`, '# Setup\n\nInstall it once.\n');
put(`export/Guide ${GUIDE}.md`, [
  '# Guide',
  '',
  `First read [Setup](Setup%20${SETUP}.md#install).`,
  '',
  '<aside>',
  '💡 Keep the key **safe**.',
  '',
  '</aside>',
  '',
  `Then [step one](Guide%20${GUIDE}/Step%20one%20${STEP}.md).`,
  '',
].join('\n'));
put(`export/Guide ${GUIDE}/Step one ${STEP}.md`, `# Step one\n\nBack to [the guide](../Guide%20${GUIDE}.md).\n`);
put(`export/Tasks ${SETUP}.csv`, 'Name,Status\nShip,Done\n');

const hrefs = (doc) => addresses(doc.blocks).map((a) => a.href);

test('a Notion export imports to docs named without ids, links to those docs, and <aside> as an info callout', async () => {
  const out = path.join(tmp, 'out');
  const r = await call(['import', path.join(tmp, 'export'), '-o', out, '--json']);
  assert.equal(r.status, 0, r.stdout);
  const json = JSON.parse(r.stdout);
  assert.equal(json.ok, true);
  assert.deepEqual(json.files.map((f) => path.relative(out, f.output)).sort(), ['guide.json', path.join('guide', 'step-one.json'), 'setup.json']);
  assert.equal(json.renamed.length, 3);
  assert.deepEqual(json.notices.map((n) => [n.code, n.count]), [['notion_database_left_out', 1]]);

  const setup = read(path.join(out, 'setup.json'));
  const guide = read(path.join(out, 'guide.json'));
  const step = read(path.join(out, 'guide', 'step-one.json'));
  assert.deepEqual([setup.title, guide.title, step.title], ['Setup', 'Guide', 'Step one']);
  assert.deepEqual(hrefs(guide), ['./setup.json#install', './guide/step-one.json']);
  assert.deepEqual(hrefs(step), ['../guide.json']);

  const callout = guide.blocks.find((b) => b.type === 'callout');
  assert.equal(callout?.tone, 'info');
  assert.equal(JSON.stringify(callout).includes('💡'), false);
  assert.match(JSON.stringify(callout.content), /Keep the key/);
  assert.equal(JSON.stringify(guide).includes('aside'), false);

  const checked = await call(['validate', out]);
  assert.equal(checked.status, 0, checked.stdout);
});

test('--no-notion keeps the names as written, and --notion with it is a usage error', async () => {
  const out = path.join(tmp, 'plain');
  const r = await call(['import', path.join(tmp, 'export'), '-o', out, '--no-notion', '--json']);
  assert.equal(r.status, 0, r.stdout);
  assert.equal(JSON.parse(r.stdout).renamed, undefined);
  assert.ok(fs.existsSync(path.join(out, `Setup ${SETUP}.json`)));
  assert.ok(fs.existsSync(path.join(out, `Guide ${GUIDE}.json`)));
  assert.equal(read(path.join(out, `Setup ${SETUP}.json`)).title, undefined);
  assert.equal((await call(['import', path.join(tmp, 'export'), '-o', out, '--notion', '--no-notion'])).status, 2);
});

test('two pages whose names meet get -2, and an empty properties table after the title is dropped', async () => {
  put(`twice/Notes ${SETUP}.md`, '# Notes\n\n| Owner | Status |\n| --- | --- |\n|  |  |\n\nWords.\n');
  put(`twice/Notes ${GUIDE}.md`, '# Notes\n\nOther words.\n');
  const out = path.join(tmp, 'twice-out');
  const r = await call(['import', path.join(tmp, 'twice'), '-o', out, '--json']);
  assert.equal(r.status, 0, r.stdout);
  assert.deepEqual(JSON.parse(r.stdout).files.map((f) => path.basename(f.output)).sort(), ['notes-2.json', 'notes.json']);
  const first = JSON.parse(r.stdout).files.find((f) => f.file.includes(SETUP));
  assert.ok(first.notices.some((n) => n.code === 'notion_properties_dropped' && n.path === '/blocks/1'));
  assert.deepEqual(read(first.output).blocks.map((b) => b.type), ['heading', 'paragraph']);
});

test('an <aside> reads as a callout, its emoji the tone, its words the content and the Markdown after them its body', () => {
  const { blocks } = readMarkdown('<aside>\n⚠️\n\nMind the gap.\n\n- one\n- two\n\n</aside>\n');
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, 'callout');
  assert.equal(blocks[0].tone, 'warning');
  assert.deepEqual(blocks[0].content, [{ type: 'text', value: 'Mind the gap.' }]);
  assert.deepEqual(blocks[0].slots.body.map((b) => b.type), ['list']);
  assert.equal(readMarkdown('<aside>\nAll on its own.\n</aside>\n').blocks[0].tone, 'info');
});
