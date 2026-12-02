// SPDX-License-Identifier: Apache-2.0
// A callout's tone and the label every text writer shows for it: one table, so a warning reads as
// Warning in Markdown, plain text, LaTeX, a man page, email, chat and Confluence alike, and an
// alias (warn, tip, caution) as the tone it names. The React renderer draws the same seven tones.

import { nonblank, str } from './util.js';

/** Each tone, and its label. */
export const TONE_LABELS = Object.freeze({ info: 'Info', success: 'Success', warning: 'Warning', danger: 'Danger', neutral: 'Neutral', loss: 'Loss', peace: 'Peace' });

/** The other words a tone is written as (GitHub's alerts, the admonitions), and the tone each names. */
export const TONE_ALIASES = Object.freeze({ note: 'info', important: 'info', tip: 'success', warn: 'warning', caution: 'danger', error: 'danger' });

/** A callout's tone: a tone, the tone an alias names, else info. */
export function calloutTone(tone) {
  const raw = str(tone).trim();
  return Object.hasOwn(TONE_LABELS, raw) ? raw : Object.hasOwn(TONE_ALIASES, raw) ? TONE_ALIASES[raw] : 'info';
}

/**
 * What a callout's head shows: { tone, label, title }, its tone's label and its title. The title is
 * '' when the callout has none, or when it only says the label again.
 */
export function calloutHead(b) {
  const tone = calloutTone(b?.tone);
  const label = TONE_LABELS[tone];
  const title = nonblank(b?.title);
  return { tone, label, title: title.toLowerCase() === label.toLowerCase() ? '' : title };
}

/** The head as one line of text: `Warning — Back up first`, or `Warning` with no title. */
export const headText = ({ label, title }) => (title ? `${label} — ${title}` : label);
