import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { docSchema } from '../packages/cli/commands/schema.js';
import { configSchema } from '../packages/cli/config-schema.js';
import { main } from '../packages/cli/index.js';

// The VS Code example: a settings file mapping *.pdoc.json to the schema beside it. The schema is
// committed, so this checks it is still what `portable-doc schema` prints.

const dir = new URL('../examples/vscode/', import.meta.url);
const json = (file) => JSON.parse(fs.readFileSync(new URL(file, dir), 'utf8'));

test('the committed schema equals what portable-doc schema prints', async () => {
  assert.deepEqual(json('portable-doc.schema.json'), docSchema(), 'run: npx portable-doc schema -o examples/vscode/portable-doc.schema.json');
  let stdout = '';
  const status = await main(['schema'], { stdout: (text) => { stdout += text; } });
  assert.equal(status, 0);
  assert.equal(fs.readFileSync(new URL('portable-doc.schema.json', dir), 'utf8'), stdout, 'run: npx portable-doc schema -o examples/vscode/portable-doc.schema.json');
});

test('the committed config schema equals what portable-doc schema --config prints, and settings.json maps portable-doc.json to it', () => {
  assert.deepEqual(json('portable-doc.config.schema.json'), configSchema(), 'run: npx portable-doc schema --config -o examples/vscode/portable-doc.config.schema.json');
  const entry = json('.vscode/settings.json')['json.schemas'].find((e) => e.fileMatch?.includes('**/portable-doc.json'));
  assert.equal(entry?.url, './portable-doc.config.schema.json');
});

test('settings.json maps *.pdoc.json files to the schema beside it', () => {
  const entries = json('.vscode/settings.json')['json.schemas'];
  assert.ok(Array.isArray(entries) && entries.length > 0, 'json.schemas has an entry');
  const entry = entries.find((e) => e.fileMatch?.includes('**/*.pdoc.json'));
  assert.ok(entry, `an entry matches **/*.pdoc.json: ${JSON.stringify(entries)}`);
  assert.equal(entry.url, './portable-doc.schema.json');
  assert.ok(fs.existsSync(new URL(entry.url, dir)), `${entry.url} exists in examples/vscode`);
});

test('sample.pdoc.json passes validate', async () => {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const status = await main(['validate', fileURLToPath(new URL('sample.pdoc.json', dir))], io);
  assert.equal(status, 0, r.stdout + r.stderr);
});
