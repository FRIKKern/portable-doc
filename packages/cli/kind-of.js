// SPDX-License-Identifier: Apache-2.0
// Which of portable-doc.json's kinds a doc's path matches: check's structure check and stats --by kind read it.

import fs from 'node:fs';
import path from 'node:path';
import { globRegex } from './config.js';

/** The kinds of portable-doc.json (`config`) for check's structure check: { kinds, of(file) }, of the kind whose match globs take the file's path from the config's folder; null with none. */
export function kindsOf(config) {
  if (!config?.kinds) return null;
  const globs = Object.entries(config.kinds).map(([name, k]) => [name, [k.match ?? []].flat().map((g) => globRegex(g.replace(/^\.\//, '')))]);
  const of = (file) => {
    if (file === undefined || file === '-') return undefined;
    // As limitsFor reads it: the folder resolved, else (one it cannot resolve) the path as given.
    let at = path.resolve(file);
    try {
      at = path.join(fs.realpathSync(path.dirname(at)), path.basename(at));
    } catch {}
    const rel = path.relative(config.dir, at).split(path.sep).join('/');
    return globs.find(([, res]) => res.some((re) => re.test(rel)))?.[0];
  };
  return { kinds: config.kinds, of };
}
