// SPDX-License-Identifier: Apache-2.0
// The files a doc references, by one walk: each image's src as `portable-doc images` lists it, each
// embed's target, and every other address the links walk finds (a link, a card's media, a video's
// poster, a chart's data file). Paths only: nothing is read from disk and no address is fetched.

import path from 'node:path';
import { eachBlock } from './block-walk.js';
import { addresses, isRelative, target } from './link-list.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const TYPES = new Set(['image', 'figure', 'field-image']);
const unset = (v) => v === undefined || v === null || v === '';

/** A field-image's value: an address, a JSON object text with a url, or an object with a url or src. */
export function fieldSrc(value) {
  if (isMap(value)) return [value.url, value.src].find((v) => typeof v === 'string') ?? '';
  if (typeof value !== 'string') return '';
  const t = value.trim();
  if (t.startsWith('{')) {
    try {
      const u = JSON.parse(t).url;
      if (typeof u === 'string' && u) return u;
    } catch {
      /* the string itself */
    }
  }
  return t;
}

/** Every image under `blocks`, in document order: { path, type, src, alt, width, height, block }; width and height null when unset. */
export function images(blocks) {
  const out = [];
  eachBlock(blocks, (b, at) => {
    if (!TYPES.has(b.type)) return;
    const field = b.type === 'field-image';
    const src = field ? fieldSrc(b.value) : typeof b.src === 'string' ? b.src : null;
    if (src === null) return; // a figure without a src of its own: its child image is listed itself
    const alt = [field ? b.label : b.type === 'figure' ? (b.alt ?? b.caption) : b.alt].find((v) => typeof v === 'string') ?? '';
    const dim = (v) => (unset(v) || field ? null : v);
    out.push({ path: at, type: b.type, src, alt, width: dim(b.width), height: dim(b.height), block: b });
  });
  return out;
}

// Addresses a reader's browser fetches from the web (//host too), or that carry their own bytes: listed, never judged.
const isWeb = (ref) => /^(?:https?:|data:)/i.test(ref) || ref.startsWith('//');

/**
 * Where `ref`, written in the doc named `name` (a relative path such as guide/setup.json), points:
 * { file, inside }. A relative ref is resolved from the doc's folder as images and links resolve it
 * (?query and #fragment dropped, %-escapes decoded; a backslash read as a slash, as Windows reads it),
 * file relative to the folder `name` is relative to, inside false when it leaves the doc's folder.
 * A /path (or \\path) is { file: the path, inside: false }; web and data: addresses { file: null,
 * inside: null }; any other scheme (file:, mailto:, C:) { file: null, inside: false }.
 */
export function placed(ref, name = 'doc.json') {
  if (isWeb(ref)) return { file: null, inside: null };
  const own = path.posix.normalize(target(ref).replace(/\\/g, '/'));
  if (own.startsWith('/')) return { file: own, inside: false };
  if (!isRelative(ref)) return { file: null, inside: false };
  const inside = own !== '..' && !own.startsWith('../');
  return { file: path.posix.normalize(path.posix.join(path.posix.dirname(name), own)), inside };
}

/**
 * Every file reference under `blocks`, in document order: { path, kind, ref, file, inside }, path the
 * block's JSON pointer, kind its type, ref as written, file and inside as `placed` gives them. A block's
 * own image src or embed target comes first, then the other addresses it holds; '' and #fragment-only
 * addresses name no file and are left out.
 */
export function references(blocks, name = 'doc.json') {
  const held = new Map();
  for (const a of addresses(blocks)) {
    if (!held.has(a.path)) held.set(a.path, []);
    held.get(a.path).push(a.href);
  }
  const srcs = new Map(images(blocks).map((r) => [r.path, r.src]));
  const out = [];
  eachBlock(blocks, (b, at) => {
    const refs = held.get(at) ?? [];
    const own = srcs.has(at) ? srcs.get(at) : b.type === 'embed' && typeof b.target === 'string' ? b.target : null;
    if (own !== null) {
      const i = refs.indexOf(own);
      if (i !== -1) refs.splice(i, 1);
      refs.unshift(own);
    }
    for (const ref of refs) if (ref.trim() !== '' && !ref.startsWith('#')) out.push({ path: at, kind: b.type, ref, ...placed(ref, name) });
  });
  return out;
}
