// SPDX-License-Identifier: Apache-2.0
// `portable-doc hook`: put a pre-commit hook in a repo that runs validate --staged (or check --staged, and with --format
// format --check --staged and toc --check --staged too), take it out, or say if it is there.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { UsageError, parseArgs, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 9.85;
export const synopsis = '<action> [--append] [--check] [--format]';
export const summary = 'add, remove or report a git pre-commit hook that refuses a commit with an invalid doc';
export const usage = `Usage: portable-doc hook <install|uninstall|status> [--append] [--check] [--format]

Manages a git pre-commit hook that runs "npx portable-doc validate --staged", so a commit with an
invalid doc in it is refused. The hook goes in the folder git runs hooks from: core.hooksPath when
it is set, else the repo's own hooks folder. Our lines sit between a begin and an end comment line.
  install    write the hook; a pre-commit hook that is not ours is left alone, unless --append
  uninstall  remove our lines only, and the file too when nothing else is left in it
  status     print installed, not installed or foreign (a pre-commit hook without our lines)
  --append   with install, add our lines to the end of a hook that is not ours
  --check    with install, run "npx portable-doc check --staged" instead: validate, lint and links
  --format   with install, also run "npx portable-doc format --check --staged" and
             "npx portable-doc toc --check --staged", refusing a doc not laid out or with a stale toc
Exit: 0 done, or status installed; 1 install met a hook not ours, or status not installed or foreign;
2 usage error, a file that cannot be written, or a folder outside a git checkout.`;

export const flags = { '--append': 'append', '--check': 'check', '--format': 'format' };
const ACTIONS = ['install', 'uninstall', 'status'];

export const BEGIN = '# >>> portable-doc validate --staged >>>';
export const END = '# <<< portable-doc validate --staged <<<';
/**
 * Our lines, running validate --staged, or check --staged with --check, then with `format` format --check --staged
 * and toc --check --staged; all between the same begin and end lines.
 */
const block = (command, format = false) => {
  const run = [`${command} --staged`, ...(format ? ['format --check --staged', 'toc --check --staged'] : [])];
  return `${BEGIN}\n# Added by "portable-doc hook install"; "portable-doc hook uninstall" removes it.\n${run.map((c) => `npx portable-doc ${c} || exit $?\n`).join('')}${END}\n`;
};
const SHEBANG = '#!/bin/sh\n';

const git = (args, cwd) => spawnSync('git', args, { cwd, encoding: 'utf8' });
const out = (r) => (r.status === 0 ? r.stdout.replace(/\n$/, '') : undefined);

/** The pre-commit hook file git runs in `cwd`, or undefined outside a git checkout. */
export function hookFile(cwd = process.cwd()) {
  const hooks = out(git(['rev-parse', '--path-format=absolute', '--git-path', 'hooks'], cwd));
  if (hooks === undefined) return undefined;
  const set = out(git(['config', '--path', '--get', 'core.hooksPath'], cwd));
  if (!set) return path.resolve(cwd, hooks, 'pre-commit');
  // A relative core.hooksPath is from where hooks run: the top of the checkout, or the git folder of a bare repo.
  const base = out(git(['rev-parse', '--show-toplevel'], cwd)) || out(git(['rev-parse', '--absolute-git-dir'], cwd));
  return path.resolve(cwd, base, set, 'pre-commit');
}

/** Whether the hook's text (undefined for no hook) holds our lines. */
export const isOurs = (text) => text !== undefined && withoutOurs(text) !== undefined;

/** Write our lines, running `command` (validate or check) --staged, and with `format` format and toc --check --staged, to `file`: a new hook, or the end of `text`, the hook there. */
export function writeHook(file, text, command, format = false) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const ourLines = block(command, format);
  const body = text === undefined ? SHEBANG + ourLines : `${text}${text.endsWith('\n') || text === '' ? '' : '\n'}\n${ourLines}`;
  fs.writeFileSync(file, body);
  // Git runs a hook only when it is executable, so ours and an appended one both are.
  fs.chmodSync(file, (fs.statSync(file).mode & 0o7777) | 0o111);
}

/** The hook's text without our lines, or undefined when they are not in it. */
function withoutOurs(text) {
  const lines = text.split('\n');
  const start = lines.indexOf(BEGIN);
  const end = lines.indexOf(END, start + 1);
  if (start < 0 || end < 0) return undefined;
  // The blank line install put before our lines, when it appended them, goes with them.
  const from = start > 0 && lines[start - 1] === '' ? start - 1 : start;
  return [...lines.slice(0, from), ...lines.slice(end + 1)].join('\n');
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const [action, ...rest] = files;
  if (!ACTIONS.includes(action)) throw new UsageError(action === undefined ? 'name install, uninstall or status' : `unknown action ${shown(action)}; name install, uninstall or status`);
  if (rest.length) throw new UsageError(`${action} takes no other argument: ${shown(rest[0])}`);
  if (opts.append && action !== 'install') throw new UsageError('--append goes with install only');
  if (opts.check && action !== 'install') throw new UsageError('--check goes with install only');
  if (opts.format && action !== 'install') throw new UsageError('--format goes with install only');
  const file = hookFile();
  if (file === undefined) {
    io.stderr('portable-doc hook: needs a git checkout, and this folder is not in one\n');
    return 2;
  }
  const name = shown(path.relative(process.cwd(), file) || file);
  let text;
  try {
    text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
  } catch (error) {
    io.stderr(`portable-doc hook: ${name}: ${writeWords(error)}\n`);
    return 2;
  }
  const ours = isOurs(text);
  if (action === 'status') {
    io.stdout(`${ours ? 'installed' : text === undefined ? 'not installed' : 'foreign'}: ${name}\n`);
    return ours ? 0 : 1;
  }
  try {
    if (action === 'install') {
      if (ours) return io.stdout(`already installed: ${name}\n`), 0;
      if (text !== undefined && !opts.append) {
        io.stderr(`portable-doc hook: ${name} is a pre-commit hook that is not ours; left alone. Add --append to add the check to its end\n`);
        return 1;
      }
      writeHook(file, text, opts.check ? 'check' : 'validate', Boolean(opts.format));
      io.stdout(`installed: ${name}\n`);
      return 0;
    }
    if (!ours) return io.stdout(`not installed, nothing removed: ${name}\n`), 0;
    const left = withoutOurs(text);
    if (left.replace(/^#!\/bin\/sh\n/, '').trim() === '') {
      fs.unlinkSync(file);
      io.stdout(`removed: ${name}\n`);
    } else {
      fs.writeFileSync(file, left);
      io.stdout(`removed our lines, kept the rest: ${name}\n`);
    }
    return 0;
  } catch (error) {
    io.stderr(`portable-doc hook: ${name}: ${writeWords(error)}\n`);
    return 2;
  }
}

export const readme = `## Hook

\`\`\`console
$ npx portable-doc hook install
installed: .git/hooks/pre-commit
\`\`\`

Puts a git pre-commit hook in the repo that runs \`npx portable-doc validate
--staged\`, so a commit with an invalid doc in it is refused, naming each
error. The hook goes where git runs hooks from: the folder \`core.hooksPath\`
names when it is set (a relative one is from the top of the checkout), else
the repo's own hooks folder (\`git rev-parse --git-path hooks\`). Its lines sit
between a begin and an end comment line, so they can be found again.

A pre-commit hook that is already there and not ours is left alone: \`install\`
says so and exits 1. \`--append\` adds our lines to its end instead, and makes
it executable. \`hook uninstall\` removes only our lines, and the file too when
nothing but \`#!/bin/sh\` is left. \`hook status\` prints \`installed\`, \`not
installed\` or \`foreign\` (a pre-commit hook without our lines) and the file,
exiting 0 only when installed. Outside a git checkout every action exits 2.

\`hook install --check\` puts \`npx portable-doc check --staged\` in the hook
instead, so a commit is also refused for a lint problem or a relative link to a
missing file, in the docs it stages (see [Check](#check)). Both sit between
the same lines, so \`uninstall\` and \`status\` find either; to switch, run
\`hook uninstall\` and install again.

\`hook install --format\` also puts \`npx portable-doc format --check --staged\`
and \`npx portable-doc toc --check --staged\` in the hook, after validate (or
check, with \`--check\`), so a commit is refused for a staged doc not laid out
as \`format\` lays it out or with a stale \`toc\` block, naming each file to fix
(see [Format](#format) and [Toc](#toc)).

\`\`\`console
$ npx portable-doc hook status
installed: .git/hooks/pre-commit
$ git commit -m "Add notes"
docs/notes.json: unknown_block_type at /blocks/1/type: "nope" is not a PortableDoc block type
\`\`\``;
