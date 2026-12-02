// A Notion Markdown and CSV export folder: docs named without Notion's id hashes, links between
// pages renamed to those docs, <aside> callouts as callout blocks, the empty property table left out;
// --no-notion keeps the names as written.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-notion-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const SETUP = 'Setup 0123456789abcdef0123456789abcdef';
const GUIDE = 'Guide fedcba9876543210fedcba9876543210';
const DETAILS = 'Details 00112233445566778899aabbccddeeff';
const TASKS = 'Tasks aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const enc = (name) => name.replace(/ /g, '%20');
const src = path.join(tmp, 'export');
fs.mkdirSync(path.join(src, GUIDE), { recursive: true });
fs.writeFileSync(path.join(src, `${SETUP}.md`), '# Setup\n\n<aside>\n💡 Install it first.\n\n</aside>\n\nRead on.\n');
fs.writeFileSync(path.join(src, `${GUIDE}.md`), `# Guide\n\n| | |\n| --- | --- |\n\nSee [Setup](${enc(SETUP)}.md#start) and [Details](${enc(GUIDE)}/${enc(DETAILS)}.md).\n`);
fs.writeFileSync(path.join(src, GUIDE, `${DETAILS}.md`), '# Details\n\n<aside>\n⚠️\n\nBack up first.\n\nMore words.\n\n</aside>\n');
fs.writeFileSync(path.join(src, `${TASKS}.csv`), 'Name,Status\nWrite,Done\n');

const doc = (out, file) => JSON.parse(fs.readFileSync(path.join(out, file), 'utf8'));
const hrefs = (d) => [...JSON.stringify(d).matchAll(/"href":"([^"]+)"/g)].map((m) => m[1]);
const words = (content) => content.map((n) => n.value ?? '').join('');

test('a Notion export imports to docs named without ids, links renamed to them, asides as callouts', () => {
  const out = path.join(tmp, 'out');
  const r = run(['import', src, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.deepEqual(report.files.map((f) => path.relative(out, f.output).split(path.sep).join('/')).sort(), ['guide.json', 'guide/details.json', 'setup.json', 'tasks.json']);
  assert.ok(report.files.every((f) => f.ok && f.renamed === true), r.stdout);

  const setup = doc(out, 'setup.json');
  assert.equal(setup.title, 'Setup');
  assert.equal(setup.blocks[0].type, 'callout', JSON.stringify(setup.blocks));
  assert.equal(setup.blocks[0].tone, 'info');
  assert.equal(words(setup.blocks[0].content), 'Install it first.');

  const guide = doc(out, 'guide.json');
  assert.equal(guide.title, 'Guide');
  assert.ok(!guide.blocks.some((b) => b.type === 'table' || b.type === 'heading'), JSON.stringify(guide.blocks));
  assert.deepEqual(hrefs(guide), ['./setup.json#start', './guide/details.json']);
  const notices = report.files.find((f) => f.output.endsWith('guide.json')).notices.map((n) => n.code);
  assert.ok(notices.includes('notion_properties_dropped'), notices.join());

  const details = doc(out, 'guide/details.json');
  assert.equal(details.title, 'Details');
  const [callout] = details.blocks;
  assert.equal(callout.tone, 'warning', JSON.stringify(details.blocks));
  assert.equal(words(callout.content), 'Back up first.');
  assert.equal(words(callout.slots.body[0].content), 'More words.');

  assert.equal(doc(out, 'tasks.json').title, 'Tasks');
  assert.equal(run(['validate', out]).status, 0);
});

test('--no-notion keeps the names as written', () => {
  const out = path.join(tmp, 'kept');
  const r = run(['import', src, '-o', out, '--json', '--no-notion']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(out, `${SETUP}.json`)));
  assert.ok(fs.existsSync(path.join(out, GUIDE, `${DETAILS}.json`)));
  assert.ok(!fs.existsSync(path.join(out, 'setup.json')));
  assert.ok(!fs.existsSync(path.join(out, `${TASKS}.json`)), 'no CSV import without the Notion pass');
  assert.ok(JSON.parse(r.stdout).files.every((f) => f.renamed === undefined));
});

test('--notion and --no-notion together, or with a file, are usage errors', () => {
  assert.equal(run(['import', src, '-o', path.join(tmp, 'both'), '--notion', '--no-notion']).status, 2);
  assert.equal(run(['import', path.join(src, `${SETUP}.md`), '--notion']).status, 2);
});
