import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completionScript, longOptions } from './commands/completion.js';
import { psText } from './completion-powershell.js';
import { main } from './index.js';
import { loadCommands } from './registry.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

test('completion powershell prints one native completer naming every command, its long options, diff --color values and the block types', async () => {
  const r = await call(['completion', 'powershell']);
  assert.deepEqual([r.status, r.stderr], [0, ''], r.stderr);
  const out = r.stdout;
  assert.match(out, /\nRegister-ArgumentCompleter -Native -CommandName portable-doc -ScriptBlock \{\n/);
  for (const c of (await loadCommands()).values()) {
    assert.ok(out.includes(`\n    '${c.name}' = '`), `summary for ${c.name}`);
    const options = out.match(new RegExp(`\\n {4}'${c.name}' = @\\(([^)]*)\\)\\n`));
    assert.ok(options, `options for ${c.name}`);
    for (const o of longOptions(c.usage)) assert.ok(options[1].split(', ').includes(`'${o}'`), `${c.name} ${o}`);
  }
  assert.match(out, /\n {4}'diff --color' = @\('auto', 'always', 'never'\)\n/);
  assert.match(out, /\n {4}'completion' = @\('bash', 'zsh', 'fish', 'powershell'\)\n/);
  const types = out.match(/\n {2}\$types = @\(([^)]*)\)\n/);
  assert.ok(types, 'a $types list');
  assert.ok(types[1].split(', ').includes("'callout'"));
});

test('a name or summary holding a quote has it doubled, so the script still parses', () => {
  assert.equal(psText("it's"), "'it''s'");
  assert.equal(psText('it’s'), "'it’’s'");
  const commands = new Map([["o'neil", { name: "o'neil", summary: "Bob's tool", usage: "Usage: portable-doc o'neil\n  --deep   go deep" }]]);
  const out = completionScript('powershell', commands);
  assert.ok(out.includes(`\n    'o''neil' = 'Bob''s tool'\n`), out);
  assert.ok(out.includes(`\n    'o''neil' = @('--deep', '--help')\n`), out);
});

test('completion pwsh, an unknown shell, exits 2 naming the shells', async () => {
  const r = await call(['completion', 'pwsh']);
  assert.deepEqual([r.status, r.stdout], [2, '']);
  assert.match(r.stderr, /unknown shell .*pwsh.*: give bash, zsh, fish or powershell/);
});
