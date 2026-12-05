// SPDX-License-Identifier: Apache-2.0
// lint's equation-description rule: a display equation with no words saying what it is. The text and email
// versions, and screen readers, give its TeX or symbols only, so it needs a lead-in ("The energy is given by:"),
// a paragraph after it explaining its terms ("where m is the mass"), or an alt or caption. No file or process access.

const filled = (v) => typeof v === 'string' && v.trim() !== '';
// The fields that hold a run of blocks one after another: the only places where one block comes before the next.
const RUNS = /\/(blocks|children|body)\/(\d+)$/;
// Words in the sentence touching the equation that say the paragraph is about it.
const REFERS = /\b(?:equations?|formula[es]?|where)\b/i;
// A sentence ends at . ! or ? followed by a space.
const SENTENCE_END = /[.!?]["'\u201d\u2019)]*\s+/g;

const isDisplay = (b) => b?.type === 'equation' && b.display === true;
const isParagraph = (b) => b?.type === 'paragraph';

// Does equation `b` at `path` carry its own description: an alt or caption, or the caption of its figure.
function described(b, path, byPath) {
  if (filled(b.alt) || filled(b.caption)) return true;
  if (!path.endsWith('/child')) return false;
  const parent = byPath.get(path.slice(0, -'/child'.length));
  return parent?.type === 'figure' && filled(parent.caption);
}

// The sentence of paragraph `b` nearest the equation: its last when the paragraph comes before, its first after.
function touching(b, before, words) {
  const text = words(b).trim();
  const parts = text.split(SENTENCE_END);
  return before ? parts.at(-1) : parts[0];
}

/**
 * equation-description, when `on` (portable-doc.json lint.equationDescription): each display equation (an
 * equation block with display true) with no alt or caption, in no captioned figure, and with no paragraph straight
 * before it that ends in a colon or whose last sentence says equation, formula or where, nor one straight after it
 * whose first sentence does. A run of display equations shares the paragraphs around the run. Inline equations and
 * inline maths are left alone. `byPath` maps each block's pointer to the block, nested ones too, in document order;
 * `words(b)` gives a block's plain text.
 */
export function equationDescriptionProblems(byPath, on, words) {
  if (on !== true) return [];
  const out = [];
  for (const [path, b] of byPath) {
    if (!isDisplay(b) || described(b, path, byPath)) continue;
    const run = RUNS.exec(path);
    if (run) {
      const at = (i) => byPath.get(`${path.slice(0, run.index)}/${run[1]}/${i}`);
      let first = Number(run[2]);
      let last = first;
      while (isDisplay(at(first - 1))) first -= 1;
      while (isDisplay(at(last + 1))) last += 1;
      const before = at(first - 1);
      const after = at(last + 1);
      if (isParagraph(before) && (words(before).trim().endsWith(':') || REFERS.test(touching(before, true, words)))) continue;
      if (isParagraph(after) && REFERS.test(touching(after, false, words))) continue;
    }
    out.push({ rule: 'equation-description', path, message: 'the display equation has no words around it saying what it is, so text, email and screen-reader readers get symbols with no meaning; introduce it in the paragraph before ("The energy is given by:"), explain its terms in a paragraph after ("where m is the mass"), or give it a caption' });
  }
  return out;
}
