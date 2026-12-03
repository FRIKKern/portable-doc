// SPDX-License-Identifier: Apache-2.0
// get --format and section --format print a block or a section in every text format of the formats
// table, as render --format writes it; a binary one is a usage error naming render.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { FORMATS } from './formats.js';
import { main } from './index.js';
import { usage as getUsage } from './commands/get.js';
import { usage as sectionUsage } from './commands/section.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-get-section-formats-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const INSTALL = { type: 'heading', level: 2, text: 'Install' };
const DOC = {
  title: 'Guide',
  blocks: [
    { type: 'heading', level: 2, text: 'Intro' },
    { type: 'paragraph', text: 'Why it is here.' },
    INSTALL,
    { type: 'paragraph', text: 'Run the installer & wait, 100% done.' },
    { type: 'code', language: 'sh', code: 'npm install portable-doc' },
    { type: 'heading', level: 2, text: 'Usage' },
    { type: 'paragraph', text: 'Use it.' },
  ],
};
const write = (name, value) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  return file;
};
const guide = write('guide.json', DOC);
const alone = write('install-alone.json', [INSTALL]);

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

// html and slides need @portable-doc/react built; every other text row runs here.
const TEXT = FORMATS.filter((row) => !row.binary).map((row) => row.name);
const PLAIN = TEXT.filter((name) => name !== 'html' && name !== 'slides');

test('get <doc> #install --format latex prints what render --format latex writes of that block alone', async () => {
  const got = await call(['get', guide, '#install', '--format', 'latex']);
  const rendered = await call(['render', alone, '--format', 'latex']);
  assert.equal(got.status, 0, got.stderr);
  assert.equal(rendered.status, 0, rendered.stderr);
  assert.match(got.stdout, /Install/);
  assert.equal(got.stdout, rendered.stdout);
});

test('section <doc> #install --format asciidoc prints what render --format asciidoc --section install writes', async () => {
  const cut = await call(['section', guide, '#install', '--format', 'asciidoc']);
  const rendered = await call(['render', guide, '--format', 'asciidoc', '--section', 'install']);
  assert.equal(cut.status, 0, cut.stderr);
  assert.equal(rendered.status, 0, rendered.stderr);
  assert.match(cut.stdout, /npm install portable-doc/);
  assert.doesNotMatch(cut.stdout, /Use it\./);
  assert.equal(cut.stdout, rendered.stdout);
});

test('every text format of the table but html and slides: get and section print what render writes', async () => {
  for (const format of PLAIN) {
    const got = await call(['get', guide, '#install', '--format', format]);
    const block = await call(['render', alone, '--format', format]);
    assert.equal(got.status, 0, `get --format ${format}: ${got.stderr}`);
    assert.equal(got.stdout, block.stdout, `get --format ${format}`);
    if (format === 'markdown' || format === 'text') continue; // section's own markdown and text print the blocks without the doc's title
    const cut = await call(['section', guide, '#install', '--format', format]);
    const part = await call(['render', guide, '--format', format, '--section', 'install']);
    assert.equal(cut.status, 0, `section --format ${format}: ${cut.stderr}`);
    assert.equal(cut.stdout, part.stdout, `section --format ${format}`);
  }
});

test('--format docx is a usage error naming render, for get and for section', async () => {
  for (const args of [['get', guide, '#install'], ['section', guide, '#install']]) {
    const r = await call([...args, '--format', 'docx']);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /--format docx writes a file, so (get|section) cannot print it; render writes it: render <file> --format docx .*-o out\.docx/);
  }
});

test('the names they always took still work: get json and csv, section json and round-trip', async () => {
  assert.deepEqual(JSON.parse((await call(['get', guide, '#install'])).stdout), INSTALL);
  assert.equal((await call(['section', guide, '#install', '--format', 'json'])).stdout.includes('"Install"'), true);
  assert.equal((await call(['section', guide, '#install', '--format', 'round-trip'])).status, 0);
  const bad = await call(['get', guide, '#install', '--format', 'latexx']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--format must be json, markdown, text or html, csv for a table, or another format render prints: email, latex, .* or slides, not "latexx"/);
});

test('the usages list every text format of the table, and no binary one', () => {
  const listed = (usage) => /--format ([a-z|-]+)/.exec(usage)[1].split('|');
  for (const usage of [getUsage, sectionUsage]) {
    for (const name of TEXT) assert.ok(listed(usage).includes(name), `${name} in ${usage.split('\n')[0]}`);
    for (const row of FORMATS.filter((r) => r.binary)) assert.ok(!listed(usage).includes(row.name), `${row.name} listed`);
  }
  assert.deepEqual(listed(getUsage), ['json', ...TEXT, 'csv']);
  assert.deepEqual(listed(sectionUsage).slice(0, 4), ['markdown', 'text', 'json', 'round-trip']);
});
