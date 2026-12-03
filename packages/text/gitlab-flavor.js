// SPDX-License-Identifier: Apache-2.0
// toMarkdown's flavor: 'gitlab': a doc written as GitLab-flavoured Markdown, in the forms GitLab
// shows and the import reads back where it reads them (from-markdown.js, details-import.js,
// math-import.js):
//   toc          [[_TOC_]], so GitLab lists the page's headings as they are now
//   callout      > [!note] Title  (note, tip, important, caution or warning by tone), then its text and body
//   equation     ```math lines, or $`tex`$ inline (toMarkdown's own forms)
//   expandable   <details><summary>Summary</summary>, its body as Markdown, </details>
// Everything else is readable Markdown. Text from the doc is escaped for GitLab too: a $ (its
// $…$ maths), and a reference sigil (@user, #1, !1, %milestone, &epic) at a word's start.

import { isMap, nonblank, paras, quote, str } from './util.js';

/** Whether toMarkdown writes GitLab-flavoured Markdown. */
export const gitlabOf = (ctx) => ctx.md && isMap(ctx.options) && ctx.options.flavor === 'gitlab';

// Each tone's GitLab alert type; a callout whose own tone is 'important' keeps it.
const TYPES = { info: 'note', success: 'tip', warning: 'warning', danger: 'caution', loss: 'caution', neutral: 'note', peace: 'note' };

/** A callout as `> [!type] Title`, then its text and each block of its body (`rest`, already written). */
export function gitlabCallout(b, ctx, tone, content, rest) {
  const type = str(b.tone).trim().toLowerCase() === 'important' ? 'important' : (TYPES[tone] ?? 'note');
  const title = ctx.text(nonblank(b.title), { oneLine: true });
  return quote(paras([`[!${type}]${title === '' ? '' : ` ${title}`}`, content].filter(Boolean).join('\n'), rest));
}

/** A toc block: GitLab's own contents marker. */
export const gitlabToc = () => '[[_TOC_]]';

const HTML = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', $: '&#36;' };

/** An expandable as <details> (open when it is), its summary as HTML text, and its body (`inner`, already written) as Markdown. */
export function gitlabDetails(b, inner) {
  const summary = str(b.summary).replace(/\s+/g, ' ').trim().replace(/[&<>"$]/g, (c) => HTML[c]);
  const head = `<details${b.open === true ? ' open' : ''}>\n<summary>${summary}</summary>`;
  return inner === '' ? `${head}\n\n</details>` : `${head}\n\n${inner}\n\n</details>`;
}

// A sigil GitLab reads as a reference when a word starts with it: @user, #1, !1, %milestone, &epic.
const SIGILS = new Set(['@', '#', '!', '%', '&']);

/**
 * Text already escaped for Markdown (inline.js escText), escaped for GitLab too: every bare $, and a
 * bare sigil at a word's start before a letter or digit. One already escaped (an odd run of
 * backslashes before it) stays as it is.
 */
export function escGitlab(s) {
  return s.replace(/[$@#!%&]/g, (c, i, t) => {
    let k = i;
    while (k > 0 && t[k - 1] === '\\') k--;
    if ((i - k) % 2 === 1) return c;
    if (c === '$') return '\\$';
    const before = i > k ? '\\' : t[i - 1];
    if (!SIGILS.has(c) || (before !== undefined && /[\p{L}\p{N}_]/u.test(before)) || !/[\p{L}\p{N}]/u.test(t[i + 1] ?? '')) return c;
    return `\\${c}`;
  });
}
