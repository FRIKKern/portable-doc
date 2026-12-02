// The playground's Settings: a portable-doc.json read with the CLI's own checks (config-core.js),
// whose lint choices make the Lint tab list what `portable-doc lint` lists with that file, whose
// error is the CLI's words, which rides in a share link, and which bundles with no node: import.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { bundlePlayground } from './playground/build.mjs';
import { playgroundExamples } from './playground/examples.mjs';
import { lintOf } from './playground/lint.js';
import { budgetOf, lintOptionsOf, readSettings, readStoredSettings, saveSettings, SETTINGS_CAP, settingsIn, withSettings } from './playground/settings.js';
import { decodeShare, encodeShare } from './playground/share.js';
import { opening } from './playground/ways-in.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const bin = path.join(root, 'packages/cli/bin/portable-doc.mjs');
const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const doc = {
  blocks: [
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Tides' }] },
    { type: 'heading', level: 4, content: [{ type: 'text', value: 'Spring tides' }] },
    para('Send an e-mail to the harbour office.'),
    para(`${words(160)}.`),
  ],
};

/** `portable-doc lint --json doc.json` in a folder holding `config` as its portable-doc.json. */
function cliLint(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playground-settings-'));
  try {
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), config);
    fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
    return spawnSync(process.execPath, [bin, 'lint', '--json', 'doc.json'], { cwd: dir, encoding: 'utf8' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('terms and ignore make the Lint rows portable-doc lint gives with that portable-doc.json', () => {
  const config = JSON.stringify({ lint: { terms: { 'e-mail': 'email' }, ignore: ['long-paragraph'] } });
  const read = readSettings(config);
  assert.ok(read.config, read.error);
  const rows = lintOf(doc, undefined, lintOptionsOf(read.config)).list;
  const cli = cliLint(config);
  assert.equal(cli.status, 1, cli.stderr);
  assert.deepEqual(rows, JSON.parse(cli.stdout));
  assert.deepEqual(rows.map((p) => p.rule), ['heading-jump', 'long-sentence', 'terms']);
  assert.ok(lintOf(doc).list.some((p) => p.rule === 'long-paragraph'), 'the defaults still list the long paragraph');
  const only = lintOptionsOf(readSettings('{ "lint": { "only": ["terms"], "terms": { "e-mail": "email" } } }').config);
  assert.deepEqual(lintOf(doc, undefined, only).list.map((p) => p.rule), ['terms']);
});

test('an unknown key shows the message portable-doc lint gives for the file', () => {
  const config = '{ "lint": { "ignor": [] } }';
  const { error } = readSettings(config);
  assert.match(error, /^unknown key "lint\.ignor"; the lint keys: /);
  const cli = cliLint(config);
  assert.equal(cli.status, 2);
  assert.ok(cli.stderr.includes(`portable-doc.json: ${error}`), cli.stderr);
  assert.match(readSettings('{ "lint": ').error, /^cannot be read as JSON/);
  assert.match(readSettings('{ "lint": { "terms": "terms.json" } }').error, /cannot open/);
  assert.match(readSettings(`{ "exclude": ["${'x'.repeat(SETTINGS_CAP)}"] }`).error, /over 64 KB/);
  assert.deepEqual(readSettings(''), { config: null }, 'empty is the defaults');
});

test('the share link carries the settings and the doc both', async () => {
  const settings = '{\n  "lint": { "headingCase": "sentence", "terms": { "Github": "GitHub" } },\n  "budget": { "docWords": 50 }\n}';
  const text = JSON.stringify(doc);
  const hash = withSettings(await encodeShare(text, { compress: false }), settings);
  const back = settingsIn(hash);
  assert.deepEqual(readSettings(back.settings).config, readSettings(settings).config);
  assert.equal(await decodeShare(back.hash), text);
  assert.equal(withSettings('#doc=json.e30', ''), '#doc=json.e30', 'the defaults add no field');
  assert.equal(withSettings('#doc=json.e30', '{ "nope": 1 }'), '#doc=json.e30', 'nor do settings with an error');
  assert.deepEqual(settingsIn('#doc=json.e30&settings=%%%'), { hash: '#doc=json.e30', settings: null });
  const examples = playgroundExamples();
  const opened = await opening(examples, withSettings(`#example=${examples[0].id}`, settings), { getItem: () => null, setItem() {} });
  assert.equal(opened.exampleId, examples[0].id, 'an example link with settings still opens its example');
  assert.deepEqual(budgetOf(doc, readSettings(settings).config).map((p) => [p.rule, p.path]), [['doc-words', '']]);
});

test('settings survive a reload in storage and Reset forgets them', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  saveSettings(storage, '{ "lint": {} }');
  assert.equal(readStoredSettings(storage), '{ "lint": {} }');
  saveSettings(storage, '');
  assert.equal(readStoredSettings(storage), '');
  assert.equal(readStoredSettings({ getItem() { throw new Error('blocked'); } }), '');
});

test('the build bundles the settings with no node: import', () => {
  const { metafile } = buildSync({ absWorkingDir: root, entryPoints: ['scripts/playground/settings.js'], bundle: true, format: 'esm', platform: 'browser', metafile: true, write: false, logLevel: 'silent' });
  const inputs = Object.keys(metafile.inputs);
  assert.ok(inputs.includes('packages/cli/config-core.js'), 'the CLI reader is bundled, not copied');
  assert.deepEqual(inputs.filter((file) => file.startsWith('node:') || file === 'packages/cli/config.js'), []);
  assert.doesNotMatch(bundlePlayground().toString('utf8'), /\bfrom\s*["']node:|require\(["']node:/);
});
