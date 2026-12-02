// SPDX-License-Identifier: Apache-2.0
// Equations in Markdown. toMarkdown writes an inline one as a paragraph that is only $`tex`$,
// which GitHub and GitLab show as math (blocks-apps.js equation); a $`…`$ span among other words
// stays inline code; a ```math fence is read in from-markdown.js beside the mermaid rule.
// GitHub, Obsidian, Jupyter and Pandoc notes write $$tex$$ and $tex$ (dollarMath): read as a
// math_inline token (from-markdown-inline.js), an inline equation node among words, and an
// equation block when it is the whole paragraph, display for $$.

import { str } from './util.js';

const dollar = (n) => n?.type === 'text' && str(n.tok.content) === '$';

/** A paragraph node that is one $`tex`$ span, or one $tex$ or $$tex$$, and nothing else as [equation block], else null. */
export function loneMath(node) {
  const runs = node.children.flatMap((c) => c.children).filter((c) => !(c.type === 'text' && str(c.tok.content) === ''));
  if (runs.length === 1 && runs[0].type === 'math_inline') {
    const tex = str(runs[0].tok.content);
    return [{ type: 'equation', tex, ...(runs[0].tok.meta?.display ? { display: true } : {}) }];
  }
  if (runs.length !== 3 || !dollar(runs[0]) || runs[1].type !== 'code_inline' || !dollar(runs[2])) return null;
  const tex = str(runs[1].tok.content);
  return tex.trim() === '' ? null : [{ type: 'equation', tex }];
}

// How far one $ looks for its closing $, so a line of prices costs no more than reading it.
const MATH_SCAN = 4096;
const space = (c) => c === undefined || /\s/.test(c);
const digit = (c) => c !== undefined && c >= '0' && c <= '9';

/**
 * The dollar maths opening at src[pos], up to `max`: { tex, display, end } or null. $$tex$$ is
 * display maths up to the next $$, its TeX trimmed, across lines. $tex$ is Pandoc's rule: the
 * opening $ is followed by a non-space, the closing $ is preceded by a non-space and not followed
 * by a digit, so "it costs $5 and $10" is text; any other $ on the way, or a backtick, ends the
 * try. A backslash keeps the next character in the TeX ("\$" never closes); $` is the code form.
 */
export function dollarMath(src, pos, max = src.length) {
  if (src[pos] !== '$') return null;
  const display = src[pos + 1] === '$';
  const from = pos + (display ? 2 : 1);
  if (!display && (space(src[from]) || src[from] === '`' || from >= max)) return null;
  const stop = Math.min(max, from + MATH_SCAN);
  for (let i = from; i < stop; i++) {
    const c = src[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (display) {
      if (c !== '$' || src[i + 1] !== '$' || i + 1 >= max) continue;
      const tex = src.slice(from, i).trim();
      return tex === '' ? null : { tex, display, end: i + 2 };
    }
    if (c === '`') return null;
    if (c !== '$') continue;
    if (space(src[i - 1]) || (i + 1 < max && digit(src[i + 1]))) return null;
    return { tex: src.slice(from, i), display, end: i + 1 };
  }
  return null;
}

/** Whether `$tex$` reads back as exactly `tex` (no line break, which a writer would turn into a hard break). */
export const dollarInline = (tex) => !tex.includes('\n') && dollarMath(`$${tex}$`, 0)?.end === tex.length + 2;

// A line that could open a block inside a paragraph (a list, quote, heading, fence, table row,
// admonition, setext underline or HTML) would break a $$ paragraph in two.
const OPENS_BLOCK = /^(?:[-+*#>=`~<|:_!?]|\d{1,9}[.)](?:\s|$)|$)/;

/** Whether $$ on a line, the TeX, and $$ on a line read back as the TeX, as one paragraph. */
export function dollarDisplay(tex) {
  if (tex.split('\n').some((l) => OPENS_BLOCK.test(l.trimStart()))) return false;
  const md = `$$\n${tex}\n$$`;
  const m = dollarMath(md, 0);
  return m?.end === md.length && m.tex === tex;
}
