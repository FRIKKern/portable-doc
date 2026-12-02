import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { STDIN, main, mainUsage } from './index.js';
import { loadCommands } from './registry.js';

// Pipes a small doc to every command, with "-" for its file, and records which ones read it.
// The usage's stdin line and the README's stdin paragraph must name exactly those.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-stdin-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const doc = JSON.stringify({ blocks: [{ type: 'heading', level: 1, text: 'Hi' }, { type: 'paragraph', text: 'Hello there' }] });
const other = path.join(tmp, 'other.json');
fs.writeFileSync(other, doc);
const ops = path.join(tmp, 'ops.json');
fs.writeFileSync(ops, '[]');

// The least arguments each command needs around "-"; a command not named here gets just "-".
const ARGS = {
  find: ['Hello', '-'],
  get: ['-', '0'],
  set: ['-', '0', 'text=Hey'],
  apply: ['-', '--ops', ops],
  relink: ['a', 'b', '-'],
  replace: ['Hello', 'Hey', '-'],
  split: ['-', '-o', path.join(tmp, 'parts')],
  merge: ['-', other],
  diff: ['-', other],
};
// Reads stdin for "-" as one side of two, not for a file of its own: the usage says so apart.
const ONE_SIDE = ['diff'];

async function readsStdin(name) {
  let read = false;
  const io = { stdout() {}, stderr() {}, readStdin: async () => ((read = true), doc), stdinIsTTY: false, stdoutIsTTY: false };
  // Only the read counts here: what the command does after it (an html render without a build, say) may fail.
  await main([name, ...(ARGS[name] ?? ['-'])], io).catch(() => {});
  return read;
}

test('the commands that read stdin for "-" are the STDIN list, and diff for one side', async () => {
  const commands = await loadCommands();
  const readers = [];
  for (const name of commands.keys()) if (await readsStdin(name)) readers.push(name);
  assert.ok(readers.length > 0, 'no command read stdin');
  assert.deepEqual(readers.filter((n) => !ONE_SIDE.includes(n)).sort(), [...STDIN].sort());
  assert.deepEqual(readers.filter((n) => ONE_SIDE.includes(n)), ONE_SIDE);
});

test('the usage names each STDIN command, in usage order, and diff for one side', async () => {
  const commands = await loadCommands();
  const line = mainUsage(commands).split('\n').find((l) => l.includes(' read stdin '));
  assert.ok(line, 'the usage has no stdin line');
  const names = line.slice(0, line.indexOf(' read stdin ')).split(/, | and /);
  assert.deepEqual(names, STDIN);
  assert.deepEqual(names, [...commands.keys()].filter((n) => STDIN.includes(n)));
  assert.match(line, /; diff takes "-" for one side\.$/);
});

test("the README's stdin paragraph names each STDIN command", () => {
  const readme = fs.readFileSync(new URL('README.md', import.meta.url), 'utf8');
  const sentence = readme.match(/These commands read\s+stdin[^:]*:([^.]*)\./);
  assert.ok(sentence, 'README.md has no "These commands read stdin ...:" sentence');
  const names = [...sentence[1].matchAll(/`([a-z][a-z0-9-]*)`/g)].map((m) => m[1]);
  assert.deepEqual(names, STDIN);
  assert.match(readme, /`diff` takes `-` for one side/);
});
