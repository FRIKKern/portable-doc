// commands/manifest.json is the usage's copy of each command's name, order, synopsis and summary.
// It is held to the command files, so it cannot go stale, and the CLI reads it instead of them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { manifest } from './manifest.mjs';
import { MANIFEST, listCommands, loadCommand, loadCommands, manifestOf, manifestText } from './registry.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-registry-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** A copy of this package, its imports still resolving: the commands/ folder URL. */
function packageCopy(name) {
  const copy = path.join(tmp, name, 'cli');
  fs.cpSync(here, copy, { recursive: true });
  fs.symlinkSync(path.join(here, '..', '..', 'node_modules'), path.join(tmp, name, 'node_modules'), 'dir');
  return pathToFileURL(path.join(copy, 'commands') + path.sep);
}

test('commands/manifest.json is what manifest.mjs writes from the command files; run node packages/cli/manifest.mjs when it is not', async () => {
  const onDisk = fs.readFileSync(path.join(here, 'commands', MANIFEST), 'utf8');
  assert.equal(onDisk, await manifest(), 'commands/manifest.json is stale: run node packages/cli/manifest.mjs');
  assert.equal(JSON.parse(onDisk).length, (await loadCommands()).size);
});

test('a summary changed in a command file without the manifest rewritten fails the check, and the usage still shows the old one until it is', async () => {
  const dir = packageCopy('stale');
  const file = new URL('validate.js', dir);
  const source = fs.readFileSync(file, 'utf8');
  const { summary } = await loadCommand('validate');
  fs.writeFileSync(file, source.replace(/^export const summary = .*$/m, "export const summary = 'a changed summary';"));
  const fresh = manifestText(manifestOf(await loadCommands(dir)));
  const kept = fs.readFileSync(new URL(MANIFEST, dir), 'utf8');
  assert.notEqual(kept, fresh, 'the check misses a changed summary');
  assert.equal((await listCommands(dir)).get('validate').summary, summary);
  assert.equal(JSON.parse(fresh).find((c) => c.name === 'validate').summary, 'a changed summary');
});

test('listCommands reads the manifest, in order, and loadCommand gives one checked module', async () => {
  const listed = await listCommands();
  assert.deepEqual([...listed.values()], manifestOf(await loadCommands()));
  assert.deepEqual([...listed.keys()], [...(await loadCommands()).keys()]);
  const validate = await loadCommand('validate');
  assert.deepEqual([validate.name, typeof validate.run, validate.usage.startsWith('Usage: portable-doc validate')], ['validate', 'function', true]);
});

test('a command file dropped in or taken out since the manifest was written: every file is loaded instead', async () => {
  const added = packageCopy('added');
  fs.writeFileSync(new URL('hello.js', added), `export const order = 99;
export const synopsis = '';
export const summary = 'say hello';
export const usage = 'Usage: portable-doc hello';
export const readme = '## Hello';
export const run = () => 0;
`);
  assert.equal((await listCommands(added)).get('hello')?.summary, 'say hello');
  const taken = packageCopy('taken');
  fs.unlinkSync(new URL('words.js', taken));
  const names = [...(await listCommands(taken)).keys()];
  assert.ok(names.length > 0 && !names.includes('words'), names.join(' '));
  const none = packageCopy('none');
  fs.unlinkSync(new URL(MANIFEST, none));
  assert.deepEqual([...(await listCommands(none)).keys()], [...(await loadCommands()).keys()]);
});

test('once every command is loaded, loadCommand gives that same command, so the dispatch runs it', async () => {
  const dir = packageCopy('same');
  const one = await loadCommand('validate', dir);
  assert.notEqual(one, await loadCommand('validate', dir), 'before loadCommands each call is a fresh checked copy');
  const all = await loadCommands(dir);
  assert.equal(await loadCommand('validate', dir), all.get('validate'));
});
