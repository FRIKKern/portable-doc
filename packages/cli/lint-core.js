// SPDX-License-Identifier: Apache-2.0
// lint's rules, with no file or process access, so the docs-site playground bundles them for its
// Lint tab as `portable-doc lint` and the MCP lint tool use them.

import { toPlainText } from '@portable-doc/text';
import { anchors } from './anchors.js';
import { eachBlock, isHeading, levelOf } from './block-walk.js';
import { wordCount } from './doc-stats.js';
import { links } from './link-list.js';

/** Every rule lint checks, in the order it lists them. */
export const RULES = ['heading-jump', 'image-alt', 'link-words', 'empty-paragraph', 'duplicate-anchor', 'bare-url', 'long-paragraph', 'alt-filename'];

/** How many words a paragraph may have before long-paragraph flags it, when no limit is given. */
export const MAX_WORDS = 150;

const ADDRESS = ['href', 'src', 'poster', 'url'];
const blank = (v) => typeof v !== 'string' || v.trim() === '';
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|avif|bmp|tiff?|ico|heic|heif)$/i;

/** Is `alt` a file name or path (IMG_1234.jpg, ./img/hero.png) rather than words: it ends in an
 * image extension, or it has no space and a slash or an underscore before digits. */
export function isFileName(alt) {
  if (typeof alt !== 'string') return false;
  const a = alt.trim();
  if (a === '') return false;
  return IMAGE_EXT.test(a) || (!/\s/.test(a) && (/[/\\]/.test(a) || /_\d/.test(a)));
}

/** Is `b` a paragraph with no words and no link: what lint calls an empty paragraph. */
export const isEmptyParagraph = (b) => b.type === 'paragraph' && toPlainText([b]).trim() === '' && !links([b]).length;

// Every heading under `blocks`, nested ones too, as `portable-doc outline` lists them.
function headings(blocks) {
  const out = [];
  eachBlock(blocks, (b, path) => {
    if (isHeading(b)) out.push({ level: levelOf(b), text: toPlainText([b]).trim(), path, id: typeof b.id === 'string' && b.id !== '' ? b.id : null });
  });
  for (const [path, b] of byPath) {
    if (b.type !== 'paragraph') continue;
    const words = wordCount(toPlainText([b]));
    if (words > maxWords) out.push({ rule: 'long-paragraph', path, message: `the paragraph has ${words} words, more than ${maxWords}; split it` });
  }
  for (const [path, b] of byPath) {
    if (b.type === 'image' && isFileName(b.alt)) out.push({ rule: 'alt-filename', path, message: `the alt text ${show(b.alt.trim())} is a file name; say what the image shows` });
  }
  return out;
}

/**
 * A doc's problems, in rule order, each in document order: { rule, path, message }. `show` makes
 * an address, anchor or path from the doc safe to put in a message (the CLI escapes control and
 * bidi characters). `maxWords` is the most words a paragraph may have (long-paragraph).
 */
export function lint(blocks, show = String, { maxWords = MAX_WORDS } = {}) {
  const out = [];
  let previous = null;
  for (const h of headings(blocks)) {
    if (previous !== null && h.level > previous + 1) out.push({ rule: 'heading-jump', path: h.path, message: `h${previous} is followed by h${h.level}; make it h${previous + 1}` });
    previous = h.level;
  }
  const byPath = new Map();
  eachBlock(blocks, (b, path) => {
    byPath.set(path, b);
    if (b.type === 'image' && blank(b.alt)) out.push({ rule: 'image-alt', path, message: 'the image has no alt text; say what it shows in alt' });
  });
  for (const l of links(blocks)) {
    if (l.text !== '') continue;
    // A block's own address (an image's src, a video's poster) is not a link a reader clicks.
    const b = byPath.get(l.path);
    if (b && ADDRESS.some((k) => b[k] === l.href)) continue;
    out.push({ rule: 'link-words', path: l.path, message: `the link to ${l.href === '' ? '(no address)' : show(l.href)} has no words; give it text that says where it goes` });
  }
  for (const [path, b] of byPath) {
    if (isEmptyParagraph(b)) out.push({ rule: 'empty-paragraph', path, message: 'the paragraph has no words; write some or remove it' });
  }
  // Each heading's anchor before anchors() adds -2, -3: a repeat means #anchor reaches the first only.
  const first = new Map();
  for (const h of headings(blocks)) {
    const id = anchors([h])[0];
    if (!first.has(id)) first.set(id, h.path);
    else out.push({ rule: 'duplicate-anchor', path: h.path, message: `the anchor #${show(id)} is also the heading's at ${show(first.get(id))}, so links reach that one only; give one other words or its own id` });
  }
  for (const l of links(blocks)) {
    if (l.href !== '' && l.text === l.href) out.push({ rule: 'bare-url', path: l.path, message: `the link to ${show(l.href)} shows the address as its words; give it words that say where it goes` });
  }
  for (const [path, b] of byPath) {
    if (b.type !== 'paragraph') continue;
    const words = wordCount(toPlainText([b]));
    if (words > maxWords) out.push({ rule: 'long-paragraph', path, message: `the paragraph has ${words} words, more than ${maxWords}; split it` });
  }
  for (const [path, b] of byPath) {
    if (b.type === 'image' && isFileName(b.alt)) out.push({ rule: 'alt-filename', path, message: `the alt text ${show(b.alt.trim())} is a file name; say what the image shows` });
  }
  return out;
}
