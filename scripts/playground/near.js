// The example a link most likely meant when its #example=<id> names none: a typo, or an example
// renamed since the link was made. ways-in.js opens it with a 'did you mean' status.

/** Edit distance between `a` and `b`: inserts, deletes and swaps of one character each count 1. */
export function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

const MAX_DISTANCE = 2;
const rest = (id) => id.slice(id.indexOf('-') + 1);

/**
 * The example in `examples` whose id is nearest `id`: the least edit distance, at most 2, ties
 * to the first in menu order; else the first whose id is `id` with another prefix (`callout` or
 * `code-callout` for `block-callout`); else undefined.
 */
export function closestExample(examples, id) {
  let best;
  let bestDistance = MAX_DISTANCE + 1;
  for (const example of examples) {
    const d = distance(example.id, id);
    if (d < bestDistance) [best, bestDistance] = [example, d];
  }
  return best ?? examples.find((example) => rest(example.id) === rest(id));
}
