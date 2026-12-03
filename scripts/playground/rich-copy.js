// Copy as rich text: the doc, or one section of it, on the clipboard as HTML and plain text at
// once, so Google Docs, Word or a mail app pastes it with its headings, lists, tables, links and
// code. The HTML is the email writer's (toEmailHtml, every element inline-styled, no stylesheet),
// the text is toPlainText's; nothing is written by hand, so the writers' escaping holds. Plain
// functions, so the tests run them without a browser.
import { toEmailHtml, toPlainText } from '@portable-doc/text';
import { copyText } from './editing.js';
import { sectionDoc } from './section-export.js';
import { MAX_DOC_BYTES, overCap } from './share.js';

/**
 * What Copy as rich text puts on the clipboard for `doc`: { html, text }, html as toEmailHtml
 * writes it and text as toPlainText does; null for no doc, or one whose JSON passes `limit` bytes.
 */
export function richCopyOf(doc, limit = MAX_DOC_BYTES) {
  if (doc === undefined || doc === null) return null;
  if (overCap(JSON.stringify(doc), limit)) return null;
  return { html: toEmailHtml(doc), text: toPlainText(doc) };
}

/** Copy section: richCopyOf the section the top-level heading at `path` starts (sectionDoc), or null when none starts there. */
export function sectionCopyOf(doc, path, limit = MAX_DOC_BYTES) {
  const cut = doc === undefined || doc === null ? null : sectionDoc(doc, path);
  return cut ? richCopyOf(cut.doc, limit) : null;
}

/**
 * Writes `payload` ({ html, text }) to the clipboard as one ClipboardItem holding text/html and
 * text/plain. When the browser has no ClipboardItem or refuses the write, the text alone goes
 * through `copyPlain` (the Copy button's way). Gives 'rich', 'plain' (with `note`, the words the
 * page shows), or 'refused' when nothing could be copied.
 */
export async function copyRich(payload, { clipboard = globalThis.navigator?.clipboard, Item = globalThis.ClipboardItem, copyPlain = copyText } = {}) {
  if (!payload) return { result: 'refused' };
  if (typeof Item === 'function' && typeof clipboard?.write === 'function') {
    try {
      const blob = (type, text) => new Blob([text], { type });
      await clipboard.write([new Item({ 'text/html': blob('text/html', payload.html), 'text/plain': blob('text/plain', payload.text) })]);
      return { result: 'rich' };
    } catch {
      // Refused (no permission, or not a user gesture): the text alone, below.
    }
  }
  if (await copyPlain(payload.text)) return { result: 'plain', note: 'The browser blocked rich copying, so the doc went on the clipboard as plain text.' };
  return { result: 'refused' };
}
