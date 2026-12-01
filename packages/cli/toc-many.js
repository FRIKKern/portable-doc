// SPDX-License-Identifier: Apache-2.0
// `portable-doc toc --check` and `--write` over many files and folders, so CI can fail on any stale toc.

import { isFolder, jsonFiles } from './check.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

/**
 * Run `one(file, inFolder, many)` on each file (`many` when there is more than one), a folder standing for every .json file under it.
 * `one` returns an exit code, or null for a folder's doc with no toc block, which is left alone.
 * Returns the worst exit code; nothing checked at all is exit 2, as a check with nothing to check fails.
 */
export async function tocMany(files, opts, io, one) {
  if (!opts.check && !opts.write) throw new UsageError('many files or a folder need --check or --write; -o and stdout take one file');
  if (files.includes('-')) throw new UsageError('stdin is one doc; give files and folders, not "-"');
  const inputs = files.flatMap((f) => (isFolder(f) ? jsonFiles(f).map((file) => ({ file, inFolder: true })) : [{ file: f, inFolder: false }]));
  let code = 0;
  let done = 0;
  for (const { file, inFolder } of inputs) {
    const result = await one(file, inFolder, inputs.length > 1);
    if (result === null) continue;
    done++;
    code = Math.max(code, result);
  }
  if (!done) return io.stderr(`no doc with a toc block in ${files.map(shown).join(', ')}\n`), 2;
  return code;
}
