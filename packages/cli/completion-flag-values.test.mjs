import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { completionScript } from './commands/completion.js';
import { flagValues } from './completion-values.js';
import { loadCommands } from './registry.js';
import { formatNames } from './formats.js';

test('flagValues reads the values a flag takes from each usage: diff --color, render --format, new --template', async () => {
  const flags = flagValues(await loadCommands());
  assert.deepEqual(flags.diff['--color'], ['auto', 'always', 'never']);
  for (const f of ['html', 'markdown', 'text', 'email']) assert.ok(flags.render['--format'].includes(f), f);
  for (const t of ['guide', 'changelog', 'meeting', 'list']) assert.ok(flags.new['--template'].includes(t), t);
  // "[--json | --markdown]" is a choice of flags, not a flag's values.
  assert.equal(flags.diff['--json'], undefined);
});

test('flagValues takes --flag a|b and --flag <a|b>, and leaves a flag with one value word alone', () => {
  const usage = 'Usage: portable-doc x [--mode fast|slow] [--depth N]\n  --side <left|right>   which side\n  --mode <m>   fast or slow';
  assert.deepEqual(flagValues(new Map([['x', { name: 'x', usage }]])), { x: { '--mode': ['fast', 'slow'], '--side': ['left', 'right'] } });
});

function bashComplete(script, words) {
  const line = `${script}\nCOMP_WORDS=(${words.map((w) => `'${w}'`).join(' ')}); COMP_CWORD=${words.length - 1}; _portable_doc; echo "\${COMPREPLY[*]}"`;
  const r = spawnSync('bash', ['-c', line], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim().split(' ');
}

test('bash, run with portable-doc diff --color, offers auto, always and never; render --format and completion offer theirs', async () => {
  const script = completionScript('bash', await loadCommands());
  assert.deepEqual(bashComplete(script, ['portable-doc', 'diff', '--color', '']), ['auto', 'always', 'never']);
  assert.deepEqual(bashComplete(script, ['portable-doc', 'diff', '--color', 'al']), ['always']);
  // Every format starting te, in formats.js's order; a writer file added since may be among them.
  assert.deepEqual(bashComplete(script, ['portable-doc', 'render', '--format', 'te']), formatNames().filter((name) => name.startsWith('te')));
  for (const f of ['text', 'textile', 'tei']) assert.ok(formatNames().includes(f), f);
  assert.deepEqual(bashComplete(script, ['portable-doc', 'completion', '']), ['bash', 'zsh', 'fish', 'powershell']);
});

test('zsh and fish hold the same values for diff --color and render --format', async () => {
  const commands = await loadCommands();
  const zsh = completionScript('zsh', commands);
  assert.match(zsh, /\n {4}"diff --color"\) compadd -- auto always never; return ;;\n/);
  // render --format's values are formats.js's names, a writer file each.
  assert.ok(zsh.includes(`\n    "render --format") compadd -- ${formatNames().join(' ')}; return ;;\n`));
  const was = 'html markdown text email latex confluence man wikitext rst org asciidoc docbook opml jira typst dita textile bbcode rtf ssml mjml revealjs docx odt ipynb slack-blocks slack discord chunks slides pptx'.split(' ');
  assert.deepEqual(formatNames().filter((name) => was.includes(name)), was, 'the formats it held, in their order; a writer file added since may sit anywhere among them');
  assert.match(zsh, /\n {4}completion\) vals=\(bash zsh fish powershell\) ;;\n/);
  const fish = completionScript('fish', commands);
  assert.match(fish, /\ncomplete -c portable-doc -n '__fish_seen_subcommand_from diff' -l color -x -a 'auto always never'\n/);
  assert.ok(fish.includes(`\ncomplete -c portable-doc -n '__fish_seen_subcommand_from render' -l format -x -a '${formatNames().join(' ')}'\n`));
  assert.match(fish, /\ncomplete -c portable-doc -n '__fish_seen_subcommand_from new' -l template -x -a 'guide changelog meeting list'\n/);
});
