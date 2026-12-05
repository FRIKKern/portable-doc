// SPDX-License-Identifier: Apache-2.0
// link-target-mismatch: an internal link whose words name another heading of the doc it reaches than the one it
// points at ("see Installation" linking #configuration), a sign of a moved or renamed section. Off until
// lint.linkTargetMismatch is true. No file or process access, as lint-core.js has none: a caller that knows the
// other docs passes `targetOf`.

import { anchors } from './anchors.js';
import { fragment, isRelative } from './link-list.js';

// The words a link may wrap a heading's name in: "see the Installation section", "chapter 'Setup'".
const FILLER = new Set(['see', 'the', 'section', 'chapter']);
const QUOTES = /["'“”‘’«»„‚‹›`]/g;

/** Words folded for matching: quotes and outer punctuation dropped, see, the, section and chapter left out, any case. */
export const mismatchWords = (text) =>
  text
    .replace(QUOTES, ' ')
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/^[\p{P}]+|[\p{P}]+$/gu, ''))
    .filter((w) => w !== '' && !FILLER.has(w))
    .join(' ');

// A doc's headings (lint-core.js headings) indexed once: by anchor, as links reach them, and by folded words, the first of each.
function indexOf(heads) {
  const byAnchor = new Map();
  const byWords = new Map();
  anchors(heads).forEach((anchor, i) => {
    const h = { text: heads[i].text, anchor, id: heads[i].id };
    if (!byAnchor.has(anchor)) byAnchor.set(anchor, h);
    const words = mismatchWords(h.text);
    if (words !== '' && !byWords.has(words)) byWords.set(words, h);
  });
  return { byAnchor, byWords };
}

/**
 * link-target-mismatch, when `on` (portable-doc.json lint.linkTargetMismatch): each link of `linked` (links() of the
 * doc) to #name of this doc or, through `targetOf(href)`, to a relative doc's #name (its blocks, or undefined when
 * that doc is not known; `headingsOf(blocks)` lists their headings as lint-core.js headings does), whose words, `mismatchWords` folded, are another heading's of that doc while being neither
 * the heading's it reaches nor its id. `heads` are the doc's own headings; `skip(link)` leaves a link out (vague
 * words, link-vague's). Each doc's headings are indexed once, so the pass is linear in the links.
 */
export function linkMismatchProblems(heads, linked, on, { targetOf, headingsOf, skip = () => false } = {}, show = String) {
  if (on !== true) return [];
  const own = indexOf(heads);
  const known = new Map();
  const indexFor = (href) => {
    if (href.startsWith('#')) return own;
    if (!isRelative(href) || typeof targetOf !== 'function') return null;
    const theirs = targetOf(href);
    if (!Array.isArray(theirs)) return null;
    if (!known.has(theirs)) known.set(theirs, indexOf(headingsOf(theirs)));
    return known.get(theirs);
  };
  const out = [];
  for (const l of linked) {
    const name = fragment(l.href);
    if (name === '' || skip(l)) continue;
    const words = mismatchWords(l.text);
    if (words === '') continue;
    const index = indexFor(l.href);
    const to = index?.byAnchor.get(name);
    // A #name no heading has is links --check's to report.
    if (!to || mismatchWords(to.text) === words || words === mismatchWords(to.anchor.replace(/[-_]+/g, ' ')) || (to.id && words === to.id.toLowerCase())) continue;
    const other = index.byWords.get(words);
    if (!other || other === to) continue;
    out.push({ rule: 'link-target-mismatch', path: l.path, message: `the link to ${show(l.href)} reads "${show(l.text.trim())}", the heading "${show(other.text)}", but goes to the heading "${show(to.text)}"; point it at #${show(other.anchor)} or give it words for "${show(to.text)}"` });
  }
  return out;
}
