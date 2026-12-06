// SPDX-License-Identifier: Apache-2.0
// get and section print a block or a section in every text format render writes, read from the
// formats table: each the same bytes as render writes of that block alone, or of render --section.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { FORMATS } from './formats.js';
import { main } from './index.js';
import { usage as getUsage } from './commands/get.js';
import { usage as sectionUsage } from './commands/section.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true, env: {} };
  r.status = await main(args, io);
  return r;
}

const install = { type: 'heading', level: 2, id: 'install', text: 'Install' };
const DOC = {
  title: 'Harbour guide',
  blocks: [
    { type: 'heading', level: 1, id: 'guide', text: 'Harbour guide' },
    { type: 'paragraph', id: 'intro', text: 'Moor at the fuel dock.' },
    install,
    { type: 'paragraph', id: 'run', text: 'Run the installer, then check the tides.' },
    { type: 'heading', level: 2, id: 'use', text: 'Use' },
    { type: 'paragraph', id: 'open', text: 'Open it.' },
  ],
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-get-section-formats-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const file = path.join(tmp, 'guide.json');
fs.writeFileSync(file, JSON.stringify(DOC, null, 2));
const alone = path.join(tmp, 'install.json');
fs.writeFileSync(alone, JSON.stringify({ blocks: [install] }, null, 2));

// Every text format of the table: not a file (docx) and not a whole page of slides.
const TEXT = FORMATS.filter((row) => !row.binary && row.name !== 'slides').map((row) => row.name);

test('the table has text formats past json, markdown, text and html', () => assert.ok(TEXT.includes('latex') && TEXT.includes('asciidoc') && TEXT.includes('slack')));

test('get <doc> #install --format latex equals render --format latex of that block alone', async () => {
  const got = await call(['get', file, '#install', '--format', 'latex']);
  const want = await call(['render', alone, '--format', 'latex']);
  assert.equal(got.status, 0, got.stderr);
  assert.equal(want.status, 0, want.stderr);
  assert.match(got.stdout, /Install/);
  assert.equal(got.stdout, want.stdout);
});

test('section <doc> #install --format asciidoc equals render --format asciidoc --section install', async () => {
  const got = await call(['section', file, '#install', '--format', 'asciidoc']);
  const want = await call(['render', file, '--format', 'asciidoc', '--section', 'install']);
  assert.equal(got.status, 0, got.stderr);
  assert.equal(want.status, 0, want.stderr);
  assert.match(got.stdout, /Run the installer/);
  assert.doesNotMatch(got.stdout, /Open it/, 'only the section');
  assert.equal(got.stdout, want.stdout);
});

for (const name of TEXT.filter((n) => !['markdown', 'text'].includes(n))) {
  test(`get and section --format ${name} print what render --format ${name} writes`, async () => {
    if (name !== 'html') {
      const got = await call(['get', file, '#install', '--format', name]);
      assert.equal(got.status, 0, got.stderr);
      assert.notEqual(got.stdout, '');
      assert.equal(got.stdout, (await call(['render', alone, '--format', name])).stdout);
    }
    const cut = await call(['section', file, '#install', '--format', name]);
    assert.equal(cut.status, 0, cut.stderr);
    assert.notEqual(cut.stdout, '');
    assert.equal(cut.stdout, (await call(['render', file, '--format', name, '--section', 'install'])).stdout);
  });
}

for (const row of FORMATS.filter((r) => !TEXT.includes(r.name))) {
  test(`get and section --format ${row.name} are a usage error naming render`, async () => {
    for (const args of [['get', file, '#install'], ['section', file, '#install']]) {
      const r = await call([...args, '--format', row.name]);
      assert.equal(r.status, 2, `${args[0]}: ${r.stderr}`);
      assert.equal(r.stdout, '');
      assert.match(r.stderr, new RegExp(`--format ${row.name} makes a file of a whole doc, so render writes it`));
    }
  });
}

test('the old names keep working, and a name no table has is still refused', async () => {
  assert.equal((await call(['get', file, 'run', '--format', 'csv'])).status, 2, 'csv is for a table');
  for (const f of ['json', 'markdown', 'text']) assert.equal((await call(['get', file, 'run', '--format', f])).status, 0, f);
  for (const f of ['markdown', 'text', 'json', 'round-trip']) assert.equal((await call(['section', file, '#install', '--format', f])).status, 0, f);
  const r = await call(['section', file, '#install', '--format', 'pdf']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--format must be markdown, text, json or round-trip, or html, .*asciidoc.* or chunks, not "pdf"/);
});

test('the usages list every text format in the table, in their --format choices and their help', () => {
  const choices = (usage) => usage.match(/--format ([a-z0-9|-]+)/)[1].split('|');
  for (const [name, usage] of [['get', getUsage], ['section', sectionUsage]]) {
    for (const f of TEXT) {
      assert.ok(choices(usage).includes(f), `${name} usage: --format ${f}`);
      assert.match(usage, new RegExp(`[ (|]${f}[ ,|)\\n]`), `${name} help: ${f}`);
    }
    for (const row of FORMATS.filter((r) => !TEXT.includes(r.name))) assert.ok(!choices(usage).includes(row.name), `${name} usage: no ${row.name}`);
  }
});
