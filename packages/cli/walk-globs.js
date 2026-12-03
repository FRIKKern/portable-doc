// SPDX-License-Identifier: Apache-2.0
// --include and --exclude: globs that narrow one run's folder walk, after portable-doc.json's
// exclude, so a CI job can check one area without editing the config. Shared by check, lint, links,
// report, stats, words, tasks, graph and search.

import path from 'node:path';
import { isFolder } from './check.js';
import { globRegex, onPath } from './config.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

/** The flags, for each walking command's parser table. */
export const GLOB_FLAGS = Object.freeze({ '--include': 'include=', '--exclude': 'exclude=' });

/** The option line each walking command's usage gives them. */
export const GLOB_USAGE = `  --include, --exclude <glob>  keep only, or leave out, the docs a folder walk finds whose path from
               that folder (or a folder on it) matches (** any folders, * and ? within a name, / on
               every platform, case-sensitive); each may repeat, and both apply after portable-doc.json's exclude`;

const globsOf = (flag, list = []) => list.map((glob) => ({ flag, glob, re: globRegex(glob.replace(/^\.\//, '').replace(/\/+$/, '')) }));

/**
 * The command line's `files` with each folder replaced by `list(folder)`, its walked files, less
 * those `opts.include` and `opts.exclude` leave out: with an include glob, only a file one matches
 * stays; then a file an exclude glob matches goes. Each glob that matched no file in any folder is
 * a warning on stderr; a folder they leave empty is a usage error, as an empty folder is.
 */
export function walkFolders(files, opts, io, list) {
  const include = globsOf('--include', opts.include);
  const exclude = globsOf('--exclude', opts.exclude);
  const walked = (f) => f !== '-' && isFolder(f);
  if (!include.length && !exclude.length) return files.flatMap((f) => (walked(f) ? list(f) : [f]));
  const hit = new Set();
  const emptied = [];
  const out = files.flatMap((f) => {
    if (!walked(f)) return [f];
    const kept = list(f).filter((file) => {
      const rel = path.relative(f, file).split(path.sep).join('/');
      const matched = (globs) => globs.filter((g) => onPath([g.re], rel));
      const inc = matched(include);
      const exc = matched(exclude);
      for (const g of inc.concat(exc)) hit.add(g);
      return (!include.length || inc.length > 0) && !exc.length;
    });
    if (!kept.length) emptied.push(f);
    return kept;
  });
  for (const g of include.concat(exclude)) if (!hit.has(g)) io.stderr(`warning: ${g.flag} "${shown(g.glob)}" matches no file\n`);
  if (emptied.length) throw new UsageError(`no file in ${shown(emptied[0])} is left after --include and --exclude`);
  return out;
}
