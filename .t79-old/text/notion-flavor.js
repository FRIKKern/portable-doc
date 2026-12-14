// SPDX-License-Identifier: Apache-2.0
// toMarkdown's flavor: 'notion': Markdown that pastes into Notion as blocks, in the forms its
// paste reads:
//   a callout          > 💡 **Title**, then its text and body, which Notion pastes as a callout
//                      (💡 info, ✅ success, ⚠️ warning, 🛑 danger and loss)
//   an expandable      - ▸ summary, its body indented under it (after a blank line unless it
//                      opens with a bullet list), which Notion pastes as a toggle
//   an equation        $$ … $$ on lines of their own, $tex$ inline (obsidianEquation)
// Checklists (- [ ] and - [x]), code fences with a language, headings, quotes and tables are
// Markdown's own; footnotes are numbered text at the end (Notion has none). In the doc's words
// every $ is escaped (Notion reads $x$ as maths), and a ▸ opening a line is written as its
// character reference, so the doc's words never make a toggle.

import { escLineStart, indent, isMap, nonblank, paras, quote, str } from './util.js';

/** Whether toMarkdown writes Markdown for Notion. */
export const notionOf = (ctx) => ctx.md && isMap(ctx.options) && ctx.options.flavor === 'notion';

/** The doc's words escaped for Notion beyond Markdown: every $ (inline maths). */
export const escNotionText = (s) => s.replace(/\$/g, '\\$');

/** escLineStart, and a ▸ opening the line as &#9656;, which reads as the same character but opens no toggle. */
export const notionLineStart = (line) => escLineStart(line).replace(/^▸/, '&#9656;');

/**
 * The emoji that lead a Notion callout and their tones, the one table the writer and the import
 * (notion-import.js) share: the writer leads each tone with its first row (loss as danger, neutral
 * and peace as info); the import reads each row, with or without its U+FE0F, as its tone.
 */
export const NOTION_CALLOUT_EMOJI = Object.freeze([
  ['💡', 'info'], ['✅', 'success'], ['⚠️', 'warning'], ['🛑', 'danger'],
  ['ℹ️', 'info'], ['📌', 'info'], ['❗', 'warning'], ['🚨', 'danger'], ['❌', 'danger'],
]);
// Each tone's lead emoji, its first row; loss leads as danger.
const EMOJI = Object.fromEntries(NOTION_CALLOUT_EMOJI.map(([emoji, tone]) => [tone, emoji]).reverse());
EMOJI.loss = EMOJI.danger;

/** A callout as a quote whose first line is its tone's emoji and bold title, then its text and body: `rest`, already written. */
export function notionCallout(b, ctx, tone, content, rest) {
  const emoji = EMOJI[tone] ?? EMOJI.info;
  const title = ctx.text(nonblank(b.title), { oneLine: true });
  // With no title, its text follows the emoji on the lead line.
  const head = title !== '' ? [`${emoji} **${title}**`, content].filter(Boolean).join('\n') : content !== '' ? `${emoji} ${content}` : emoji;
  return quote(paras(head, rest));
}

/** An expandable as `- ▸ summary`, `body` its blocks written, indented under it. */
export function notionToggle(b, ctx, body) {
  const summary = ctx.text(str(b.summary), { oneLine: true });
  const head = summary === '' ? '- ▸' : `- ▸ ${summary}`;
  if (body.trim() === '') return head;
  // A body opening with a paragraph, quote or code would continue or crowd the toggle's line: a blank line sets it off.
  return `${head}\n${/^[-*+] /.test(body) ? '' : '\n'}${indent(body, 2)}`;
}
