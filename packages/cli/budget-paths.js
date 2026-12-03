// SPDX-License-Identifier: Apache-2.0
// A doc's size limits by where it sits: portable-doc.json's budget, then its paths folders. Apart
// from budget.js because it reads the file system, which the playground cannot bundle.

import fs from 'node:fs';
import path from 'node:path';
import { BUDGET_KEYS, folderOf } from './budget.js';

/**
 * The limits for `file` under a config's budget: the budget's own, then each paths folder the
 * file is under from `dir` (the config's folder), the deeper folder winning.
 */
export function limitsFor(budget, dir, file) {
  const out = {};
  for (const key of BUDGET_KEYS) if (budget[key] !== undefined) out[key] = budget[key];
  if (!budget.paths) return out;
  let rel;
  try {
    rel = path.relative(dir, path.join(fs.realpathSync(path.dirname(path.resolve(file))), path.basename(file))).split(path.sep).join('/');
  } catch {
    rel = path.relative(dir, path.resolve(file)).split(path.sep).join('/');
  }
  const under = Object.entries(budget.paths)
    .map(([key, limits]) => [folderOf(key), limits])
    .filter(([folder]) => rel.startsWith(folder))
    .sort(([a], [b]) => a.length - b.length);
  for (const [, limits] of under) Object.assign(out, limits);
  return out;
}
