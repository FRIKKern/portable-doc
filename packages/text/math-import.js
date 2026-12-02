// SPDX-License-Identifier: Apache-2.0
// Maths in Markdown. toMarkdown's own forms (blocks-apps.js equation): a paragraph that is only
// $`tex`$, which GitHub and GitLab show as math; a $`…`$ span among other words stays inline code;
// a ```math fence is read in from-markdown.js beside the mermaid rule. And the dollar forms
// GitHub, Obsidian, Jupyter and Pandoc notes write: $$tex$$ (on one line or across lines) and
// $tex$ by Pandoc's rule: the opening $ has a non-space after it, the closing $ a non-space before
// it and no digit after it, so "$5 and $10" stays text; \$ is a literal dollar; code comes first.

import { str } from './util.js';

const dollar = (n) => n?.type === 'text' && str(n.tok.content) === '$';
const SPACE = /\s/;
const DIGIT = /[0-9]/;

/** Whether the character at i follows an odd run of backslashes: escaped. */
function escaped(s, i) {
  let k = i;
  while (k > 0 && s[k - 1] === '\\') k--;
  return (i - k) % 2 === 1;
}

// The first closer at or after q, before max, or -1. A closer's test never looks at its opener, so
// a search remembers its answer for every later q up to it: the reads of a line are linear.
function finder(s, max, test) {
  let from = -1;
  let at = -1;
  return (q) => {
    if (from !== -1 && q >= from && (at === -1 || q <= at)) return at;
    from = q;
    at = -1;
    for (let c = s.indexOf('$', q); c !== -1 && c < max; c = s.indexOf('$', c + 1)) {
      if (test(c)) {
        at = c;
        break;
      }
    }
    return at;
  };
}

/** Finders for one source up to max: `$$` display closers and Pandoc's `$` closers. */
function finders(s, max) {
  return {
    max,
    display: finder(s, max, (c) => c + 1 < max && s[c + 1] === '$' && !escaped(s, c)),
    inline: finder(s, max, (c) => !escaped(s, c) && !SPACE.test(s[c - 1]) && !DIGIT.test(s[c + 1] ?? '')),
  };
}

/** The maths an unescaped $ at `pos` opens: { end, tex, display }, else null. */
function readAt(s, pos, f) {
  if (s[pos + 1] === '$') {
    const c = f.display(pos + 2);
    const tex = c === -1 ? '' : s.slice(pos + 2, c).trim();
    return tex === '' ? null : { end: c + 2, tex, display: true };
  }
  const next = s[pos + 1];
  // $`tex`$ is GitHub's inline form, read as code and dollars; a space or the end opens nothing.
  if (pos + 1 >= f.max || next === '`' || SPACE.test(next)) return null;
  const c = f.inline(pos + 1);
  return c === -1 ? null : { end: c + 1, tex: s.slice(pos + 1, c), display: false };
}

/** markdown-it: $$…$$ and $…$ as `math_inline` tokens, their TeX as written. */
export function dollarMath(md) {
  md.inline.ruler.after('escape', 'math_dollar', (state, silent) => {
    if (state.src.charCodeAt(state.pos) !== 0x24 || escaped(state.src, state.pos)) return false;
    if (state.pdMath?.max !== state.posMax) state.pdMath = finders(state.src, state.posMax);
    const m = readAt(state.src, state.pos, state.pdMath);
    if (!m) return false;
    if (!silent) {
      const tok = state.push('math_inline', '', 0);
      tok.content = m.tex;
      tok.markup = m.display ? '$$' : '$';
      tok.meta = { display: m.display };
    }
    state.pos = m.end;
    return true;
  });
}

/** Prose already escaped for Markdown, with each $ import would read as opening maths escaped. */
export function escDollars(s) {
  if (!s.includes('$')) return s;
  const f = finders(s, s.length);
  let out = '';
  let last = 0;
  for (let i = s.indexOf('$'); i !== -1; i = s.indexOf('$', i + 1)) {
    if (escaped(s, i) || !readAt(s, i, f)) continue;
    out += `${s.slice(last, i)}\\`;
    last = i;
  }
  return out + s.slice(last);
}

/** Whether import reads all of `s` as one maths span of this TeX, display or not. */
function reads(s, tex, display) {
  const m = readAt(s, 0, finders(s, s.length));
  return m !== null && m.end === s.length && m.tex === tex && m.display === display;
}

/** $tex$ when import reads it back as this TeX, else null. */
export const dollarSpan = (tex) => (!/[\r\n]/.test(tex) && reads(`$${tex}$`, tex, false) ? `$${tex}$` : null);

// A line that could start or end a block inside a paragraph: a list, quote, heading, fence, table,
// HTML, setext underline, admonition, tab or shortcode.
const BLOCKISH = /^(?:[-+*>#=|<`~_:!?{]|\d{1,9}[.)]|$)/;

/** $$, its TeX on the lines between, $$: when import reads it back as this TeX, else null. */
export function dollarBlock(tex) {
  const lines = tex.split(/\r\n?|\n/);
  if (tex.includes('$$') || lines.some((l) => BLOCKISH.test(l.trimStart()))) return null;
  const out = `$$\n${lines.join('\n')}\n$$`;
  return reads(out, tex, true) ? out : null;
}

/**
 * A paragraph node that is one $`tex`$ span, or one $tex$ or $$tex$$, and nothing else, as
 * [equation block] ($$ makes it display), else null.
 */
export function loneMath(node) {
  const runs = node.children.flatMap((c) => c.children).filter((c) => !(c.type === 'text' && str(c.tok.content) === ''));
  if (runs.length === 1 && runs[0].type === 'math_inline') {
    const tex = str(runs[0].tok.content);
    return [runs[0].tok.meta?.display ? { type: 'equation', tex, display: true } : { type: 'equation', tex }];
  }
  if (runs.length !== 3 || !dollar(runs[0]) || runs[1].type !== 'code_inline' || !dollar(runs[2])) return null;
  const tex = str(runs[1].tok.content);
  return tex.trim() === '' ? null : [{ type: 'equation', tex }];
}
