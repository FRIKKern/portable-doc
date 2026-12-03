// SPDX-License-Identifier: Apache-2.0
// Promote or demote a section: a heading and every heading in its section (the blocks after it up to
// the next heading of the same or a higher level, as the section tool cuts them, nested headings
// too) one level up or down. No file or process access, so the playground's Outline bundles it, and a
// language server action can share it.

import { eachBlock, isHeading, levelOf } from './block-walk.js';
import { headingJumps, headings } from './lint-core.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const unescape = (k) => k.replace(/~1/g, '/').replace(/~0/g, '~');
const valueAt = (root, path) => path.split('/').slice(1).map(unescape).reduce((n, k) => (isMap(n) || Array.isArray(n) ? n[k] : undefined), root);
const headingAt = (list, i) => isMap(list[i]) && typeof list[i].type === 'string' && isHeading(list[i]);

/** `b` with its level set to `level`, in the form it had: h1–h6 by name, else level as a number or a digit string. */
export function withLevel(b, level) {
  if (/^h[1-6]$/.test(b.type)) return { ...b, type: `h${level}` };
  return { ...b, level: typeof b.level === 'string' ? `${level}` : level };
}

/**
 * The level changes promoting (`by` -1) or demoting (`by` 1) the section of the heading at `path`, a
 * /blocks/… pointer into `blocks`, makes: { changes: [{ path, from, to }] } in document order, the
 * heading first. { error } when no heading sits there, a level would leave 1 to 6, or lint's
 * heading-jump would flag a heading it does not flag now.
 */
export function sectionLevels(blocks, path, by) {
  if (by !== 1 && by !== -1) return { error: 'a section moves one level at a time' };
  const cut = /^(.*)\/(0|[1-9][0-9]*)$/.exec(typeof path === 'string' ? path : '');
  const list = cut ? valueAt({ blocks }, cut[1]) : undefined;
  const from = cut ? Number(cut[2]) : -1;
  if (!Array.isArray(list) || !headingAt(list, from)) return { error: 'no heading sits there in a list of blocks' };
  const level = levelOf(list[from]);
  const next = list.findIndex((b, i) => i > from && headingAt(list, i) && levelOf(b) <= level);
  const end = next === -1 ? list.length : next;
  // A block of the section, or a block nested in one: its index in the list is from..end.
  const inside = (p) => {
    if (!p.startsWith(`${cut[1]}/`)) return false;
    const i = /^(0|[1-9][0-9]*)(?:\/|$)/.exec(p.slice(cut[1].length + 1));
    return i !== null && Number(i[1]) >= from && Number(i[1]) < end;
  };
  const changes = [];
  eachBlock(blocks, (b, p) => {
    if (isHeading(b) && inside(p)) changes.push({ path: p, from: levelOf(b), to: levelOf(b) + by });
  });
  if (changes[0]?.path !== path) return { error: 'no heading sits there in a list of blocks' };
  const out = changes.find((c) => c.to < 1 || c.to > 6);
  if (out) return { error: by < 0 ? `an h${out.from} has no level above it` : `an h${out.from} has no level below it` };
  // Each changed heading set in a copy, so lint's own heading-jump reads the result.
  const copy = structuredClone(blocks);
  for (const c of changes) {
    const at = /^(.*)\/(0|[1-9][0-9]*)$/.exec(c.path);
    const holder = valueAt({ blocks: copy }, at[1]);
    holder[Number(at[2])] = withLevel(holder[Number(at[2])], c.to);
  }
  const before = new Set(headingJumps(headings(blocks)).map((p) => p.path));
  const jump = headingJumps(headings(copy)).find((p) => !before.has(p.path));
  if (jump) return { error: `it would leave a heading jump at ${jump.path}: ${jump.message}` };
  return { changes };
}
