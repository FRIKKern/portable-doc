// SPDX-License-Identifier: Apache-2.0
// Obsidian embeds, ![[name]]: a picture or a clip from the vault, or a note shown in place.
// from-markdown-inline.js reads one as a wikilink token with an embed flag; here is what it holds.
// A paragraph that is only an image embed is an image block (its size from |300 or |300x200), a
// video embed a video block; among words a media embed is a link to it, as ![alt](src) is. A note
// embed stays a wikilink node with `embed: true`, which the Markdown writers write back as ![[…]].

import { safeUrl, str } from './util.js';

const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif']);
const VIDEO = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv']);
// |300 is a width, |300x200 a width and a height; any other words are the alt.
const SIZE = /^(\d{1,5})(?:x(\d{1,5}))?$/;

/** A copy of an image or video block that the Markdown writer writes as ![[name]]: round-trip mode marks one so when its own form would lose a field. */
export const EMBEDDED = Symbol('a picture or clip written as an Obsidian ![[name]] embed');

/**
 * The picture or clip an embed of `target` names, with the words after its | (or undefined), as
 * { kind: 'image' | 'video', src, alt, width?, height? }; null for a note. The src is the name,
 * spaces as %20, and relative as `./name` (the import's address rule takes no bare name). The alt
 * is the words, else the file name without its extension.
 */
export function embedMedia(target, words = undefined) {
  const ext = /\.([a-z0-9]+)$/i.exec(target)?.[1].toLowerCase();
  const kind = IMAGE.has(ext) ? 'image' : VIDEO.has(ext) ? 'video' : null;
  if (kind === null) return null;
  const size = words === undefined ? null : SIZE.exec(words);
  const alt = words !== undefined && !size ? words : target.split('/').at(-1).slice(0, -ext.length - 1);
  const path = target.replace(/ /g, '%20');
  const src = /^(?:\.{1,2}\/|\/)/.test(path) ? path : `./${path}`;
  return { kind, src, alt, ...(size ? { width: Number(size[1]), ...(size[2] ? { height: Number(size[2]) } : {}) } : {}) };
}

/**
 * A paragraph node that is one image or video embed and nothing else as [image block] or [video
 * block], else null. A note embed, or an address the import refuses, gives none.
 */
export function loneEmbed(node) {
  const runs = node.children.flatMap((c) => c.children).filter((c) => !(c.type === 'text' && str(c.tok.content) === ''));
  const media = runs.length === 1 && runs[0].type === 'wikilink' ? runs[0].tok.meta.media : null;
  const src = media ? safeUrl(media.src) : null;
  if (src === null) return null;
  if (media.kind === 'video') return [{ type: 'video', src }];
  const { alt, width, height } = media;
  return [{ type: 'image', src, ...(alt ? { alt } : {}), ...(width ? { width } : {}), ...(height ? { height } : {}) }];
}

/**
 * An image or video block as its ![[name]] embed, as embedMedia reads it back, or null when it
 * names no picture or clip there. Round-trip mode reads the result back before it keeps it.
 */
export function embedSource(b) {
  const src = str(b.src);
  if (!/^(?:\.\/|\.\.\/|\/)/.test(src) || /[\s[\]|#\\]/.test(src)) return null;
  const name = (src.startsWith('./') ? src.slice(2) : src).replace(/%20/g, ' ');
  const media = embedMedia(name);
  if (media === null || media.kind !== b.type || name.trim() !== name) return null;
  if (b.type === 'video') return `![[${name}]]`;
  const size = Number.isInteger(b.width) ? `${b.width}${Number.isInteger(b.height) ? `x${b.height}` : ''}` : '';
  const alt = str(b.alt);
  if (size) return alt === media.alt ? `![[${name}|${size}]]` : null;
  return alt === '' || alt === media.alt ? `![[${name}]]` : `![[${name}|${alt}]]`;
}
