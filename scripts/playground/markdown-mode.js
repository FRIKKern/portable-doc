// The playground's Edit as Markdown mode, as plain functions so the tests run them without a
// browser: the doc as round-trip Markdown, what that Markdown cannot keep, and the Markdown
// typed in the mode read back as the editor's JSON.
import { toMarkdown } from '@portable-doc/text';
import { docFromMarkdown } from './outputs.js';

/** How long typing must pause before the Markdown is read back into the doc, in ms. */
export const MARKDOWN_PAUSE_MS = 300;

/**
 * What the mode opens on for `doc` (the parsed doc): { markdown, lost }, the round-trip Markdown
 * (title and meta as front matter) and each block it cannot keep ({ path, id, type, reason }).
 * A doc that is not an object or array gives { error }.
 */
export function markdownModeOf(doc) {
  if (!doc || typeof doc !== 'object') return { error: 'the JSON does not hold a doc' };
  try {
    return toMarkdown(doc, { mode: 'round-trip' });
  } catch (error) {
    return { error: error.message };
  }
}

/** One line for a block round-trip Markdown cannot keep: its path, type and id, and why. */
export const lostLine = (block) => `${block.path} ${block.type ?? 'not a block'}${block.id ? ` #${block.id}` : ''}: ${block.reason}${block.fix ? ` (${block.fix})` : ''}`;

/** The warning above the list of blocks the switch would lose; '' when it loses none. */
export function lostWarning(lost) {
  const n = lost?.length ?? 0;
  if (!n) return '';
  return `Markdown cannot keep ${n} ${n === 1 ? 'block' : 'blocks'} of this doc. ${n === 1 ? 'It is' : 'They are'} lost from the doc once you type in the Markdown.`;
}

/**
 * The Markdown typed in the mode as the editor's next JSON: { text, notices } where `notices`
 * are readMarkdown's, each as one line (`code at line n: fix`), or { error, notices } when the
 * doc would be over the editor's cap.
 */
export function readBack(markdown) {
  const made = docFromMarkdown(markdown);
  const notices = made.notices.map((n) => `${n.code}${n.line ? ` at line ${n.line}` : ''}${n.fix ? `: ${n.fix}` : ''}`);
  return made.error ? { error: made.error, notices } : { text: made.text, notices };
}
