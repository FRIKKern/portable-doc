// The playground's Settings panel: a portable-doc.json read by the CLI's own strict reader
// (config-parse.js) sets the Lint tab's rules as it sets `portable-doc lint`'s, and the Check
// pane's budget as `check`'s; it rides in the share link, is kept in the store, and the
// playground bundle reaches the reader without any node: import.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { lint } from '../packages/cli/commands/lint.js';
import { readConfig } from '../packages/cli/config.js';
import { bundlePlayground } from './playground/build.mjs';
import { lintFixOf, lintOf } from './playground/lint.js';
import { decodeShare, shareHashOf } from './playground/share.js';
import { budgetOf, lintChoicesOf, readSavedSettings, readSettings, saveSettings, SETTINGS_MAX_BYTES, settingsField, splitSettings } from './playground/settings.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const blocks = [
  { type: 'heading', level: 2, content: [{ type: 'text', value: 'Tides' }] },
  para('Send an e-mail to the harbour office before you sail.'),
  para('The tide comes in over the wall. '.repeat(25).trim()),
  { type: 'image', src: '/img/harbour.jpg' },
];
const doc = { blocks };
const SETTINGS = `{
  "lint": {
    "ignore": ["long-paragraph"],
    "terms": { "e-mail": "email" }
  }
}`;

// readConfig on a portable-doc.json holding `text`, in a fresh folder: what the CLI reads, or its error.
function cliRead(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-settings-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), text);
  try {
    return { config: readConfig(dir) };
  } catch (error) {
    return { error: error.message };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('terms and an ignore list make the Lint rows portable-doc lint gives with that config', () => {
  const read = readSettings(SETTINGS);
  const { file, dir, ...cli } = cliRead(SETTINGS).config;
  assert.deepEqual(read.config, cli, 'the same config as the CLI reads');
  const before = lintOf(doc).list.map((p) => p.rule);
  assert.ok(before.includes('long-paragraph') && !before.includes('terms'), 'the defaults flag the long paragraph and know no terms');
  const choices = lintChoicesOf(read.config);
  const rows = lintOf(doc, undefined, choices).list;
  const expected = lint(blocks, { terms: cli.lint.terms }).filter((p) => !cli.lint.ignore.includes(p.rule));
  assert.deepEqual(rows, expected);
  assert.deepEqual(rows.map((p) => [p.rule, p.path]), [['image-alt', '/blocks/3'], ['terms', '/blocks/1']]);
  const fixed = lintFixOf(doc, { skip: choices.ignore, terms: choices.terms, headingCase: choices.headingCase });
  assert.deepEqual(fixed.fixes.map((f) => [f.rule, f.before, f.after]), [['terms', 'e-mail', 'email']], 'Fix uses the terms too');
  assert.deepEqual(lintChoicesOf(null).ignore, new Set(), 'no settings: nothing left out');
});

test('lint.only leaves out every rule it does not name', () => {
  const { config } = readSettings('{ "lint": { "only": ["image-alt"] } }');
  assert.deepEqual(lintOf(doc, undefined, lintChoicesOf(config)).list.map((p) => p.rule), ['image-alt']);
});

test("an unknown key shows the CLI reader's message, at the key", () => {
  const text = '{\n  "lint": {},\n  "lnit": {}\n}';
  const read = readSettings(text);
  assert.equal(read.error, 'portable-doc.json: unknown key "lnit"; the keys: lint, exclude, format, budget');
  assert.ok(cliRead(text).error.endsWith(read.error), 'the same words portable-doc lint prints');
  assert.deepEqual([read.line, read.column, read.config], [3, 3, undefined]);
  const rule = readSettings('{ "lint": { "ignore": ["long-paragrap"] } }');
  assert.match(rule.error, /^portable-doc\.json: unknown rule "long-paragrap" in lint\.ignore; the rules: /);
  assert.equal(rule.column, 24);
  assert.equal(readSettings('{ "lint": ').line, 1, 'bad JSON says where');
  assert.match(readSettings('{ "lint": { "terms": "terms.json" } }').error, /^portable-doc\.json: lint\.terms file terms\.json cannot be read as JSON \(the playground cannot open files/);
  assert.deepEqual(readSettings('  \n'), { config: null }, 'blank is the defaults');
});

test('the budget lists what check lists, without paths', () => {
  const { config } = readSettings('{ "budget": { "docWords": 20, "paths": { "reference/": { "docWords": 5000 } } } }');
  const problems = budgetOf(doc, config);
  assert.deepEqual(problems.map((p) => [p.rule, p.path]), [['doc-words', '']]);
  assert.match(problems[0].message, /^the doc has \d+ words, over the budget of 20 \(docWords\)$/);
  assert.deepEqual(budgetOf(doc, null), []);
});

test('the share link carries the settings and gives them back', async () => {
  const text = JSON.stringify(doc, null, 2);
  const hash = (await shareHashOf(text)) + settingsField(SETTINGS);
  const split = splitSettings(hash);
  assert.equal(split.settings, JSON.stringify(JSON.parse(SETTINGS)));
  assert.deepEqual(readSettings(split.settings).config, readSettings(SETTINGS).config);
  assert.equal(await decodeShare(split.hash), text, 'the doc opens as before');
  const example = splitSettings(`#example=starter${settingsField(SETTINGS)}`);
  assert.equal(example.hash, '#example=starter');
  assert.equal(example.settings, split.settings);
  assert.deepEqual(splitSettings('#doc=json.e30'), { hash: '#doc=json.e30', settings: null }, 'no field, no settings');
  assert.deepEqual(splitSettings('#doc=json.e30&settings=%%'), { hash: '#doc=json.e30', settings: null }, 'a broken field is dropped');
  assert.equal(settingsField('{ "lnit": {} }'), '', 'invalid settings do not ride');
  assert.equal(settingsField(''), '');
});

test('settings over 64 KB are refused, and the store keeps the rest', () => {
  const big = `{ "exclude": ["${'a'.repeat(SETTINGS_MAX_BYTES)}"] }`;
  assert.equal(readSettings(big).error, 'portable-doc.json: too big for the settings (over 64 KB)');
  assert.equal(settingsField(big), '');
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  saveSettings(storage, big);
  assert.equal(readSavedSettings(storage), '', 'too big is not kept');
  saveSettings(storage, SETTINGS);
  assert.equal(readSavedSettings(storage), SETTINGS, 'kept across a reload');
  saveSettings(storage, '');
  assert.equal(readSavedSettings(storage), '', 'Reset forgets them');
  assert.equal(readSavedSettings(null), '');
});

test('the playground bundles the config reader with no node: import', () => {
  const { metafile } = buildSync({ absWorkingDir: root, entryPoints: ['scripts/playground/settings.js'], bundle: true, format: 'esm', platform: 'browser', metafile: true, write: false, logLevel: 'silent' });
  const inputs = Object.keys(metafile.inputs);
  assert.ok(inputs.includes('packages/cli/config-parse.js') && inputs.includes('packages/cli/budget.js'), 'the reader and the budget are in');
  for (const left of ['packages/cli/config.js', 'packages/cli/budget-paths.js', 'packages/cli/shared.js', 'packages/cli/words.js']) assert.ok(!inputs.includes(left), `${left} stays out`);
  for (const input of Object.values(metafile.inputs)) for (const { path: to } of input.imports) assert.ok(!to.startsWith('node:'), to);
  assert.ok(bundlePlayground().length > 0, 'the whole page bundles');
});
