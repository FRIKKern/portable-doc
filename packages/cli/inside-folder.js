// SPDX-License-Identifier: Apache-2.0
// The one way a CLI command reaches a file that a doc, a link or a record names: inside the folder it was
// given, by real path. A path that leaves the folder as text (../, an absolute path) or through a symlink
// (a file, or a folder on the way) is refused, and so is one that is not a plain file (a FIFO, /dev/zero)
// or is bigger than the cap. inside-folder-arch.test.mjs keeps new code from reaching around it.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** The most a read takes by default: a doc or a record. */
export const MAX_READ_BYTES = 32 * 1024 * 1024;
/** The most a read of an asset (an image a page shows) takes. */
export const MAX_ASSET_BYTES = 256 * 1024 * 1024;

/** Whether `p` is `dir` or lies under it, as path text. Both absolute. */
export function under(dir, p) {
  const rel = path.relative(dir, p);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/** The real path of `p`, else null (not there, unreadable). */
export function realPath(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
}

/** An error whose code says why a path was refused: EOUTSIDE, ENOTFILE or ETOOBIG. */
const refused = (code, message, p) => Object.assign(new Error(`${message}: ${p}`), { code, path: p });

/**
 * The real path `p` (absolute) has or would have: its nearest existing folder resolved, the names after it that
 * are not there yet added. Null when a symlink on the way leads to nothing, or it cannot be read.
 */
function realOrToBe(p) {
  const tail = [];
  for (let head = p; ; ) {
    try {
      let real = fs.realpathSync(head);
      for (const name of tail) real = path.join(real, name);
      return real;
    } catch (error) {
      if (error.code !== 'ENOENT') return null;
      // Not there, or a symlink to nothing: only a name that is truly missing may be made.
      if (fs.lstatSync(head, { throwIfNoEntry: false })) return null;
      const up = path.dirname(head);
      if (up === head) return null;
      tail.unshift(path.basename(head));
      head = up;
    }
  }
}

/**
 * The real path of `p` (relative to `root`, or absolute) when it lies inside the folder `root` by real path,
 * else null. Neither need exist: the nearest existing folder is resolved and the rest is
 * added, so a write target can be checked too; a dangling symlink on the way is refused. `root` itself only
 * counts with { self: true }.
 */
export function insideFolder(root, p, { self = false } = {}) {
  if (typeof root !== 'string' || typeof p !== 'string' || root === '' || root.includes('\0') || p.includes('\0')) return null;
  const base = path.resolve(root);
  const at = path.resolve(base, p);
  // By real path alone: ../ that comes back into the folder is inside, a symlink that leads out is not.
  const realRoot = realOrToBe(base);
  const real = realRoot === null ? null : realOrToBe(at);
  return real !== null && under(realRoot, real) && (self || real !== realRoot) ? real : null;
}

/** Whether any existing folder component of `p` strictly inside `root` is a symlink. */
export function symlinkDirInside(root, p) {
  if (typeof root !== 'string' || typeof p !== 'string' || root === '' || root.includes('\0') || p.includes('\0')) return false;
  const base = path.resolve(root);
  const realRoot = realPath(base);
  if (realRoot === null) return false;
  const at = path.resolve(base, p);
  const rel = under(base, at) ? path.relative(base, at) : under(realRoot, at) ? path.relative(realRoot, at) : null;
  if (rel === null || rel === '') return false;
  const dir = path.dirname(rel);
  if (dir === '.') return false;
  let cur = realRoot;
  for (const seg of dir.split(path.sep)) {
    cur = path.join(cur, seg);
    let st;
    try {
      st = fs.lstatSync(cur);
    } catch {
      break;
    }
    if (st.isSymbolicLink()) return true;
    if (!st.isDirectory()) break;
  }
  return false;
}

/** The canonical real path `p` inside `root` has or would have (using native realpath for on-disk casing), else null. */
export function canonicalInside(root, p, opts) {
  const real = insideFolder(root, p, opts);
  if (real === null) return null;
  const native = fs.realpathSync.native ?? fs.realpathSync;
  const tail = [];
  for (let head = real; ; ) {
    try {
      let out = native(head);
      for (const name of tail) out = path.join(out, name);
      return out;
    } catch (error) {
      if (error.code !== 'ENOENT') return real;
      const up = path.dirname(head);
      if (up === head) return real;
      tail.unshift(path.basename(head));
      head = up;
    }
  }
}

/** The native real path of `p` (resolving symlinks and on-disk letter case), else null. */
export function nativeRealPath(p) {
  try {
    return (fs.realpathSync.native ?? fs.realpathSync)(p);
  } catch {
    return null;
  }
}

const swapAsciiCase = (name) => name.replace(/[A-Za-z]/g, (c) => (c >= 'a' ? c.toUpperCase() : c.toLowerCase()));

function nearestExistingDir(dir) {
  for (let cur = path.resolve(dir); ; ) {
    try {
      if (fs.statSync(cur).isDirectory()) return cur;
    } catch {}
    const up = path.dirname(cur);
    if (up === cur) return null;
    cur = up;
  }
}

function lstatIdOf(p) {
  try {
    const s = fs.lstatSync(p, { bigint: true });
    return `${s.dev}:${s.ino}`;
  } catch {
    return null;
  }
}

/**
 * Whether the volume holding `dir` (or its nearest existing ancestor directory) folds ASCII letter case.
 * Probes an existing cased entry inside that folder first (read-only); if none exists, creates a unique
 * probe file with O_EXCL and unlinks it in a finally block so nothing is left behind.
 */
export function isCaseInsensitiveDir(dir) {
  const base = nearestExistingDir(dir);
  if (base === null) return process.platform === 'darwin' || process.platform === 'win32';
  try {
    const names = fs.readdirSync(base);
    const nameSet = new Set(names);
    for (const name of names) {
      const flipped = swapAsciiCase(name);
      if (flipped === name) continue;
      if (nameSet.has(flipped)) return false;
      const id1 = lstatIdOf(path.join(base, name));
      if (id1 === null) continue;
      const id2 = lstatIdOf(path.join(base, flipped));
      return id2 !== null && id1 === id2;
    }
  } catch {}
  const tag = crypto.randomBytes(6).toString('hex');
  const lower = path.join(base, `.pd-case-${process.pid}-${tag}-a`);
  const upper = path.join(base, `.pd-case-${process.pid}-${tag}-A`);
  let fd;
  try {
    fd = fs.openSync(lower, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0), 0o600);
    fs.closeSync(fd);
    fd = undefined;
    const id1 = lstatIdOf(lower);
    const id2 = lstatIdOf(upper);
    return id1 !== null && id2 !== null && id1 === id2;
  } catch {
    return process.platform === 'darwin' || process.platform === 'win32';
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
    try {
      fs.unlinkSync(lower);
    } catch {}
  }
}

/**
 * Probes `entries` (`[{ segs, plan }]`) inside a short-lived temporary directory on the volume holding `dir`
 * (always removed in a finally block) to detect OS-level Unicode/case filename or file-vs-directory collisions
 * (such as `ſ.md`/`s.md`, `ς.md`/`σ.md`, `µ.md`/`μ.md`, or `ſ.md` vs `s.md/b.md` on APFS). Returns the first
 * colliding `[planA, planB]` pair, `null` when probed cleanly with no collision, or `undefined` when probing
 * could not run (e.g. unwritable directory).
 */
export function findFsPathCollision(dir, entries) {
  const base = nearestExistingDir(dir);
  if (base === null) return undefined;
  let probeDir;
  try {
    probeDir = fs.mkdtempSync(path.join(base, '.pd-probe-'));
  } catch {
    return undefined;
  }
  const fileOwners = new Map();
  const dirOwners = new Map();
  let incomplete = false;
  try {
    for (const { segs, plan } of entries) {
      let cur = probeDir;
      for (let i = 0; i < segs.length - 1; i++) {
        cur = path.join(cur, segs[i]);
        let st = null;
        try {
          st = fs.lstatSync(cur);
        } catch {}
        if (st !== null) {
          if (!st.isDirectory()) {
            const id = lstatIdOf(cur);
            return [(id !== null ? fileOwners.get(id) : undefined) ?? entries[0].plan, plan];
          }
        } else {
          try {
            fs.mkdirSync(cur);
            const id = lstatIdOf(cur);
            if (id !== null && !dirOwners.has(id)) dirOwners.set(id, plan);
          } catch (error) {
            if (error.code === 'EEXIST') {
              const id = lstatIdOf(cur);
              if (id !== null && fileOwners.has(id)) return [fileOwners.get(id), plan];
            } else {
              incomplete = true;
            }
          }
        }
      }
      const at = path.join(cur, segs[segs.length - 1]);
      let leaf = null;
      try {
        leaf = fs.lstatSync(at);
      } catch {}
      if (leaf !== null) {
        const id = lstatIdOf(at);
        const prev = id !== null ? (leaf.isDirectory() ? dirOwners.get(id) : fileOwners.get(id)) : undefined;
        return [prev ?? entries[0].plan, plan];
      }
      try {
        const fd = fs.openSync(at, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0), 0o600);
        fs.closeSync(fd);
        const id = lstatIdOf(at);
        if (id !== null) fileOwners.set(id, plan);
      } catch (error) {
        if (error.code === 'EEXIST') {
          const id = lstatIdOf(at);
          const prev = id !== null ? (fileOwners.get(id) ?? dirOwners.get(id)) : undefined;
          return [prev ?? entries[0].plan, plan];
        }
        incomplete = true;
      }
    }
    return incomplete ? undefined : null;
  } finally {
    try {
      fs.rmSync(probeDir, { recursive: true, force: true });
    } catch {}
  }
}

/** The real path of `p` inside `root`, or throws EOUTSIDE. */
function insideOrThrow(root, p, opts) {
  const real = insideFolder(root, p, opts);
  if (real === null) throw refused('EOUTSIDE', 'not inside the folder', p);
  return real;
}

/**
 * The bytes (or text, with { encoding }) of the plain file `p` inside `root`; throws EOUTSIDE, ENOTFILE
 * (a folder, a FIFO, a device), ETOOBIG (over `max`, MAX_READ_BYTES by default) or the read's own error.
 * Opened without blocking, so a FIFO cannot hang it; the cap is checked on the open file, then held while reading.
 */
export function readInside(root, p, { encoding, max = MAX_READ_BYTES } = {}) {
  const real = insideOrThrow(root, p);
  const fd = fs.openSync(real, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0) | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw refused('ENOTFILE', 'not a plain file', p);
    if (stat.size > max) throw refused('ETOOBIG', `over ${max} bytes`, p);
    const buf = Buffer.alloc(stat.size + 1);
    let got = 0;
    for (let n; got < buf.length && (n = fs.readSync(fd, buf, got, buf.length - got, null)) > 0; ) got += n;
    // It grew while read: past the cap it is refused, else what was read is taken.
    if (got > max) throw refused('ETOOBIG', `over ${max} bytes`, p);
    const data = buf.subarray(0, got);
    return encoding ? data.toString(encoding) : data;
  } finally {
    fs.closeSync(fd);
  }
}

/** Whether `p` is there inside `root` (by real path); a path outside it is never there. */
export const existsInside = (root, p, opts) => {
  const real = insideFolder(root, p, opts);
  return real !== null && fs.existsSync(real);
};

/** The fs.Stats of `p` inside `root` (by real path, so of what a symlink inside leads to), else null: outside it, or not there. */
export function statInside(root, p, opts) {
  const real = insideFolder(root, p, opts);
  return real === null ? null : (fs.statSync(real, { throwIfNoEntry: false }) ?? null);
}

/** `p` inside `root` is a plain file (by real path). */
export const isFileInside = (root, p) => {
  const real = insideFolder(root, p);
  return real !== null && fs.statSync(real, { throwIfNoEntry: false })?.isFile() === true;
};

/**
 * Which file `p` inside `root` is: its device and inode as one string, the same for two names of one file (a
 * hard link, or a name in other letter case on a disk that folds case). Null when it is not a plain file there.
 */
export function fileIdInside(root, p) {
  const real = insideFolder(root, p);
  const stat = real === null ? undefined : fs.statSync(real, { bigint: true, throwIfNoEntry: false });
  return stat?.isFile() ? `${stat.dev}:${stat.ino}` : null;
}

/** The real path of the folder `p` holds its last name in, inside `root`, and that name; throws EOUTSIDE. */
function parentInside(root, p) {
  const at = path.resolve(root, p);
  const dir = insideOrThrow(root, path.dirname(at), { self: true });
  return path.join(dir, path.basename(at));
}

/** Makes the folder `p` inside `root` (and those on its way); throws EOUTSIDE. */
export function mkdirInside(root, p) {
  fs.mkdirSync(insideOrThrow(root, p, { self: true }), { recursive: true });
}

/**
 * Writes `data` to `p` inside `root`, making its folders; never through a symlink that leads out (EOUTSIDE) or
 * a symlink at `p` itself (EOUTSIDE), never into a FIFO or a device (ENOTFILE), never into a hard link's other
 * name. Missing folders, `root` too, are made. With { exclusive: true } only a new file is made: anything at
 * `p` already (a file, a symlink, a dangling one) is EEXIST, checked as it is created. With
 * { rejectSymlinkDirs: true } a symlinked directory component strictly inside `root` is also refused (EOUTSIDE).
 */
export function writeInside(root, p, data, { exclusive = false, rejectSymlinkDirs = false } = {}) {
  if (rejectSymlinkDirs && symlinkDirInside(root, p)) throw refused('EOUTSIDE', 'a folder on its path is a symlink, not written through', p);
  const at = path.resolve(root, p);
  mkdirInside(root, path.dirname(at));
  if (rejectSymlinkDirs && symlinkDirInside(root, p)) throw refused('EOUTSIDE', 'a folder on its path is a symlink, not written through', p);
  const real = parentInside(root, at);
  const was = fs.lstatSync(real, { throwIfNoEntry: false });
  if (exclusive) {
    if (was) throw refused('EEXIST', 'there already, not overwritten', p);
    // O_EXCL: made here and now or refused, never through a symlink put there meanwhile.
    const fd = fs.openSync(real, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0), 0o666);
    try {
      fs.writeFileSync(fd, data);
    } finally {
      fs.closeSync(fd);
    }
    return;
  }
  if (was?.isSymbolicLink()) throw refused('EOUTSIDE', 'a symlink, not written through', p);
  if (was && !was.isFile()) throw refused('ENOTFILE', 'not a plain file', p);
  // Into a new file beside it, then renamed over it: a hard link to a file elsewhere is replaced, never written
  // into, a FIFO is never opened, and the name never points anywhere half written.
  const tmp = path.join(path.dirname(real), `.pd.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  const fd = fs.openSync(tmp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0), was ? was.mode & 0o777 : 0o666);
  try {
    try {
      fs.writeFileSync(fd, data);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, real);
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw error;
  }
}

/** Removes the file `p` inside `root` (a symlink there goes itself; what it points to stays); throws EOUTSIDE. */
export function removeInside(root, p) {
  fs.unlinkSync(parentInside(root, p));
}

/** Removes the empty folder `p` inside `root` (`root` itself with { self: true }); throws when it is not empty, or EOUTSIDE. */
export function rmdirInside(root, p, opts) {
  fs.rmdirSync(insideOrThrow(root, p, opts));
}

/** The entries of the folder `p` inside `root`, as fs.readdirSync with { withFileTypes }; throws EOUTSIDE. */
export function listInside(root, p) {
  return fs.readdirSync(insideOrThrow(root, p, { self: true }), { withFileTypes: true });
}

/**
 * Moves `from` inside `fromRoot` to `to` inside `toRoot`, making `to`'s folders; both by real path, so neither
 * end is reached through a symlink that leads out. Throws EOUTSIDE, or the rename's own error.
 */
export function moveInside(fromRoot, from, toRoot, to) {
  const src = parentInside(fromRoot, from);
  mkdirInside(toRoot, path.dirname(path.resolve(toRoot, to)));
  fs.renameSync(src, parentInside(toRoot, to));
}

/**
 * Writes `data` to `p`, a path the person named on the command line (-o, --write of the file given), not one a
 * doc, a link or a record names: that is the only write that does not go through a folder.
 */
export function writeFileGiven(p, data) {
  fs.writeFileSync(p, data);
}

/**
 * The bytes of `p`, a file the person named on the command line (book --cover, book --check), not one a doc, a
 * link or a record names: the only read that does not go through a folder.
 */
export function readFileGiven(p) {
  return fs.readFileSync(p);
}

// A name Windows keeps for a device, with or without an extension.
const DEVICE = /^(?:con|prn|aux|nul|com\d|lpt\d|conin\$|conout\$)(?:\..*)?$/i;

/**
 * A file name an archive or an export gives (a zip or tar entry, a path built from one) as a relative path with /
 * between, else null: no root or drive (/x, \x, C:x), no empty, . or .. step, no step that starts with a dot (.git,
 * .github: nothing an archive names is hidden; { hidden: true } lets a note's own .name through), no \, no NUL or
 * other control character; on Windows also no : (a data stream), no step ending in a dot or a space, no device name.
 * Nothing it gives can leave the folder it is written under, or plant a dot file in it.
 */
export function entryName(name, { hidden = false, windows = process.platform === 'win32' } = {}) {
  if (typeof name !== 'string' || name === '' || /[\u0000-\u001f\u007f\\]/.test(name) || /^(?:\/|[a-z]:)/i.test(name)) return null;
  if (windows && name.includes(':')) return null;
  const steps = name.split('/');
  const bad = (s) => s === '' || s === '.' || s === '..' || (!hidden && s.startsWith('.')) || (windows && (/[. ]$/.test(s) || DEVICE.test(s)));
  return steps.some(bad) ? null : steps.join('/');
}

/** The key two names share when one disk may hold them as one file: Unicode-compatible, case-folded both ways. */
const fileKey = (rel) => rel.normalize('NFKC').toUpperCase().toLowerCase();

/**
 * write(name, data, owner) for an import that writes the files an archive names into `folder`: each name checked with
 * entryName and written with writeInside (never through a symlink out of `folder`). A name written by one owner (a
 * note, an entry; one owner by default) is refused (EDUPLICATE) to any other owner when the bytes differ, and so is a
 * name one disk would hold as the same file (case, ſ and s, NFC and NFD), so one entry never overwrites another; the
 * same owner may write its name again (watch). When `yields(had)` is true of the owner the name has, another may write
 * it too, and the name stays with the first. { hidden: true } as entryName takes it. Throws EOUTSIDE for a name that is
 * not safe. A refusal stops the import: files written before it stay, none is overwritten.
 */
export function entryWriter(folder) {
  const written = new Map();
  return (name, data, owner = '', { hidden = false, yields = () => false } = {}) => {
    const rel = entryName(name, { hidden });
    if (rel === null) throw refused('EOUTSIDE', 'an unsafe name in the archive (the files before it were written)', String(name));
    const key = fileKey(rel);
    const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const had = written.get(key);
    const lent = had !== undefined && had.owner !== owner && yields(had.owner);
    if (had && had.owner !== owner && !lent) {
      if (had.bytes.equals(bytes)) return;
      throw refused('EDUPLICATE', 'two files in the archive share this name (the files before it were written)', rel);
    }
    writeInside(folder, rel, bytes);
    written.set(key, { owner: lent ? had.owner : owner, bytes });
  };
}
