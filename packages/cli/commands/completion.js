// SPDX-License-Identifier: Apache-2.0
// `portable-doc completion`: print a bash, zsh, fish or PowerShell completion script, built from commands/,
// so a new command file completes with no edit here.

import { powershell } from '../completion-powershell.js';
import { completionValues } from '../completion-values.js';
import { DOC_COMMANDS, FLAG_WORDS } from '../completion-dynamic.js';
import { loadCommands } from '../registry.js';
import { UsageError, parseArgs } from '../shared.js';
import { shown } from '../words.js';

export const order = 9.9;
export const synopsis = '<shell>';
export const summary = 'print a shell completion script for bash, zsh, fish or PowerShell';
export const usage = `Usage: portable-doc completion <bash|zsh|fish|powershell>

Prints a script that completes the command names, each command's long options, the values a
flag's usage names as a|b|c (diff --color, render --format), the block types after types and
--type, the reason codes after codes, and files otherwise. Doc paths under the current folder (less
portable-doc.json's exclude) after section, get, links, anchors and move-section, a doc's #anchors
after doc.json# (or # after the doc), and the ids after check --rule, --only, --skip and --ignore and
import --from come from portable-doc __complete, a hidden helper the scripts run.
  bash        eval "$(portable-doc completion bash)" in ~/.bashrc
  zsh         portable-doc completion zsh > "\${fpath[1]}/_portable-doc", then restart zsh
  fish        portable-doc completion fish > ~/.config/fish/completions/portable-doc.fish
  powershell  portable-doc completion powershell | Out-String | Invoke-Expression in $PROFILE
Exit: 0 printed, 2 usage error.`;

export const flags = {};

export const SHELLS = ['bash', 'zsh', 'fish', 'powershell'];

/** A command's long options, read from the '  --flag' lines of its usage (an '  -o, --output' line too). */
export const longOptions = (text) => [...new Set([...text.matchAll(/^ {2}(?:-[a-zA-Z], )?(--[a-z][a-z0-9-]*)/gm)].map((m) => m[1]))];

// The words index.js answers itself, before any command.
const TOP = ['help', '--help', '--version'];

// [command, words] for each command that takes one value from a list as its first argument.
const argCases = (list, values) => list.filter((c) => Object.hasOwn(values.args, c.name)).map((c) => [c.name, values.args[c.name]]);

// [command, flag, words] for each flag whose usage names its values.
const flagCases = (list, values) => list.flatMap((c) => Object.entries(values.flags[c.name] ?? {}).map(([flag, words]) => [c.name, flag, words]));

// What only `portable-doc __complete` answers, as case patterns: the "command --flag" pairs whose words
// the script does not hold, and the doc commands, of `list` (one that matches nothing when there are none).
const dynPairs = (list, values) => Object.keys(FLAG_WORDS).map((k) => k.split(' ')).filter(([name, flag]) => list.some((c) => c.name === name) && !values.flags[name]?.[flag]);
const dynFlags = (list, values) => cases(dynPairs(list, values).map(([name, flag]) => `"${name} ${flag}"`));
const docCommands = (list) => cases(DOC_COMMANDS.filter((name) => list.some((c) => c.name === name)));
const cases = (words) => (words.length ? words.join('|') : '__none__');

const bash = (list, values) => `# portable-doc completion for bash: eval "$(portable-doc completion bash)" in ~/.bashrc
_portable_doc() {
  local cur=\${COMP_WORDS[COMP_CWORD]} prev=\${COMP_WORDS[COMP_CWORD-1]} opts= vals= dyn=
  COMPREPLY=()
  if [ "$COMP_CWORD" -eq 1 ]; then
    COMPREPLY=($(compgen -W "${[...list.map((c) => c.name), ...TOP].join(' ')}" -- "$cur"))
    return
  fi
  case "\${COMP_WORDS[1]} $prev" in
${flagCases(list, values).map(([name, flag, words]) => `    "${name} ${flag}") COMPREPLY=($(compgen -W "${words.join(' ')}" -- "$cur")); return ;;`).join('\n')}
  esac
  if [ "$prev" = --type ]; then
    COMPREPLY=($(compgen -W "${values.types.join(' ')}" -- "$cur"))
    return
  fi
  case "\${COMP_WORDS[1]} $prev" in
    ${dynFlags(list, values)}) dyn=1 ;;
  esac
  case \${COMP_WORDS[1]} in
    ${docCommands(list)}) [[ $cur == -* ]] || dyn=1 ;;
  esac
  if [ -n "$dyn" ]; then
    COMPREPLY=($(portable-doc __complete "\${COMP_WORDS[@]:1:COMP_CWORD}" 2>/dev/null))
    [ \${#COMPREPLY[@]} -gt 0 ] && return
  fi
  case \${COMP_WORDS[1]} in
${list.map((c) => `    ${c.name}) opts="${c.options.join(' ')}" ;;`).join('\n')}
  esac
  case \${COMP_WORDS[1]} in
${argCases(list, values).map(([name, words]) => `    ${name}) vals="${words.join(' ')}" ;;`).join('\n')}
  esac
  if [[ $cur == -* ]]; then
    COMPREPLY=($(compgen -W "$opts --help" -- "$cur"))
  elif [ "$COMP_CWORD" -eq 2 ] && [ -n "$vals" ]; then
    COMPREPLY=($(compgen -W "$vals" -- "$cur"))
  fi
}
complete -o default -F _portable_doc portable-doc
`;

const zsh = (list, values) => `#compdef portable-doc
# portable-doc completion for zsh: portable-doc completion zsh > "\${fpath[1]}/_portable-doc"
_portable_doc() {
  local -a opts vals found
  local dyn=0
  if (( CURRENT == 2 )); then
    compadd -- ${[...list.map((c) => c.name), ...TOP].join(' ')}
    return
  fi
  case "$words[2] $words[CURRENT-1]" in
${flagCases(list, values).map(([name, flag, words]) => `    "${name} ${flag}") compadd -- ${words.join(' ')}; return ;;`).join('\n')}
  esac
  if [[ $words[CURRENT-1] == --type ]]; then
    compadd -- ${values.types.join(' ')}
    return
  fi
  case "$words[2] $words[CURRENT-1]" in
    ${dynFlags(list, values)}) dyn=1 ;;
  esac
  case $words[2] in
    ${docCommands(list)}) [[ $PREFIX == -* ]] || dyn=1 ;;
  esac
  if (( dyn )); then
    found=(\${(f)"$(portable-doc __complete "\${(@)words[2,CURRENT]}" 2>/dev/null)"})
    if (( $#found )); then
      compadd -U -- $found
      return
    fi
  fi
  case $words[2] in
${list.map((c) => `    ${c.name}) opts=(${c.options.join(' ')}) ;;`).join('\n')}
  esac
  case $words[2] in
${argCases(list, values).map(([name, words]) => `    ${name}) vals=(${words.join(' ')}) ;;`).join('\n')}
  esac
  if [[ $PREFIX == -* ]]; then
    compadd -- $opts --help
  elif (( CURRENT == 3 && $#vals )); then
    compadd -- $vals
  else
    _files
  fi
}
if [[ $funcstack[1] == _portable-doc ]]; then _portable_doc "$@"; else compdef _portable_doc portable-doc; fi
`;

const FISH_DYNAMIC = "'(portable-doc __complete (commandline -opc)[2..-1] (commandline -ct) 2>/dev/null)'";
const fishText = (text) => `'${text.replace(/[\\']/g, '\\$&')}'`;
const fishFirstArg = (name) => `'__fish_seen_subcommand_from ${name}; and test (count (commandline -opc)) -eq 2'`;
const fish = (list, values) => `# portable-doc completion for fish: portable-doc completion fish > ~/.config/fish/completions/portable-doc.fish
${list.map((c) => `complete -c portable-doc -n __fish_use_subcommand -f -a ${c.name} -d ${fishText(c.summary)}`).join('\n')}
complete -c portable-doc -n __fish_use_subcommand -f -a help -d 'show the usage, or a command\\'s'
complete -c portable-doc -l help -d 'show the usage'
complete -c portable-doc -n __fish_use_subcommand -l version -d 'print the version'
${list.flatMap((c) => c.options.map((o) => `complete -c portable-doc -n '__fish_seen_subcommand_from ${c.name}' -l ${o.slice(2)}`)).join('\n')}
${list.filter((c) => c.options.includes('--type')).map((c) => `complete -c portable-doc -n '__fish_seen_subcommand_from ${c.name}' -l type -x -a '${values.types.join(' ')}'`).join('\n')}
${argCases(list, values).map(([name, words]) => `complete -c portable-doc -n ${fishFirstArg(name)} -f -a '${words.join(' ')}'`).join('\n')}
${flagCases(list, values).map(([name, flag, words]) => `complete -c portable-doc -n '__fish_seen_subcommand_from ${name}' -l ${flag.slice(2)} -x -a '${words.join(' ')}'`).join('\n')}
${dynPairs(list, values).map(([name, flag]) => `complete -c portable-doc -n '__fish_seen_subcommand_from ${name}' -l ${flag.slice(2)} -x -a ${FISH_DYNAMIC}`).join('\n')}
${DOC_COMMANDS.filter((name) => list.some((c) => c.name === name)).map((name) => `complete -c portable-doc -n '__fish_seen_subcommand_from ${name}' -a ${FISH_DYNAMIC}`).join('\n')}
`;

const SCRIPTS = { bash, zsh, fish, powershell };

/** The completion script for `shell`, from `commands` (a Map from name to command, as loadCommands gives). */
export function completionScript(shell, commands) {
  const list = [...commands.values()].map((c) => ({ name: c.name, summary: c.summary, options: longOptions(c.usage).filter((o) => o !== '--help') }));
  return SCRIPTS[shell](list, completionValues(commands));
}

export async function run(args, io) {
  const { files } = parseArgs(flags, args);
  if (files.length !== 1) throw new UsageError('give one shell: bash, zsh, fish or powershell');
  if (!SHELLS.includes(files[0])) throw new UsageError(`unknown shell ${shown(files[0])}: give bash, zsh, fish or powershell`);
  io.stdout(completionScript(files[0], await loadCommands()));
  return 0;
}

export const readme = `## Completion

\`\`\`console
$ eval "$(npx portable-doc completion bash)"
\`\`\`

Prints a completion script for bash, zsh, fish or PowerShell. It completes the command
names, each command's long options (read from its \`--help\` text), the values
a flag's usage names as \`a|b|c\` (\`diff --color\`, \`render --format\`,
\`new --template\`) and the shells after \`completion\`, the block
types and aliases after \`types\` and \`--type\`, the reason codes after
\`codes\`, and files otherwise; it is built from the command files, so a new
command completes too. Those lists are written into the script. What changes
with the folder comes from a hidden \`portable-doc __complete\` the script runs:
the docs under the current folder (less \`portable-doc.json\`'s \`exclude\`)
after \`section\`, \`get\`, \`links\`, \`anchors\` and \`move-section\`, a doc's
anchors after \`guide.json#\` (or after \`#\` following the doc), and the rule,
check and format ids after \`check --rule\`, \`--only\`, \`--skip\`,
\`--ignore\` and \`import --from\`. It reads no file outside the current folder
and parses only the doc before the \`#\`.
Install it once per shell:

- bash: add \`eval "$(portable-doc completion bash)"\` to \`~/.bashrc\`.
- zsh: \`portable-doc completion zsh > "\${fpath[1]}/_portable-doc"\`, then
  start a new shell (\`compinit\` must run in \`~/.zshrc\`); or add
  \`source <(portable-doc completion zsh)\` to \`~/.zshrc\` after \`compinit\`.
- fish: \`portable-doc completion fish > ~/.config/fish/completions/portable-doc.fish\`.
- PowerShell (Windows, or pwsh anywhere): add
  \`portable-doc completion powershell | Out-String | Invoke-Expression\` to \`$PROFILE\`.

Any other shell is a usage error and exits 2.`;
