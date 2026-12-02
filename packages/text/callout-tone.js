// SPDX-License-Identifier: Apache-2.0
// A callout's tone and the label each writer shows for it: one table, so a tone is the same word
// in readable Markdown, plain text, LaTeX, the man page, wikitext, email and chat. The seven tones
// are the renderer's (React's calloutToneClass); each alias is an admonition name import reads as
// one of them, and admonition-import.js reads this table. Any other tone is info.

import { capitalize, nonblank, str } from './util.js';

export const CALLOUT_TONES = Object.freeze(['info', 'success', 'warning', 'danger', 'neutral', 'loss', 'peace']);
export const TONE_ALIASES = Object.freeze({ note: 'info', important: 'info', tip: 'success', warn: 'warning', caution: 'danger', error: 'danger' });
// Each tone's label is its name, as the HTML's collapsed summary says it.
const LABELS = Object.freeze(Object.fromEntries(CALLOUT_TONES.map((t) => [t, capitalize(t)])));

/** A callout's tone, one of CALLOUT_TONES: an alias as its tone, anything else info. */
export function toneOf(raw) {
  const t = str(raw).trim().toLowerCase();
  return CALLOUT_TONES.includes(t) ? t : Object.hasOwn(TONE_ALIASES, t) ? TONE_ALIASES[t] : 'info';
}

/** The tone's label: `Warning` for warning and warn. */
export const toneLabel = (raw) => LABELS[toneOf(raw)];

/** The label a callout opens with: the tone's, then its title after a dash (`Warning — Back up first`). */
export function calloutLabel(b) {
  const title = nonblank(b?.title);
  return title === '' ? toneLabel(b?.tone) : `${toneLabel(b?.tone)} — ${title}`;
}
