// SPDX-License-Identifier: Apache-2.0
// lint --style-guide writes the team's writing rules as a doc from portable-doc.json: each rule lint runs
// with its meaning, severity and settings, lint.terms as a table, the rules off in a last section; --check
// fails once portable-doc.json changes and passes after the guide is written again.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { toMarkdown } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

const home = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-style-guide-'));
const CONFIG = { lint: { maxSentenceWords: 30, terms: { 'e-mail': 'email' }, severity: { 'bare-url': 'off', 'heading-jump': 'error' } } };
const writeConfig = (config) => fs.writeFileSync(path.join(tmp, 'portable-doc.json'), JSON.stringify(config));

before(() => {
  fs.mkdirSync(path.join(tmp, '.git')); // the config search stops here
  writeConfig(CONFIG);
  process.chdir(tmp);
});
after(() => {
  process.chdir(home);
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}
// The blocks of the section under the h3 named `rule`, to the next heading.
function section(doc, rule) {
  const at = doc.blocks.findIndex((b) => b.type === 'heading' && b.level === 3 && b.text === rule);
  assert.notEqual(at, -1, `no section for ${rule}`);
  const end = doc.blocks.findIndex((b, i) => i > at && b.type === 'heading');
  return doc.blocks.slice(at + 1, end === -1 ? undefined : end);
}

test('the guide holds each rule on with its settings in words, the terms as a table and the rules off at the end', async () => {
  const r = await call(['lint', '--style-guide']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.title, 'Writing style');
  assert.equal(doc.meta.generated, true);
  const sentence = section(doc, 'long-sentence');
  assert.ok(sentence.some((b) => b.type === 'paragraph' && b.text.includes('Sentences of at most 30 words.')), JSON.stringify(sentence));
  assert.ok(section(doc, 'heading-jump').some((b) => b.text === 'Severity: error.'));
  const table = section(doc, 'terms').find((b) => b.type === 'table');
  assert.deepEqual(table, { type: 'table', head: ['Instead of', 'Write'], rows: [['e-mail', 'email']] });
  assert.ok(section(doc, 'heading-jump').some((b) => b.type === 'code' && b.value.includes('#### Spring tides')), 'a failing example');
  const groups = doc.blocks.filter((b) => b.type === 'heading' && b.level === 2).map((b) => b.text);
  assert.deepEqual(groups, ['Headings', 'Links', 'Images', 'Wording', 'Structure', 'Accessibility', 'Rules not in use']);
  const off = doc.blocks.at(-1).items;
  assert.ok(off.some((i) => i.startsWith('bare-url: ')), 'severity off');
  assert.ok(off.some((i) => i.startsWith('heading-case: ')), 'off until lint.headingCase');
  assert.ok(!off.some((i) => i.startsWith('terms: ')), 'terms is on');
  assert.equal(doc.blocks.filter((b) => b.type === 'heading' && b.text === 'bare-url').length, 0);
});

test('the guide validates and renders as Markdown', async () => {
  const doc = JSON.parse((await call(['lint', '--style-guide'])).stdout);
  assert.equal(validate(doc).ok, true, JSON.stringify(validate(doc).errors?.slice(0, 3)));
  const md = toMarkdown(doc);
  assert.match(md, /^### long-sentence$/m);
  assert.match(md, /Sentences of at most 30 words\./);
  assert.match(md, /\| e-mail \| email \|/);
});

test('--check fails after portable-doc.json changes and passes once the guide is written again', async () => {
  assert.equal((await call(['lint', '--style-guide', '-o', 'style-guide.json'])).status, 0);
  assert.equal((await call(['lint', '--style-guide', '-o', 'style-guide.json', '--check'])).status, 0);
  writeConfig({ lint: { ...CONFIG.lint, maxSentenceWords: 25 } });
  const stale = await call(['lint', '--style-guide', '-o', 'style-guide.json', '--check']);
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /style-guide\.json: out of date with portable-doc\.json/);
  assert.equal((await call(['lint', '--style-guide', '-o', 'style-guide.json'])).status, 0);
  assert.equal((await call(['lint', '--style-guide', '-o', 'style-guide.json', '--check'])).status, 0);
  assert.match(fs.readFileSync('style-guide.json', 'utf8'), /Sentences of at most 25 words/);
  const missing = await call(['lint', '--style-guide', '-o', 'gone.json', '--check']);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /gone\.json: missing/);
  writeConfig(CONFIG);
});

test('--check needs --style-guide and a file; --style-guide takes no doc', async () => {
  assert.equal((await call(['lint', '--check', 'x.json'])).status, 2);
  assert.equal((await call(['lint', '--style-guide', '--check'])).status, 2);
  assert.equal((await call(['lint', '--style-guide', 'x.json'])).status, 2);
  assert.equal((await call(['lint', '--style-guide', '--json'])).status, 2);
});
