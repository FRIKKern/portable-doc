// SPDX-License-Identifier: Apache-2.0
// A callout's tone, one table for every text writer: the seven tones and the word each is shown
// as, and the aliases import reads (warn is warning, tip is success). Readable Markdown, plain
// text, LaTeX, the man page, wikitext, email and chat show the same label for a tone, its title
// after it, so a warning with a title still reads as a warning.

import { str } from './util.js';

/** Each tone and its label. */
export const TONE_LABELS = Object.freeze({ info: 'Info', success: 'Success', warning: 'Warning', danger: 'Danger', neutral: 'Neutral', loss: 'Loss', peace: 'Peace' });

/** Each word a callout's tone may be written as, and the tone it is. */
export const TONE_ALIASES = Object.freeze({ note: 'info', important: 'info', tip: 'success', warn: 'warning', caution: 'danger', error: 'danger' });

/** A callout's tone: a tone, the tone an alias names, else info. */
export function calloutTone(tone) {
  const word = str(tone).trim().toLowerCase();
  return Object.hasOwn(TONE_LABELS, word) ? word : Object.hasOwn(TONE_ALIASES, word) ? TONE_ALIASES[word] : 'info';
}

/** The label a callout's tone is shown as. */
export const toneLabel = (tone) => TONE_LABELS[calloutTone(tone)];

/** A callout's lead: its tone's label, then its title when it has one ("Warning — Back up first"). */
export const calloutLabel = (tone, title) => (str(title).trim() === '' ? toneLabel(tone) : `${toneLabel(tone)} — ${str(title).trim()}`);
