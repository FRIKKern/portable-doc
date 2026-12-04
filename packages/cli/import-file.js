// SPDX-License-Identifier: Apache-2.0
// The one way a folder import reads a file of the folder it imports: fileInside(root, rel, max).

import fs from 'node:fs';
import path from 'node:path';
import { readWords } from './shared.js';

const OUTSIDE = 'it leads outside the export, so it is not read';

// File `rel` under the export at real path `root` (resolved once per import, so swapping the folder itself for a
// link part way through moves nothing): undefined when there is none or it is not a regular file, { left: why } when
// it is not read, else { size, data, copy(to) }, its bytes held only when size <= max (else { size }). Only a file
// whose real path is inside the folder's real path is read, so a link anywhere on the way cannot reach a file outside
// the export; with `link: false` the file itself may not be a symbolic link at all, even to a file inside. The real
// path is then opened without following a link and without waiting (a FIFO would block), checked to be a regular
// file with one name (a hard link can be a file from outside), and read from that same handle. The path is resolved
// again after the open and must still name that same file, inside: a folder on the way swapped for a link between
// the two is then refused. One swapped and swapped back in that moment is not caught; that needs someone writing in
// the export while it is imported, who could read the file anyway.
export function fileInside(root, rel, max, { link = true } = {}) {
  const real = () => {
    const at = fs.realpathSync(path.join(root, rel));
    const under = path.relative(root, at);
    return !under || under === '..' || under.startsWith(`..${path.sep}`) || path.isAbsolute(under) ? undefined : at;
  };
  let at;
  try {
    if (!link && fs.lstatSync(path.join(root, rel), { throwIfNoEntry: false })?.isSymbolicLink()) return { left: 'it is a symbolic link, so it is not read' };
    at = real();
  } catch (error) {
    return error.code === 'ENOENT' || error.code === 'ENOTDIR' ? undefined : { left: readWords(error) };
  }
  if (!at) return { left: OUTSIDE };
  let fd;
  try {
    if (!fs.lstatSync(at).isFile()) return undefined;
    fd = fs.openSync(at, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) return undefined;
    const again = real();
    const now = again && fs.statSync(again);
    if (!now || now.dev !== stat.dev || now.ino !== stat.ino) return { left: OUTSIDE };
    if (stat.nlink > 1) return { left: 'it is a hard link, which can be a file from outside the export, so it is not read' };
    if (stat.size > max) return { size: stat.size };
    const data = Buffer.alloc(stat.size);
    let got = 0;
    for (let n = 1; n && got < stat.size; got += n) n = fs.readSync(fd, data, got, stat.size - got, got);
    const bytes = data.subarray(0, got);
    return { size: stat.size, data: bytes, copy: (to) => fs.writeFileSync(to, bytes) };
  } catch (error) {
    return { left: readWords(error) };
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** `left`, a fileInside reason, said of `name`: "it is a hard link…" as "index.html is a hard link…", else "index.html: <why>". */
export const leftOf = (name, left) => (left.startsWith('it ') ? `${name} ${left.slice(3)}` : `${name}: ${left}`);

/** File `rel` under real path `root` as fileInside reads it (no symbolic link), as text; else an Error thrown naming `rel` and why. */
export function textInside(root, rel, max) {
  const got = fileInside(root, rel, max, { link: false });
  if (!got) throw new Error(`${rel} is not a regular file of the folder`);
  if (got.left) throw new Error(leftOf(rel, got.left));
  if (!got.data) throw new Error(`${rel} is over the import's work budget of ${max}`);
  return got.data.toString('utf8');
}
