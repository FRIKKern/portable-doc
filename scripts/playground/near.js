// The example a link probably meant when its #example= id names none: a typo, or an example
// renamed since the link was made.

const MOST = 2;

/** Levenshtein distance between `a` and `b`, or MOST + 1 once it is sure to be over MOST. */
function distance(a, b) {
  if (Math.abs(a.length - b.length) > MOST) return MOST + 1;
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...next) > MOST) return MOST + 1;
    row = next;
  }
  return row[b.length];
}

// An id without its prefix: block-callout and code-callout are both callout.
const stem = (id) => id.slice(id.indexOf('-') + 1);

/**
 * The example in `examples` whose id is closest to `id`: the nearest within an edit distance of 2,
 * else the first with the same name under another prefix (or none), else null. Ties go to the
 * first in menu order.
 */
export function closestExample(examples, id) {
  let best = null;
  let least = MOST + 1;
  for (const example of examples) {
    const d = distance(id, example.id);
    if (d < least) [best, least] = [example, d];
  }
  return best ?? examples.find((example) => stem(example.id) === stem(id)) ?? null;
}
