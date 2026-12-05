// SPDX-License-Identifier: Apache-2.0
// equation-description: a display equation with no words saying what it is, so the text and email versions
// and screen readers give symbols and no meaning. Off until lint.equationDescription is true. No file or
// process access, as lint-core.js has none.

import { toPlainText } from '@portable-doc/text';

const said = (v) => (typeof v === 'string' ? v.trim() !== '' : Array.isArray(v) && v.length > 0);
// Words that say a paragraph is about the equation beside it, whole words, any case.
const REFERS = /\b(?:equations?|formula(?:s|e)?|where)\b/i;
// A paragraph's sentences, cut after . ! ? or : and the space that follows.
const sentences = (text) => text.split(/(?<=[.!?:])\s+/).map((s) => s.trim()).filter(Boolean);

// Does the paragraph `b`, before (`before` true) or after the equation, refer to it: one before that ends
// with a colon, or the sentence touching the equation (its last before, its first after) naming it.
function refersTo(b, before) {
  if (b?.type !== 'paragraph') return false;
  const text = toPlainText([b]).trim();
  if (before && text.endsWith(':')) return true;
  const all = sentences(text);
  const touching = before ? all.at(-1) : all[0];
  return touching !== undefined && REFERS.test(touching);
}

/**
 * equation-description: each display equation (an equation block with display true) under `byPath` (path to
 * block, nested ones too) with no alt or caption, none on a figure holding it either, and no paragraph just
 * before or after it in its own list that refers to it: one before ending in a colon, or the sentence touching
 * it holding "equation", "formula" or "where". Inline maths is left alone. None unless `on` is true.
 */
export function equationDescriptionProblems(byPath, on) {
  if (on !== true) return [];
  const out = [];
  for (const [path, b] of byPath) {
    if (b.type !== 'equation' || b.display !== true || said(b.alt) || said(b.caption)) continue;
    // A figure's caption describes the equation it holds, and the figure is what sits between paragraphs.
    let at = path;
    const parent = path.endsWith('/child') ? byPath.get(path.slice(0, -'/child'.length)) : undefined;
    if (parent?.type === 'figure') {
      if (said(parent.caption) || said(parent.alt)) continue;
      at = path.slice(0, -'/child'.length);
    }
    const cut = at.lastIndexOf('/');
    const index = Number(at.slice(cut + 1));
    if (Number.isInteger(index)) {
      const list = at.slice(0, cut);
      if (refersTo(byPath.get(`${list}/${index - 1}`), true) || refersTo(byPath.get(`${list}/${index + 1}`), false)) continue;
    }
    out.push({ rule: 'equation-description', path, message: 'the display equation has no words saying what it is, so screen readers and the text and email versions give symbols only; introduce it in the paragraph before (ending "is given by:"), explain it after ("where E is…"), or give it a caption or alt' });
  }
  return out;
}
