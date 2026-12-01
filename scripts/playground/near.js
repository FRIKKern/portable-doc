// The example a link most likely meant when its #example=<id> names none: links in docs pages and
// messages outlive renames and typos, and a near miss should land on the example, not the tour.

/** Levenshtein distance between `a` and `b`, one row at a time. */
export function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

const MAX_EDITS = 2;
const rest = (id) => id.slice(id.indexOf('-') + 1);

/**
 * The example in `examples` whose id is closest to `id`: the fewest edits, at most two, ties
 * to the first in menu order; else the first with the same name under another prefix
 * (`callout` or `code-callout` for `block-callout`); else undefined.
 */
export function closestExample(examples, id) {
  let best;
  let bestEdits = MAX_EDITS + 1;
  for (const example of examples) {
    // Ids further apart in length than the edits allowed cannot be close; this also keeps a huge hash cheap.
    if (Math.abs(example.id.length - id.length) > MAX_EDITS) continue;
    const edits = editDistance(example.id, id);
    if (edits < bestEdits) [best, bestEdits] = [example, edits];
  }
  if (best || !id) return best;
  return examples.find((example) => example.id.includes('-') && (rest(example.id) === id || rest(example.id) === rest(id)));
}
