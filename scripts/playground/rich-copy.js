// Copy as rich text: the doc, or one heading's section, on the clipboard as HTML and plain text,
// so it pastes formatted into Google Docs, Word or a mail app. The HTML is the email writer's
// (toEmailHtml, inline-styled, needs no stylesheet), the text toPlainText's; nothing is built by
// hand, so their escaping holds. Plain functions, so the tests run them without a browser.
import { toEmailHtml, toPlainText } from '@portable-doc/text';
import { sectionOf } from '../../packages/text/section.js';
import { blocksOf, prettyBytes } from './parse.js';
import { MAX_DOC_BYTES, overCap } from './share.js';

const textOf = (b) => toPlainText([b]).trim();

/**
 * What Copy as rich text puts on the clipboard for `doc`: { html, text }, or { error } when the
 * doc is over the playground's size `limit`. With `path` (an Outline path, /blocks/<n> or /<n>)
 * only that top-level heading's section is copied; { error } when no heading starts one there.
 */
export function richCopyOf(doc, path = null, limit = MAX_DOC_BYTES) {
  if (overCap(prettyBytes(doc, limit), limit)) return { error: `the doc is too big to copy (over ${limit / 1_000_000} MB)` };
  if (path === null) return { html: toEmailHtml(doc), text: toPlainText(doc) };
  const at = /^(?:\/blocks)?\/([0-9]+)$/.exec(path);
  const { blocks } = at ? sectionOf(blocksOf(doc), `/blocks/${at[1]}`, textOf) : { blocks: [] };
  if (blocks.length === 0) return { error: 'that heading starts no section' };
  return { html: toEmailHtml(blocks), text: toPlainText(blocks) };
}

/**
 * Puts `payload` ({ html, text }) on `clipboard` as one item with text/html and text/plain, made
 * with `Item` (the browser's ClipboardItem). When there is no `Item`, or the browser refuses the
 * rich write, falls back to `plain(text)` (true when copied): { rich: true }, { rich: false } with
 * the text copied alone, or { rich: false, failed: true } when even that was refused.
 */
export async function writeRich(payload, { clipboard = globalThis.navigator?.clipboard, Item = globalThis.ClipboardItem, plain } = {}) {
  try {
    if (typeof Item !== 'function' || typeof clipboard?.write !== 'function') throw new Error('no rich clipboard');
    const blob = (body, type) => new Blob([body], { type });
    await clipboard.write([new Item({ 'text/html': blob(payload.html, 'text/html'), 'text/plain': blob(payload.text, 'text/plain') })]);
    return { rich: true };
  } catch {
    const copy = plain ?? (async (text) => (await clipboard.writeText(text), true));
    let copied = false;
    try {
      copied = await copy(payload.text);
    } catch {
      copied = false;
    }
    return copied ? { rich: false } : { rich: false, failed: true };
  }
}

/** The status line for a writeRich outcome of `what` ("the doc", "the section"). */
export function richCopyLine(outcome, what) {
  if (outcome.failed) return 'The browser refused to copy.';
  if (outcome.rich) return `Copied ${what} as rich text: it pastes formatted into Google Docs, Word or an email.`;
  return `Copied ${what} as plain text only: this browser blocks rich clipboard writes.`;
}
