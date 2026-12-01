// The example a link most likely meant when its #example=<id> names none: a typo, or an id
// renamed since the link was made. ways-in.js opens it with a "did you mean" status.

const MAX_EDITS = 2;

/** Levenshtein distance between `a` and `b`, or MAX_EDITS + 1 once it is sure to be more. */
function edits(a, b) {
  if (Math.abs(a.length - b.length) > MAX_EDITS) return MAX_EDITS + 1;
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

/** The name after an id's prefix: `callout` for `block-callout`, the id itself when it has none. */
const rest = (id) => id.slice(id.indexOf('-') + 1);

/**
 * The example in `examples` closest to `id`: the fewest edits, at most two, ties to the first in
 * menu order; else the first whose name is the same under another prefix (`code-callout` or
 * `callout` for `block-callout`); else null.
 */
export function closestExample(examples, id) {
  let best = null;
  let bestEdits = MAX_EDITS + 1;
  for (const example of examples) {
    const n = edits(id, example.id);
    if (n < bestEdits) [best, bestEdits] = [example, n];
  }
  return best ?? examples.find((example) => rest(example.id) === rest(id)) ?? null;
}
