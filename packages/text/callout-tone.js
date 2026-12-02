// SPDX-License-Identifier: Apache-2.0
// A callout's tone, the one table every text writer reads: each tone's label word (readable
// Markdown, plain text, LaTeX, man, wikitext, email and chat write it), its GitHub alert, and the
// aliases import takes for it (admonition-import.js). A tone it does not know is info.

/** Each tone's label and GitHub alert. */
export const TONE_TABLE = {
  info: { label: 'Info', github: 'NOTE' },
  success: { label: 'Success', github: 'TIP' },
  warning: { label: 'Warning', github: 'WARNING' },
  danger: { label: 'Danger', github: 'CAUTION' },
  neutral: { label: 'Neutral', github: 'NOTE' },
  loss: { label: 'Loss', github: 'CAUTION' },
  peace: { label: 'Peace', github: 'NOTE' },
};

/** Words that name a tone: a Markdown alert's or an admonition's type. */
export const TONE_ALIASES = { note: 'info', important: 'info', tip: 'success', warn: 'warning', caution: 'danger', error: 'danger' };

/** A callout's tone: its `tone` as written, or the tone an alias names, else info. */
export function calloutTone(tone) {
  const raw = typeof tone === 'string' ? tone.trim().toLowerCase() : '';
  if (Object.hasOwn(TONE_TABLE, raw)) return raw;
  return Object.hasOwn(TONE_ALIASES, raw) ? TONE_ALIASES[raw] : 'info';
}

/** A tone's label word: `Warning` for warning and warn. */
export const toneLabel = (tone) => TONE_TABLE[calloutTone(tone)].label;

/** A callout's head as text: its tone's label, then its title after `sep` when it has one. */
export function calloutHead(tone, title, sep = ' — ') {
  const t = typeof title === 'string' ? title.trim() : '';
  return t === '' ? toneLabel(tone) : `${toneLabel(tone)}${sep}${t}`;
}
