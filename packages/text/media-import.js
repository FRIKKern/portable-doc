// SPDX-License-Identifier: Apache-2.0
// Media a blog post or README carries as raw HTML, as blocks, beside image-import.js's one <img>:
// an HTML block that is one <figure> holding one picture and maybe a <figcaption> is a figure
// block, one <video> a video block, and one <iframe> of a YouTube or Vimeo player a video block of
// its address (ADR 0014: embed is no public core type).
// Any other iframe reads as before, and the import names its host. An address the import refuses
// gives no block: the HTML block reads as before.

import { parser, visibleText } from './from-markdown-inline.js';
import { attrsOf, htmlImage, MAX_HTML, TAG } from './image-import.js';
import { safeUrl, str } from './util.js';

/** The code of the notice that an <iframe> is kept as before, not embedded: its src is no YouTube or Vimeo player. */
export const IFRAME_NOT_EMBEDDED = 'iframe_not_embedded';

// The tags that may wrap the one picture in a <figure>, or the one <iframe>.
const WRAPS = new Set(['p', 'div', 'center']);
// What a <video> may hold besides its sources and tracks: the words a browser shows when it plays
// no video, which the block leaves out.
const FALLBACK = new Set(['a', 'p', 'br', 'b', 'strong', 'i', 'em', 'code', 'span']);
// The player addresses embedded: YouTube's and youtube-nocookie's /embed/<id>, Vimeo's /video/<id>.
const PLAYERS = [
  { hosts: ['youtube.com', 'www.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'], path: /^\/embed\/[\w-]+\/?$/ },
  { hosts: ['player.vimeo.com'], path: /^\/video\/\d+\/?$/ },
];

// An HTML block as its parts in order: each tag { name, close, raw (its attributes), src } and each
// run of text { text }, blank runs left out; null past MAX_HTML, as htmlImage.
function partsOf(html) {
  const s = str(html);
  if (s.length > MAX_HTML) return null;
  const parts = [];
  let at = 0;
  const words = (t) => t.trim() !== '' && parts.push({ text: t });
  for (const m of s.matchAll(TAG)) {
    words(s.slice(at, m.index));
    parts.push({ name: m[2].toLowerCase(), close: !!m[1], raw: m[3], src: m[0] });
    at = m.index + m[0].length;
  }
  words(s.slice(at));
  return parts;
}

// The parts inside the one `name` element the block holds, maybe in WRAPS tags; else null. Only an
// <iframe> may be left unclosed.
function inside(parts, name) {
  const open = parts.findIndex((p) => p.name === name);
  const end = parts.findLastIndex((p) => p.name === name);
  if (open === -1 || parts[open].close) return null;
  if (end === open ? name !== 'iframe' : !parts[end].close) return null;
  const outer = [...parts.slice(0, open), ...parts.slice(end + 1)];
  return outer.every((p) => WRAPS.has(p.name)) ? parts.slice(open + 1, end) : null;
}

// Text that is one Markdown image, ![alt](src), as [image block]; else null.
function markdownImage(text) {
  const runs = (parser.parseInline(text.trim(), {})[0]?.children ?? []).filter((t) => !(t.type === 'text' && t.content === ''));
  if (runs.length !== 1 || runs[0].type !== 'image') return null;
  const src = safeUrl(str(runs[0].attrGet('src')));
  const alt = str(runs[0].content).replace(/\s+/g, ' ').trim();
  return src === null ? null : [{ type: 'image', src, ...(alt ? { alt } : {}) }];
}

// A <figure> of one picture (an <img>, maybe in <p> or <div>, or a Markdown image) and at most one
// <figcaption>, as a figure block: the image its child, the caption's words its caption.
function figure(parts) {
  const body = inside(parts, 'figure');
  if (!body) return null;
  let image = null;
  let caption = null;
  let words = null; // the source inside an open <figcaption>
  for (const p of body) {
    if (words) {
      if (p.name === 'figcaption' && p.close) [caption, words] = [visibleText(words.join('')).replace(/\s+/g, ' ').trim(), null];
      else words.push(p.text ?? p.src);
    } else if (p.name === 'figcaption' && !p.close && caption === null) words = [];
    else if (p.name === 'img' && !p.close && image === null) image = htmlImage(p.src) ?? [];
    else if (p.text !== undefined && image === null) image = markdownImage(p.text) ?? [];
    else if (!WRAPS.has(p.name)) return null;
  }
  if (words || !image?.length) return null;
  return { type: 'figure', child: image[0], ...(caption ? { caption } : {}) };
}

// A <video> as a video block: its src, else its first <source> with an address the import takes,
// its poster, loop, and each captions or subtitles <track> as { lang, src }. The block has no field
// for controls (a video block always shows them) or a track's label, so they go.
function video(parts) {
  const body = inside(parts, 'video');
  if (!body) return null;
  const attrs = attrsOf(parts.find((p) => p.name === 'video').raw);
  let src = safeUrl(attrs.get('src') ?? '');
  const captions = [];
  for (const p of body) {
    if (p.text !== undefined || FALLBACK.has(p.name) || p.close) continue;
    const a = attrsOf(p.raw);
    const url = safeUrl(a.get('src') ?? '');
    if (p.name === 'source') src ??= url;
    else if (p.name === 'track') {
      if (url !== null && ['', 'captions', 'subtitles'].includes((a.get('kind') ?? '').toLowerCase())) captions.push({ ...(a.get('srclang') ? { lang: a.get('srclang') } : {}), src: url });
    } else return null;
  }
  if (src === null) return null;
  const poster = safeUrl(attrs.get('poster') ?? '');
  return { type: 'video', src, ...(poster ? { poster } : {}), ...(attrs.has('loop') ? { loop: true } : {}), ...(captions.length ? { captions } : {}) };
}

// An <iframe> of a player as a video block of its address, in a figure captioned with its title
// when it has one; any other iframe with a web address as { host }; else null.
function iframe(parts) {
  const body = inside(parts, 'iframe');
  if (!body || body.length) return null;
  const attrs = attrsOf(parts.find((p) => p.name === 'iframe').raw);
  const src = safeUrl(attrs.get('src') ?? '');
  let url;
  try {
    url = new URL(src ?? '');
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase();
  if (!PLAYERS.some((p) => p.hosts.includes(host) && p.path.test(url.pathname))) return { host };
  const player = { type: 'video', src };
  const title = (attrs.get('title') ?? '').replace(/\s+/g, ' ');
  return { block: title ? { type: 'figure', child: player, caption: title } : player };
}

/**
 * An HTML block that is one <figure>, <video> or <iframe> as { block }: a figure or video block,
 * a player's <iframe> a video block of its address. An <iframe> with a web address that is no YouTube or Vimeo player gives { host }, its
 * host, and reads as before. Anything else, or an address the import refuses, gives null.
 */
export function htmlMedia(html) {
  const parts = partsOf(html);
  if (!parts) return null;
  const read = figure(parts) ?? video(parts);
  return read ? { block: read } : iframe(parts);
}

/**
 * A paragraph that is one <video> on one line, `<video src="…"></video>`, as [video block]; else
 * null. Markdown starts an HTML block at a <video> only when the tag stands alone on its line.
 */
export function paragraphVideo(node) {
  const source = str(node.children[0]?.tok?.content).trim();
  if (!/^<video[\s>]/i.test(source)) return null;
  const read = video(partsOf(source) ?? []);
  return read ? [read] : null;
}
