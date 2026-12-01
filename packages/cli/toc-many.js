// SPDX-License-Identifier: Apache-2.0
// toc --check and --write over many files and folders: each doc in turn, the worst exit kept.

import { isFolder, jsonFiles } from './check.js';
import { UsageError } from './shared.js';

/** The inputs `files` names, each folder walked for its .json files: [{ file, fromFolder }]. */
export function tocInputs(files) {
  return files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f).map((file) => ({ file, fromFolder: true })) : [{ file: f, fromFolder: false }]));
}

/**
 * Run `one(file, fromFolder)` on each input `files` names and return the worst exit code.
 * Only --check and --write take more than one file or a folder; -o and stdout take one file.
 */
export async function tocMany(files, opts, one) {
  if (!files.length) throw new UsageError('give a file ("-" for stdin)');
  const inputs = tocInputs(files);
  if (!opts.check && !opts.write && (inputs.length !== 1 || inputs[0].fromFolder)) throw new UsageError('give one file ("-" for stdin); --check and --write take many files and folders');
  if (inputs.filter((i) => i.file === '-').length > 1) throw new UsageError('stdin can be read only once');
  let code = 0;
  for (const { file, fromFolder } of inputs) code = Math.max(code, await one(file, fromFolder));
  return code;
}
