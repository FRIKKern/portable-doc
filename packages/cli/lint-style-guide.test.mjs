// SPDX-License-Identifier: Apache-2.0
// lint --style-guide writes the team's writing rules as a doc from portable-doc.json: a section per
// category with each rule on, its options as set and lint.terms as a table, the rules off last; --check
// fails when portable-doc.json changed since the guide was written, and passes once it is written again.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { main } from './index.js';
import { LINT_EXAMPLES } from './check-sarif.js';
import { RULES } from './lint-core.js';
import { categoryOf, styleGuide } from './lint-style-guide.js';

const home = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-style-guide-'));
const CONFIG = { lint: { maxSentenceWords: 30, terms: { 'e-mail': 'email', Github: 'GitHub' }, severity: { 'bare-url': 'off', 'heading-jump': 'error' } } };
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
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const words = (block) => (block.content ?? []).map((n) => n.value ?? '').join('');
// The blocks under the h3 heading `rule`, up to the next heading.
function section(doc, rule) {
  const at = doc.blocks.findIndex((b) => b.type === 'heading' && b.level === 3 && words(b) === rule);
  assert.ok(at >= 0, `no section for ${rule}`);
  const end = doc.blocks.findIndex((b, i) => i > at && b.type === 'heading');
  return doc.blocks.slice(at + 1, end < 0 ? undefined : end);
}

test('the guide holds each rule on with its options as set, lint.terms as a table and the rules off last', async () => {
  const r = await call(['lint', '--style-guide']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.title, 'Writing style');
  assert.equal(doc.meta.generated, true);
  const long = section(doc, 'long-sentence');
  assert.ok(long.some((b) => words(b) === 'Sentences of at most 30 words.'), 'maxSentenceWords as set');
  assert.ok(long.some((b) => b.type === 'code' && b.lang === 'markdown'), 'an example as Markdown');
  assert.ok(section(doc, 'heading-jump').some((b) => words(b) === 'Severity: error.'));
  const table = section(doc, 'terms').find((b) => b.type === 'table');
  assert.deepEqual(table.rows.map((row) => row.map((cell) => cell[0].value)), [['e-mail', 'email'], ['Github', 'GitHub']]);
  const h2 = doc.blocks.filter((b) => b.type === 'heading' && b.level === 2).map(words);
  assert.deepEqual(h2, ['Headings', 'Links', 'Images', 'Wording', 'Structure', 'Accessibility', 'Rules off']);
  assert.equal(categoryOf('long-sentence'), 'wording');
  assert.equal(categoryOf('link-vague'), 'links');
  const off = doc.blocks.at(-1).items.map((item) => item.content[0].value);
  assert.ok(off.includes('bare-url: lint.severity sets it off'));
  assert.ok(off.includes('spelling: off until portable-doc.json sets lint.dictionaries'));
  assert.throws(() => section(doc, 'bare-url'), /no section/, 'a rule off has no section');
});

test('--check fails after portable-doc.json changes and passes once the guide is written again', async () => {
  assert.equal((await call(['lint', '--style-guide', '--check', '-o', 'style-guide.json'])).status, 1, 'not written yet');
  assert.equal((await call(['lint', '--style-guide', '-o', 'style-guide.json'])).status, 0);
  assert.equal((await call(['lint', '--style-guide', '--check', '-o', 'style-guide.json'])).status, 0);
  writeConfig({ lint: { ...CONFIG.lint, maxSentenceWords: 25 } });
  const stale = await call(['lint', '--style-guide', '--check', '-o', 'style-guide.json']);
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /style-guide\.json is out of date with portable-doc\.json; run portable-doc lint --style-guide -o style-guide\.json/);
  assert.equal((await call(['lint', '--style-guide', '-o', 'style-guide.json'])).status, 0);
  assert.equal((await call(['lint', '--style-guide', '--check', '-o', 'style-guide.json'])).status, 0);
  writeConfig(CONFIG);
});

test('the guide validates and renders as Markdown', async () => {
  assert.equal((await call(['lint', '--style-guide', '-o', 'guide.json'])).status, 0);
  const valid = await call(['validate', 'guide.json']);
  assert.equal(valid.status, 0, valid.stdout + valid.stderr);
  const md = await call(['render', 'guide.json', '--format', 'markdown']);
  assert.equal(md.status, 0, md.stderr);
  assert.match(md.stdout, /^## Wording$/m);
  assert.match(md.stdout, /Sentences of at most 30 words\./);
  assert.match(md.stdout, /\| e-mail +\| email +\|/);
});

test('with every rule key set, every rule has its section with both examples, and none is off', () => {
  const lint = Object.assign({}, ...RULES.map((rule) => LINT_EXAMPLES[rule].config?.lint ?? {}));
  const doc = styleGuide({ lint });
  for (const rule of RULES) assert.equal(section(doc, rule).filter((b) => b.type === 'code').length, 2, rule);
  assert.equal(doc.blocks.some((b) => words(b) === 'Rules off'), false);
  assert.match(words(doc.blocks[0]), new RegExp(`${RULES.length} rules on, 0 off`));
  assert.equal(styleGuide({ lint: { ...lint, sectionEmpty: false } }).blocks.at(-1).items[0].content[0].value, 'section-empty: off until portable-doc.json sets lint.sectionEmpty');
});

test('--check without -o, a file or another flag with --style-guide, and --check alone are usage errors', async () => {
  assert.equal((await call(['lint', '--style-guide', '--check'])).status, 2);
  assert.equal((await call(['lint', '--style-guide', 'doc.json'])).status, 2);
  assert.equal((await call(['lint', '--style-guide', '--json'])).status, 2);
  assert.equal((await call(['lint', '--check', 'doc.json'])).status, 2);
});

test('banned-words is an error in the guide unless lint.severity sets it', () => {
  const bannedWords = [{ word: 'Project Falcon' }];
  assert.ok(section(styleGuide({ lint: { bannedWords } }), 'banned-words').some((b) => words(b) === 'Severity: error.'));
  assert.ok(section(styleGuide({ lint: { bannedWords, severity: { 'banned-words': 'warning' } } }), 'banned-words').some((b) => words(b) === 'Severity: warning.'));
});
