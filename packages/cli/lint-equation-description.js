// SPDX-License-Identifier: Apache-2.0
// lint's equation-description rule: a display equation dropped between paragraphs with nothing saying what it
// is. Text and email readers get its TeX, screen-reader users its symbols, and neither its meaning, unless a
// sentence next to it explains it ("The energy is given by:", "where m is the mass") or it has alt or a caption.
// No file or process access.

import { toPlainText } from '@portable-doc/text';

const filled = (v) => typeof v === 'string' && v.trim() !== '';
// The fields that hold a run of blocks one after another: the only places where one block comes before the next.
const RUNS = /\/(blocks|children|body)\/(\d+)$/;
// Words that tie a sentence to the equation next to it.
const REFERS = /\b(equations?|formulas?|formulae|where)\b/i;

// Does block `b` at `path` describe itself: its own alt or caption, or the caption of the figure it sits in.
function described(b, path, byPath) {
  if (filled(b.alt) || filled(b.caption)) return true;
  if (!path.endsWith('/child')) return false;
  const parent = byPath.get(path.slice(0, -'/child'.length));
  return parent?.type === 'figure' && filled(parent.caption);
}

// Does paragraph `p` explain the equation on its `side` ('before' or 'after'): the sentence touching it ends
// on a colon (before) or names an equation, formula or "where".
function explains(p, side) {
  if (p?.type !== 'paragraph') return false;
  const sentences = toPlainText([p]).trim().split(/(?<=[.!?])\s+/);
  const touching = side === 'before' ? sentences[sentences.length - 1] : sentences[0];
  return (side === 'before' && touching.endsWith(':')) || REFERS.test(touching);
}

/**
 * equation-description, when `on` (portable-doc.json lint.equationDescription): each display equation (display
 * true) with no alt or caption (its own or its figure's) and no paragraph straight before or after it that
 * explains it, the sentence touching it ending on a colon (before) or naming an equation, formula or "where".
 * Inline maths (display not true, inlineMath marks) is left alone. `byPath` maps each block's pointer to the
 * block, nested ones too, in document order.
 */
export function equationDescriptionProblems(byPath, on) {
  if (on !== true) return [];
  const out = [];
  for (const [path, b] of byPath) {
    if (b.type !== 'equation' || b.display !== true || described(b, path, byPath)) continue;
    const run = RUNS.exec(path);
    if (run) {
      const at = (i) => byPath.get(`${path.slice(0, run.index)}/${run[1]}/${i}`);
      const n = Number(run[2]);
      if (explains(at(n - 1), 'before') || explains(at(n + 1), 'after')) continue;
    }
    out.push({ rule: 'equation-description', path, message: 'the display equation has no sentence next to it saying what it is, and no alt or caption, so text, email and screen-reader readers get its symbols and not its meaning; write a sentence before it, such as "The energy is given by:", or after it, such as "where m is the mass"' });
  }
  return out;
}
