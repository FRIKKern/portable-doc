// SPDX-License-Identifier: Apache-2.0
// link-target-mismatch: an internal link whose words name another heading than the one it points at,
// "see Installation" linking #configuration, as links keep their old words after a section moves or is
// renamed. Off by default (lint-core.js OFF_BY_DEFAULT). No file or process access, as lint-core.js has none.

import { anchors, slug } from './anchors.js';
import { fragment, isRelative, target } from './link-list.js';

const ADDRESS = ['href', 'src', 'poster', 'url'];
// Words a link wraps round a heading's name: "see the Installation section".
const FILLER = new Set(['see', 'the', 'section', 'chapter']);

/** Words as a heading key: the filler words dropped, then slugged, so case, quotes and punctuation do not count. */
export const keyOf = (text) => slug(text.split(/\s+/).filter((w) => !FILLER.has(w.replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, '').toLowerCase())).join(' '));

// Each headings list's index, built once however many links reach it.
const indexes = new WeakMap();

/** `heads` (lint-core.js headings) as { heads, names: their anchors, at: anchor -> index, byKey: words key -> first index }. */
function indexOf(heads) {
  let index = indexes.get(heads);
  if (index) return index;
  const names = anchors(heads);
  const at = new Map();
  const byKey = new Map();
  names.forEach((name, i) => void (at.has(name) || at.set(name, i)));
  heads.forEach((h, i) => {
    const key = keyOf(h.text);
    if (key !== '' && !byKey.has(key)) byKey.set(key, i);
  });
  index = { heads, names, at, byKey };
  indexes.set(heads, index);
  return index;
}

/**
 * link-target-mismatch's problems: each link of `linked` (links() of the doc) to a #name of this doc's `heads`,
 * or to a #name of another doc whose headings `headingsOf(href)` gives (undefined when that doc is not at hand),
 * whose words, filler words aside, are another heading's words there while not the target heading's own words
 * or id. Links with no words, vague words (`isVague`, link-vague's), a block's own address and #names no
 * heading has are left alone.
 */
export function linkTargetProblems(heads, linked, byPath, headingsOf, isVague, show = String) {
  const out = [];
  for (const l of linked) {
    const name = fragment(l.href);
    const b = byPath.get(l.path);
    if (name === '' || l.text.trim() === '' || isVague(l.text) || (b && ADDRESS.some((k) => b[k] === l.href))) continue;
    const other = l.href.startsWith('#') ? heads : isRelative(l.href) && typeof headingsOf === 'function' ? headingsOf(l.href) : undefined;
    if (!Array.isArray(other) || !other.length) continue;
    const index = indexOf(other);
    const t = index.at.get(name);
    if (t === undefined) continue;
    const words = keyOf(l.text);
    const to = index.heads[t];
    if (words === '' || words === keyOf(to.text) || words === slug(to.id ?? '') || words === slug(name)) continue;
    const named = index.byKey.get(words);
    if (named === undefined || named === t) continue;
    const where = l.href.startsWith('#') ? '' : ` in ${show(target(l.href))}`;
    const said = index.heads[named];
    const fix = `${l.href.slice(0, l.href.indexOf('#'))}#${index.names[named]}`;
    out.push({ rule: 'link-target-mismatch', path: l.path, message: `the link to ${show(l.href)} reads "${show(l.text.trim())}", which names the heading "${show(said.text)}" at ${show(said.path)}${where}, but points at the heading "${show(to.text)}" at ${show(to.path)}; point it at ${show(fix)} or change its words` });
  }
  return out;
}
