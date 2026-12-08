import fs from 'node:fs';
import path from 'node:path';

/** Refuse a symlink in any existing component of an absolute output path. */
export function rejectSymlinkPath(target) {
  const { root } = path.parse(target);
  let current = root;
  for (const part of target.slice(root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!stat) break;
    if (stat.isSymbolicLink()) throw new Error(`refusing symlinked output path ${current}`);
  }
}
