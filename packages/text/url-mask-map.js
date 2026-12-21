// SPDX-License-Identifier: Apache-2.0
// Internal protected renderer. One call per occurrence. No access to original
// bytes, only the previous output and half-open UTF-16 coordinates.
export class MaskingRefused extends Error {
  constructor(code) {
    super('URL masking could not finish');
    this.name = 'MaskingRefused';
    this.code = code;
  }
}

function check(ok) {
  if (!ok) throw new MaskingRefused('masking_boundary');
}
function limit(ok) {
  if (!ok) throw new MaskingRefused('masking_limit');
}
const natural = n => Number.isSafeInteger(n) && n >= 0;
const list = rows => { check(Array.isArray(rows)); return rows; };
function span(row, size) {
  check(Array.isArray(row) && natural(row[0]) && natural(row[1]) && row[0] < row[1] && row[1] <= size);
}

// Each layer lists ordered input runs. [a,b] copies one to one. [a,b,n]
// decodes one indivisible unit to n code units. Gaps are syntax. The first
// layer declares exclusive ownership in source space, later ones are local.
function project(token, id, owners, wanted, spend) {
  check(token && typeof token === 'object');
  const layers = list(token.layers);
  limit(layers.length <= 32);
  check(layers.length > 0);
  spend(layers.length);
  const lengths = [owners.length];
  for (const layer of layers) {
    let end = 0, length = 0;
    check(list(layer).length > 0);
    spend(layer.length);
    for (const run of layer) {
      span(run, lengths.at(-1));
      const [a, b, width = b - a] = run;
      check((run.length === 2 || (run.length === 3 && natural(run[2]))) && a >= end && width > 0);
      spend(width);
      if (lengths.length === 1) {
        spend(b - a);
        for (let i = a; i < b; i++) {
          check(!owners[i]);
          owners[i] = id;
        }
      }
      end = b;
      length += width;
    }
    lengths.push(length);
  }
  // Difference counts combine overlapping matches without rescanning them.
  let ranges = list(token.matches);
  for (let layer = layers.length - 1; layer >= 0; layer--) {
    const length = lengths[layer + 1];
    spend(length + ranges.length);
    const changes = new Int32Array(length + 1);
    const edges = new Uint8Array(length + 1);
    // A later decoding step cannot cut a previous escape in half, even
    // if the detector ultimately ignored that part of the token.
    for (const [a, b] of layers[layer + 1] ?? []) edges[a] = edges[b] = 1;
    for (const row of ranges) {
      span(row, length);
      check(row.length === 2);
      const [a, b] = row;
      changes[a]++;
      changes[b]--;
      edges[a] = edges[b] = 1;
    }
    ranges = [];
    let at = 0, active = 0;
    for (const run of layers[layer]) {
      const [a, b, width = b - a] = run;
      for (let j = 0; j < width; j++, at++) {
        check(run.length === 2 || !j || !edges[at]);
        active += changes[at];
        if (!active || (run.length === 3 && j)) continue;
        const left = run.length === 3 ? a : a + j;
        const right = run.length === 3 ? b : left + 1;
        if (ranges.at(-1)?.[1] === left) ranges.at(-1)[1] = right;
        else ranges.push([left, right]);
      }
    }
  }
  for (const [a, b] of ranges) wanted.fill(id, a, b);
}

// A piece consumes source and protected-output lengths, in order. 'unit'
// covers a transformed escape or rename. 'omit' fixes an existing omission
// or cut, 'insert' is opaque generated text. Neither can be unhidden.
export function renderProtected(trace, tokens, work = 16_000_000) {
  check(trace && natural(trace.size) && typeof trace.shown === 'string' && natural(work));
  const { size, shown, pieces, marker = '(hidden)' } = trace;
  check(marker === '(hidden)' || marker === '[redacted secret]');
  const spend = n => limit((work -= n) >= 0);
  limit(work <= 16_000_000 && size <= 2_000_000 && shown.length <= 2_000_000);
  spend(size + shown.length + list(pieces).length + list(tokens).length);
  const owners = new Uint32Array(size), wanted = new Uint32Array(size);
  for (let i = 0; i < tokens.length; i++) project(tokens[i], i + 1, owners, wanted, spend);

  const out = [], hidden = [], added = [], omitted = [];
  let source = 0, pos = 0, written = 0, last;
  function write(text) {
    spend(text.length);
    limit((written += text.length) <= 2_000_000);
    out.push(text);
    last = undefined;
  }
  function mask(a, b, id, old) {
    if (!old) {
      check(id > 0);
      for (let i = a; i < b; i++) check(owners[i] === id && wanted[i] === id);
      added.push([a, b, id]);
    }
    // Extend a single old marker only within its token. Never collapse
    // two existing markers, nor treat a literal marker as generated.
    if (id && last?.id === id && !(old && last.old)) {
      hidden.at(-1)[1] = b;
      last.old ||= old;
    } else {
      write(marker);
      hidden.push([a, b]);
      last = { id, old };
    }
  }
  for (const piece of pieces) {
    check(Array.isArray(piece) && piece.length === 3);
    const [kind, n, m] = piece;
    check(natural(n) && natural(m) && n + m > 0);
    const end = source + n, stop = pos + m;
    check(end <= size && stop <= shown.length);
    if (kind === 'mask') {
      check(n && shown.slice(pos, stop) === marker);
      let id = owners[source];
      for (let i = source + 1; i < end; i++) if (owners[i] !== id) id = 0;
      // A legacy crossing can end inside the last candidate. Present
      // its covered tail with the existing marker, keeping the exact
      // additions (and their one owner each) separate in added[].
      if (trace.joinTail && !id && wanted[end - 1] === wanted[end]) id = wanted[end - 1];
      mask(source, end, id, true);
    } else if (kind === 'omit') {
      check(!m);
      omitted.push([source, end]);
      last = undefined;
    } else if (kind === 'insert') {
      check(!n);
      write(shown.slice(pos, stop));
    } else {
      check((kind === 'copy' && n === m) || (kind === 'unit' && n && m));
      for (let a = source; a < end;) {
        const id = wanted[a];
        let b = a + 1;
        while (b < end && wanted[b] === id) b++;
        if (kind === 'unit') check(b === end);
        if (id) mask(a, b, id, false);
        else write(kind === 'unit' ? shown.slice(pos, stop) : shown.slice(pos + a - source, pos + b - source));
        a = b;
      }
    }
    source = end;
    pos = stop;
  }
  check(source === size && pos === shown.length);
  return { shown: out.join(''), hidden, added, omitted };
}
