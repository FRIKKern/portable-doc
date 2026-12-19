// SPDX-License-Identifier: Apache-2.0
// Each pass reports ordered half-open spans. Keep offsets in the original text
// even when an existing check needs to see the output of a previous check.
const HIDDEN = '(hidden)';

export function union(left, right) {
  if (!left.length) return right;
  if (!right.length) return left;
  const out = [];
  for (let a = 0, b = 0; a < left.length || b < right.length; ) {
    const next = b >= right.length || (a < left.length && left[a].start <= right[b].start) ? left[a++] : right[b++];
    const last = out.at(-1);
    if (last && (next.start < last.end || next.start === last.start)) last.end = Math.max(last.end, next.end);
    else out.push({ ...next });
  }
  return out;
}

export function mask(text, spans) {
  let out = '';
  let at = 0;
  for (const { start, end } of spans) {
    out += text.slice(at, start) + HIDDEN;
    at = end;
  }
  return spans.length ? out + text.slice(at) : text;
}

// Walk both ordered lists once. An endpoint within an existing placeholder
// maps outwards to its original edge, so even a partial match retains coverage.
function originalOffsets(previous, added) {
  let index = 0;
  let shift = 0;
  function offset(pos, isEnd) {
    while (index < previous.length) {
      const { start, end } = previous[index];
      const marker = start - shift;
      if (pos <= marker) break;
      if (pos < marker + HIDDEN.length) return isEnd ? end : start;
      shift += end - start - HIDDEN.length;
      index++;
    }
    return pos + shift;
  }
  return added.map(({ start, end }) => ({ start: offset(start, false), end: offset(end, true) }));
}

export function stages(text, passes) {
  let spans = [];
  for (const detect of passes) {
    const added = detect(mask(text, spans));
    if (added.length) spans = union(spans, originalOffsets(spans, added));
  }
  return spans;
}
