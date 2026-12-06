// SPDX-License-Identifier: Apache-2.0
// table-wide and image-heavy: what reads fine on a desktop and breaks in email, chat and on a phone.
// No file access, so the playground bundles it: image-heavy weighs an image by `imageBytes(src)`,
// a data: image's decoded size unless the CLI gives the size of a local file (lint-image-file.js).

import { wordCount } from './doc-stats.js';

/** The most columns a table may have before table-wide flags it, unless told otherwise. */
export const MAX_COLUMNS = 7;
/** The most words a table cell may hold before table-wide flags it, unless told otherwise. */
export const MAX_CELL_WORDS = 60;
/** The most kilobytes an image may weigh before image-heavy flags it, unless told otherwise. */
export const MAX_IMAGE_KB = 500;
/** Each limit's portable-doc.json lint key, as [least, most]. */
export const LIMITS = { maxColumns: [3, 30], maxCellWords: [10, 1000], maxKB: [50, 20000], maxGifKB: [100, 50000], maxLines: [10, 2000], maxCalloutsPerSection: [1, 50], maxNoteWords: [10, 1000] };

// The keys limitsOf passes on: these limits, emphasis-overuse's lint.maxShare (lint-emphasis.js SHARE_RANGE), a fraction,
// id-style's lint.idStyle (lint-id-style.js), typography's lint.quotes and lint.dash (lint-typography.js), and section-empty's lint.sectionEmpty
// and code-long's lint.codeLong, true or false (code-long's lint.maxLines is one of LIMITS), and callout-overuse's lint.calloutOveruse,
// true or false, and lint.maxCalloutShare, a fraction (its lint.maxCalloutsPerSection is one of LIMITS), and chart-caption's
// lint.chartCaption, true or false, and list-sequence's lint.listSequence, true or false, and footnote-overuse's lint.footnoteOveruse,
// true or false, and lint.maxNotesPerHundredWords (lint-footnote-overuse.js PER_100_WORDS_RANGE; its lint.maxNoteWords is one of LIMITS), and
// heading-repeats-title's lint.headingRepeatsTitle, true or false, and future-tense's lint.futureTense, true or false, latin-abbreviations'
// lint.latinAbbreviations, true or false, and lint.latinKeep, a list, list-lead-in's lint.listLeadIn, true or false, and video-captions'
// lint.videoCaptions, true or false, contractions' lint.contractions, and alt-redundant's lint.altRedundant, true or false,
// with its lint.altRedundantAdd and lint.altRedundantRemove, lists of phrases, link-target-mismatch's lint.linkTargetMismatch, true or false, and
// image-format heading-form's lint.imageFormat, true or false (its lint.maxGifKB is one of LIMITS)headingForm,
// imperative, gerund or consistent, banned-words' lint.bannedWords, a list, equation-description's lint.equationDescription, true or false,
// and time-relative's lint.timeRelative, true or false, with its lint.timeRelativeAdd and lint.timeRelativeRemove, lists of words.
const LIMIT_KEYS = [...Object.keys(LIMITS), 'maxShare', 'idStyle', 'quotes', 'dash', 'sectionEmpty', 'codeLong', 'calloutOveruse', 'maxCalloutShare', 'chartCaption', 'listSequence', 'footnoteOveruse', 'maxNotesPerHundredWords', 'headingRepeatsTitle', 'futureTense', 'latinAbbreviations', 'latinKeep', 'listLeadIn', 'videoCaptions', 'contractions', 'altRedundant', 'altRedundantAdd', 'altRedundantRemove', 'linkTargetMismatch', 'imageFormat', 'headingForm', 'bannedWords', 'equationDescription', 'timeRelative', 'timeRelativeAdd', 'timeRelativeRemove'];

/** The limits set in `o` (portable-doc.json's lint section, or lint's options), unset ones left out; lint.maxShare, lint.idStyle, lint.quotes, lint.dash, lint.sectionEmpty, lint.codeLong, lint.calloutOveruse, lint.maxCalloutShare, lint.chartCaption, lint.listSequence, lint.footnoteOveruse, lint.maxNotesPerHundredWords, lint.headingRepeatsTitle, lint.futureTense, lint.latinAbbreviations, lint.latinKeep, lint.listLeadIn, lint.videoCaptions, lint.contractions, lint.altRedundant, lint.altRedundantAdd, lint.altRedundantRemove, lint.linkTargetMismatch, lint.imageFormat, lint.headingForm, lint.bannedWords, lint.equationDescription, lint.timeRelative, lint.timeRelativeAdd and lint.timeRelativeRemove too. */
export const limitsOf = (o) => Object.fromEntries(LIMIT_KEYS.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const cells = (row) => (isMap(row) && Array.isArray(row.cells) ? row.cells : Array.isArray(row) ? row : []);
// A cell's words, wherever they sit: a string, text nodes, a { text } or { content } cell, blocks.
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map(textOf).join(' ') : isMap(c) ? [c.value, c.text, c.children, c.content].map(textOf).join(' ') : '');

/** table-wide: each table under `byPath` (path to block) wider than `maxColumns`, and its first cell over `maxCellWords` words. */
export function tableWideProblems(byPath, maxColumns = MAX_COLUMNS, maxCellWords = MAX_CELL_WORDS) {
  const out = [];
  for (const [path, b] of byPath) {
    if (b.type !== 'table') continue;
    const rows = [b.head, b.header, b.columns, ...(Array.isArray(b.rows) ? b.rows : [])].map(cells);
    const columns = rows.reduce((most, r) => Math.max(most, r.length), 0);
    if (columns > maxColumns) out.push({ rule: 'table-wide', path, message: `the table has ${columns} columns, more than ${maxColumns}; on a phone or in email it scrolls sideways: split it into narrower tables or make it a list` });
    const long = rows.flat().map((c) => wordCount(textOf(c))).filter((n) => n > maxCellWords);
    if (long.length) out.push({ rule: 'table-wide', path, message: `${long.length === 1 ? 'a cell' : `${long.length} cells`} of the table ${long.length === 1 ? 'has' : 'have'} more than ${maxCellWords} words (${long[0]}); in email and chat it reads as a wall of text: move the words out of the table or make it a list` });
  }
  return out;
}

/** The src of an image or figure block `b`, or null. */
export const srcOf = (b) => ((b.type === 'image' || b.type === 'figure') && typeof b.src === 'string' && b.src !== '' ? b.src : null);

/** The bytes a data: address decodes to, or null for any other address. */
export function dataImageBytes(src) {
  if (!/^data:/i.test(src)) return null;
  const comma = src.indexOf(',');
  if (comma === -1) return null;
  const body = src.slice(comma + 1);
  if (/;base64$/i.test(src.slice(0, comma))) return Math.floor(body.replace(/[^A-Za-z0-9+/_-]/g, '').length * 3 / 4);
  return body.length - 2 * (body.match(/%[0-9a-f]{2}/gi) ?? []).length;
}

/** image-heavy: each image under `byPath` whose `imageBytes(src)` is over `maxKB` kilobytes; null bytes is not weighed. */
export function imageHeavyProblems(byPath, maxKB = MAX_IMAGE_KB, imageBytes = dataImageBytes, show = String) {
  const out = [];
  for (const [path, b] of byPath) {
    const src = srcOf(b);
    const bytes = src === null ? null : imageBytes(src);
    if (typeof bytes !== 'number' || bytes <= maxKB * 1024) continue;
    const name = /^data:/i.test(src) ? 'the data: image' : `the image ${show(src)}`;
    out.push({ rule: 'image-heavy', path, message: `${name} is ${Math.round(bytes / 1024)} KB, more than ${maxKB} KB, so every page and email that shows it loads slower; shrink it, or save it as WebP or JPEG` });
  }
  return out;
}
