// SPDX-License-Identifier: Apache-2.0
// A route's stats as the text writers show them: sport, distance, duration and elevation, each a
// label and a value. A string is written as given, as the renderer shows it; a number is read as
// metres or seconds and written with its unit, its separators those of the doc's language. A blank
// value is left out. The polyline is never read: a summary carries no track and fetches nothing.

import { isMap } from './util.js';

/** A number in `lang`'s digits, at most `max` digits after the point; '' when it is not finite. */
function local(n, lang, max) {
  if (!Number.isFinite(n)) return '';
  let f;
  try {
    f = new Intl.NumberFormat(lang, { maximumFractionDigits: max });
  } catch {
    f = new Intl.NumberFormat('en', { maximumFractionDigits: max });
  }
  return f.format(n);
}

const UNITS = {
  sport: (n, lang) => local(n, lang, 20),
  // Metres: under a kilometre in whole metres, else kilometres to one place.
  distance: (n, lang) => (Math.abs(n) < 1000 ? `${local(Math.round(n), lang, 0)} m` : `${local(n / 1000, lang, 1)} km`),
  // Seconds: under a minute in seconds, under an hour in minutes, else hours and minutes.
  duration: (n, lang) => {
    if (n < 60) return `${local(Math.round(n), lang, 0)} s`;
    const min = Math.round(n / 60);
    if (min < 60) return `${local(min, lang, 0)} min`;
    const rest = min % 60;
    return `${local(Math.floor(min / 60), lang, 0)} h${rest ? ` ${local(rest, lang, 0)} min` : ''}`;
  },
  // Metres climbed.
  elevation: (n, lang) => `${local(Math.round(n), lang, 0)} m climb`,
};

const FIELDS = [
  ['sport', 'Sport'],
  ['distance', 'Distance'],
  ['duration', 'Duration'],
  ['elevation', 'Elevation'],
];

/** The language a doc names in meta.lang, else English: never the host's own. */
export const docLang = (doc) => (isMap(doc) && isMap(doc.meta) && typeof doc.meta.lang === 'string' && doc.meta.lang.trim() !== '' ? doc.meta.lang.trim() : 'en');

/**
 * A route block's stats, in order: [label, value] for each that has a value.
 * @param {Record<string, unknown>} b
 * @param {string} [lang]
 * @returns {Array<[string, string]>}
 */
export function routeStats(b, lang = 'en') {
  const out = [];
  for (const [key, label] of FIELDS) {
    const v = isMap(b) ? b[key] : undefined;
    const shown = typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? UNITS[key](v, lang) : '';
    if (shown !== '') out.push([label, shown]);
  }
  return out;
}

/** A route block's caption, trimmed. */
export const routeCaption = (b) => (isMap(b) && typeof b.caption === 'string' ? b.caption.trim() : '');
