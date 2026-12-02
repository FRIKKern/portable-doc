// SPDX-License-Identifier: Apache-2.0
// Obsidian embeds: ![[photo.png]], ![[photo.png|300]], ![[photo.png|words|300x200]], ![[clip.mp4]]
// and ![[Note]] or ![[Note#Heading]]. Import reads one as an inline token (from-markdown-inline.js):
// a picture or video alone in a paragraph is an image or video block (loneEmbed), a picture among
// words an inline image, and a note a wikilink kept as an embed. Round-trip Markdown writes a vault
// image, a vault video and a note embed back in this form (embedImage, embedVideo, inline.js).

import { safeUrl, str } from './util.js';

/** ![[target]] or ![[target|words]], on one line, with no bracket inside. */
export const EMBED = /^!\[\[([^[\]|\n]+)(?:\|([^[\]\n]+))?\]\]/;
const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif']);
const VIDEO_EXT = new Set(['mp4', 'webm', 'ogv', 'mov', 'mkv']);
// |300 or |300x200: a width, and maybe a height, in pixels.
const SIZE = /^(\d{1,5})(?:x(\d{1,5}))?$/;

const extOf = (name) => /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? '';
// A file's name without its folders and extension: an image's alt when the embed gives no words.
const stem = (name) => name.split('/').pop().replace(/\.[^.]*$/, '');
// A vault name as an address: its spaces as %20.
const srcOf = (name) => name.replaceAll(' ', '%20');
// A vault name: no scheme (no colon), no backslash, and not an address from the root, a //host or ./ or ../.
const vaultName = (src) => !/[:\\]/.test(src) && !/^[/.]/.test(src);
// An embed's address: one the import takes anywhere (safeUrl), or a vault name.
const okSrc = (src) => safeUrl(src) !== null || vaultName(src);
/** An image or video embed's address: its name, spaces as %20. */
export const srcOfEmbed = (e) => srcOf(e.target);

/**
 * The embed at the start of `src` as { length, kind, target, words, size }, else null. `kind` is
 * 'image', 'video' or 'note'; an image's `words` are its alt and `size` its { width, height }.
 * A picture or video whose address the import refuses is null, and reads as before.
 */
export function readEmbed(src) {
  const m = EMBED.exec(src);
  if (!m) return null;
  const target = m[1].trim();
  if (target === '' || (m[2] !== undefined && m[2].trim() === '')) return null;
  const ext = extOf(target);
  const kind = IMAGE_EXT.has(ext) ? 'image' : VIDEO_EXT.has(ext) ? 'video' : 'note';
  if (kind !== 'note' && !okSrc(srcOf(target))) return null;
  let words = m[2]?.trim();
  const size = {};
  if (kind === 'image') {
    const parts = (words ?? '').split('|').map((p) => p.trim());
    const s = SIZE.exec(parts.at(-1));
    if (s) {
      size.width = Number(s[1]);
      if (s[2] !== undefined) size.height = Number(s[2]);
      parts.pop();
    }
    words = parts.join('|').trim() || stem(target);
  }
  return { length: m[0].length, kind, target, words: words ?? target, size };
}

/** An image or video embed as its block: { type: 'image', src, alt, width?, height? } or { type: 'video', src }. */
export function embedBlock(e) {
  if (e.kind === 'video') return { type: 'video', src: srcOfEmbed(e) };
  return { type: 'image', src: srcOfEmbed(e), ...(e.words ? { alt: e.words } : {}), ...e.size };
}

/**
 * A paragraph node that is one image or video embed and nothing else as [its block], else null.
 * A note embed alone stays a paragraph of its wikilink.
 */
export function loneEmbed(node) {
  const runs = node.children.flatMap((c) => c.children).filter((c) => !(c.type === 'text' && str(c.tok.content) === ''));
  if (runs.length !== 1 || runs[0].type !== 'wikilink') return null;
  const e = runs[0].tok.meta.embed;
  return e && e.kind !== 'note' ? [embedBlock(e)] : null;
}

// The vault name an address is written from, when the embed would read it back as that address. A
// web or root address keeps its own Markdown.
function nameOf(src, kinds) {
  const name = str(src).replaceAll('%20', ' ');
  if (!/^[^[\]|\r\n#%?]+$/.test(name) || name.trim() !== name || srcOf(name) !== src || !vaultName(src)) return null;
  return kinds.has(extOf(name)) ? name : null;
}

/**
 * An image block as ![[name]], ![[name|alt|width]] or ![[name|widthxheight]], for round-trip
 * Markdown, when ![alt](src) cannot carry it: it has a width, or its address is a vault name the
 * import takes only in an embed. Else null; whether it reads back is round-trip's own check.
 */
export function embedImage(b) {
  const sized = Number.isInteger(b.width);
  if (b.height !== undefined && !(sized && Number.isInteger(b.height))) return null;
  const name = nameOf(b.src, IMAGE_EXT);
  const alt = str(b.alt);
  if (name === null || /[[\]|\r\n]/.test(alt)) return null;
  const size = !sized ? '' : Number.isInteger(b.height) ? `|${b.width}x${b.height}` : `|${b.width}`;
  return `![[${name}${alt && alt !== stem(name) ? `|${alt}` : ''}${size}]]`;
}

/** A video block with only its address as ![[name]], for round-trip Markdown; else null. */
export function embedVideo(b) {
  const name = nameOf(b.src, VIDEO_EXT);
  return name === null ? null : `![[${name}]]`;
}
