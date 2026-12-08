import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export function resolveOutputPath(output) {
  const target = path.resolve(output);
  const temp = path.resolve(tmpdir());
  const relative = path.relative(temp, target);
  const insideTemp = relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
  // The configured temp directory can have an OS alias. Guard every component below it.
  const resolved = insideTemp ? path.join(fs.realpathSync(temp), relative) : target;
  rejectSymlinkPath(resolved);
  return resolved;
}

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
