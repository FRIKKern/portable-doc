// SPDX-License-Identifier: Apache-2.0
// import <folder> -o <folder> on a Notion Markdown export: docs named without Notion's id hash, links
// between pages (percent-encoded) pointing at those docs, <aside> callouts as callout blocks, titles
// without ids; --no-notion keeps the names as written.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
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
const put = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const words = (content) => content.map((s) => s.value ?? words(s.children ?? [])).join('');
const load = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const SETUP = '0123456789abcdef0123456789abcdef';
const GUIDE = 'fedcba9876543210fedcba9876543210';
const NESTED = '00112233445566778899aabbccddeeff';
const notes = path.join(tmp, 'Export');
put(path.join(notes, `Setup ${SETUP}.md`), '# Setup\n\n| Property | Value |\n| --- | --- |\n| Status |  |\n\nInstall it.\n');
put(path.join(notes, `Guide ${GUIDE}.md`), [
  '# Guide',
  '',
  '<aside>',
  '💡 Read the **setup** first.',
  '',
  '</aside>',
  '',
  `See [Setup](Setup%20${SETUP}.md) and [Nested](Guide%20${GUIDE}/Nested%20${NESTED}.md#top).`,
  '',
].join('\n'));
put(path.join(notes, `Guide ${GUIDE}`, `Nested ${NESTED}.md`), `# Nested\n\nBack to [Setup](../Setup%20${SETUP}.md).\n`);
put(path.join(notes, `Tasks ${SETUP}.csv`), 'Name,Status\nWrite,Done\n');

test('a Notion export imports to docs named without ids, links to them, and asides as callouts', async () => {
  const out = path.join(tmp, 'out');
  const r = await call(['import', notes, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(out).sort(), ['guide', 'guide.json', 'setup.json']);
  const guide = load(path.join(out, 'guide.json'));
  assert.equal(guide.title, 'Guide');
  assert.deepEqual(addresses(guide.blocks).map((a) => a.href), ['./setup.json', './guide/nested.json#top']);
  const callout = guide.blocks.find((b) => b.type === 'callout');
  assert.equal(callout.tone, 'info');
  assert.equal(words(callout.content), 'Read the setup first.');
  assert.ok(callout.content.some((s) => s.type === 'strong'), JSON.stringify(callout.content));
  assert.ok(!JSON.stringify(guide).includes('💡'));
  assert.ok(!guide.blocks.some((b) => b.type === 'paragraph' && /aside/.test(JSON.stringify(b))));
  const setup = load(path.join(out, 'setup.json'));
  assert.equal(setup.title, 'Setup');
  assert.deepEqual(setup.blocks.map((b) => b.type), ['heading', 'paragraph']);
  assert.match(r.stderr, /notion_properties_dropped at \/blocks\/1/);
  const nested = load(path.join(out, 'guide', 'nested.json'));
  assert.equal(nested.title, 'Nested');
  assert.deepEqual(addresses(nested.blocks).map((a) => a.href), ['../setup.json']);
  assert.match(r.stderr, /notion_databases_left_out: .*Tasks 0123456789abcdef0123456789abcdef\.csv/);
  assert.ok(!JSON.stringify(load(path.join(out, 'guide.json'))).includes(GUIDE));
});

test('--json marks each renamed file and names the databases left out', async () => {
  const r = await call(['import', notes, '-o', path.join(tmp, 'json'), '--json']);
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout);
  assert.equal(got.files.length, 3);
  assert.ok(got.files.every((f) => f.renamed === true), r.stdout);
  assert.deepEqual(got.files.map((f) => path.relative(path.join(tmp, 'json'), f.output)).sort(), ['guide.json', path.join('guide', 'nested.json'), 'setup.json']);
  assert.equal(got.notices[0].code, 'notion_databases_left_out');
  assert.equal(got.notices[0].files.length, 1);
});

test('--no-notion keeps the names as written', async () => {
  const out = path.join(tmp, 'plain');
  const r = await call(['import', notes, '-o', out, '--no-notion']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(out, `Setup ${SETUP}.json`)));
  assert.ok(fs.existsSync(path.join(out, `Guide ${GUIDE}`, `Nested ${NESTED}.json`)));
  assert.deepEqual(addresses(load(path.join(out, `Guide ${GUIDE}.json`)).blocks).map((a) => a.href), [`Setup%20${SETUP}.json`, `Guide%20${GUIDE}/Nested%20${NESTED}.json#top`]);
  assert.doesNotMatch(r.stderr, /notion_/);
});

test('--notion: two pages whose names clash once their ids are gone get -2; --notion with --no-notion is a usage error', async () => {
  const folder = path.join(tmp, 'clash');
  put(path.join(folder, `Notes ${SETUP}.md`), '# Notes\n');
  put(path.join(folder, `Notes ${GUIDE}.md`), '# Notes\n');
  const out = path.join(tmp, 'clash-out');
  const r = await call(['import', folder, '-o', out, '--notion']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(out).sort(), ['notes-2.json', 'notes.json']);
  assert.equal((await call(['import', folder, '-o', out, '--notion', '--no-notion'])).status, 2);
});
