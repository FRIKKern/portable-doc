// SPDX-License-Identifier: Apache-2.0
// An inline equation as toMarkdown writes it (blocks-apps.js equation): a paragraph that is only
// $`tex`$, which GitHub and GitLab show as math. A $`…`$ span among other words stays inline code;
// a ```math fence is read in from-markdown.js beside the mermaid rule.
// Dollar maths, as GitHub, Obsidian, Jupyter and Pandoc write it: $$tex$$ (on one line or across
// lines) and $tex$, by Pandoc's rule: the opening $ has a non-space after it, the closing $ a
// non-space before it and no digit after it, so "it costs $5 and $10" stays text. \$ is a dollar,
// and a code span is code. A paragraph that is only one is an equation block; among words, an
// inline { type: 'equation', tex } node.

import { str } from './util.js';

const dollar = (n) => n?.type === 'text' && str(n.tok.content) === '$';

/** A paragraph node that is one $`tex`$ span, or one $$tex$$ or $tex$, and nothing else as [equation block], else null. */
export function loneMath(node) {
  const runs = node.children.flatMap((c) => c.children).filter((c) => !(c.type === 'text' && str(c.tok.content) === ''));
  if (runs.length === 1 && runs[0].type === 'math_inline') {
    const { content, markup } = runs[0].tok;
    return [{ type: 'equation', tex: content, ...(markup === '$$' ? { display: true } : {}) }];
  }
  if (runs.length !== 3 || !dollar(runs[0]) || runs[1].type !== 'code_inline' || !dollar(runs[2])) return null;
  const tex = str(runs[1].tok.content);
  return tex.trim() === '' ? null : [{ type: 'equation', tex }];
}

const DOLLAR = 0x24;
const space = (c) => c === undefined || /\s/.test(c);
// A $ with an even run of backslashes before it is bare.
function bare(s, i) {
  let k = i;
  while (k > 0 && s[k - 1] === '\\') k--;
  return (i - k) % 2 === 0;
}

/**
 * Where each bare $$ starts, and each bare lone $ that may close $tex$ (a non-space before it, no
 * digit after it), in order. Found once per text, so a paragraph of prices is read in linear time.
 */
function closers(src) {
  const double = [];
  const single = [];
  for (let i = src.indexOf('$'); i !== -1; i = src.indexOf('$', i + 1)) {
    if (!bare(src, i)) continue;
    if (src[i + 1] === '$') {
      double.push(i);
      i++;
      continue;
    }
    if (!space(src[i - 1]) && !/[0-9]/.test(src[i + 1] ?? '')) single.push(i);
  }
  return { double, single };
}

/** The first entry of a sorted list at or after `from`, else -1. */
function firstFrom(list, from) {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < from) lo = mid + 1;
    else hi = mid;
  }
  return lo < list.length ? list[lo] : -1;
}

/** markdown-it plugin: $$tex$$ and $tex$ as `math_inline` tokens, the TeX as content and the delimiter as markup. */
export function dollarMath(md) {
  md.inline.ruler.before('backticks', 'math_dollar', (state, silent) => {
    const { src, pos } = state;
    if (src.charCodeAt(pos) !== DOLLAR) return false;
    // The backslash escape rule reads \$ first, so a $ reached here is bare.
    const found = (state.dollarClosers ??= closers(src));
    const display = src[pos + 1] === '$';
    let end;
    let tex;
    if (display) {
      end = firstFrom(found.double, pos + 2);
      // Within a link's words, the closer is within them too.
      if (end === -1 || end + 2 > state.posMax) return false;
      tex = src.slice(pos + 2, end).trim();
    } else {
      // $`tex`$ is read by loneMath; a space after the $ opens nothing (Pandoc), nor does the
      // second $ of a $$ that closes nowhere.
      if (space(src[pos + 1]) || src[pos + 1] === '`' || (src[pos - 1] === '$' && bare(src, pos - 1))) return false;
      end = firstFrom(found.single, pos + 2);
      if (end === -1 || end + 1 > state.posMax) return false;
      tex = src.slice(pos + 1, end);
    }
    // A code span in it is code, read on its own; a blank one is text.
    if (tex === '' || tex.includes('`')) return false;
    if (!silent) {
      const tok = state.push('math_inline', 'math', 0);
      tok.content = tex;
      tok.markup = display ? '$$' : '$';
    }
    state.pos = end + (display ? 2 : 1);
    return true;
  });
}

// A paragraph line that would start a block, or a table, as the line after $$ in one: dollarSpan
// writes such TeX as a fence instead.
const OPENS_BLOCK = /^(?:[#>\-+*=_~<|!:[{`]|\d{1,9}[.)])|\|/;

/**
 * TeX as $tex$ (or $$tex$$ with `double`) on one line, as the import above reads it back, else
 * null: TeX holding a $, a backtick or a line break, or ending in a backslash that would escape
 * the closing $, is never written so. Among words, the caller sees that no digit follows it.
 */
export function dollarInline(tex, double = false) {
  const t = str(tex).trim();
  if (t === '' || /[$`\r\n]/.test(t) || !bare(`${t}$`, t.length)) return null;
  const d = double ? '$$' : '$';
  return `${d}${t}${d}`;
}

/**
 * An equation block in dollar maths, as the import above reads it back, else null: $$ on lines of
 * their own around display TeX (no blank or indented line, none that would open a block), or $tex$
 * (dollarInline). TeX holding a $ or a backtick is never written so.
 */
export function dollarSpan(tex, display) {
  if (!display) return dollarInline(tex);
  const t = str(tex).trim();
  if (t === '' || /[$`]/.test(t)) return null;
  const lines = t.split(/\r\n|\r|\n/);
  if (lines.some((l) => l === '' || l !== l.trim() || OPENS_BLOCK.test(l))) return null;
  return `$$\n${lines.join('\n')}\n$$`;
}
