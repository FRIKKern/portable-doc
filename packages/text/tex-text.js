// SPDX-License-Identifier: Apache-2.0
// An equation's TeX as text a reader without a math renderer can read: E = mc² for E = mc^2.
// A bounded tokenizer like the renderer's (packages/react/src/blocks/math.ts), same macro table,
// which tex-text.test.mjs keeps equal. An unknown macro stays as written, never guessed.

import { MAX_DEPTH } from './util.js';

export const MACROS = {
  '\\alpha': 'α', '\\beta': 'β', '\\gamma': 'γ', '\\delta': 'δ', '\\epsilon': 'ε', '\\theta': 'θ',
  '\\lambda': 'λ', '\\mu': 'μ', '\\pi': 'π', '\\sigma': 'σ', '\\phi': 'φ', '\\omega': 'ω',
  '\\Delta': 'Δ', '\\Gamma': 'Γ', '\\Sigma': 'Σ', '\\Omega': 'Ω', '\\infty': '∞', '\\sum': '∑',
  '\\int': '∫', '\\prod': '∏', '\\partial': '∂', '\\nabla': '∇', '\\cdot': '·', '\\times': '×',
  '\\div': '÷', '\\pm': '±', '\\mp': '∓', '\\leq': '≤', '\\geq': '≥', '\\neq': '≠',
  '\\approx': '≈', '\\equiv': '≡', '\\to': '→', '\\rightarrow': '→', '\\leftarrow': '←', '\\in': '∈',
  '\\notin': '∉', '\\subset': '⊂', '\\cup': '∪', '\\cap': '∩', '\\forall': '∀', '\\exists': '∃',
  '\\sqrt': '√',
};

const charMap = (from, to) => Object.fromEntries([...from].map((c, i) => [c, [...to][i]]));
const SUP = charMap('0123456789+-=()ni', '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ');
const SUB = charMap('0123456789+-=()aehijklmnoprstuvx', '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ');

// More than one term: brackets keep (a+b)/2 from reading a+b/2.
const wrap = (s) => (/[\s+\-=*/<>,±∓×÷·]/.test(s) ? `(${s})` : s);

function script(s, map, mark) {
  // A control space (\ before a space, a tab or a line break) is one token: its white space is the point.
  if (/^\\\s$/u.test(s)) return mark + s;
  const tight = s.replace(/\s+/g, '');
  if (tight !== '' && [...tight].every((c) => map[c])) return [...tight].map((c) => map[c]).join('');
  return tight === '' ? '' : [...tight].length === 1 ? mark + tight : `${mark}(${s})`;
}

// A \ before one character that is not a letter is TeX's control symbol, one token kept as written: \{ is a
// brace to show, not a group to open, and \_ is no subscript, so \{x\} reads \{x\}, not \x\.
const TOKEN = /(\s+)|(\\[a-zA-Z]+)|(\\[\s\S])|[\s\S]/uy;

function tokenize(tex) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  for (let m; (m = TOKEN.exec(tex)); ) {
    tokens.push({ v: m[0], at: m.index, kind: m[1] ? 'space' : m[2] ? 'macro' : m[3] ? 'symbol' : m[0] });
  }
  return tokens;
}

const skipSpace = (c) => {
  while (c.tokens[c.pos]?.kind === 'space') c.pos++;
};

// One atom: a group, a macro, \frac's two groups, or one character. `prev` is the atom before it.
function atom(c, prev) {
  const t = c.tokens[c.pos];
  if ((t.kind === '{' || t.v === '\\frac') && c.depth >= MAX_DEPTH) {
    c.pos = c.tokens.length;
    return c.tex.slice(t.at);
  }
  c.pos++;
  if (t.kind === 'space') return ' ';
  if (t.kind === '^' || t.kind === '_') return '';
  if (t.kind === '{') {
    c.depth++;
    const inner = row(c).trim();
    c.depth--;
    if (c.tokens[c.pos]?.kind === '}') c.pos++;
    return prev?.v === '\\sqrt' ? wrap(inner) : inner;
  }
  if (t.v === '\\frac') {
    c.depth++;
    const num = group(c).trim();
    const den = group(c).trim();
    c.depth--;
    return `${wrap(num)}/${wrap(den)}`;
  }
  return MACROS[t.v] ?? t.v;
}

// One argument of ^, _ or \frac: a group or a single atom; a closing brace is left to its row.
function group(c) {
  skipSpace(c);
  const t = c.tokens[c.pos];
  return !t || t.kind === '}' ? '' : atom(c, null);
}

// Atoms up to a closing brace, each with its ^ and _ written after it, subscript first.
// Whether out ends in a space is kept as each piece is added: asking out.endsWith(' ') flattened the whole row
// so far on every atom, a square on a long row of unknown macros.
function row(c) {
  let out = '';
  let endsInSpace = false;
  let prev = null;
  while (c.pos < c.tokens.length && c.tokens[c.pos].kind !== '}') {
    const t = c.tokens[c.pos];
    let text = atom(c, prev);
    // An unknown macro keeps a space before a letter, so \unknown{x} does not read \unknownx.
    if (prev?.kind === 'macro' && !MACROS[prev.v] && !endsInSpace && /^[a-zA-Z]/.test(text)) text = ` ${text}`;
    let sup = '';
    let sub = '';
    for (let j = c.pos; ; j++) {
      const k = c.tokens[j]?.kind;
      if (k === 'space') continue;
      if (k !== '^' && k !== '_') break;
      c.pos = j + 1;
      if (k === '^') sup = group(c);
      else sub = group(c);
      j = c.pos - 1;
    }
    const piece = text + script(sub, SUB, '_') + script(sup, SUP, '^');
    out += piece;
    if (piece !== '') endsInSpace = piece.endsWith(' ');
    if (t.kind !== 'space') prev = t;
  }
  return out;
}

/** One equation's TeX as readable text: symbols for macros, x² and x₁, (a+b)/2. Never throws. */
export function texText(tex) {
  const c = { tex, tokens: tokenize(tex), pos: 0, depth: 0 };
  let out = row(c);
  // A closing brace at the top closes nothing: it stays as written, and the rest reads on.
  while (c.pos < c.tokens.length) {
    c.pos++;
    out += '}' + row(c);
  }
  return out.trim();
}
