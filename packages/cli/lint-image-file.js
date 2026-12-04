// SPDX-License-Identifier: Apache-2.0
// image-heavy's weighing for lint, check and lsp: a relative image src resolved from its doc's folder,
// as the images command resolves it, and its file's size on disk. Never a file outside that folder,
// never a web address or a data: image (MCP and the playground weigh those), and nothing is fetched.

import fs from 'node:fs';
import path from 'node:path';
import { isRelative, target } from './link-list.js';

const under = (dir, file) => {
  const rel = path.relative(dir, file);
  return rel !== '' && rel.split(path.sep)[0] !== '..' && !path.isAbsolute(rel);
};

/** lint's `imageBytes` for the doc in `file`: the size of a local image file inside its folder, else null; none for stdin. */
export function localImageBytes(file) {
  if (typeof file !== 'string' || file === '' || file === '-') return () => null;
  const dir = path.dirname(path.resolve(file));
  return (src) => {
    if (!isRelative(src)) return null;
    const at = path.resolve(dir, target(src));
    if (!under(dir, at)) return null;
    try {
      // A link inside the folder may still point out of it.
      const real = fs.realpathSync(at);
      if (!under(fs.realpathSync(dir), real)) return null;
      const stat = fs.statSync(real);
      return stat.isFile() ? stat.size : null;
    } catch {
      return null;
    }
  };
}
