// SPDX-License-Identifier: Apache-2.0
// A callout's tone and its label: the one table every text writer reads, so a tone and each alias
// of it is the same word in Markdown, plain text, LaTeX, email, chat, man pages and wikitext.
// The import reads a marker's word through the same aliases (admonition-import.js toneOf).

import { nonblank, str } from './util.js';

/** The tones a callout names, each written as its label. */
export const TONE_LABELS = Object.freeze({ info: 'Info', success: 'Success', warning: 'Warning', danger: 'Danger', neutral: 'Neutral', loss: 'Loss', peace: 'Peace' });
/** Other words for a tone, as Markdown alerts and admonitions spell them. */
export const TONE_ALIASES = Object.freeze({ note: 'info', important: 'info', tip: 'success', warn: 'warning', caution: 'danger', error: 'danger' });

/** A callout's tone: a tone or an alias of one, in any case, else info. */
export function calloutTone(tone) {
  const word = str(tone).trim().toLowerCase();
  return Object.hasOwn(TONE_LABELS, word) ? word : Object.hasOwn(TONE_ALIASES, word) ? TONE_ALIASES[word] : 'info';
}

/** A tone's label: Warning for warning and warn alike. */
export const toneLabel = (tone) => TONE_LABELS[calloutTone(tone)];

/** What leads a callout: its tone's label, and its title after a dash when it has one (Warning — Back up first). */
export function calloutLabel(b) {
  const title = nonblank(b?.title).replace(/\s+/g, ' ').trim();
  return title ? `${toneLabel(b.tone)} — ${title}` : toneLabel(b?.tone);
}
