// SPDX-License-Identifier: Apache-2.0
// commands/manifest.json lists the commands so the bin loads none to list them; it must not go stale.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { listCommands, loadCommand, loadCommands, manifestText } from './registry.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-registry-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
// A fresh folder each time: a module is cached by its URL, so a changed file needs a new one.
const folder = (files) => {
  const dir = fs.mkdtempSync(path.join(tmp, 'commands-'));
  for (const [file, source] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), source);
  return pathToFileURL(`${dir}${path.sep}`);
};
const command = (summary, extra = '') => `${extra}export const order = 1;
export const synopsis = '[file]';
export const summary = ${JSON.stringify(summary)};
export const usage = 'Usage: portable-doc hello [file]';
export const readme = '## Hello';
export const run = () => 0;
`;

test('commands/manifest.json is what node packages/cli/manifest.mjs writes today', async () => {
  const file = new URL('./commands/manifest.json', import.meta.url);
  assert.equal(fs.readFileSync(file, 'utf8'), await manifestText(), 'Fix: run node packages/cli/manifest.mjs, which writes commands/manifest.json from the command files');
  const listed = await listCommands();
  assert.deepEqual([...listed.keys()], [...(await loadCommands()).keys()], 'the manifest lists every command, in order');
  assert.ok(listed.size >= 6, [...listed.keys()].join(' '));
});

test('the manifest check fails when a command file\'s summary changes and the manifest is not written again', async () => {
  const before = await manifestText(folder({ 'hello.js': command('say hello') }));
  assert.match(before, /^\[\n {2}\{"name":"hello","order":1,"synopsis":"\[file\]","summary":"say hello"\}\n\]\n$/);
  const edited = folder({ 'hello.js': command('say hello, twice'), 'manifest.json': before });
  assert.notEqual(fs.readFileSync(new URL('manifest.json', edited), 'utf8'), await manifestText(edited));
});

test('listCommands reads the manifest and loads no command file; loadCommand loads one only when asked', async () => {
  // A file that cannot load: listing it from the manifest must not import it.
  const dir = folder({ 'hello.js': command('say hello', "throw new Error('loaded');\n"), 'manifest.json': '[{"name":"hello","order":1,"synopsis":"[file]","summary":"say hello"}]' });
  const listed = await listCommands(dir);
  assert.deepEqual([...listed.values()], [{ name: 'hello', order: 1, synopsis: '[file]', summary: 'say hello' }]);
  await assert.rejects(loadCommand('hello', dir), /^Error: commands\/hello\.js does not load: loaded$/);
  const fine = folder({ 'hello.js': command('say hello') });
  assert.equal((await loadCommand('hello', fine)).usage, 'Usage: portable-doc hello [file]');
});

test('a command file the manifest does not list, or no manifest, loads every command: a command exists by its file alone', async () => {
  const stale = '[{"name":"hello","order":1,"synopsis":"[file]","summary":"say hello"}]';
  const added = await listCommands(folder({ 'hello.js': command('say hello'), 'bye.js': command('say bye'), 'manifest.json': stale }));
  assert.deepEqual([...added.keys()], ['bye', 'hello']);
  assert.equal(added.get('bye').usage, 'Usage: portable-doc hello [file]', 'loaded whole');
  const none = await listCommands(folder({ 'hello.js': command('say hello') }));
  assert.equal(none.get('hello').summary, 'say hello');
  assert.equal(typeof none.get('hello').run, 'function');
});
