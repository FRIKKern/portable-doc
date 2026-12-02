// The playground's Download EPUB: the doc as a one-chapter EPUB 3, packaged as `portable-doc book`
// packages it (packages/cli/epub.js) and zipped in the browser. Plain functions, so the tests run them in node.
import { anchors } from '../../packages/cli/anchors.js';
import { bookModified, chapterPages, epubEntries } from '../../packages/cli/epub.js';
import { pageLang } from '../../packages/cli/page-lang.js';
import { headingsOf } from './outline.js';
import { nameOf } from './outputs.js';

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** The CRC32 of `bytes`, as zip writes it. */
export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** `bytes` raw-deflated by CompressionStream('deflate-raw'), or null where the browser has no such stream. */
export async function deflateRaw(bytes) {
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

/**
 * One zip file as bytes from `entries` [{ name, data, store }], laid out as packages/cli/zip.js lays it out:
 * data a string (UTF-8) or bytes, one fixed time. An entry is deflated by `deflate` unless `store` is set,
 * `deflate` gives null, or deflating would not make it smaller; then it is stored.
 */
export async function zipBytes(entries, deflate = deflateRaw) {
  const utf8 = new TextEncoder();
  const parts = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const data = typeof entry.data === 'string' ? utf8.encode(entry.data) : entry.data;
    const name = utf8.encode(entry.name);
    const packed = entry.store ? null : await deflate(data);
    const [method, body] = packed && packed.length < data.length ? [8, packed] : [0, data];
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    const central = new DataView(new ArrayBuffer(46));
    local.setUint32(0, 0x04034b50, true);
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true); // made by: 2.0
    // From "version needed" to the name's length the two headers hold the same fields, 2 bytes apart.
    for (const [view, at] of [[local, 4], [central, 6]]) {
      view.setUint16(at, 20, true); // version needed: 2.0
      view.setUint16(at + 4, method, true);
      view.setUint16(at + 8, (1 << 5) | 1, true); // 1980-01-01 00:00
      view.setUint32(at + 10, crc, true);
      view.setUint32(at + 14, body.length, true);
      view.setUint32(at + 18, data.length, true);
      view.setUint16(at + 22, name.length, true);
    }
    central.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), name, body);
    centrals.push(new Uint8Array(central.buffer), name);
    offset += 30 + name.length + body.length;
  }
  const size = centrals.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...centrals, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) out.set(p, at), (at += p.length);
  return out;
}

const randomUuid = () => globalThis.crypto?.randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-axxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

/**
 * The EPUB's zip entries for `doc`, one chapter: `html` its render with heading ids, each id starting with
 * `prefix` as the playground renders them; `css` the book's style.css. Titled and named as nameOf names the doc.
 */
export function epubEntriesOf(doc, html, { css = '', prefix = '', uuid = randomUuid(), modified = bookModified([doc]) } = {}) {
  const { title } = nameOf(doc);
  const heads = headingsOf(doc);
  const ids = anchors(heads);
  const { lang = 'en', dir } = pageLang(doc);
  const notes = (Array.isArray(doc?.blocks) ? doc.blocks : []).find((b) => b?.type === 'footnote')?.notes;
  const texts = Array.isArray(notes) ? notes.map((n) => (typeof n?.text === 'string' ? n.text : '')) : [];
  const pages = chapterPages([{ title, html, lang, dir, notes: texts, heads: heads.map((h, i) => ({ level: h.level, text: h.text, id: `${prefix}${ids[i]}` })) }]);
  return epubEntries({ title, lang, uuid, modified, css, pages });
}

/** What Download EPUB saves: { name, type, text } with `text` the book's bytes, named after the doc. */
export async function epubOf(doc, html, options = {}, deflate = deflateRaw) {
  return { name: `${nameOf(doc).slug}.epub`, type: 'application/epub+zip', text: await zipBytes(epubEntriesOf(doc, html, options), deflate) };
}
