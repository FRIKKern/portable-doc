// The example a mistyped or renamed #example= link probably meant, for the "did you mean" the
// page says instead of dropping the reader on the tour.

const MAX_EDITS = 2;

/** Edits (insert, delete, replace one character) from `a` to `b`, or MAX_EDITS + 1 once past MAX_EDITS. */
function edits(a, b) {
  if (Math.abs(a.length - b.length) > MAX_EDITS) return MAX_EDITS + 1;
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...next) > MAX_EDITS) return MAX_EDITS + 1;
    row = next;
  }
  return row[b.length];
}

/** The part of an id after its prefix (`block-callout` → `callout`), or null for an id with none. */
const nameOf = (id) => (id.includes('-') ? id.slice(id.indexOf('-') + 1) : null);

/**
 * The example whose id is closest to `id`: at most MAX_EDITS edits away, else the same name
 * under another prefix (`code-heading` for `block-heading`); fewer edits first, ties to the
 * first in menu order. null when none is close.
 */
export function closestExample(examples, id) {
  const name = nameOf(id);
  let best = null;
  let bestScore = Infinity;
  for (const example of examples) {
    const d = edits(id, example.id);
    const score = d <= MAX_EDITS ? d : name && nameOf(example.id) === name ? MAX_EDITS + 1 : Infinity;
    if (score < bestScore) [best, bestScore] = [example, score];
  }
  return best;
}
