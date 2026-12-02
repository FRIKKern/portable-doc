// SPDX-License-Identifier: Apache-2.0
// A callout's tone, the one table every text writer reads: its label (readable Markdown, plain
// text, LaTeX, man, email and chat), its GitHub alert, its MkDocs and Docusaurus admonition, its
// Confluence panel (note is Confluence's yellow caution, warning its red one) and its Slack emoji.
// A tone is one of the seven, or an alias of one, read in any case; anything else is info.

import { nonblank, str } from './util.js';

export const TONE_FORMS = Object.freeze({
  info: { label: 'Info', github: 'NOTE', admonition: 'note', panel: 'info', emoji: 'ℹ️' },
  success: { label: 'Success', github: 'TIP', admonition: 'tip', panel: 'tip', emoji: '✅' },
  warning: { label: 'Warning', github: 'WARNING', admonition: 'warning', panel: 'note', emoji: '⚠️' },
  danger: { label: 'Danger', github: 'CAUTION', admonition: 'danger', panel: 'warning', emoji: '⛔' },
  neutral: { label: 'Neutral', github: 'NOTE', admonition: 'note', panel: 'info', emoji: '📝' },
  loss: { label: 'Loss', github: 'CAUTION', admonition: 'danger', panel: 'warning', emoji: '🔻' },
  peace: { label: 'Peace', github: 'NOTE', admonition: 'note', panel: 'info', emoji: '🕊️' },
});

/** The words other formats name a tone by: GitHub's and the admonitions' types. */
export const TONE_ALIASES = Object.freeze({ note: 'info', important: 'info', tip: 'success', warn: 'warning', caution: 'danger', error: 'danger' });

/** A callout's tone: one of TONE_FORMS' keys. */
export function calloutTone(raw) {
  const word = str(raw).trim().toLowerCase();
  return Object.hasOwn(TONE_FORMS, word) ? word : Object.hasOwn(TONE_ALIASES, word) ? TONE_ALIASES[word] : 'info';
}

/** A callout's forms, from TONE_FORMS by its tone. */
export const toneForm = (b) => TONE_FORMS[calloutTone(b?.tone)];

/**
 * The words that lead a callout: its tone's label, then its title after `sep` when it has one
 * (`Warning — Back up first`), so a titled callout still says what kind it is.
 */
export function calloutHead(b, sep = ' — ') {
  const title = nonblank(b?.title);
  return title === '' ? toneForm(b).label : `${toneForm(b).label}${sep}${title}`;
}
