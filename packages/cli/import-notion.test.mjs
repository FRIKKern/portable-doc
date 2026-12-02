// SPDX-License-Identifier: Apache-2.0
// import of a Notion export folder: docs named without Notion's id hashes, links between pages
// rewritten to them, <aside> callouts as callout blocks, titles without ids; --no-notion keeps names.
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
const GUIDE = '89abcdef0123456789abcdef01234567';
const CHILD = 'fedcba9876543210fedcba9876543210';
const notes = path.join(tmp, 'export');
put(`export/Setup ${SETUP}.md`, '# Setup\n\n| Status | |\n| --- | --- |\n| Owner | |\n\n<aside>\n💡 Run the installer first.\n\n</aside>\n\nThen read on.\n');
put(`export/Guide ${GUIDE}.md`, `# Guide\n\nStart with [Setup](Setup%20${SETUP}.md).\n\n<aside>\n⚠️\n\nCareful *here*.\n\nMore words.\n\n</aside>\n\nSee [Child](Guide%20${GUIDE}/Child%20${CHILD}.md#top).\n`);
put(`export/Guide ${GUIDE}/Child ${CHILD}.md`, `# Child\n\nBack to [Guide](../Guide%20${GUIDE}.md).\n`);
put(`export/Tasks ${SETUP}.csv`, 'Name,Status\nShip,Done\n');

test('a Notion export imports with names, titles and links without ids, and asides as callouts', async () => {
  const out = path.join(tmp, 'docs');
  const r = await call(['import', notes, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.deepEqual(report.renamed.map((x) => path.relative(out, x.to)).sort(), ['guide.json', path.join('guide', 'child.json'), 'setup.json'].sort());
  assert.deepEqual(report.notices.map((n) => n.code), ['notion_csv_left']);

  const setup = read(path.join(out, 'setup.json'));
  assert.equal(setup.title, 'Setup');
  assert.deepEqual(setup.blocks.map((b) => b.type), ['heading', 'callout', 'paragraph']);
  assert.deepEqual(setup.blocks[1], { type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Run the installer first.' }] });
  const setupEntry = report.files.find((f) => f.output.endsWith('setup.json'));
  assert.ok(setupEntry.notices.some((n) => n.code === 'notion_properties_dropped'));

  const guide = read(path.join(out, 'guide.json'));
  assert.equal(guide.title, 'Guide');
  const text = JSON.stringify(guide);
  assert.ok(text.includes('"./setup.json"'), text);
  assert.ok(text.includes('"./guide/child.json#top"'), text);
  assert.ok(!text.includes(SETUP) && !text.includes(GUIDE));
  const callout = guide.blocks.find((b) => b.type === 'callout');
  assert.equal(callout.tone, 'warning');
  assert.equal(callout.content[0].value, 'Careful ');
  assert.ok(!JSON.stringify(callout).includes('⚠'));
  assert.equal(callout.slots.body[0].type, 'paragraph');

  const child = read(path.join(out, 'guide', 'child.json'));
  assert.equal(child.title, 'Child');
  assert.ok(JSON.stringify(child).includes('"../guide.json"'));
});

test('--no-notion keeps the names as written', async () => {
  const out = path.join(tmp, 'kept');
  const r = await call(['import', notes, '-o', out, '--no-notion']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(out, `Setup ${SETUP}.json`)));
  assert.ok(fs.existsSync(path.join(out, `Guide ${GUIDE}`, `Child ${CHILD}.json`)));
  assert.equal(read(path.join(out, `Setup ${SETUP}.json`)).title, undefined);
});

test('two pages of one name get setup.json and setup-2.json; --notion and --no-notion together is a usage error', async () => {
  const twin = path.join(tmp, 'twin');
  put(`twin/Setup ${SETUP}.md`, '# Setup\n');
  put(`twin/Setup ${GUIDE}.md`, '# Setup again\n');
  const out = path.join(tmp, 'twin-docs');
  const r = await call(['import', twin, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(out).sort(), ['setup-2.json', 'setup.json']);
  assert.equal((await call(['import', twin, '-o', out, '--notion', '--no-notion'])).status, 2);
});
