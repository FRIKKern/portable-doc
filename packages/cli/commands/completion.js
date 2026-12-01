// SPDX-License-Identifier: Apache-2.0
// `portable-doc completion`: print a bash, zsh or fish completion script, built from commands/,
// so a new command file completes with no edit here.

import { loadCommands } from '../registry.js';
import { UsageError, parseArgs } from '../shared.js';
import { shown } from '../words.js';

export const order = 9.9;
export const synopsis = '<shell>';
export const summary = 'print a shell completion script for bash, zsh or fish';
export const usage = `Usage: portable-doc completion <bash|zsh|fish>

Prints a script that completes the command names, each command's long options, and files otherwise.
  bash   eval "$(portable-doc completion bash)" in ~/.bashrc
  zsh    portable-doc completion zsh > "\${fpath[1]}/_portable-doc", then restart zsh
  fish   portable-doc completion fish > ~/.config/fish/completions/portable-doc.fish
Exit: 0 printed, 2 usage error.`;

export const SHELLS = ['bash', 'zsh', 'fish'];

/** A command's long options, read from the '  --flag' lines of its usage (an '  -o, --output' line too). */
export const longOptions = (text) => [...new Set([...text.matchAll(/^ {2}(?:-[a-zA-Z], )?(--[a-z][a-z0-9-]*)/gm)].map((m) => m[1]))];

// The words index.js answers itself, before any command.
const TOP = ['help', '--help', '--version'];

const bash = (list) => `# portable-doc completion for bash: eval "$(portable-doc completion bash)" in ~/.bashrc
_portable_doc() {
  local cur=\${COMP_WORDS[COMP_CWORD]} opts=
  COMPREPLY=()
  if [ "$COMP_CWORD" -eq 1 ]; then
    COMPREPLY=($(compgen -W "${[...list.map((c) => c.name), ...TOP].join(' ')}" -- "$cur"))
    return
  fi
  case \${COMP_WORDS[1]} in
${list.map((c) => `    ${c.name}) opts="${c.options.join(' ')}" ;;`).join('\n')}
  esac
  if [[ $cur == -* ]]; then
    COMPREPLY=($(compgen -W "$opts --help" -- "$cur"))
  fi
}
complete -o default -F _portable_doc portable-doc
`;

const zsh = (list) => `#compdef portable-doc
# portable-doc completion for zsh: portable-doc completion zsh > "\${fpath[1]}/_portable-doc"
_portable_doc() {
  local -a opts
  if (( CURRENT == 2 )); then
    compadd -- ${[...list.map((c) => c.name), ...TOP].join(' ')}
    return
  fi
  case $words[2] in
${list.map((c) => `    ${c.name}) opts=(${c.options.join(' ')}) ;;`).join('\n')}
  esac
  if [[ $PREFIX == -* ]]; then
    compadd -- $opts --help
  else
    _files
  fi
}
if [[ $funcstack[1] == _portable-doc ]]; then _portable_doc "$@"; else compdef _portable_doc portable-doc; fi
`;

const fishText = (text) => `'${text.replace(/[\\']/g, '\\$&')}'`;
const fish = (list) => `# portable-doc completion for fish: portable-doc completion fish > ~/.config/fish/completions/portable-doc.fish
${list.map((c) => `complete -c portable-doc -n __fish_use_subcommand -f -a ${c.name} -d ${fishText(c.summary)}`).join('\n')}
complete -c portable-doc -n __fish_use_subcommand -f -a help -d 'show the usage, or a command\\'s'
complete -c portable-doc -l help -d 'show the usage'
complete -c portable-doc -n __fish_use_subcommand -l version -d 'print the version'
${list.flatMap((c) => c.options.map((o) => `complete -c portable-doc -n '__fish_seen_subcommand_from ${c.name}' -l ${o.slice(2)}`)).join('\n')}
`;

const SCRIPTS = { bash, zsh, fish };

/** The completion script for `shell`, from `commands` (a Map from name to command, as loadCommands gives). */
export function completionScript(shell, commands) {
  const list = [...commands.values()].map((c) => ({ name: c.name, summary: c.summary, options: longOptions(c.usage).filter((o) => o !== '--help') }));
  return SCRIPTS[shell](list);
}

export async function run(args, io) {
  const { files } = parseArgs({}, args);
  if (files.length !== 1) throw new UsageError('give one shell: bash, zsh or fish');
  if (!SHELLS.includes(files[0])) throw new UsageError(`unknown shell ${shown(files[0])}: give bash, zsh or fish`);
  io.stdout(completionScript(files[0], await loadCommands()));
  return 0;
}

export const readme = `## Completion

\`\`\`console
$ eval "$(npx portable-doc completion bash)"
\`\`\`

Prints a completion script for bash, zsh or fish. It completes the command
names, each command's long options (read from its \`--help\` text), and files
otherwise; it is built from the command files, so a new command completes too.
Install it once per shell:

- bash: add \`eval "$(portable-doc completion bash)"\` to \`~/.bashrc\`.
- zsh: \`portable-doc completion zsh > "\${fpath[1]}/_portable-doc"\`, then
  start a new shell (\`compinit\` must run in \`~/.zshrc\`); or add
  \`source <(portable-doc completion zsh)\` to \`~/.zshrc\` after \`compinit\`.
- fish: \`portable-doc completion fish > ~/.config/fish/completions/portable-doc.fish\`.

Any other shell is a usage error and exits 2.`;
