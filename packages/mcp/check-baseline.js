// SPDX-License-Identifier: Apache-2.0
// MCP check's baseline: the entries portable-doc check --write-baseline writes, given as a value, so
// the problems a repo already accepted are left out and only new ones are reported, as check
// --baseline does. Its reader and fingerprints are the CLI's own.

import { applyBaseline, baselineOf } from '../cli/check-baseline.js';
import { fingerprints } from '../cli/check-gitlab.js';
import { bad } from './tool-kit.js';

/**
 * `problems` ({ check, rule, path, message }) held against `baseline`: { kept, hidden }. The doc has no file of its
 * own, so each problem is fingerprinted as if it were in each file the baseline names, and left out when one of
 * those prints is an entry. A baseline that is not a list of entries is InvalidParams with the CLI reader's words.
 */
export function baselined(problems, baseline) {
  const read = baselineOf(baseline, 'baseline');
  if (read.error) throw bad(read.error);
  const hidden = new Set();
  for (const file of new Set(read.entries.map((e) => e.file))) {
    const prints = fingerprints(problems.map((p) => ({ ...p, file })), new Map());
    const kept = new Set(applyBaseline(problems, prints, read.entries, new Set(), []).kept);
    for (const p of problems) if (!kept.has(p)) hidden.add(p);
  }
  return { kept: problems.filter((p) => !hidden.has(p)), hidden: hidden.size };
}
