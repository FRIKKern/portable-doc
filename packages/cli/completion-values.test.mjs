import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codeWords, typeWords } from './completion-values.js';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

async function script(shell) {
  const r = await call(['completion', shell]);
  assert.deepEqual([r.status, r.stderr], [0, ''], shell);
  return r.stdout;
}

test('the value lists hold the block types, their aliases and the reason codes', () => {
  for (const t of ['callout', 'heading', 'h2']) assert.ok(typeWords().includes(t), t);
  assert.ok(codeWords().includes('unknown_block_type'));
  assert.ok(codeWords().length >= 9);
});

test('bash completes block types after types and --type, and reason codes after codes', async () => {
  const out = await script('bash');
  const types = out.match(/\n {4}types\) vals="([^"]*)" ;;\n/);
  assert.ok(types, 'a case for types');
  for (const t of ['callout', 'heading']) assert.ok(types[1].split(' ').includes(t), t);
  const codes = out.match(/\n {4}codes\) vals="([^"]*)" ;;\n/);
  assert.ok(codes, 'a case for codes');
  assert.ok(codes[1].split(' ').includes('unknown_block_type'));
  const afterType = out.match(/if \[ "\$prev" = --type \]; then\n {4}COMPREPLY=\(\$\(compgen -W "([^"]*)" -- "\$cur"\)\)/);
  assert.ok(afterType, 'a branch for --type');
  assert.ok(afterType[1].split(' ').includes('callout'));
});

test('zsh compadds the block types after --type and after types, and the codes after codes', async () => {
  const out = await script('zsh');
  const afterType = out.match(/if \[\[ \$words\[CURRENT-1\] == --type \]\]; then\n {4}compadd -- ([^\n]*)\n/);
  assert.ok(afterType, 'a branch for --type');
  for (const t of ['callout', 'heading', 'h2']) assert.ok(afterType[1].split(' ').includes(t), t);
  assert.match(out, /\n {4}types\) vals=\([^)]*\bcallout\b[^)]*\) ;;\n/);
  assert.match(out, /\n {4}codes\) vals=\([^)]*\bunknown_block_type\b[^)]*\) ;;\n/);
});

test('fish has a condition for types and codes listing their values, and values for find --type', async () => {
  const out = await script('fish');
  const codes = out.match(/\ncomplete -c portable-doc -n '__fish_seen_subcommand_from codes;[^']*' -f -a '([^']*)'\n/);
  assert.ok(codes, 'a -n condition for codes');
  assert.deepEqual(codes[1].split(' '), codeWords());
  const types = out.match(/\ncomplete -c portable-doc -n '__fish_seen_subcommand_from types;[^']*' -f -a '([^']*)'\n/);
  assert.ok(types, 'a -n condition for types');
  assert.ok(types[1].split(' ').includes('callout'));
  const find = out.match(/\ncomplete -c portable-doc -n '__fish_seen_subcommand_from find' -l type -x -a '([^']*)'\n/);
  assert.ok(find, 'values for find --type');
  assert.deepEqual(find[1].split(' '), typeWords());
});
