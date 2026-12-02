// The playground's Download EPUB: the same EPUB 3 package `portable-doc book` writes
// (packages/cli/epub.js), one chapter from the rendered doc, zipped in the browser.
import { epubEntries } from '../../packages/cli/epub.js';
import { pageLang } from '../../packages/cli/page-lang.js';
import { bytesOf, zipBytes } from '../../packages/cli/zip-bytes.js';
import { headingsOf } from './outline.js';
import { nameOf } from './outputs.js';

// A version 4 UUID; randomUUID needs a secure context, getRandomValues does not.
const randomUuid = () => globalThis.crypto.randomUUID?.() ?? '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (globalThis.crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));

/**
 * The book's zip entries for `doc`, [{ name, data, store }], mimetype first and stored: one chapter
 * of `html`, the doc rendered with headingIds and no idPrefix; the nav lists its headings. `css`
 * the stylesheet to pack, or null; `uuid` and `modified` fixed by tests, else a fresh id and now.
 */
export function bookEntriesOf(doc, html, { css = null, uuid = randomUuid(), modified = new Date().toISOString() } = {}) {
  const { title } = nameOf(doc);
  const { lang = 'en', dir } = pageLang(doc);
  return epubEntries({ title, lang, chapters: [{ title, html, headings: headingsOf(doc), lang, dir }], css, uuid, modified });
}

/** `bytes` as raw deflate by CompressionStream('deflate-raw'), or null where the browser has none, so the entry is stored. */
export async function deflateRaw(bytes) {
  if (typeof CompressionStream !== 'function') return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

/** The EPUB file for `doc`: { name, type, bytes }, named after the doc by nameOf. Options as bookEntriesOf, and `deflate` (deflateRaw). */
export async function epubOf(doc, html, { deflate = deflateRaw, ...options } = {}) {
  const entries = await Promise.all(
    bookEntriesOf(doc, html, options).map(async (entry) => {
      const data = bytesOf(entry.data);
      return { name: entry.name, data, packed: entry.store ? null : await deflate(data) };
    }),
  );
  return { name: `${nameOf(doc).slug}.epub`, type: 'application/epub+zip', bytes: zipBytes(entries) };
}
