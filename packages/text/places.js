// SPDX-License-Identifier: Apache-2.0
// Places: what an importer hides is told as places in the text as it is written, and the text is written once, at the end.
//
//   text ──► step ──► places ─┐
//        └─► step ──► places ─┴──► joined ──► put: the text, with a mark in each place
//
// A place is { start, end, write }: what stands there from `start` to `end` is written as `write`, (hidden) if not said. A
// list of them is in order, and none overlaps the next. One may be empty: a mark is put in there. What no place covers
// stays as it is, letter for letter.

const MARK = '(hidden)';

/** `text` with each of `places` written, and `marks`: where each mark stands there, and its place. */
export function put(text, places) {
  const marks = [];
  let out = '';
  let at = 0;
  for (const { start, end, write = MARK } of places) {
    out += text.slice(at, start);
    marks.push({ from: out.length, to: out.length + write.length, start, end });
    out += write;
    at = end;
  }
  return { out: out + text.slice(at), marks };
}

/** `found`, places in the text put() gave, as places in the text it was given: one that touches a mark takes it whole. */
export function back(marks, found) {
  let i = 0;
  let moved = 0; // how much longer the given text is, up to here
  const place = (p, isEnd) => {
    for (; i < marks.length && (marks[i].to < p || (marks[i].to === p && !isEnd)); i++) moved = marks[i].end - marks[i].to;
    const mark = marks[i];
    return mark && mark.from < p + (isEnd ? 0 : 1) ? (isEnd ? mark.end : mark.start) : p + moved;
  };
  return found.map(({ start, end, ...more }) => ({ ...more, start: place(start, false), end: place(end, true) }));
}

/**
 * Two lists of places as one. Those that overlap become one place over both, with the mark of the one that holds the other;
 * of two that are the same, or begin apart, the mark of `first` or of the one that begins first.
 */
export function joined(first, second) {
  const all = [];
  for (let i = 0, j = 0; i < first.length || j < second.length; ) {
    const [a, b] = [first[i], second[j]];
    const next = !b || (a && (a.start < b.start || (a.start === b.start && a.end >= b.end))) ? first[i++] : second[j++];
    const last = all.at(-1);
    if (last && (next.start < last.end || (next.start === last.start && next.end === last.end))) last.end = Math.max(last.end, next.end);
    else all.push({ ...next });
  }
  return all;
}

/**
 * `places` of `text`, and those the next step `find` gives in the text as they leave it, all as places in `text`: what one
 * step after the other has written, in one go. The later step's mark stands where both have one.
 */
export function andThen(text, places, find) {
  if (!places.length) return find(text);
  const { out, marks } = put(text, places);
  return joined(back(marks, find(out)), places);
}

/** `places`, of a text that stands `by` further on in another. */
export const moved = (places, by) => places.map((place) => ({ ...place, start: place.start + by, end: place.end + by }));

/** `places` of a text as those of each of its `pieces`, [start, end] in order: one that stands over several is in each, none in an empty one. */
export function apart(places, pieces) {
  let i = 0;
  return pieces.map(([from, to]) => {
    while (i < places.length && places[i].end <= from) i++;
    const own = [];
    for (let k = i; from < to && k < places.length && places[k].start < to; k++) own.push({ ...places[k], start: Math.max(places[k].start, from) - from, end: Math.min(places[k].end, to) - from });
    return own;
  });
}

/** Where the values stand among the name=value pairs of `text` for which isSecret(name, value) says so; `sign` parts them. */
export function pairPlaces(text, isSecret, write, sign = '&') {
  const places = [];
  let at = 0;
  for (const part of text.split(sign)) {
    const is = part.indexOf('=');
    if (is !== -1 && isSecret(part.slice(0, is), part.slice(is + 1))) places.push({ start: at + is + 1, end: at + part.length, write });
    at += part.length + 1;
  }
  return places;
}
