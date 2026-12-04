// The words a doc does hold nearest to words a find found nowhere, so a typo is caught in one call.
import { distance } from './explain-words.js';

export const MAX_NEAR = 3;
const MAX_TERM = 100;
const WORD = /[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu;

/** Each word of `text`, lowercased, and each two adjacent words joined by one space. */
function terms(text, size) {
  const words = text.toLowerCase().match(WORD) ?? [];
  if (size === 1) return words;
  return words.slice(1).map((word, i) => `${words[i]} ${word}`);
}

/**
 * Up to MAX_NEAR words (or two-word phrases, when `needle` is two words) of the folded block `texts`
 * within 2 edits of the folded `needle`, or sharing its first 4 letters, closest first, then first seen.
 */
export function nearWords(texts, needle) {
  const asked = needle.toLowerCase();
  const size = asked.split(' ').length;
  if (size > 2 || asked.length > MAX_TERM) return [];
  const best = [];
  const seen = new Set();
  for (const text of texts) {
    for (const term of terms(text, size)) {
      if (seen.has(term) || term === asked || term.length > MAX_TERM) continue;
      seen.add(term);
      const d = distance(asked, term);
      const close = (d <= 2 && d < asked.length) || (asked.length >= 4 && term.startsWith(asked.slice(0, 4)));
      if (!close) continue;
      let at = best.length;
      while (at > 0 && best[at - 1].d > d) at--;
      if (at < MAX_NEAR) best.splice(at, 0, { term, d });
      if (best.length > MAX_NEAR) best.pop();
    }
  }
  return best.map((b) => b.term);
}
