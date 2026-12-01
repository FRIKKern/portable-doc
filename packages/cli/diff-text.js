// SPDX-License-Identifier: Apache-2.0
// `diff --text`: two texts compared line by line (a plain longest common subsequence) and printed
// as a unified diff, as `diff -u` prints it: ---/+++ headers, @@ hunks with three lines of context.

/** The most lines a side may have; the table below grows with the product of the two sides. */
export const MAX_LINES = 20000;
const CONTEXT = 3;

/** A text as its lines: a last newline ends the last line, it does not open an empty one. */
export const linesOf = (text) => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

/**
 * The edit from aLines to bLines as [{ op: '=' | '-' | '+', text }], removals before additions
 * within each change. Iterative; a side longer than MAX_LINES throws a RangeError.
 */
export function lineDiff(aLines, bLines) {
  if (aLines.length > MAX_LINES || bLines.length > MAX_LINES) throw new RangeError(`more than ${MAX_LINES} lines`);
  // Lines the two sides share at the start and the end need no table.
  let start = 0;
  while (start < aLines.length && start < bLines.length && aLines[start] === bLines[start]) start++;
  let endA = aLines.length;
  let endB = bLines.length;
  while (endA > start && endB > start && aLines[endA - 1] === bLines[endB - 1]) endA--, endB--;
  // Each line as a number, so the table compares numbers.
  const ids = new Map();
  const idOf = (line) => (ids.has(line) ? ids.get(line) : (ids.set(line, ids.size), ids.size - 1));
  const a = Int32Array.from(aLines.slice(start, endA), idOf);
  const b = Int32Array.from(bLines.slice(start, endB), idOf);
  const n = a.length;
  const m = b.length;
  // Lengths of the common subsequence of a[i..] and b[j..], one row at a time, from the end; one bit
  // per cell keeps the way back: set when dropping a[i] keeps at least as long a subsequence as dropping b[j].
  const down = new Uint8Array(Math.ceil((n * m) / 8));
  let below = new Int32Array(m + 1);
  let row = new Int32Array(m + 1);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) row[j] = below[j + 1] + 1;
      else if (below[j] >= row[j + 1]) (row[j] = below[j]), (down[(i * m + j) >> 3] |= 1 << ((i * m + j) & 7));
      else row[j] = row[j + 1];
    }
    [below, row] = [row, below];
  }
  const out = [];
  for (let k = 0; k < start; k++) out.push({ op: '=', text: aLines[k] });
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) out.push({ op: '=', text: aLines[start + i++] }), j++;
    else if (j === m || (i < n && down[(i * m + j) >> 3] & (1 << ((i * m + j) & 7)))) out.push({ op: '-', text: aLines[start + i++] });
    else out.push({ op: '+', text: bLines[start + j++] });
  }
  for (let k = endA; k < aLines.length; k++) out.push({ op: '=', text: aLines[k] });
  return out;
}

// A hunk side as diff -u writes it: "start,count", "start" for one line, the line before for none.
const range = (at, count) => (count === 1 ? `${at + 1}` : `${count === 0 ? at : at + 1},${count}`);

/**
 * The ops as unified diff lines (no trailing newline), or [] when nothing changed.
 * paint(op, text) colors a line: '-' and '+' for changed lines, '>' for a hunk header.
 */
export function unified(ops, from, to, paint = (op, text) => text) {
  const changes = [];
  ops.forEach((o, k) => o.op !== '=' && changes.push(k));
  if (!changes.length) return [];
  // Where each op stands in a and in b.
  const atA = new Int32Array(ops.length + 1);
  const atB = new Int32Array(ops.length + 1);
  ops.forEach((o, k) => ((atA[k + 1] = atA[k] + (o.op === '+' ? 0 : 1)), (atB[k + 1] = atB[k] + (o.op === '-' ? 0 : 1))));
  const lines = [`--- ${from}`, `+++ ${to}`];
  let c = 0;
  while (c < changes.length) {
    // Changes closer than twice the context share a hunk.
    let last = c;
    while (last + 1 < changes.length && changes[last + 1] - changes[last] <= CONTEXT * 2 + 1) last++;
    const first = Math.max(0, changes[c] - CONTEXT);
    const end = Math.min(ops.length, changes[last] + CONTEXT + 1);
    lines.push(paint('>', `@@ -${range(atA[first], atA[end] - atA[first])} +${range(atB[first], atB[end] - atB[first])} @@`));
    for (let k = first; k < end; k++) {
      const o = ops[k];
      lines.push(o.op === '=' ? ` ${o.text}` : paint(o.op, `${o.op}${o.text}`));
    }
    c = last + 1;
  }
  return lines;
}
