// SPDX-License-Identifier: Apache-2.0
// A small tar reader for an import that takes an archive (a Joplin .jex): the regular files of a ustar or GNU tar
// held in memory, each as a slice of the bytes. A GNU long name (an L entry) names the entry after it; a folder is
// passed over; a link, a device, a pax header and anything else is left out with a notice. A name that starts at the
// root or holds a .. step is refused with a notice and never given back, so nothing it names lands outside the output.
// Every header and long name draws on the import's work meter (import-work.js), so a tar of countless empty entries
// is cut, not walked. An entry past ENTRY_CAP_MB, or entries past TOTAL_CAP_MB in all, throw as unzip does.
// Not for the playground: it reads Node's Buffer.

import { meterFor } from '@portable-doc/text';
import { ENTRY_CAP_MB, TOTAL_CAP_MB } from './zip.js';

const BLOCK = 512;
const MB = 1024 * 1024;
// What one header costs the meter: its block read twice (the checksum, then its fields).
const HEADER_WORK = 2 * BLOCK;

// The text of a NUL-ended field.
const field = (bytes, at, length) => {
  const raw = bytes.subarray(at, at + length);
  const end = raw.indexOf(0);
  return raw.subarray(0, end < 0 ? raw.length : end).toString('utf8');
};

// The sum tar keeps of a header: every byte, the checksum field's own eight counted as spaces.
function checksum(block) {
  let sum = 8 * 32;
  for (let i = 0; i < BLOCK; i++) if (i < 148 || i >= 156) sum += block[i];
  return sum;
}

// An entry's size: octal digits, or GNU's base-256 with the high bit set (past 2^48 bytes, Infinity).
function sizeOf(block) {
  if (block[124] & 0x80) return (block[124] & 0x7f) || block.readUInt32BE(126) || block[125] ? Infinity : block.readUIntBE(130, 6);
  const text = field(block, 124, 12).trim();
  return /^[0-7]*$/.test(text) ? Number.parseInt(text || '0', 8) : NaN;
}

// A ustar header's name, its prefix field before it; GNU's old format keeps other fields there.
const nameOf = (block) => {
  const prefix = block.toString('latin1', 257, 263) === 'ustar\0' ? field(block, 345, 155) : '';
  return `${prefix ? `${prefix}/` : ''}${field(block, 0, 100)}`;
};

/** A name that starts at the root (/x, \x, C:x) or holds a .. step: one that could land outside the output folder. */
export const unsafeName = (name) => !name || /^(?:[\\/]|[a-z]:)/i.test(name) || name.split(/[\\/]/).includes('..');

/**
 * The regular files of tar `bytes` (a Buffer) in the order they sit: { entries: [{ name, data }], notices }, each name
 * without a leading ./, each data a slice of `bytes`. `limits` are the import's, or its meter; past the budget the
 * rest is left out with the meter's notice. Throws an Error saying what is wrong with a tar it cannot read.
 */
export function untar(bytes, limits) {
  const meter = meterFor(limits);
  const entries = [];
  const notices = [];
  let total = 0;
  let longName;
  for (let at = 0; at + BLOCK <= bytes.length; ) {
    if (!meter.spend(HEADER_WORK)) {
      notices.push({ code: meter.limits.notice, path: '', fix: `the tar holds more entries than the import's work budget of ${meter.limits.budget} reads; the rest are left out` });
      break;
    }
    const block = bytes.subarray(at, at + BLOCK);
    const sum = field(block, 148, 8).trim();
    if (!sum && block[0] === 0) break; // the zero blocks that end it
    if (Number.parseInt(sum, 8) !== checksum(block)) throw new Error(at ? `the header at byte ${at} is broken` : 'not a tar file');
    const name = (longName ?? nameOf(block)).replace(/^(?:\.\/)+/, '');
    const type = block[156] ? String.fromCharCode(block[156]) : '0';
    const size = sizeOf(block);
    longName = undefined;
    if (!(size >= 0)) throw new Error(`${name}: its size is unreadable`);
    if (size > ENTRY_CAP_MB * MB) throw new Error(`${name}: it is past ${ENTRY_CAP_MB} MB`);
    const start = at + BLOCK;
    if (start + size > bytes.length) throw new Error(`${name}: its data runs past the end`);
    at = start + Math.ceil(size / BLOCK) * BLOCK;
    if (type === 'L') {
      if (!meter.spend(size)) continue;
      longName = field(bytes, start, size);
    } else if (type === '5') continue;
    else if (type !== '0' && type !== '7') notices.push({ code: 'tar_entry_skipped', path: name, fix: 'only regular files are read; a link, device or other entry is left out' });
    else if (unsafeName(name)) notices.push({ code: 'tar_entry_unsafe', path: name, fix: 'a name from the root or with a .. step could land outside the output folder; it is left out' });
    else {
      total += size;
      if (total > TOTAL_CAP_MB * MB) throw new Error(`${name}: the tar holds more than ${TOTAL_CAP_MB} MB in all`);
      entries.push({ name, data: bytes.subarray(start, start + size) });
    }
  }
  return { entries, notices };
}
