import assert from 'node:assert/strict';
import { test } from 'node:test';
import { longOptions } from './commands/completion.js';
import { main } from './index.js';
import { loadCommands } from './registry.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

test('completion bash, zsh and fish each print a script naming every command and its long options', async () => {
  const commands = [...(await loadCommands()).values()];
  assert.ok(commands.length >= 12, commands.map((c) => c.name).join(' '));
  assert.ok(longOptions(commands.find((c) => c.name === 'validate').usage).includes('--staged'));
  for (const shell of ['bash', 'zsh', 'fish']) {
    const r = await call(['completion', shell]);
    assert.deepEqual([r.status, r.stderr], [0, ''], shell);
    for (const c of commands) {
      assert.match(r.stdout, new RegExp(`\\b${c.name}\\b`), `${shell}: ${c.name}`);
      // fish names a long option without its dashes: "-l staged".
      for (const o of longOptions(c.usage)) if (o !== '--help') assert.ok(r.stdout.includes(shell === 'fish' ? `-l ${o.slice(2)}` : o), `${shell}: ${c.name} ${o}`);
    }
  }
  assert.match((await call(['completion', 'bash'])).stdout, /\n {4}validate\) opts="[^"]*--staged[^"]*" ;;\n/);
  assert.match((await call(['completion', 'zsh'])).stdout, /\n {4}validate\) opts=\([^)]*--staged[^)]*\) ;;\n/);
  assert.match((await call(['completion', 'fish'])).stdout, /\ncomplete -c portable-doc -n '__fish_seen_subcommand_from validate' -l staged\n/);
});

test('completion reads the long options from the usage lines, a short-and-long line too', () => {
  const usage = 'Usage: x [--json | --github]\n  --json   print JSON\n  -o, --output <file>   write there\n      --not-an-option on a wrapped line\n  --json   again';
  assert.deepEqual(longOptions(usage), ['--json', '--output']);
});

test('completion with an unknown shell, or none, exits 2 naming bash, zsh, fish and powershell', async () => {
  for (const args of [['completion', 'tcsh'], ['completion'], ['completion', 'bash', 'zsh']]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /bash, zsh, fish or powershell/, args.join(' '));
  }
});
