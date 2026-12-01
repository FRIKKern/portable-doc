// Which menu example a `#example=<id>` link most likely meant when no example has that id: a
// typo, or an example renamed since the link was made. opening() in ways-in.js enters it and
// says "did you mean".

const MOST = 2;

/** The Levenshtein distance between `a` and `b`: single-character inserts, deletes and swaps. */
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

// The name after the first prefix: callout for block-callout, note-text for old-note-text.
const name = (id) => id.slice(id.indexOf('-') + 1);

/**
 * The example in `examples` whose id is nearest `id`: within MOST edits (ties go to the first in
 * menu order), else the first whose name matches `id`'s with another prefix or none, else null.
 */
export function closestExample(examples, id) {
  let best = null;
  let bestDistance = MOST + 1;
  for (const example of examples) {
    // A length gap over MOST is already too far, and skipping it keeps a long hash cheap.
    if (Math.abs(example.id.length - id.length) > MOST) continue;
    const d = distance(example.id, id);
    if (d < bestDistance) [best, bestDistance] = [example, d];
  }
  if (best) return best;
  const wanted = name(id);
  return (id && examples.find((example) => name(example.id) === id || (wanted && name(example.id) === wanted))) || null;
}
