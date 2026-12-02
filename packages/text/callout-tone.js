// SPDX-License-Identifier: Apache-2.0
// A callout's tone and the label each text writer shows for it: the one table, so success is
// Success in readable Markdown, plain text, LaTeX, the man page, wikitext, email and chat alike.
// An admonition name a callout may carry (note, tip, warn, caution, …) is its tone's alias; any
// other tone, or none, is info.

/** Each tone the format names, and its label. */
export const TONE_LABELS = Object.freeze({ info: 'Info', success: 'Success', warning: 'Warning', danger: 'Danger', neutral: 'Neutral', loss: 'Loss', peace: 'Peace' });

/** The admonition names a callout's tone may be written as, and the tone each is. */
export const TONE_ALIASES = Object.freeze({ note: 'info', important: 'info', tip: 'success', hint: 'success', warn: 'warning', caution: 'danger', error: 'danger' });

/** The tone a callout's `tone` field is: one of TONE_LABELS' keys. */
export function calloutTone(tone) {
  const t = typeof tone === 'string' ? tone.trim().toLowerCase() : '';
  if (Object.hasOwn(TONE_LABELS, t)) return t;
  return Object.hasOwn(TONE_ALIASES, t) ? TONE_ALIASES[t] : 'info';
}

/** The label a writer shows for a callout's `tone` field. */
export const toneLabel = (tone) => TONE_LABELS[calloutTone(tone)];
