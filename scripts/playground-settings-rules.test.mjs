// The Settings' Rules table: one row per lint rule in the metadata lint --rules reads, each saying what it
// flags, with its severity and options; a change rewrites the portable-doc.json text, which the CLI's
// config reader accepts and which changes the Lint rows as portable-doc lint changes them with that file.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LINT_OPTIONS } from '../packages/cli/check-sarif.js';
import { readConfig } from '../packages/cli/config.js';
import { RULES } from '../packages/cli/lint-core.js';
import { LINT_RULES } from '../packages/cli/lint-meaning.js';
import { MAX_PROBLEMS, lintOf } from './playground/lint.js';
import { lintOptionsOf, readSettings } from './playground/settings.js';
import { ruleRows, withProfile, withRuleLevel } from './playground/settings-profile.js';
import { meaningOf, optionsOf, RULE_OPTIONS, withRuleOption } from './playground/settings-rules.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'playground-settings-rules-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const doc = {
  blocks: [
    { type: 'heading', level: 1, content: [{ type: 'text', value: 'Fuel notes' }] },
    { type: 'heading', level: 3, content: [{ type: 'text', value: 'Skipped a level' }] },
    { type: 'paragraph', content: [{ type: 'text', value: `The harbour office ${'and the fuel dock '.repeat(12)}open early.` }] },
  ],
};
const rowsOf = (text) => lintOf(doc, MAX_PROBLEMS, lintOptionsOf(readSettings(text).config)).list;
const levels = (text) => rowsOf(text).map((p) => [p.rule, p.severity ?? 'warning']);
const optionOf = (text, rule) => optionsOf(readSettings(text).config, rule);

test('the table has one row per rule in the metadata, each saying what it flags', () => {
  assert.deepEqual(Object.keys(LINT_RULES).sort(), [...RULES].sort());
  assert.deepEqual(ruleRows(null, '').map((row) => row.rule), RULES);
  for (const rule of RULES) assert.equal(meaningOf(rule), LINT_RULES[rule][0], rule);
});

test('the table edits the options the rule metadata lists, all but terms and banned-words (edited in the text)', () => {
  const keys = (table) => Object.entries(table).filter(([rule]) => rule !== 'terms' && rule !== 'banned-words').map(([rule, options]) => [rule, options.map((o) => o.key)]).sort();
  assert.deepEqual(keys(RULE_OPTIONS), keys(LINT_OPTIONS));
  assert.deepEqual(optionOf('', 'long-sentence'), [{ key: 'maxSentenceWords', kind: 'number', value: '' }]);
  assert.deepEqual(optionOf('', 'image-alt'), []);
});

test('long-sentence off and heading-jump error change the Lint rows and write lint.severity the reader accepts', () => {
  assert.deepEqual(levels(''), [['heading-jump', 'warning'], ['long-sentence', 'warning']]);
  const text = withRuleLevel(withRuleLevel('', 'long-sentence', 'off'), 'heading-jump', 'error');
  assert.deepEqual(JSON.parse(text), { lint: { severity: { 'long-sentence': 'off', 'heading-jump': 'error' } } });
  assert.deepEqual(levels(text), [['heading-jump', 'error']]);
  fs.writeFileSync(path.join(tmp, 'portable-doc.json'), text);
  fs.writeFileSync(path.join(tmp, 'doc.json'), JSON.stringify(doc));
  assert.equal(readConfig(tmp).lint.severity['heading-jump'], 'error');
  const cli = spawnSync(process.execPath, [path.join(root, 'packages/cli/bin/portable-doc.mjs'), 'lint', '--json', 'doc.json'], { cwd: tmp, encoding: 'utf8' });
  assert.deepEqual(rowsOf(text), JSON.parse(cli.stdout), cli.stderr);
});

test('editing headingCase writes lint.headingCase, the heading-case rows follow, and unset takes it out', () => {
  const text = withRuleOption('{ "budget": { "docWords": 3000 } }', 'headingCase', 'title');
  assert.deepEqual(JSON.parse(text), { budget: { docWords: 3000 }, lint: { headingCase: 'title' } });
  assert.ok(readSettings(text).config);
  assert.ok(rowsOf(text).some((p) => p.rule === 'heading-case'));
  assert.equal(optionOf(text, 'heading-case')[0].value, 'title');
  assert.deepEqual(JSON.parse(withRuleOption(text, 'headingCase', '')), { budget: { docWords: 3000 } });
});

test('numbers, lists and pasted word lists are written as the reader takes them, and a bad number gets its message', () => {
  assert.equal(JSON.parse(withRuleOption('', 'maxSentenceWords', '12')).lint.maxSentenceWords, 12);
  assert.match(readSettings(withRuleOption('', 'maxSentenceWords', '9')).error, /lint\.maxSentenceWords/);
  assert.match(readSettings(withRuleOption('', 'maxWords', 'lots')).error, /lint\.maxWords/);
  const text = withRuleOption(withRuleOption(withRuleOption('', 'tags', 'ops, billing'), 'domains', 'example.com\n*.example.org'), 'dictionaries', 'harbour\ntide\n');
  assert.deepEqual(JSON.parse(text).lint, { tags: ['ops', 'billing'], domains: ['example.com', '*.example.org'], dictionaries: [['harbour', 'tide']] });
  assert.ok(lintOptionsOf(readSettings(text).config).dictionary.has('harbour'), 'the word lists reach spelling');
  assert.deepEqual(optionOf(text, 'spelling').map((o) => o.value), ['harbour\ntide', '']);
  assert.ok(rowsOf(text).some((p) => p.rule === 'spelling'));
});

test('an option set apart from the profile is written beside its extends', () => {
  const strict = withProfile('', 'strict');
  assert.deepEqual(JSON.parse(withRuleOption(strict, 'maxWords', '40')), { extends: 'strict', lint: { maxWords: 40 } });
});

test('the table code imports no Node built-in', () => {
  for (const file of ['packages/cli/lint-meaning.js', 'packages/cli/lint-spelling.js', 'scripts/playground/settings-rules.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, file), 'utf8'), /from\s+['"]node:|\bBuffer\b|\bprocess\./, file);
  }
});
