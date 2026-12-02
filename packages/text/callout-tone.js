// SPDX-License-Identifier: Apache-2.0
// A callout's tone, the one table every text writer reads: each tone's label (what readable
// Markdown, plain text, LaTeX, a man page, email and chat write), its GitHub alert, its MkDocs and
// Docusaurus admonition type and its Confluence panel macro. An alias (warn, tip, caution, …)
// reads as the tone it names, so success is never Note in one writer and Tip in another.

const ROW = (label, github, admonition, confluence) => Object.freeze({ label, github, admonition, confluence });

/** Each tone's label and its form in each Markdown flavour and in Confluence. */
export const TONES = Object.freeze({
  info: ROW('Info', 'NOTE', 'note', 'info'),
  success: ROW('Success', 'TIP', 'tip', 'tip'),
  warning: ROW('Warning', 'WARNING', 'warning', 'note'),
  danger: ROW('Danger', 'CAUTION', 'danger', 'warning'),
  neutral: ROW('Neutral', 'NOTE', 'note', 'info'),
  loss: ROW('Loss', 'CAUTION', 'danger', 'warning'),
  peace: ROW('Peace', 'NOTE', 'note', 'info'),
});

/** The words other formats name a tone by, as import reads them: `> [!tip]`, `!!! caution`, `#+BEGIN_WARNING`. */
export const TONE_ALIASES = Object.freeze({ note: 'info', important: 'info', tip: 'success', warn: 'warning', caution: 'danger', error: 'danger' });

/** A callout's tone: one of TONES, an alias read as its tone (any case, spaces trimmed), else info. */
export function calloutTone(tone) {
  const word = typeof tone === 'string' ? tone.trim().toLowerCase() : '';
  if (Object.hasOwn(TONES, word)) return word;
  return Object.hasOwn(TONE_ALIASES, word) ? TONE_ALIASES[word] : 'info';
}

/** A callout's tone's row of TONES. */
export const toneRow = (tone) => TONES[calloutTone(tone)];
