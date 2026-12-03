// SPDX-License-Identifier: Apache-2.0
// toMarkdown's flavor: 'gitlab': readable Markdown in the forms GitLab shows on its own, so a doc
// pushed to a GitLab repo or wiki keeps its contents list, callouts, maths and folded parts:
//   toc          [[_TOC_]], the list GitLab builds from the page's headings
//   callout      > [!note] Title, then its text and body; note, tip, important, caution, warning
//   equation     $`tex`$ inline and a ```math fence for display (the default writer's own forms)
//   expandable   <details><summary>words</summary>, the body as Markdown inside, </details>
// Text GitLab would read as maths ($x$, $$x$$) is written with \$ (inline.js). fromMarkdown reads the
// callout, maths and expandable back; [[_TOC_]] comes back as the words it is.

import { isMap, nonblank, paras, quote, str } from './util.js';

/** Whether toMarkdown writes GitLab's Markdown. */
export const gitlabOf = (ctx) => ctx.md && isMap(ctx.options) && ctx.options.flavor === 'gitlab';

/** GitLab's contents marker: the list it builds from the page's headings, always current. */
export const GITLAB_TOC = '[[_TOC_]]';

// Each tone's GitLab alert, as the import reads it back (callout-tone.js); a callout whose own tone
// word is `important` keeps it.
const TYPES = { info: 'note', neutral: 'note', success: 'tip', peace: 'tip', warning: 'warning', danger: 'caution', loss: 'caution' };

/** A callout as `> [!type] Title`, then its text on the lines under the marker, then each block of its body: `rest`, already written. */
export function gitlabCallout(b, ctx, tone, content, rest) {
  const type = str(b.tone).trim().toLowerCase() === 'important' ? 'important' : (TYPES[tone] ?? 'note');
  const title = ctx.text(nonblank(b.title), { oneLine: true });
  const head = title === '' ? `[!${type}]` : `[!${type}] ${title}`;
  return quote(paras([head, content].filter(Boolean).join('\n'), rest));
}

// The summary is HTML GitLab shows as is: & < > " written as entities, so its words never close
// the <summary> or the <details>, and its lines joined, so no blank line ends the HTML block.
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const htmlText = (s) => s.replace(/\s+/g, ' ').trim().replace(/[&<>"]/g, (c) => ENTITIES[c]);

/** An expandable as <details> (open when it is), its summary, and its body: `body`, already-written Markdown. */
export function gitlabDetails(b, body) {
  const head = `<details${b.open === true ? ' open' : ''}><summary>${htmlText(str(b.summary))}</summary>`;
  return body === '' ? `${head}</details>` : `${head}\n\n${body}\n\n</details>`;
}
