// SPDX-License-Identifier: Apache-2.0
// A callout's tone, as every text writer shows it: one table, so a tone has one label in plain
// text, Markdown, LaTeX, a man page, email and chat, and one GitHub alert, admonition type and
// Confluence panel. The seven tones are the React renderer's; a stored alias (tip, caution, ...)
// is read as the tone import gives it (admonition-import.js), anything else as info.

import { nonblank, str } from './util.js';

/** Each tone: its label, its GitHub alert, its MkDocs or Docusaurus admonition type and its Confluence panel macro. */
export const CALLOUT_TONES = Object.freeze({
  info: Object.freeze({ label: 'Info', github: 'NOTE', admonition: 'note', panel: 'info' }),
  success: Object.freeze({ label: 'Success', github: 'TIP', admonition: 'tip', panel: 'tip' }),
  // Confluence's note panel is its yellow caution, its warning panel the red one.
  warning: Object.freeze({ label: 'Warning', github: 'WARNING', admonition: 'warning', panel: 'note' }),
  danger: Object.freeze({ label: 'Danger', github: 'CAUTION', admonition: 'danger', panel: 'warning' }),
  neutral: Object.freeze({ label: 'Neutral', github: 'NOTE', admonition: 'note', panel: 'info' }),
  loss: Object.freeze({ label: 'Loss', github: 'CAUTION', admonition: 'danger', panel: 'warning' }),
  peace: Object.freeze({ label: 'Peace', github: 'NOTE', admonition: 'note', panel: 'info' }),
});

/** Other words for a tone, as GitHub, MkDocs and Docusaurus name them. */
export const TONE_ALIASES = Object.freeze({ note: 'info', important: 'info', tip: 'success', warn: 'warning', caution: 'danger', error: 'danger' });

/** A callout's tone: one of CALLOUT_TONES, an alias read as its tone, else info. */
export function calloutTone(b) {
  const tone = str(b?.tone);
  return Object.hasOwn(CALLOUT_TONES, tone) ? tone : Object.hasOwn(TONE_ALIASES, tone) ? TONE_ALIASES[tone] : 'info';
}

/**
 * What leads a callout, in order: its tone's label, then its title; the label alone when it has
 * no title, the title alone when the title is the label.
 */
export function calloutHead(b) {
  const { label } = CALLOUT_TONES[calloutTone(b)];
  const title = nonblank(b?.title);
  if (title === '') return [label];
  return title.toLowerCase() === label.toLowerCase() ? [title] : [label, title];
}
