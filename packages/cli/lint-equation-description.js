// SPDX-License-Identifier: Apache-2.0
// lint's equation-description rule: a display equation that leaves text and screen-reader readers with symbols and
// no meaning. It is described by its own alt or caption, its figure's caption, or a paragraph beside it that refers
// to it: one just before ending on a colon or whose last sentence says equation, formula or where, or one just after
// whose first sentence does ("where E is the energy"). Inline math (an equation not display true) is left alone.
import { toPlainText } from '@portable-doc/text';

const filled = (v) => typeof v === 'string' && v.trim() !== '';
const REFERS = /\b(?:equations?|formulas?|formulae|where)\b/i;
const SENTENCES = /(?<=[.!?])\s+/;

// The paragraph's words, or null when `b` is not a paragraph.
const words = (b) => (b?.type === 'paragraph' ? toPlainText([b]).trim() : null);

// Does the paragraph `before` the equation introduce it: ends on a colon, or its last sentence refers to it.
function introduces(before) {
  const text = words(before);
  if (!text) return false;
  return text.endsWith(':') || REFERS.test(text.split(SENTENCES).at(-1));
}

// Does the paragraph `after` the equation explain it: its first sentence refers to it.
function explains(after) {
  const text = words(after);
  return Boolean(text) && REFERS.test(text.split(SENTENCES)[0]);
}

// The block beside `path` in its list, `step` places away (-1 before, 1 after), or undefined.
function beside(path, step, byPath) {
  const m = /^(.*\/)(\d+)$/.exec(path);
  return m ? byPath.get(`${m[1]}${Number(m[2]) + step}`) : undefined;
}

/**
 * equation-description, when `on` (portable-doc.json lint.equationDescription): each display equation (display true)
 * with no alt or caption, in no figure with a caption, and with no paragraph beside it referring to it. `byPath` maps
 * each block's pointer to the block, nested ones too, in document order. Not fixable: the words need a person.
 */
export function equationDescriptionProblems(byPath, on) {
  if (on !== true) return [];
  const out = [];
  for (const [path, b] of byPath) {
    if (b.type !== 'equation' || b.display !== true || filled(b.alt) || filled(b.caption)) continue;
    // In a figure, the figure is what sits between the paragraphs, and its caption describes the equation.
    const parentPath = path.endsWith('/child') ? path.slice(0, -'/child'.length) : null;
    const figure = parentPath && byPath.get(parentPath)?.type === 'figure' ? byPath.get(parentPath) : null;
    if (figure && filled(figure.caption)) continue;
    const at = figure ? parentPath : path;
    if (introduces(beside(at, -1, byPath)) || explains(beside(at, 1, byPath))) continue;
    out.push({ rule: 'equation-description', path, message: 'the display equation has no alt or caption and no paragraph beside it says what it is, so text and screen-reader readers get symbols with no meaning; introduce it ("The energy is given by:"), explain it after ("where E is the energy"), or give it alt' });
  }
  return out;
}
