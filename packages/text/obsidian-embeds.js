// SPDX-License-Identifier: Apache-2.0
// Obsidian embeds, ![[name]], as import reads them and round-trip Markdown writes them back. A
// paragraph that is only ![[photo.png]], ![[photo.png|300]] or ![[photo.png|300x200]] is an image
// block, ![[clip.mp4]] a video block; among words an image or video embed is a link to the file, as
// ![alt](src) is (from-markdown-inline.js). ![[Note]] and ![[Note#Heading]] embed a note: a
// wikilink node with `embed: true`, which round-trip Markdown writes back with its !.

import { safeUrl, str } from './util.js';

const IMAGES = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif']);
const VIDEOS = new Set(['mp4', 'webm', 'ogv', 'mov', 'm4v', 'mkv']);
// A size, as Obsidian writes one after the last |: a width, or a width and a height.
const SIZE = /^(\d{1,9})(?:x(\d{1,9}))?$/;
// A name or words import reads back inside ![[…]] (from-markdown-inline.js WIKILINK).
const PART = /^[^[\]\r\n]+$/;

/** 'image' or 'video' for a file name with one of their extensions, else null (a note). */
export function kindOf(name) {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? '';
  return IMAGES.has(ext) ? 'image' : VIDEOS.has(ext) ? 'video' : null;
}

// The alt an image embed has when it names none: its file name without the folder or extension.
const defaultAlt = (name) => name.split('/').pop().replace(/\.[^.]*$/, '').trim();

/**
 * An embed's target and the words after its first | (undefined when none) as the block it stands
 * for: { type: 'image', src, alt, width?, height? } or { type: 'video', src }; null for a note, or a
 * file whose address the import refuses. The last | part is a size when it is one, else part of the alt.
 */
export function embedBlock(target, words) {
  const kind = kindOf(target);
  const src = safeUrl(target.replaceAll(' ', '%20'));
  if (kind === null || src === null) return null;
  if (kind === 'video') return { type: 'video', src };
  const parts = words === undefined ? [] : words.split('|');
  const size = SIZE.exec(parts.at(-1)?.trim() ?? '');
  if (size) parts.pop();
  const alt = parts.join('|').trim() || defaultAlt(target);
  return { type: 'image', src, ...(alt ? { alt } : {}), ...(size ? { width: Number(size[1]) } : {}), ...(size?.[2] ? { height: Number(size[2]) } : {}) };
}

/**
 * An embed among words as inline nodes: an image or video as a link to the file labelled by its
 * alt (a video by its words, else its name), a note as a wikilink with `embed: true`, its words as children.
 */
export function embedInline(target, words) {
  const block = embedBlock(target, words);
  if (block) return [{ type: 'link', href: block.src, children: [{ type: 'text', value: block.alt || words?.trim() || defaultAlt(target) || block.src }] }];
  if (kindOf(target)) return [{ type: 'text', value: (words ?? target).trim() }];
  return [{ type: 'wikilink', target, embed: true, children: [{ type: 'text', value: (words ?? target).trim() }] }];
}

/** The words an embed shows, its inline node's text: what plain text reads of it. */
export function embedLabel(target, words) {
  const [node] = embedInline(target, words);
  return node.children?.[0].value ?? node.value;
}

/**
 * An image or video block as the ![[…]] that embedBlock reads back as it, or null when it has no
 * such form: a file name with no scheme; a size only as whole-number width, or width and height;
 * an alt only where it is not the default; a video with its src alone.
 */
export function embedSource(b) {
  const name = str(b.src).replaceAll('%20', ' ');
  // A vault file's name: no address with a scheme, which Obsidian embeds never name.
  if (!PART.test(name) || /[|:]/.test(name) || name.trim() !== name || kindOf(name) !== b.type) return null;
  if (b.type === 'video') return Object.keys(b).every((k) => k === 'type' || k === 'src') ? `![[${name}]]` : null;
  const whole = (n) => n === undefined || (Number.isSafeInteger(n) && n >= 0);
  if (!whole(b.width) || !whole(b.height) || (b.height !== undefined && b.width === undefined)) return null;
  const alt = str(b.alt);
  if (alt === '' || (alt !== defaultAlt(name) && (!PART.test(alt) || SIZE.test(alt.split('|').at(-1).trim())))) return null;
  const parts = [name, ...(alt === defaultAlt(name) ? [] : [alt]), ...(b.width === undefined ? [] : [`${b.width}${b.height === undefined ? '' : `x${b.height}`}`])];
  return `![[${parts.join('|')}]]`;
}

/** A paragraph node that is one image or video embed and nothing else as [its block], else null. */
export function loneEmbed(node) {
  const runs = node.children.flatMap((c) => c.children).filter((c) => !(c.type === 'text' && str(c.tok.content) === ''));
  const meta = runs.length === 1 && runs[0].type === 'wikilink' ? runs[0].tok.meta : null;
  const block = meta?.embed ? embedBlock(meta.target, meta.words) : null;
  return block ? [block] : null;
}
