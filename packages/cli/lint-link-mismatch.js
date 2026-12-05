// SPDX-License-Identifier: Apache-2.0
// link-target-mismatch: an internal link whose words name another heading of the doc it goes to than
// the one it points at ("see Installation" linking #configuration), as links keep their old words after
// sections move or are renamed. Off until lint.linkTargetMismatch is true. A #name link is read against
// its own doc; a relative one against the doc `targetDoc(href)` gives (a folder's or a list's), else left
// alone. Each doc's headings are indexed once, so the pass is linear in the links. No file or process
// access, as lint-core.js has none.

import { toPlainText } from '@portable-doc/text';
import { anchors, slug } from './anchors.js';
import { eachBlock, isHeading } from './block-walk.js';
import { fragment, isRelative } from './link-list.js';

// Words that only lead into a heading's name: "see the Installation section", "chapter 'Setup'".
const FILLER = new Set(['see', 'the', 'section', 'chapter']);

/** A link's or a heading's words as compared: case and punctuation (quotes too) left out, and see, the, section and chapter dropped. */
export const folded = (text) =>
  text
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w !== '' && !FILLER.has(w))
    .join(' ');

// A doc's headings: by anchor (each its text and path) and by folded words (the first heading with them).
function indexOf(blocks) {
  const heads = [];
  eachBlock(blocks, (b, path) => {
    if (isHeading(b)) heads.push({ text: toPlainText([b]).trim(), path, id: typeof b.id === 'string' && b.id !== '' ? b.id : null });
  });
  const names = anchors(heads);
  const byAnchor = new Map();
  const byWords = new Map();
  heads.forEach((h, i) => {
    if (!byAnchor.has(names[i])) byAnchor.set(names[i], { ...h, anchor: names[i] });
    const words = folded(h.text);
    if (words !== '' && !byWords.has(words)) byWords.set(words, { ...h, anchor: names[i] });
  });
  return { byAnchor, byWords };
}

/**
 * link-target-mismatch, when `on` (lint.linkTargetMismatch): each link of `linked` (links() of `blocks`) with a #name
 * whose words name another heading of its target doc than the one #name reaches. `targetDoc(href)` gives a relative
 * link's doc's blocks, undefined when that doc was not linted with this one. `skip(link)` leaves a link out (vague words).
 */
export function linkMismatchProblems(blocks, linked, { on, targetDoc, skip = () => false } = {}, show = String) {
  if (on !== true) return [];
  const indexes = new Map();
  const index = (doc) => {
    if (!indexes.has(doc)) indexes.set(doc, indexOf(doc));
    return indexes.get(doc);
  };
  const out = [];
  for (const l of linked) {
    const name = fragment(l.href);
    if (name === '' || l.text === '' || skip(l)) continue;
    const doc = l.href.startsWith('#') ? blocks : isRelative(l.href) && typeof targetDoc === 'function' ? targetDoc(l.href) : undefined;
    if (!Array.isArray(doc)) continue;
    const words = folded(l.text);
    const { byAnchor, byWords } = index(doc);
    const to = byAnchor.get(name);
    const named = byWords.get(words);
    // A #name reaching no heading is links --check's; words naming no heading, or the one reached, are fine.
    if (!to || !named || named.anchor === to.anchor) continue;
    if (words === folded(to.text) || words === folded(to.anchor) || slug(words) === to.anchor) continue;
    out.push({ rule: 'link-target-mismatch', path: l.path, message: `the link reads "${show(l.text)}", the heading "${show(named.text)}" at ${show(named.path)}, but goes to ${show(l.href)}, the heading "${show(to.text)}"; point it at ${show(l.href.slice(0, l.href.indexOf('#')))}#${show(named.anchor)} or give it words naming "${show(to.text)}"` });
  }
  return out;
}
