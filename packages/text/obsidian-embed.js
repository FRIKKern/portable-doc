// SPDX-License-Identifier: Apache-2.0
// Obsidian embeds, ![[name]], as the wikilink rule reads them (from-markdown-inline.js): a
// picture or a video by its file extension, else a note. A paragraph that is one picture or video
// embed is an image or video block; a picture among words is an inline image, as ![alt](src) is.
// Their src is the file as a relative address, ./ before it and each space as %20, since import
// takes no bare relative address (util.js safeUrl).

import { safeUrl } from './util.js';

const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif']);
const VIDEO = new Set(['mp4', 'webm', 'ogv', 'mov', 'mkv']);
// |300 or |300x200: width, and maybe height, in pixels.
const SIZE = /^(\d{1,5})(?:x(\d{1,5}))?$/;

/** What an embed's target is by its extension: 'image', 'video' or null (a note). */
export function embedKind(target) {
  const ext = /\.([a-z0-9]{1,5})$/i.exec(target)?.[1]?.toLowerCase();
  return IMAGE.has(ext) ? 'image' : VIDEO.has(ext) ? 'video' : null;
}

/** A file name as the relative address an embed's block takes, or null when import refuses it. */
const srcOf = (name) => safeUrl(`./${name.replace(/^\.\//, '').replaceAll(' ', '%20')}`);

/**
 * A picture embed's parts: `target` the file, `words` what followed its first | (maybe null), as
 * { src, alt, width?, height? }. The words are a size, alt words, or alt words|size; with no alt
 * words the alt is the file's name without its folder or extension. Null when the src is refused.
 */
export function embedImage(target, words) {
  const src = srcOf(target);
  if (src === null) return null;
  const parts = words === null ? [] : words.split('|').map((p) => p.trim());
  const size = parts.length ? SIZE.exec(parts.at(-1)) : null;
  if (size) parts.pop();
  const alt = parts.join('|') || target.split('/').at(-1).replace(/\.[^.]*$/, '');
  return { src, ...(alt ? { alt } : {}), ...(size ? { width: Number(size[1]) } : {}), ...(size?.[2] ? { height: Number(size[2]) } : {}) };
}

/** A video embed as a video block, or null when the src is refused. */
export function embedVideo(target) {
  const src = srcOf(target);
  return src === null ? null : { type: 'video', src };
}

/**
 * A paragraph node that is one picture or video embed and nothing else as [image or video block],
 * else null: a note embed, or an embed among words, stays inline.
 */
export function loneEmbed(node) {
  const runs = node.children.flatMap((c) => c.children).filter((c) => !(c.type === 'text' && String(c.tok.content ?? '') === ''));
  if (runs.length !== 1 || runs[0].type !== 'wikilink' || runs[0].tok.meta?.embed !== true) return null;
  const { target, words } = runs[0].tok.meta;
  const kind = embedKind(target);
  const read = kind === 'image' ? embedImage(target, words) : kind === 'video' ? embedVideo(target) : null;
  return read && [kind === 'image' ? { type: 'image', ...read } : read];
}

// ── writing back (round-trip Markdown) ────────────────────────────────────

// A name an embed can hold: no bracket, bar or line break.
const NAME = /^[^[\]|\r\n]+$/;
const nameOf = (src) => (typeof src === 'string' && src.startsWith('./') && !src.includes('://') ? src.slice(2).replaceAll('%20', ' ') : null);

/**
 * An image block as the ![[name|alt|WxH]] that import reads back as it, when it has a pixel width
 * (which ![alt](src) cannot write) and a ./ file src with a picture extension; else null.
 */
export function imageEmbedSource(b) {
  const name = nameOf(b.src);
  if (name === null || !NAME.test(name) || embedKind(name) !== 'image' || !Number.isInteger(b.width)) return null;
  if (b.height !== undefined && !Number.isInteger(b.height)) return null;
  const size = b.height === undefined ? `${b.width}` : `${b.width}x${b.height}`;
  const own = embedImage(name, null)?.alt ?? '';
  const alt = typeof b.alt === 'string' ? b.alt.trim() : '';
  if (alt !== '' && alt !== own && !NAME.test(alt)) return null;
  return `![[${name}${alt === '' || alt === own ? '' : `|${alt}`}|${size}]]`;
}

/** A video block of a ./ file src with a video extension, and no other field, as ![[name]]; else null. */
export function videoEmbedSource(b) {
  const name = nameOf(b.src);
  if (name === null || !NAME.test(name) || embedKind(name) !== 'video') return null;
  return Object.keys(b).every((k) => k === 'type' || k === 'src') ? `![[${name}]]` : null;
}
