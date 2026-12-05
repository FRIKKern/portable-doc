// SPDX-License-Identifier: Apache-2.0
// image-heavy's weighing for lint, check and lsp, and image-size's measuring for check and images --fix:
// a relative image src resolved from its doc's folder, as the images command resolves it, and its file's
// size on disk or its picture's. Never a file outside that folder, never a web address or a data: image
// (MCP and the playground weigh those), and nothing is fetched. video-captions reads a local captions file the same way.

import fs from 'node:fs';
import path from 'node:path';
import { fileImageSize } from './image-file.js';
import { isRelative, target } from './link-list.js';

const under = (dir, file) => {
  const rel = path.relative(dir, file);
  return rel !== '' && rel.split(path.sep)[0] !== '..' && !path.isAbsolute(rel);
};

// For the doc in `file`: `read(real path, stat)` of a local image file inside its folder, else null; none for stdin.
function inside(file, read) {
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
      return stat.isFile() ? read(real, stat) : null;
    } catch {
      return null;
    }
  };
}

/** lint's `imageBytes` for the doc in `file`: the size of a local image file inside its folder, else null; none for stdin. */
export const localImageBytes = (file) => inside(file, (real, stat) => stat.size);

/** image-size's `sizeOf` for the doc in `file`: a local image file's { width, height } from its header, else null (not read). */
export const localImageSize = (file) =>
  inside(file, (real) => {
    const s = fileImageSize(real);
    return s && { width: s.width, height: s.height };
  });

/** The most bytes of a captions file video-captions reads; a larger one is not checked. */
export const MAX_CAPTIONS_BYTES = 8 * 1024 * 1024;

/**
 * lint's `captionsText` for the doc in `file`: the text of a local .vtt or .srt captions file inside its folder,
 * null when no such file is there, undefined for any other track (a web address, another ending, a file outside
 * the folder or over MAX_CAPTIONS_BYTES), which is not read; undefined always for stdin.
 */
export function localCaptionsText(file) {
  if (typeof file !== 'string' || file === '' || file === '-') return () => undefined;
  const dir = path.dirname(path.resolve(file));
  return (src) => {
    if (!isRelative(src) || !/\.(?:vtt|srt)$/i.test(target(src))) return undefined;
    const at = path.resolve(dir, target(src));
    if (!under(dir, at)) return undefined;
    if (!fs.existsSync(at)) return null;
    try {
      const real = fs.realpathSync(at);
      if (!under(fs.realpathSync(dir), real)) return undefined;
      const stat = fs.statSync(real);
      if (!stat.isFile()) return null;
      return stat.size > MAX_CAPTIONS_BYTES ? undefined : fs.readFileSync(real, 'utf8');
    } catch {
      return null;
    }
  };
}
