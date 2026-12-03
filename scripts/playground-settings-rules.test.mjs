// The Settings' Rules table: one row per lint rule from the metadata lint --rules reads, each with its
// severity and options; a change rewrites the portable-doc.json text, which the CLI's reader accepts and
// which changes the Lint rows as portable-doc lint changes them with that config.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LINT_OPTIONS } from '../packages/cli/check-sarif.js';
import { parseConfig } from '../packages/cli/config-parse.js';
import { RULES } from '../packages/cli/lint-core.js';
import { LINT_RULES } from '../packages/cli/lint-meaning.js';
import { MAX_PROBLEMS, lintOf } from './playground/lint.js';
import { lintOptionsOf, readSettings } from './playground/settings.js';
import { RULE_OPTIONS, rulesTable, withRuleOption, withRuleSeverity } from './playground/settings-rules.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'playground-settings-rules-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const heading = (level, value) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const doc = {
  blocks: [
    heading(1, 'Fuel Notes For The Harbour'),
    heading(3, 'Skipped a level'),
    { type: 'paragraph', content: [{ type: 'text', value: `${Array(4).fill('the boats leave the harbour early and come back late').join(' and ')}.` }] },
  ],
};
const rulesOf = (text) => lintOf(doc, MAX_PROBLEMS, lintOptionsOf(readSettings(text).config)).list.map((p) => [p.rule, p.severity ?? 'warning']).sort();

test('the table has one row per rule in the metadata, in lint order, all warning by default', () => {
  const rows = rulesTable('');
  assert.deepEqual(rows.map((r) => r.rule), RULES);
  assert.deepEqual(Object.keys(LINT_RULES).sort(), [...RULES].sort());
  for (const row of rows) assert.equal(row.meaning, LINT_RULES[row.rule][0], row.rule);
  assert.ok(rows.every((r) => r.severity === 'warning'));
  assert.deepEqual(rows.find((r) => r.rule === 'long-sentence').options, [{ key: 'maxSentenceWords', kind: 'number', value: '' }]);
  for (const rule of Object.keys(RULE_OPTIONS)) assert.ok(RULES.includes(rule), rule);
});

test('the table edits the options the rule metadata lists, all but terms (a word map, edited in the text)', () => {
  const keys = (table) => Object.entries(table).filter(([rule]) => rule !== 'terms').map(([rule, options]) => [rule, options.map((o) => o.key)]).sort();
  assert.deepEqual(keys(RULE_OPTIONS), keys(LINT_OPTIONS));
});

test('long-sentence off and heading-jump error change the Lint rows and write lint.severity the reader accepts', () => {
  assert.deepEqual(rulesOf(''), [['heading-jump', 'warning'], ['long-sentence', 'warning']]);
  const text = withRuleSeverity(withRuleSeverity('', 'long-sentence', 'off'), 'heading-jump', 'error');
  assert.deepEqual(JSON.parse(text), { lint: { severity: { 'long-sentence': 'off', 'heading-jump': 'error' } } });
  assert.doesNotThrow(() => parseConfig(JSON.parse(text), 'portable-doc.json'));
  assert.deepEqual(rulesOf(text), [['heading-jump', 'error']]);
  const rows = rulesTable(text);
  assert.equal(rows.find((r) => r.rule === 'long-sentence').severity, 'off');
  assert.equal(rows.find((r) => r.rule === 'heading-jump').severity, 'error');
  // The same rows portable-doc lint --json gives with that portable-doc.json.
  fs.writeFileSync(path.join(tmp, 'portable-doc.json'), text);
  fs.writeFileSync(path.join(tmp, 'doc.json'), JSON.stringify(doc));
  const cli = spawnSync(process.execPath, [path.join(root, 'packages/cli/bin/portable-doc.mjs'), 'lint', '--json', 'doc.json'], { cwd: tmp, encoding: 'utf8' });
  assert.deepEqual(lintOf(doc, MAX_PROBLEMS, lintOptionsOf(readSettings(text).config)).list, JSON.parse(cli.stdout), cli.stderr);
  // Back to warning leaves the rule out of lint.severity; nothing left is the defaults.
  assert.equal(withRuleSeverity(withRuleSeverity(text, 'long-sentence', 'warning'), 'heading-jump', 'warning'), '');
});

test('editing headingCase writes lint.headingCase, and the heading-case rows follow', () => {
  const text = withRuleOption('{ "budget": { "docWords": 3000 } }', 'headingCase', 'sentence');
  assert.deepEqual(JSON.parse(text), { budget: { docWords: 3000 }, lint: { headingCase: 'sentence' } });
  assert.ok(readSettings(text).config);
  assert.ok(rulesOf(text).some(([rule]) => rule === 'heading-case'));
  assert.equal(rulesTable(text).find((r) => r.rule === 'heading-case').options[0].value, 'sentence');
  assert.deepEqual(JSON.parse(withRuleOption(text, 'headingCase', '')), { budget: { docWords: 3000 } });
});

test('numbers, lists and pasted word lists are written as the reader takes them, and a bad number gets its message', () => {
  assert.equal(JSON.parse(withRuleOption('', 'maxSentenceWords', '12')).lint.maxSentenceWords, 12);
  assert.match(readSettings(withRuleOption('', 'maxSentenceWords', '9')).error, /lint\.maxSentenceWords/);
  assert.match(readSettings(withRuleOption('', 'maxWords', 'lots')).error, /lint\.maxWords/);
  const text = withRuleOption(withRuleOption(withRuleOption('', 'tags', 'ops, billing'), 'domains', 'example.com\n*.example.org'), 'dictionaries', 'harbour\ntide\n');
  assert.deepEqual(JSON.parse(text).lint, { tags: ['ops', 'billing'], domains: ['example.com', '*.example.org'], dictionaries: [['harbour', 'tide']] });
  assert.ok(readSettings(text).config);
  assert.ok(lintOptionsOf(readSettings(text).config).dictionary.has('harbour'), 'the word lists reach spelling');
  const row = rulesTable(text).find((r) => r.rule === 'spelling');
  assert.deepEqual(row.options.map((o) => o.value), ['harbour\ntide', '']);
});

test('ignore and only give a rule off; giving it a severity takes it out of ignore or adds it to only', () => {
  const ignored = '{ "lint": { "ignore": ["long-sentence", "bare-url"] } }';
  assert.equal(rulesTable(ignored).find((r) => r.rule === 'long-sentence').severity, 'off');
  assert.deepEqual(JSON.parse(withRuleSeverity(ignored, 'long-sentence', 'error')).lint, { ignore: ['bare-url'], severity: { 'long-sentence': 'error' } });
  const only = '{ "lint": { "only": ["terms"] } }';
  assert.equal(rulesTable(only).find((r) => r.rule === 'heading-jump').severity, 'off');
  const given = withRuleSeverity(only, 'heading-jump', 'error');
  assert.deepEqual(JSON.parse(given).lint, { only: ['terms', 'heading-jump'], severity: { 'heading-jump': 'error' } });
  assert.deepEqual(rulesOf(given), [['heading-jump', 'error']]);
});

test('text that is not a JSON object has no table and is left as it is', () => {
  for (const text of ['{ "lint": ', '[]', '{ "lint": 3 }']) {
    assert.equal(rulesTable(text), null, text);
    assert.equal(withRuleSeverity(text, 'heading-jump', 'error'), text);
  }
  // The reader's own refusal still leaves the table: a half-typed value stays editable.
  assert.ok(rulesTable('{ "lint": { "maxWords": 3 } }'));
});

test('the table code imports no Node built-in', () => {
  for (const file of ['packages/cli/lint-meaning.js', 'packages/cli/lint-spelling.js', 'packages/cli/lint-case.js', 'scripts/playground/settings-rules.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, file), 'utf8'), /from\s+['"]node:|\bBuffer\b|\bprocess\./, file);
  }
});
