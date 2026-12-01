// The example a playground link probably meant when its #example=<id> names none: a link made
// before an example was renamed, or a typo in a docs page or a message.

/** Levenshtein distance between `a` and `b`, or Infinity once it is sure to pass `most`. */
function distance(a, b, most) {
  if (Math.abs(a.length - b.length) > most) return Infinity;
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...next) > most) return Infinity;
    row = next;
  }
  return row[b.length];
}

const rest = (id) => id.slice(id.indexOf('-') + 1);

/**
 * The example in `examples` whose id is nearest `id`: within an edit distance of 2 (ties go to
 * the first in menu order), else the one with the same name under another prefix (mistake-x for
 * code-x), else null.
 */
export function closestExample(examples, id) {
  let best = null;
  let bestDistance = 3;
  for (const example of examples) {
    const d = distance(id, example.id, bestDistance - 1);
    if (d < bestDistance) [best, bestDistance] = [example, d];
  }
  if (best) return best;
  const name = id.includes('-') ? rest(id) : '';
  return (name && examples.find((example) => example.id.includes('-') && rest(example.id) === name)) || null;
}
