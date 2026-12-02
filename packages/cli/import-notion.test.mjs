// SPDX-License-Identifier: Apache-2.0
// import <folder> -o <folder> of a Notion Markdown export: docs named without Notion's id hashes,
// links between the pages renamed to them, titles without the ids, <aside> callouts as callout blocks,
// a database .csv named in one notice; --no-notion keeps every name as written.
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
const docOf = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const hrefs = (file) => addresses(docOf(file).blocks).map((a) => a.href);

const SETUP = '0123456789abcdef0123456789abcdef';
const GUIDE = 'fedcba9876543210fedcba9876543210';
const STEP = '00112233445566778899aabbccddeeff';
const notes = path.join(tmp, 'Export');
put(path.join(notes, `Setup ${SETUP}.md`), '# Setup\n\n<aside>\n💡 Install it first.\n\n</aside>\n\nThen read the [guide](Guide%20' + GUIDE + '.md).\n');
put(path.join(notes, `Guide ${GUIDE}.md`), `# Guide\n\nStart at [setup](Setup%20${SETUP}.md), then [step](Guide%20${GUIDE}/Step%20${STEP}.md).\n\n<aside>\n⚠️\n\nMind the gap.\n\n</aside>\n`);
put(path.join(notes, `Guide ${GUIDE}`, `Step ${STEP}.md`), `# Step\n\nBack to [guide](../Guide%20${GUIDE}.md).\n`);
put(path.join(notes, `Tasks ${SETUP}.csv`), 'Name,Status\nShip,Done\n');

test('a Notion export imports to docs named without ids, linked by those names, with its asides as callouts', async () => {
  const out = path.join(tmp, 'out');
  const r = await call(['import', notes, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const setup = docOf(path.join(out, 'setup.json'));
  assert.equal(setup.title, 'Setup');
  assert.deepEqual(setup.blocks[1], { type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Install it first.' }] });
  assert.ok(!JSON.stringify(setup).includes('💡'));
  assert.deepEqual(hrefs(path.join(out, 'setup.json')), ['./guide.json']);
  const guide = docOf(path.join(out, 'guide.json'));
  assert.equal(guide.title, 'Guide');
  assert.deepEqual(guide.blocks.at(-1), { type: 'callout', tone: 'warning', content: [{ type: 'text', value: 'Mind the gap.' }] });
  assert.deepEqual(hrefs(path.join(out, 'guide.json')), ['./setup.json', './guide/step.json']);
  assert.equal(docOf(path.join(out, 'guide', 'step.json')).title, 'Step');
  assert.deepEqual(hrefs(path.join(out, 'guide', 'step.json')), ['../guide.json']);
  assert.ok(r.stderr.includes('notion_database_kept'), r.stderr);
  assert.ok(!fs.readdirSync(out).some((name) => name.includes(SETUP) || name.includes(GUIDE)));
  assert.equal((await call(['import', notes, '-o', out, '--check'])).status, 0);
});

test('--json names each renamed doc and the database notice', async () => {
  const out = path.join(tmp, 'json');
  const r = await call(['import', notes, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const report = JSON.parse(r.stdout);
  const setup = report.files.find((f) => f.output === path.join(out, 'setup.json'));
  assert.deepEqual(setup.renamed, { from: path.join(out, `Setup ${SETUP}.json`), to: path.join(out, 'setup.json') });
  assert.equal(report.files.filter((f) => f.renamed).length, 3);
  assert.deepEqual(report.notices.map((n) => n.code), ['notion_database_kept']);
});

test('--no-notion keeps every name; --notion and --no-notion go with a folder only', async () => {
  const out = path.join(tmp, 'plain');
  const r = await call(['import', notes, '-o', out, '--no-notion']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(out, `Setup ${SETUP}.json`)));
  assert.ok(!fs.existsSync(path.join(out, 'setup.json')));
  assert.deepEqual(hrefs(path.join(out, `Setup ${SETUP}.json`)), [`Guide%20${GUIDE}.json`]);
  assert.equal(docOf(path.join(out, `Setup ${SETUP}.json`)).title, undefined);
  assert.equal((await call(['import', notes, '-o', path.join(tmp, 'both'), '--notion', '--no-notion'])).status, 2);
  assert.equal((await call(['import', path.join(notes, `Setup ${SETUP}.md`), '--notion'])).status, 2);
});

test('--notion reads a folder without ids as an export: names without an id stay, no title is added', async () => {
  const plain = path.join(tmp, 'plain-notes');
  put(path.join(plain, 'Read Me.md'), 'Words.\n');
  const out = path.join(tmp, 'forced');
  const r = await call(['import', plain, '-o', out, '--notion']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(docOf(path.join(out, 'Read Me.json')).blocks, [{ type: 'paragraph', content: [{ type: 'text', value: 'Words.' }] }]);
});
