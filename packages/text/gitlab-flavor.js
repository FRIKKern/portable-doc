// SPDX-License-Identifier: Apache-2.0
// toMarkdown's flavor: 'gitlab': GitLab's own Markdown forms, so a doc reads there as GitLab shows
// a page, and the import reads the callout, maths and expandable back:
//   toc          [[_TOC_]], the contents GitLab builds from the page's headings
//   callout      > [!note] Title (note, tip, warning or caution by tone), then its text and body
//   equation     $`…`$ inline and a ```math fence (readable Markdown's own forms)
//   expandable   <details><summary>…</summary>, its body as Markdown, then </details>
// Every $ in the doc's text is escaped (inline.js), as GitLab reads $x$ and $$x$$ as maths too.

import { isMap, nonblank, paras, quote, str } from './util.js';

/** Whether toMarkdown writes GitLab-flavoured Markdown. */
export const gitlabOf = (ctx) => ctx.md && isMap(ctx.options) && ctx.options.flavor === 'gitlab';

// Each tone's GitLab alert, as the import reads it back (callout-tone.js TONE_ALIASES).
const TYPES = { info: 'note', neutral: 'note', peace: 'note', success: 'tip', warning: 'warning', danger: 'caution', loss: 'caution' };

/** A callout as `> [!type] Title`, then its text and each block of its body (`rest`, already written). */
export function gitlabCallout(b, ctx, tone, content, rest) {
  const title = ctx.text(nonblank(b.title), { oneLine: true });
  const marker = `[!${TYPES[tone] ?? 'note'}]`;
  return quote(paras(title === '' ? marker : `${marker} ${title}`, content, rest));
}

// Every character Markdown or HTML could read as markup, as a numeric reference: a summary sits in
// an HTML block, where a backslash would show, and a reference shows its character in both.
const escSummary = (s) => s.replace(/[&<>"'`*_[\]\\$~|]/g, (c) => `&#${c.codePointAt(0)};`);

/** An expandable as <details> (open when it is), its summary on the opening line, its body (`body`, already written) under it. */
export function gitlabDetails(b, body) {
  const summary = escSummary(str(b.summary).replace(/\s+/g, ' ').trim());
  return paras(`<details${b.open === true ? ' open' : ''}><summary>${summary}</summary>`, body, '</details>');
}
