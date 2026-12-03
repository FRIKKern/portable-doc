// The playground's Settings: a portable-doc.json read by the CLI's own reader, its lint choices
// applied as `portable-doc lint` applies the file, its budget as check's, kept in the share link.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { main } from '../packages/cli/index.js';
import { parseConfig } from '../packages/cli/config.js';
import { budgetRowsOf, lintRowsOf, MAX_SETTINGS_BYTES, readSettings, saveSettings, settingsField, settingsFromField, settingsOf, splitSettings } from './playground/settings.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const long = Array.from({ length: 160 }, (_, i) => `word${i}`).join(' ');
const doc = {
  blocks: [
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Harbour' }] },
    { type: 'heading', level: 4, content: [{ type: 'text', value: 'Tides' }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'Send an e-mail to the harbour.' }] },
    { type: 'paragraph', content: [{ type: 'text', value: long }] },
  ],
};
const config = { lint: { terms: { 'e-mail': 'email' }, ignore: ['long-paragraph'] } };

// `portable-doc lint --json` run from a temp git root holding doc.json and `config` as portable-doc.json.
async function cliLint(withConfig) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-settings-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(withConfig));
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    await main(['lint', '--json', 'doc.json'], io);
  } finally {
    process.chdir(back);
  }
  return JSON.parse(out);
}

test('a config with terms and an ignore list gives the Lint rows portable-doc lint gives with it', async () => {
  const settings = settingsOf(JSON.stringify(config, null, 2));
  assert.equal(settings.ok, true);
  const rows = lintRowsOf(doc, settings).list;
  assert.deepEqual(rows, await cliLint(config));
  assert.ok(rows.some((p) => p.rule === 'terms'), 'the team term is flagged');
  assert.ok(!rows.some((p) => p.rule === 'long-paragraph'), 'the ignored rule is left out');
  assert.ok(lintRowsOf(doc).list.some((p) => p.rule === 'long-paragraph'), 'with no settings, lint runs its defaults');
});

test('lint.only keeps just its rules, as the CLI does', async () => {
  const only = { lint: { only: ['heading-jump'] } };
  assert.deepEqual(lintRowsOf(doc, settingsOf(JSON.stringify(only))).list, await cliLint(only));
});

test('an unknown key shows the reader\'s message, at its line, and lint keeps its defaults', () => {
  const text = '{\n  "lint": {\n    "ignored": []\n  }\n}';
  const settings = settingsOf(text);
  assert.equal(settings.ok, false);
  assert.throws(() => parseConfig(JSON.parse(text), 'portable-doc.json'), (error) => error.message === settings.error);
  assert.match(settings.error, /unknown key "lint\.ignored"/);
  assert.equal(settings.at.line, 3);
  assert.deepEqual(lintRowsOf(doc, settings), lintRowsOf(doc));
  assert.equal(settingsOf('{ "lint": ').ok, false, 'bad JSON is refused too');
});

test('the budget applies to the Check tab as check counts it', () => {
  const rows = budgetRowsOf(doc, settingsOf('{ "budget": { "docWords": 20 } }'));
  assert.deepEqual(rows.map((p) => [p.rule, p.path]), [['doc-words', '']]);
  assert.deepEqual(budgetRowsOf(doc, settingsOf('')), []);
});

test('settings over 64 KB are refused', async () => {
  const big = `{ "exclude": ["${'x'.repeat(MAX_SETTINGS_BYTES)}"] }`;
  assert.match(settingsOf(big).error, /over 64 KB/);
  await assert.rejects(settingsField(big), /too big/);
});

test('the share link round-trips the settings, packed or not; Reset gives no field', async () => {
  const text = JSON.stringify(config, null, 2);
  for (const compress of [false, true]) {
    const field = await settingsField(text, { compress });
    const split = splitSettings(`#doc=json.e30${field}`);
    assert.equal(split.hash, '#doc=json.e30');
    assert.equal(await settingsFromField(split.field), text);
  }
  assert.equal(await settingsField(''), '');
  assert.deepEqual(splitSettings('#example=starter'), { hash: '#example=starter', field: null });
});

test('the settings survive a reload in storage; Reset forgets them', () => {
  const map = new Map();
  const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
  saveSettings(storage, '{ "lint": {} }');
  assert.equal(readSettings(storage), '{ "lint": {} }');
  saveSettings(storage, '');
  assert.equal(readSettings(storage), '');
  assert.equal(readSettings(null), '');
});

test('the settings bundle for the browser with no node: import', () => {
  const built = buildSync({ absWorkingDir: root, entryPoints: ['scripts/playground/settings.js'], bundle: true, platform: 'browser', format: 'esm', write: false, metafile: true, logLevel: 'silent' });
  const inputs = Object.keys(built.metafile.inputs);
  assert.ok(inputs.includes('packages/cli/config-parse.js'), 'the CLI reader is bundled');
  assert.ok(!inputs.some((file) => file.startsWith('node:') || file === 'packages/cli/config.js'), inputs.join(', '));
});
