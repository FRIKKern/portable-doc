// The playground's Settings: a portable-doc.json read by the CLI's own reader, applied to the Lint
// tab and the Check pane as portable-doc lint and check apply it, carried in share links and kept.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseConfig } from '../packages/cli/config.js';
import { bundlePlayground } from './playground/build.mjs';
import { MAX_PROBLEMS, lintOf } from './playground/lint.js';
import { budgetOf, lintOptionsOf, readSettings, SETTINGS_CAP_BYTES, settingsFromLink, splitSettings, storedSettings, storeSettings, withSettings } from './playground/settings.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'playground-settings-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const doc = {
  blocks: [
    { type: 'heading', level: 1, content: [{ type: 'text', value: 'Fuel notes' }] },
    { type: 'heading', level: 3, content: [{ type: 'text', value: 'Skipped a level' }] },
    para('Send an e-mail to the harbour office.'),
    para('Boats leave the harbour early. '.repeat(32).trim()),
  ],
};
const settingsText = JSON.stringify({ lint: { terms: { 'e-mail': 'email' }, ignore: ['long-paragraph'] } }, null, 2);

test('terms and ignore from the settings make the Lint rows portable-doc lint gives with that config', () => {
  const { config } = readSettings(settingsText);
  const rows = lintOf(doc, MAX_PROBLEMS, lintOptionsOf(config)).list;
  fs.writeFileSync(path.join(tmp, 'portable-doc.json'), settingsText);
  fs.writeFileSync(path.join(tmp, 'doc.json'), JSON.stringify(doc));
  const cli = spawnSync(process.execPath, [path.join(root, 'packages/cli/bin/portable-doc.mjs'), 'lint', '--json', 'doc.json'], { cwd: tmp, encoding: 'utf8' });
  assert.equal(cli.status, 1, cli.stderr);
  assert.deepEqual(rows, JSON.parse(cli.stdout));
  assert.deepEqual(rows.map((r) => r.rule).sort(), ['heading-jump', 'terms']);
  // Without the settings the long paragraph is a problem and e-mail is not.
  assert.deepEqual(lintOf(doc, MAX_PROBLEMS, lintOptionsOf(null)).list.map((r) => r.rule).sort(), ['heading-jump', 'long-paragraph']);
  // only leaves out every rule it does not name.
  assert.deepEqual(lintOf(doc, MAX_PROBLEMS, lintOptionsOf(readSettings('{ "lint": { "only": ["terms"], "terms": { "e-mail": "email" } } }').config)).list.map((r) => r.rule), ['terms']);
});

test("a bad config shows the CLI reader's message and points at the key it names", () => {
  const text = '{\n  "lint": {\n    "ignor": []\n  }\n}';
  const read = readSettings(text);
  assert.equal(read.config, undefined);
  assert.throws(() => parseConfig(JSON.parse(text), 'portable-doc.json'), (error) => error.message === read.error);
  assert.match(read.error, /unknown key "lint\.ignor"/);
  assert.deepEqual(read.place, { line: 3, column: 5, start: text.indexOf('"ignor"'), end: text.indexOf('"ignor"') + 7 });
  assert.equal(readSettings('{ "lint": { "headingCase": "upper" } }').place.column, 13);
  assert.match(readSettings('{ "lint": ').error, /^portable-doc\.json: cannot be read as JSON/);
  assert.match(readSettings('{ "lint": { "terms": "terms.json" } }').error, /lint\.terms/, 'a terms file cannot be read here');
  assert.deepEqual(readSettings('  '), { config: null });
});

test('settings over 64 KB, counted in UTF-8 bytes, are refused', () => {
  const pad = (n) => `{ "lint": {} ${' '.repeat(n)}}`;
  assert.ok(readSettings(pad(SETTINGS_CAP_BYTES - 20)).config);
  assert.match(readSettings(pad(SETTINGS_CAP_BYTES)).error, /over 64 KB/);
  const wide = `{ "lint": { "terms": { "a": "${'é'.repeat(SETTINGS_CAP_BYTES / 2)}" } } }`;
  assert.match(readSettings(wide).error, /over 64 KB/, 'é is two bytes');
});

test('the share link round-trips the settings, after a doc link or an example link', () => {
  for (const hash of ['#doc=json.eyJibG9ja3MiOltdfQ', '#example=tour']) {
    const linked = withSettings(hash, settingsText);
    const { hash: back, field } = splitSettings(linked);
    assert.equal(back, hash);
    assert.deepEqual(readSettings(settingsFromLink(field).text), readSettings(settingsText));
  }
  assert.equal(withSettings('#doc=json.e30', '{ "lint": { "nope": 1 } }'), '#doc=json.e30', 'bad settings stay out of the link');
  assert.equal(withSettings('#doc=json.e30', ''), '#doc=json.e30');
  assert.deepEqual(splitSettings('#doc=json.e30'), { hash: '#doc=json.e30', field: null });
  assert.match(settingsFromLink('not base64!').error, /broken/);
  assert.match(settingsFromLink(btoa('nope')).error, /broken/);
  assert.match(settingsFromLink(btoa('{"x":1}').replace(/=+$/, '')).error, /^portable-doc\.json: unknown key "x"/);
});

test('the settings are kept for the next visit, Reset forgets them, and the budget goes to the Check pane', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  storeSettings(storage, settingsText);
  assert.equal(storedSettings(storage), settingsText);
  storeSettings(storage, '');
  assert.equal(storedSettings(storage), '');
  const { config } = readSettings('{ "budget": { "docWords": 100, "paths": { "big/": { "docWords": 9000 } } } }');
  assert.deepEqual(budgetOf(doc, config).map((p) => [p.rule, p.path]), [['doc-words', '']]);
  assert.deepEqual(budgetOf(doc, null), []);
});

test('the settings code imports no Node built-in, and the playground bundle builds with it', () => {
  for (const file of ['packages/cli/config-parse.js', 'packages/cli/budget.js', 'packages/cli/usage-error.js', 'packages/cli/closest.js', 'scripts/playground/settings.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, file), 'utf8'), /from\s+['"]node:|\bBuffer\b|\bprocess\./, file);
  }
  // A browser build cannot resolve a node: import, so the bundle building at all is the proof.
  assert.ok(bundlePlayground().toString('utf8').includes('Open portable-doc.json'));
});
