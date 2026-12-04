// SPDX-License-Identifier: Apache-2.0
// Blame by block, the walk: given a doc's versions oldest first, keep for each block of the newest
// the last version that changed its content. Blocks are matched between versions as diff matches
// them (./diff-match.js) and compared as canonical JSON, so a version that only re-indents or
// reorders keys changes nothing. No files and no git: portable-doc blame reads the versions from
// git (./blame-core.js), the MCP blame tool takes them as values.

import { toPlainText } from '@portable-doc/text';
import { anchors, slug } from './anchors.js';
import { eachBlock, isHeading, levelOf } from './block-walk.js';
import { matchBlocks } from './diff-match.js';
import { blockType, canon, isMap } from './diff-shared.js';
import { closest } from './shared.js';
import { clip, shown } from './words.js';

/** The blocks nested in `block` (not itself), in document order: [{ block, sub }], sub its path inside the block. */
function nestedOf(block) {
  const out = [];
  eachBlock([block], (b, p, depth) => depth > 0 && out.push({ block: b, sub: p.slice('/blocks/0'.length) }));
  return out;
}

/** A block's blame where it matched `a` (with blame `was`) in the version before: `commit` for what differs. */
function carry(a, was, b, commit, deep) {
  if (canon(a) === canon(b)) return was;
  const out = { commit, nested: [] };
  if (!deep) return out;
  const [na, nb] = [nestedOf(a), nestedOf(b)];
  out.nested = nb.map(() => commit);
  for (const [i, j] of matchBlocks(na.map((x) => x.block), nb.map((x) => x.block))) if (canon(na[i].block) === canon(nb[j].block)) out.nested[j] = was.nested[i];
  return out;
}

const fresh = (b, commit, deep) => ({ commit, nested: deep ? nestedOf(b).map(() => commit) : [] });

/**
 * Blame for the newest doc in `versions` ([{ commit, doc }], oldest first; a doc null where that
 * version is not a doc, which is skipped): { blocks, rows }, one row per top-level block, and with
 * `deep` each nested block after its top block, as { path, block, commit }, commit the version's
 * own `commit` value. `null` when no version is a doc.
 */
export function blameVersions(versions, { deep = false } = {}) {
  let prev = null;
  for (const { commit, doc } of versions) {
    if (!doc) continue;
    const blocks = doc.blocks;
    const state = new Array(blocks.length).fill(null);
    if (prev) for (const [i, j] of matchBlocks(prev.blocks, blocks)) state[j] = carry(prev.blocks[i], prev.state[i], blocks[j], commit, deep);
    blocks.forEach((b, j) => (state[j] ??= fresh(b, commit, deep)));
    prev = { blocks, state };
  }
  if (!prev) return null;
  const rows = [];
  prev.blocks.forEach((block, j) => {
    rows.push({ index: j, path: `/blocks/${j}`, block, commit: prev.state[j].commit });
    if (deep) nestedOf(block).forEach(({ block: b, sub }, k) => rows.push({ index: j, path: `/blocks/${j}${sub}`, block: b, commit: prev.state[j].nested[k] }));
  });
  return { blocks: prev.blocks, rows };
}

// A block the text writer cannot read (not a block at all) has no words.
function textOf(block) {
  try {
    return toPlainText([block]).replace(/\s+/g, ' ').trim();
  } catch {
    return '';
  }
}

const firstWords = (block) => clip(textOf(block).split(' ').slice(0, 8).join(' '), 60);

/** [from, to) of the top-level blocks in the section `wanted` names, or { missing } naming the closest. */
function sectionRange(blocks, wanted) {
  const heads = blocks.map((b, i) => ({ b, i })).filter(({ b }) => isMap(b) && typeof b.type === 'string' && isHeading(b));
  const named = anchors(heads.map(({ b }) => ({ id: b.id, text: textOf(b) })));
  const names = heads.map(({ b }, k) => [typeof b.id === 'string' && b.id !== '' ? b.id : null, slug(textOf(b)) || null, named[k]].filter(Boolean));
  const name = wanted.replace(/^#/, '');
  const k = names.findIndex((list) => list.includes(wanted) || list.includes(name));
  if (k === -1) {
    const all = [...new Set(names.flat())];
    const near = closest(name, all);
    const list = all.length ? `; sections: ${all.map((n) => `"${shown(n)}"`).join(', ')}` : '; the doc has no top-level headings';
    return { missing: `no section "${shown(wanted)}"${near === undefined ? '' : `, did you mean "${shown(near)}"?`}${list}` };
  }
  const from = heads[k].i;
  const next = heads.find(({ b, i }) => i > from && levelOf(b) <= levelOf(heads[k].b));
  return { from, to: next ? next.i : blocks.length };
}

/**
 * The blame rows for `versions` as blame --json lists them, before the commit's fields are spread:
 * { rows: [{ path, type, words, commit }] }, `section` (a top-level heading's id, slug or anchor)
 * keeping that heading and its blocks; { missing } naming the closest heading for a section the
 * newest doc has not; null when no version is a doc.
 */
export function blameRows(versions, { deep = false, section } = {}) {
  const blamed = blameVersions(versions, { deep });
  if (!blamed) return null;
  let rows = blamed.rows;
  if (section !== undefined) {
    const cut = sectionRange(blamed.blocks, section);
    if (cut.missing) return { missing: cut.missing };
    rows = rows.filter((r) => r.index >= cut.from && r.index < cut.to);
  }
  return { rows: rows.map(({ path, block, commit }) => ({ path, type: blockType(block), words: firstWords(block), commit })) };
}
