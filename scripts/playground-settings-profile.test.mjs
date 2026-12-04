// The Settings pane's profile: starting from strict applies its severities to the Lint rows, a rule set
// apart from it is marked, and the saved portable-doc.json extends strict with only that difference,
// which the CLI's config reader and lint take as the playground does.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readConfig } from '../packages/cli/config.js';
import { PROFILES } from '../packages/cli/profiles.js';
import { MAX_PROBLEMS, lintOf } from './playground/lint.js';
import { lintOptionsOf, readSettings } from './playground/settings.js';
import { differences, exported, PROFILE_NAMES, profileOf, ruleRows, withProfile, withRuleLevel } from './playground/settings-profile.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'playground-settings-profile-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const doc = {
  blocks: [
    { type: 'heading', level: 1, content: [{ type: 'text', value: 'Fuel notes' }] },
    { type: 'heading', level: 3, content: [{ type: 'text', value: 'Skipped a level' }] },
    para(`The harbour office ${'and the fuel dock '.repeat(12)}open early.`),
  ],
};
const rowsOf = (text) => lintOf(doc, MAX_PROBLEMS, lintOptionsOf(readSettings(text).config)).list;
const changedOf = (text) => ruleRows(readSettings(text).config, profileOf(text)).filter((row) => row.changed).map((row) => row.rule);

test('the picker offers the profiles init --profile writes', () => {
  assert.deepEqual(PROFILE_NAMES, Object.keys(PROFILES));
  assert.deepEqual(PROFILE_NAMES, ['relaxed', 'strict']);
});

test('choosing strict applies its severities to the Lint rows and marks nothing', () => {
  const text = withProfile('', 'strict');
  assert.deepEqual(JSON.parse(text), { extends: 'strict' });
  assert.equal(profileOf(text), 'strict');
  const rows = rowsOf(text);
  assert.equal(rows.find((r) => r.rule === 'heading-jump').severity, 'error');
  assert.equal(rows.find((r) => r.rule === 'long-sentence').severity, 'warning');
  assert.equal(rowsOf('').find((r) => r.rule === 'heading-jump').severity, undefined, 'no settings: no severity, as lint without a config');
  assert.deepEqual(changedOf(text), []);
  const table = ruleRows(readSettings(text).config, 'strict');
  assert.deepEqual(table.find((r) => r.rule === 'image-alt'), { rule: 'image-alt', severity: 'error', profile: 'error', changed: false });
});

test('turning long-sentence off marks one row, drops it from the Lint rows, and exports only that difference', () => {
  const text = withRuleLevel(withProfile('', 'strict'), 'long-sentence', 'off');
  assert.deepEqual(changedOf(text), ['long-sentence']);
  assert.ok(!rowsOf(text).some((r) => r.rule === 'long-sentence'));
  const saved = JSON.parse(exported(text));
  assert.deepEqual(saved, { extends: 'strict', lint: { severity: { 'long-sentence': 'off' } } });
  // Back to the profile's own level: nothing differs and nothing is written but extends.
  assert.deepEqual(JSON.parse(withRuleLevel(text, 'long-sentence', 'warning')), { extends: 'strict' });

  // The CLI's config reader accepts it, and portable-doc lint gives the rows the playground gives.
  fs.writeFileSync(path.join(tmp, 'portable-doc.json'), JSON.stringify(saved));
  fs.writeFileSync(path.join(tmp, 'doc.json'), JSON.stringify(doc));
  const config = readConfig(tmp);
  assert.equal(config.lint.severity['long-sentence'], 'off');
  assert.equal(config.lint.severity['heading-jump'], 'error');
  assert.equal(config.lint.headingCase, 'sentence');
  const cli = spawnSync(process.execPath, [path.join(root, 'packages/cli/bin/portable-doc.mjs'), 'lint', '--json', 'doc.json'], { cwd: tmp, encoding: 'utf8' });
  assert.equal(cli.status, 1, cli.stderr);
  assert.deepEqual(rowsOf(JSON.stringify(saved)), JSON.parse(cli.stdout));
});

test('switching profile keeps the own keys that still differ, and none keeps them alone', () => {
  const text = JSON.stringify({ extends: 'strict', lint: { maxWords: 40, severity: { 'heading-jump': 'error' } }, budget: { sectionWords: 800 } });
  assert.deepEqual(JSON.parse(withProfile(text, 'relaxed')), { extends: 'relaxed', lint: { maxWords: 40, severity: { 'heading-jump': 'error' } }, budget: { sectionWords: 800 } });
  assert.deepEqual(JSON.parse(withProfile(text, 'strict')), { extends: 'strict', lint: { maxWords: 40 } });
  assert.deepEqual(JSON.parse(withProfile('{ "lint": { "maxWords": 40 } }', '')), { lint: { maxWords: 40 } });
  assert.equal(withProfile('{ "extends": "relaxed" }', ''), '', 'none with nothing of its own is no settings');
  assert.equal(exported(''), '{}');
});

test('setting a rule takes it out of lint.ignore, and a rule left out by ignore shows as off', () => {
  const text = '{ "lint": { "ignore": ["bare-url", "long-paragraph"] } }';
  assert.deepEqual(changedOf(text), ['bare-url', 'long-paragraph']);
  assert.deepEqual(JSON.parse(withRuleLevel(text, 'bare-url', 'error')), { lint: { ignore: ['long-paragraph'], severity: { 'bare-url': 'error' } } });
  assert.deepEqual(JSON.parse(withRuleLevel(text, 'bare-url', 'warning')), { lint: { ignore: ['long-paragraph'] } });
});

test('differences compares objects key by key and lists whole', () => {
  assert.deepEqual(differences({ a: { b: 1, c: [1] }, d: [] }, { a: { b: 1, c: [1, 2] }, d: [] }), { a: { c: [1] } });
  assert.deepEqual(differences({ a: {} }, {}), {});
});
