// SPDX-License-Identifier: Apache-2.0
// `portable-doc hook`: put a pre-commit hook in a repo that runs validate --staged (or check --staged, and with --format
// format --check --staged and toc --check --staged too), or with --pre-push a pre-push hook that runs check --since on
// what a push carries, each with --new-only refusing only problems the commit or push adds (check --new-since); take it
// out, or say if it is there.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { readConfig } from '../config.js';
import { UsageError, parseArgs, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 9.85;
export const synopsis = '<action> [--append] [--check] [--format] [--pre-push] [--new-only] [--merge-driver]';
export const summary = 'add, remove or report a git pre-commit or pre-push hook that refuses an invalid doc';
export const usage = `Usage: portable-doc hook <install|uninstall|status> [--append] [--check] [--format] [--pre-push] [--new-only]
       [--merge-driver]

Manages a git pre-commit hook that runs "npx portable-doc validate --staged", so a commit with an
invalid doc in it is refused. The hook goes in the folder git runs hooks from: core.hooksPath when
it is set, else the repo's own hooks folder. Our lines sit between a begin and an end comment line.
  install    write the hook; a pre-commit hook that is not ours is left alone, unless --append
  uninstall  remove our lines only, and the file too when nothing else is left in it
  status     print installed, not installed or foreign (a pre-commit hook without our lines), then
             the same for the pre-push hook when there is one; installed (new-only) for a --new-only hook
  --append   with install, add our lines to the end of a hook that is not ours
  --check    with install, run "npx portable-doc check --staged" instead: validate, lint and links
  --format   with install, also run "npx portable-doc format --check --staged" and
             "npx portable-doc toc --check --staged", refusing a doc not laid out or with a stale toc
  --pre-push the pre-push hook instead: for each branch pushed it runs "npx portable-doc check
             --since <the remote's commit>" (for a new branch, its merge base with the remote's
             default branch), refusing the push when a doc fails; with uninstall and status, that
             hook only
  --new-only with install, refuse only problems the commit or push adds: the pre-commit hook runs
             "npx portable-doc check --staged --new-since HEAD", the pre-push one "check --new-since"
             instead of --since, so old problems in a doc never block an edit to it. When
             portable-doc.json sets a baseline the hook runs plain check, which uses it, and install says so
  --merge-driver with install, write no hook: set merge.portable-doc.name and .driver in the repo's
             git config, so a path .gitattributes marks "merge=portable-doc" merges with merge-file
Exit: 0 done, or status installed (the pre-commit hook, or the pre-push one with --pre-push); 1
install met a hook not ours, or status not installed or foreign; 2 usage error, a file that cannot be written, or a folder outside a git checkout.`;

export const flags = { '--append': 'append', '--check': 'check', '--format': 'format', '--pre-push': 'prePush', '--new-only': 'newOnly', '--merge-driver': 'mergeDriver' };
const ACTIONS = ['install', 'uninstall', 'status'];

export const BEGIN = '# >>> portable-doc validate --staged >>>';
export const END = '# <<< portable-doc validate --staged <<<';
export const PUSH_BEGIN = '# >>> portable-doc check --since >>>';
export const PUSH_END = '# <<< portable-doc check --since <<<';
const MARKS = { 'pre-commit': [BEGIN, END], 'pre-push': [PUSH_BEGIN, PUSH_END] };
/**
 * Our lines, running validate --staged, or check --staged with --check, then with `format` format --check --staged
 * and toc --check --staged; all between the same begin and end lines. With `newOnly`, check --staged --new-since HEAD
 * (before the first commit there is no HEAD, and every problem is new, so plain check --staged).
 */
const block = (command, format = false, newOnly = false) => {
  const first = newOnly
    ? 'if git rev-parse -q --verify HEAD >/dev/null; then\n  npx portable-doc check --staged --new-since HEAD || exit $?\nelse\n  npx portable-doc check --staged || exit $?\nfi\n'
    : `npx portable-doc ${command} --staged || exit $?\n`;
  const run = format ? ['format --check --staged', 'toc --check --staged'] : [];
  return `${BEGIN}\n# Added by "portable-doc hook install"; "portable-doc hook uninstall" removes it.\n${first}${run.map((c) => `npx portable-doc ${c} || exit $?\n`).join('')}${END}\n`;
};
/**
 * The pre-push lines: git gives one "<local ref> <local sha> <remote ref> <remote sha>" line per ref pushed. Each ref
 * not being deleted is checked since the remote's commit, or for a new branch (or a remote commit not fetched) since
 * its merge base with the remote's default branch; check reads no stdin, so the next ref line stays for read.
 */
const pushBlock = (newOnly = false) => `${PUSH_BEGIN}
# Added by "portable-doc hook install --pre-push"; "portable-doc hook uninstall --pre-push" removes it.
while read -r local_ref local_sha remote_ref remote_sha; do
  case "$local_sha" in *[!0]*) ;; *) continue ;; esac
  base=
  case "$remote_sha" in *[!0]*) git cat-file -e "$remote_sha^{commit}" 2>/dev/null && base="$remote_sha" ;; esac
  if [ -z "$base" ]; then
    for branch in "$1/HEAD" "$1/main" "$1/master"; do
      base=$(git merge-base "$local_sha" "$branch" 2>/dev/null) && break
    done
  fi
  if [ -z "$base" ]; then
    echo "portable-doc: nothing on $1 to compare $local_ref with, so its docs are not checked" >&2
    continue
  fi
  npx portable-doc check ${newOnly ? '--new-since' : '--since'} "$base" </dev/null || exit $?
done
${PUSH_END}
`;
const SHEBANG = '#!/bin/sh\n';

const git = (args, cwd) => spawnSync('git', args, { cwd, encoding: 'utf8' });
const out = (r) => (r.status === 0 ? r.stdout.replace(/\n$/, '') : undefined);

/** The hook file (`kind` pre-commit or pre-push) git runs in `cwd`, or undefined outside a git checkout. */
export function hookFile(cwd = process.cwd(), kind = 'pre-commit') {
  const hooks = out(git(['rev-parse', '--path-format=absolute', '--git-path', 'hooks'], cwd));
  if (hooks === undefined) return undefined;
  const set = out(git(['config', '--path', '--get', 'core.hooksPath'], cwd));
  if (!set) return path.resolve(cwd, hooks, kind);
  // A relative core.hooksPath is from where hooks run: the top of the checkout, or the git folder of a bare repo.
  const base = out(git(['rev-parse', '--show-toplevel'], cwd)) || out(git(['rev-parse', '--absolute-git-dir'], cwd));
  return path.resolve(cwd, base, set, kind);
}

/** Whether our lines in the hook's text are --new-only's: they run check --new-since. */
const isNewOnly = (text) => text.includes('npx portable-doc check --staged --new-since') || text.includes('npx portable-doc check --new-since');

/** Whether the hook's text (undefined for no hook) holds our lines, those of the `kind` hook. */
export const isOurs = (text, kind = 'pre-commit') => text !== undefined && withoutOurs(text, kind) !== undefined;

/**
 * Write our lines to `file`: a new hook, or the end of `text`, the hook there. A pre-commit hook runs `command` (validate
 * or check) --staged, and with `format` format and toc --check --staged; a pre-push one (`kind`) check --since. With
 * `newOnly` either runs check --new-since instead, refusing only the problems the commit or push adds.
 */
export function writeHook(file, text, command, format = false, kind = 'pre-commit', newOnly = false) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const ourLines = kind === 'pre-push' ? pushBlock(newOnly) : block(command, format, newOnly);
  const body = text === undefined ? SHEBANG + ourLines : `${text}${text.endsWith('\n') || text === '' ? '' : '\n'}\n${ourLines}`;
  fs.writeFileSync(file, body);
  // Git runs a hook only when it is executable, so ours and an appended one both are.
  fs.chmodSync(file, (fs.statSync(file).mode & 0o7777) | 0o111);
}

/** The hook's text without our lines, or undefined when they are not in it. */
function withoutOurs(text, kind = 'pre-commit') {
  const [begin, finish] = MARKS[kind];
  const lines = text.split('\n');
  const start = lines.indexOf(begin);
  const end = lines.indexOf(finish, start + 1);
  if (start < 0 || end < 0) return undefined;
  // The blank line install put before our lines, when it appended them, goes with them.
  const from = start > 0 && lines[start - 1] === '' ? start - 1 : start;
  return [...lines.slice(0, from), ...lines.slice(end + 1)].join('\n');
}

/** The shown name of the portable-doc.json at the top of the checkout when it sets a baseline, else undefined. */
function hasBaseline() {
  const top = out(git(['rev-parse', '--show-toplevel'], process.cwd()));
  if (top === undefined) return undefined;
  let config;
  try {
    config = readConfig(top);
  } catch {
    return undefined; // a config check cannot read fails the hook's check anyway
  }
  return config?.baseline ? shown(path.relative(process.cwd(), config.file) || config.file) : undefined;
}

export const DRIVER = 'npx portable-doc merge-file %O %A %B --marker-size %L';

/** --merge-driver: the two git config lines that make merge-file the portable-doc merge driver; the exit code. */
function mergeDriver(action, opts, io) {
  if (action !== 'install') throw new UsageError('--merge-driver goes with install only');
  const other = ['append', 'check', 'format', 'prePush', 'newOnly'].find((k) => opts[k]);
  if (other) throw new UsageError(`--merge-driver writes git config, not a hook; it does not go with --${other.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`);
  if (out(git(['rev-parse', '--git-dir'], process.cwd())) === undefined) {
    io.stderr('portable-doc hook: needs a git checkout, and this folder is not in one\n');
    return 2;
  }
  for (const [key, value] of [['merge.portable-doc.name', 'portable-doc block merge'], ['merge.portable-doc.driver', DRIVER]]) {
    const r = git(['config', key, value], process.cwd());
    if (r.status !== 0) return io.stderr(`portable-doc hook: git config ${key}: ${shown((r.stderr || 'failed').trim())}\n`), 2;
  }
  io.stdout('installed: merge.portable-doc in git config; add "*.json merge=portable-doc" to .gitattributes\n');
  return 0;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const [action, ...rest] = files;
  if (!ACTIONS.includes(action)) throw new UsageError(action === undefined ? 'name install, uninstall or status' : `unknown action ${shown(action)}; name install, uninstall or status`);
  if (rest.length) throw new UsageError(`${action} takes no other argument: ${shown(rest[0])}`);
  if (opts.append && action !== 'install') throw new UsageError('--append goes with install only');
  if (opts.check && action !== 'install') throw new UsageError('--check goes with install only');
  if (opts.format && action !== 'install') throw new UsageError('--format goes with install only');
  if (opts.newOnly && action !== 'install') throw new UsageError('--new-only goes with install only; status names a new-only hook');
  if (opts.prePush && (opts.check || opts.format)) throw new UsageError('--check and --format set the pre-commit hook; the pre-push one always runs check');
  if (opts.mergeDriver) return mergeDriver(action, opts, io);
  const kind = opts.prePush ? 'pre-push' : 'pre-commit';
  const file = hookFile(process.cwd(), kind);
  if (file === undefined) {
    io.stderr('portable-doc hook: needs a git checkout, and this folder is not in one\n');
    return 2;
  }
  const named = (f) => shown(path.relative(process.cwd(), f) || f);
  const name = named(file);
  const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : undefined);
  let text;
  try {
    text = read(file);
  } catch (error) {
    io.stderr(`portable-doc hook: ${name}: ${writeWords(error)}\n`);
    return 2;
  }
  const ours = isOurs(text, kind);
  const state = (t, k) => (isOurs(t, k) ? (isNewOnly(t) ? 'installed (new-only)' : 'installed') : t === undefined ? 'not installed' : 'foreign');
  if (action === 'status') {
    io.stdout(`${state(text, kind)}: ${name}\n`);
    // Without --pre-push, a pre-push hook that is there is reported too; the exit stays the pre-commit hook's.
    const push = opts.prePush ? undefined : hookFile(process.cwd(), 'pre-push');
    try {
      const pushText = push && read(push);
      if (pushText !== undefined) io.stdout(`${state(pushText, 'pre-push')}: ${named(push)}\n`);
    } catch (error) {
      io.stderr(`portable-doc hook: ${named(push)}: ${writeWords(error)}\n`);
      return 2;
    }
    return ours ? 0 : 1;
  }
  try {
    if (action === 'install') {
      if (ours) return io.stdout(`already installed: ${name}\n`), 0;
      if (text !== undefined && !opts.append) {
        io.stderr(`portable-doc hook: ${name} is a ${kind} hook that is not ours; left alone. Add --append to add the check to its end\n`);
        return 1;
      }
      // A repo whose portable-doc.json sets a baseline keeps checking against it, so --new-only is left out there.
      const baseline = opts.newOnly && hasBaseline();
      if (baseline) io.stderr(`portable-doc hook: ${baseline} sets a baseline, so the hook checks against it and --new-only is left out\n`);
      const newOnly = Boolean(opts.newOnly) && !baseline;
      writeHook(file, text, opts.check || opts.newOnly ? 'check' : 'validate', Boolean(opts.format), kind, newOnly);
      io.stdout(`${newOnly ? 'installed (new-only)' : 'installed'}: ${name}\n`);
      return 0;
    }
    if (!ours) return io.stdout(`not installed, nothing removed: ${name}\n`), 0;
    const left = withoutOurs(text, kind);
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

\`hook install --pre-push\` puts a git pre-push hook in the same folder instead,
for teams that commit freely and check before sharing. For each branch a push
carries it runs \`npx portable-doc check --since\` the commit the remote has
(for a new branch, or one whose remote commit was not fetched, its merge base
with the remote's default branch), so the docs changed since are checked and a
push with a failing one is refused, with check's output. A deleted branch is not
checked, and a branch with nothing on the remote to compare with is let through
with a note. \`--append\` keeps a pre-push hook not ours, as for pre-commit;
\`hook uninstall --pre-push\` and \`hook status --pre-push\` act on that hook
only. A plain \`hook status\` reports the pre-push hook too when there is one,
on a second line; its exit stays the pre-commit hook's.

\`hook install --new-only\` makes either hook refuse only the problems a commit
or push adds, so a repo with old problems and no baseline can still edit its
old docs. The pre-commit hook runs \`npx portable-doc check --staged --new-since
HEAD\` (before the first commit, plain \`check --staged\`), the pre-push hook
\`check --new-since\` instead of \`--since\`, each holding the docs against how
they were then (see [Check](#check)); a problem whose fingerprint was already
there lets the commit through. \`hook status\` prints \`installed (new-only)\` for
such a hook. When the \`portable-doc.json\` at the top of the checkout sets a
baseline, \`install\` says so on stderr and writes the hook without
\`--new-only\`, running \`check\`, so the baseline keeps doing that work.

\`hook install --merge-driver\` writes no hook: it sets \`merge.portable-doc.name\`
and \`merge.portable-doc.driver\` (\`npx portable-doc merge-file %O %A %B
--marker-size %L\`) in the repo's git config, so a doc \`.gitattributes\` marks
\`merge=portable-doc\` merges block by block (see [Merge-file](#merge-file)).

\`\`\`console
$ npx portable-doc hook status
installed: .git/hooks/pre-commit
$ git commit -m "Add notes"
docs/notes.json: unknown_block_type at /blocks/1/type: "nope" is not a PortableDoc block type
\`\`\``;
