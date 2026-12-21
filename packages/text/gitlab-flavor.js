// SPDX-License-Identifier: Apache-2.0
// toMarkdown's flavor: 'gitlab': GitLab Flavored Markdown, in GitLab's own forms:
//   a toc block        [[_TOC_]], which GitLab fills from the page's headings
//   a callout          > [!note] Title (tip, important, caution, warning), then its text and body
//   an equation        $`tex`$ inline, ```math on display (blocks-apps.js writes both already)
//   an expandable      <details><summary>words</summary>, its body as Markdown, then </details>
// fromMarkdown reads the toc, the callout, the maths and the expandable back. In the doc's words
// every $ is escaped (GitLab reads $x$ as maths), and so is ::include (GitLab would pull in a file)
// and a line opening with ;;; or +++ (front matter). A summary's words are HTML-escaped, so one
// holding </details> cannot close it.

import { escLineStart, isMap, nonblank, paras, quote, str } from './util.js';

/** Whether toMarkdown writes GitLab Flavored Markdown. */
export const gitlabOf = (ctx) => ctx.md && isMap(ctx.options) && ctx.options.flavor === 'gitlab';

/** The doc's words escaped for GitLab beyond Markdown: every $ (maths) and ::include (a file include). */
export const escGitlabText = (s) => s.replace(/\$/g, '\\$').replace(/:(?=:include)/gi, '\\:');

/** escLineStart, and a line opening with ;;; or +++ (GitLab's JSON and TOML front matter) escaped. */
export const gitlabLineStart = (line) => escLineStart(line).replace(/^(?=;;;|\+{3})/, '\\');

// Each tone's GitLab alert, as the import reads it back; info, neutral and peace are note. A
// callout whose own tone word is important keeps it.
const TYPES = { success: 'tip', warning: 'warning', danger: 'caution', loss: 'caution' };

/** A callout as `> [!type] Title`, then its text and each block of its body: `rest`, already written. */
export function gitlabCallout(b, ctx, tone, content, rest) {
  const type = str(b.tone).trim().toLowerCase() === 'important' ? 'important' : (TYPES[tone] ?? 'note');
  const title = ctx.text(nonblank(b.title), { oneLine: true });
  return quote(paras([`[!${type}]${title === '' ? '' : ` ${title}`}`, content].filter(Boolean).join('\n'), rest));
}

/**
 * A paragraph node that is [[_TOC_]] alone, as toMarkdown writes a toc block here and GitLab (and an
 * Azure DevOps wiki) fills, as [toc block], else null. One with words beside it, an alias or an
 * escape stays what it reads as.
 */
export function loneToc(node) {
  return str(node.children[0]?.tok?.content).trim() === '[[_TOC_]]' ? [{ type: 'toc' }] : null;
}

const escHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** An expandable as <details> (open when it is), its summary's words HTML-escaped, `body` its blocks written. */
export function gitlabDetails(b, body) {
  const summary = escHtml(str(b.summary).replace(/\s+/g, ' ').trim());
  return paras(`<details${b.open === true ? ' open' : ''}><summary>${summary}</summary>`, body, '</details>');
}
