// SPDX-License-Identifier: Apache-2.0
// A Word equation (Office Math, m:oMath) as TeX for an equation block, or as words that keep the meaning in a
// line of text: 1/2, c², √(a+b), ∑_(i=1)^n. What it has no reading for keeps its words and is `lost`, so the import can
// say so. Read with a stack, not recursion, and nested at most MAX_NEST deep; deeper it is words only.

import { raisedChars } from './office-words.js';
import { localName } from './xml-read.js';

const MAX_NEST = 64;
const FUNCTIONS = new Set('sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth log ln lg exp lim limsup liminf max min sup inf det dim ker gcd arg deg'.split(' '));
const pairs = (s) => new Map(s.trim().split(/\s+/).map((x) => [[...x][0], `\\${[...x].slice(1).join('')} `]));
// A sign and its command in TeX.
const COMMANDS = pairs(`
  αalpha βbeta γgamma δdelta εvarepsilon ϵepsilon ζzeta ηeta θtheta ϑvartheta ιiota κkappa λlambda μmu µmu νnu ξxi πpi ϖvarpi ρrho ϱvarrho
  σsigma ςvarsigma τtau υupsilon φvarphi ϕphi χchi ψpsi ωomega ΓGamma ΔDelta ΘTheta ΛLambda ΞXi ΠPi ΣSigma ΥUpsilon ΦPhi ΨPsi ΩOmega
  ×times ÷div ·cdot ⋅cdot ∙cdot ∗ast ±pm ∓mp ∘circ ≤leq ≥geq ≠neq ≈approx ≡equiv ≅cong ∼sim ≃simeq ∝propto ≪ll ≫gg ∞infty ∂partial ∇nabla
  ∑sum ∏prod ∐coprod ∫int ∬iint ∭iiint ∮oint √surd ∈in ∉notin ∋ni ⊂subset ⊃supset ⊆subseteq ⊇supseteq ∪cup ∩cap ∅emptyset ∀forall ∃exists ¬neg ∧wedge ∨vee
  →to ←leftarrow ↔leftrightarrow ⇒Rightarrow ⇐Leftarrow ⇔Leftrightarrow ↦mapsto ↑uparrow ↓downarrow …ldots ⋯cdots ⋮vdots ⋱ddots ∠angle ⊥perp ∥parallel ∣mid
  ⊕oplus ⊗otimes ℏhbar ℓell ∴therefore ∵because ∖setminus \\backslash ~sim ^wedge
`);
const LETTERS = new Map(Object.entries({ ℝ: 'R', ℕ: 'N', ℤ: 'Z', ℚ: 'Q', ℂ: 'C', ℙ: 'P' }));
const DOUBLE = new Map([...LETTERS].map(([sign, letter]) => [letter, sign]));
const BIG = pairs('∑sum ∏prod ∐coprod ∫int ∬iint ∭iiint ∮oint ⋃bigcup ⋂bigcap ⋁bigvee ⋀bigwedge ⨁bigoplus ⨂bigotimes ⨀bigodot');
const FENCES = new Map(Object.entries({ '(': '(', ')': ')', '[': '[', ']': ']', '{': '\\{', '}': '\\}', '|': '|', '‖': '\\|', '∥': '\\|', '⌊': '\\lfloor ', '⌋': '\\rfloor ', '⌈': '\\lceil ', '⌉': '\\rceil ', '⟨': '\\langle ', '⟩': '\\rangle ', '〈': '\\langle ', '〉': '\\rangle ', '/': '/', '': '.' }));
// An accent: its sign as it stands over a letter, its command over one letter, and over more.
const ACCENTS = [['\u0302^ˆ', 'hat', 'widehat'], ['\u0303~˜', 'tilde', 'widetilde'], ['\u0304\u0305¯', 'bar', 'overline'], ['\u20d7→', 'vec', 'overrightarrow'], ['\u0307˙', 'dot'], ['\u0308¨', 'ddot'], ['\u030cˇ', 'check'], ['\u0306˘', 'breve'], ['\u0301´', 'acute'], ['\u0300`', 'grave']];

const attr = (node, name) => (node ? Object.entries(node.attrs).find(([k]) => localName(k) === name)?.[1] : undefined);
const child = (node, name) => node?.children.find((c) => localName(c.name) === name);
const val = (node, name) => attr(child(node, name), 'val');
const on = (node, name) => !!child(node, name) && !/^(?:0|false|off)$/i.test(val(node, name) ?? '');
const decode = (s) => s.replace(/&(?:#[xX]([0-9a-fA-F]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/g, (_, hex, dec, name) => {
  if (name) return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name];
  const n = hex ? parseInt(hex, 16) : Number(dec);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd';
});
// Signs with no width that Word leaves between factors, and letters written as mathematical alphabets.
const clean = (s) => s.replace(/\n/g, ' ').replace(/[\u200b\u2061-\u2064]/g, '').replace(/[\u{1d400}-\u{1d7ff}]/gu, (c) => c.normalize('NFKC'));
const single = (s) => !s.includes('\n') && /^.\p{M}*$/su.test(s.trim());

// `s` without the space around it, but with one line end where a tab or a line break (WORDS.gap) stood there, so the words on each side of it stay apart.
function trimmed(s) {
  const t = s.trim();
  if (!t) return '';
  const at = s.indexOf(t);
  return (s.slice(0, at).includes('\n') ? '\n' : '') + t + (s.slice(at + t.length).includes('\n') ? '\n' : '');
}

// Each reading (words or TeX) takes a part of an equation to { s, k }: its text, and what kind of thing it is, so
// a script, a fraction or a root knows whether it needs parentheses. k: none, atom (a number, a letter, a word,
// something in parentheses), script (x²), root, prod (2x), frac, func (sin x), expr (a+b).
const NONE = { s: '', k: 'none' };
// Whether white space stood first or last in a part of the file (`lead`, `trail`), also when its text here is trimmed; TeX has spaces of its own.
const leads = (p) => !!(p?.lead || p?.gap);
const trails = (p) => !!(p?.trail || p?.gap);
const SPACE = { s: ' ', k: 'space', lead: true, trail: true };
const paren = (x) => (x.k === 'atom' ? x.s : `(${x.s})`);
const script = (x, sign, how) => (x.k === 'none' ? '' : raisedChars(x.s.replace(/[^\S\n]/g, ''), how) ?? sign + paren(x));
const within = (kinds, x) => (kinds.includes(x.k) ? x.s : `(${x.s})`);

const ROOTS = new Map([['', '√'], ['2', '√'], ['3', '∛'], ['4', '∜']]);

const WORDS = {
  // A tab or a line break: a line end until the whole equation is read, then a space.
  gap: { s: '\n', k: 'space', gap: true },
  // A space between two parts, where white space stood at the edge of one.
  between: { ...SPACE, gap: true },
  run(text, { roman, double, align }) {
    let s = align ? text.replaceAll('&', '') : text;
    if (double) s = s.replace(/[A-Z]/g, (c) => DOUBLE.get(c) ?? c);
    const t = s.trim();
    if (!t) return { s, k: s ? 'space' : 'none' };
    const atom = /^(?:\p{N}+(?:[.,]\p{N}+)*|\p{L}\p{M}*|∞)$/u.test(t) || (roman && /^\p{L}+$/u.test(t));
    return { s, k: atom ? 'atom' : /^[\p{L}\p{M}\p{N}.,′']+$/u.test(t) ? 'prod' : 'expr' };
  },
  row(parts) {
    // The words so far as pieces, and their last two characters: testing the end of one growing string copies all of it each time.
    const out = [];
    let end = '';
    const add = (piece) => {
      out.push(piece);
      end = (end + piece.slice(-2)).slice(-2);
    };
    for (const [i, p] of parts.entries()) {
      const before = /[\p{L}\p{M}\p{N})\]²³¹⁰-ₜ]$/u.test(end);
      const after = /^[\p{L}\p{N}([√∛∜]/u.test(parts[i + 1]?.s ?? '');
      if (p.k === 'frac' && parts.length > 1 && (before || after)) add(`(${p.s})`);
      else add((before && (p.k === 'func' || p.k === 'before' || p.k === 'big') ? ' ' : '') + p.s + (p.k === 'func' && after ? ' ' : ''));
    }
    const seen = parts.filter((p) => p.k !== 'space');
    return { s: out.join(''), k: seen.length === 1 ? seen[0].k : parts.some((p) => p.k === 'expr' || p.k === 'big' || p.gap) ? 'expr' : 'prod' };
  },
  frac: (n, d, bar) => (bar ? { s: `${within(['atom', 'script', 'root', 'prod'], n)}/${within(['atom', 'script', 'root'], d)}`, k: 'frac', lost: n.k === 'none' || d.k === 'none' } : { s: `${n.s} ${d.s}`, k: 'expr', lost: true }),
  // Its base as it is seen, E=mc² also when all of E=mc is the base; parentheses only where the sign would join another.
  scripts: (e, sub, sup) => ({ s: (['frac', 'script', 'root'].includes(e.k) || /[²³¹⁰-ₜ]$/.test(e.s) ? `(${e.s})` : e.s) + script(sub, '_', 'sub') + script(sup, '^', 'sup'), k: 'script' }),
  before(e, sub, sup) {
    const [lo, hi] = [raisedChars(sub.s, 'sub'), raisedChars(sup.s, 'sup')];
    return { s: `${hi ?? `${sup.s} `}${lo ?? `${sub.s} `}${e.s}`, k: 'before', lost: hi === null || lo === null };
  },
  root(e, deg) {
    const sign = ROOTS.get(deg.s.trim());
    return sign ? { s: sign + paren(e), k: 'root' } : { s: `${paren(e)}^(1/${paren(deg)})`, k: 'script' };
  },
  big: (chr, sub, sup, e) => ({ s: `${chr}${script(sub, '_', 'sub')}${script(sup, '^', 'sup')} ${within(['atom', 'script', 'root', 'prod', 'func', 'big', 'frac', 'none'], e)}`, k: 'big', lost: !chr }),
  fence: (open, close, sep, es) => ({ s: open + es.map((e) => e.s).join(sep === '|' ? sep : `${sep} `) + close, k: open && close ? 'atom' : 'expr' }),
  grid: (rows) => ({ s: rows.map((r) => r.map((c) => c.s).join(', ')).join('; '), k: 'expr' }),
  lines: (rows) => ({ s: rows.map((r) => r.s.trim()).join('; '), k: 'expr' }),
  func: (name, e) => ({ s: trimmed(name.s) + (e.k === 'none' ? '' : e.k === 'atom' && /^[([|{]/.test(e.s) ? e.s : ['atom', 'script', 'root'].includes(e.k) ? ` ${e.s}` : `(${e.s})`), k: 'func' }),
  limit: (e, lim, how) => ({ s: `${trimmed(e.s)}${how === 'sub' ? '_' : '^'}${paren(lim)}`, k: 'atom' }),
  accent(e, [signs]) {
    return single(e.s) ? { s: e.s.trim() + signs[0], k: 'atom' } : { ...e, lost: true };
  },
  bar: (e, top) => (single(e.s) ? { s: e.s.trim() + (top ? '\u0305' : '\u0332'), k: 'atom' } : { ...e, lost: true }),
  brace: (e) => ({ ...e, lost: true }),
  box: (e) => e,
  hidden: () => NONE,
};

const simple = (s) => /^(?:[\p{L}\p{N}]|\\[A-Za-z]+ ?)$/u.test(s);
const based = (e) => (simple(e.s) ? e.s.trimEnd() : `{${e.s}}`);
const low = (x) => (x.k === 'none' ? '' : `_{${x.s}}`);
const high = (x) => (x.k === 'none' ? '' : `^{${x.s}}`);
const tex = (s) => ({ s, k: 'tex' });
// TeX that ends or starts with a number or a letter, bold ones too, but not with a command such as \leq.
const WORD_END = /(?:(?<!\\[A-Za-z]*)[\p{L}\p{N}]|\\math(?:bf|rm|bb)\{[A-Za-z0-9]+\})$/u;
const WORD_START = /^(?:[\p{L}\p{N}]|\\math(?:bf|rm|bb)\{)/u;

const TEX = {
  gap: { ...tex('\\;'), gap: true },
  between: SPACE,
  run(text, { roman, upright, double, bold, align }) {
    if (!text) return NONE;
    if (upright && !FUNCTIONS.has(text.trim())) return { ...tex(`\\text{${text.replace(/[{}$%#&_]/g, '\\$&')}}`), lost: /[\\^~]/.test(text) };
    const name = text.trim();
    if (roman && FUNCTIONS.has(name)) return tex(`\\${name} `);
    if (roman && /^[A-Za-z]{2,}$/.test(name)) return tex(`\\mathrm{${name}}`);
    let s = '';
    const chars = [...text];
    for (const [i, c] of chars.entries()) {
      if (align && c === '&') s += '&';
      else if (/\s/.test(c)) s += /[\p{L}\p{N}]/u.test(chars[i - 1] ?? '') && /[\p{L}\p{N}]/u.test(chars[i + 1] ?? '') ? '\\ ' : ' ';
      else s += COMMANDS.get(c) ?? (LETTERS.has(c) ? `\\mathbb{${LETTERS.get(c)}}` : c === '′' ? "'" : c === '−' ? '-' : /[{}$%#&_]/.test(c) ? `\\${c}` : c);
    }
    if (double && /^[A-Z]+$/.test(name)) s = `\\mathbb{${name}}`;
    else if (bold && /^[A-Za-z0-9]+$/.test(name)) s = `\\mathbf{${name}}`;
    return tex(s);
  },
  row(parts) {
    // TeX shows no plain space, so one between two numbers or letters is written as one it shows, as in a run.
    const out = [];
    let last = '';
    let space = false;
    for (const { s, lead, trail } of parts) {
      const t = s.trim();
      if (t && (space || lead) && WORD_END.test(last) && WORD_START.test(t)) out.push('\\ ');
      out.push(s);
      if (t) last = t.slice(-40);
      space = !!trail || (space && !t);
    }
    return tex(out.join(''));
  },
  frac: (n, d, bar) => tex(`${bar ? '\\frac' : '\\genfrac{}{}{0pt}{}'}{${n.s}}{${d.s}}`),
  scripts: (e, sub, sup) => tex(based(e) + low(sub) + high(sup)),
  before: (e, sub, sup) => tex(`{}${low(sub)}${high(sup)}${e.s}`),
  root: (e, deg) => tex(`\\sqrt${deg.s ? `[{${deg.s}}]` : ''}{${e.s}}`),
  big: (chr, sub, sup, e) => ({ ...tex(`${(BIG.get(chr) ?? chr).trimEnd()}${low(sub)}${high(sup)} ${e.s}`), lost: !BIG.has(chr) }),
  fence: (open, close, sep, es) => ({ ...tex(`\\left${FENCES.get(open)}${es.map((e) => e.s).join(sep === '|' ? '\\mid ' : TEX.run(sep, {}).s)}\\right${FENCES.get(close)}`), lost: !FENCES.has(open) || !FENCES.has(close) }),
  grid: (rows) => tex(`\\begin{matrix}${rows.map((r) => r.map((c) => c.s).join(' & ')).join(' \\\\ ')}\\end{matrix}`),
  lines(rows) {
    const env = rows.some((r) => r.align) ? 'aligned' : 'gathered';
    return tex(`\\begin{${env}}${rows.map((r) => r.s).join(' \\\\ ')}\\end{${env}}`);
  },
  func: (name, e) => tex(`${name.s} ${e.s}`),
  limit: (e, lim, how) => tex(FUNCTIONS.has(e.s.trim().slice(1)) ? `${e.s.trim()}${how === 'sub' ? '_' : '^'}{${lim.s}} ` : `\\${how === 'sub' ? 'under' : 'over'}set{${lim.s}}{${e.s}}`),
  accent: (e, [, one, more]) => (simple(e.s) || !more ? tex(`\\${one}{${e.s}}`) : tex(`\\${more}{${e.s}}`)),
  bar: (e, top) => tex(`\\${top ? 'over' : 'under'}line{${e.s}}`),
  brace: (e, chr, top) => (chr === '⏞' && top ? tex(`\\overbrace{${e.s}}`) : chr === '⏟' && !top ? tex(`\\underbrace{${e.s}}`) : { ...e, lost: true }),
  box: (e, framed) => (framed ? tex(`\\boxed{${e.s}}`) : e),
  hidden: (e) => tex(`\\phantom{${e.s}}`),
};

// What `node` (a run, or a part nested too deep) says, in order: its words, a null where a tab or a line break stands
// between them; its note and comment references go to `met`, and what it holds that is none of these to `lose`.
function said(node, met, lose) {
  const out = [];
  let s = '';
  const stack = [...node.children].reverse();
  while (stack.length) {
    const n = stack.pop();
    const name = localName(n.name);
    // Word saves lastRenderedPageBreak where a page ended when it last laid the file out: nothing of the equation's.
    if (/^(?:del|moveFrom|fldChar|instrText|lastRenderedPageBreak|\w*Pr)$/.test(name)) continue;
    if (name === 't') s += clean(decode(n.text));
    else if (name === 'noBreakHyphen') s += '-';
    else if (name === 'tab' || name === 'br' || name === 'cr') {
      if (s) out.push(s);
      out.push(null);
      s = '';
    } else if (name === 'footnoteReference' || name === 'endnoteReference') met.notes.push(n);
    else if (name === 'commentReference') met.comments++;
    else {
      lose();
      for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i]);
    }
  }
  if (s || !out.length) out.push(s);
  return out;
}

// Kinds that hold others and add nothing of their own; and those that hold no words of the equation.
const HOLDS = new Set(['oMath', 'oMathPara', 'e', 'num', 'den', 'sub', 'sup', 'deg', 'fName', 'lim', 'mr', 'ins', 'moveTo', 'sdt', 'sdtContent', 'smartTag', 'hyperlink']);
const SILENT = /(?:Pr|^bookmarkStart|^bookmarkEnd|^proofErr|^del|^moveFrom|^commentRange(?:Start|End))$/;

/**
 * Office Math `node` (an m:oMath) as { text, lead, trail, lost, notes, comments }: as TeX with `as` 'tex', else as words;
 * `lead` and `trail` when white space stood first and last in it (both when it was all there was), `lost` when a part of it
 * could not be read, `notes` the footnote and endnote references in it, `comments` how many comments it holds.
 */
export function readMath(node, as) {
  const write = as === 'tex' ? TEX : WORDS;
  let lost = false;
  const lose = () => (lost = true);
  const met = { notes: [], comments: 0 };
  // A run's words as a part. Words in \text keep the space around them, and TeX shows it.
  const piece = (text, how) => {
    if (text === null) return write.gap;
    const edges = how.upright && write === TEX ? {} : { lead: /^\s/.test(text), trail: /\s$/.test(text) };
    return { ...write.run(text, how), ...edges };
  };
  // Each frame an element open there, `got` its read parts as [name, part]; an element is built when its last child is read.
  const stack = [{ n: node, name: 'oMath', i: 0, got: [] }];
  let root = NONE;
  const done = (frame, part) => {
    if (part.lost) lost = true;
    if (stack.length) stack.at(-1).got.push([frame.name, part]);
    else root = part;
  };
  while (stack.length) {
    const top = stack.at(-1);
    if (top.i === top.n.children.length) {
      stack.pop();
      done(top, build(top, write, lose));
      continue;
    }
    const n = top.n.children[top.i++];
    const name = localName(n.name);
    if (SILENT.test(name)) continue;
    if (name === 'r') {
      const pr = n.children.find((c) => c.name === 'm:rPr') ?? child(n, 'rPr');
      const upright = on(pr, 'nor');
      const how = { upright, roman: upright || val(pr, 'sty') === 'p' || top.name === 'fName', double: val(pr, 'scr') === 'double-struck', bold: /^bi?$/.test(val(pr, 'sty') ?? ''), align: top.name === 'e' && stack.at(-2)?.name === 'eqArr' };
      for (const text of said(n, met, lose)) {
        if (how.align && text?.includes('&')) top.align = true;
        done({ name }, piece(text, how));
      }
    } else if (stack.length >= MAX_NEST) {
      lost = true;
      // One part, as the element it stands for: more would each be taken for an element of its own.
      const parts = said(n, met, lose).map((text) => piece(text, {}));
      done({ name }, parts.length === 1 ? parts[0] : { ...write.row(parts), lead: leads(parts[0]), trail: trails(parts.at(-1)) });
    } else stack.push({ n, name, i: 0, got: [] });
  }
  return { text: root.s.trim().replace(/[ \n]{2,}|\n/g, ' '), lead: leads(root), trail: trails(root), lost, ...met };
}

// `parts` in a row, with one space where white space stood at the edge of one of them and none stands there now.
function spaced(parts, write) {
  const out = [];
  let owed = false;
  for (const p of parts) {
    const last = out.at(-1);
    if (p.s) {
      if ((owed || p.lead) && !(last && /\s$/.test(last.s)) && !/^\s/.test(p.s)) out.push(last ? write.between : SPACE);
      out.push(p);
      owed = !!p.trail;
    } else owed ||= !!(p.lead || p.trail);
  }
  if (owed && !(out.length && /\s$/.test(out.at(-1).s))) out.push(SPACE);
  return out;
}

// An element whose children are read, as one part; `lead` and `trail` when white space stood at an edge of it where no sign of its own does.
function build(frame, write, lose) {
  const part = element(frame, write, lose);
  const { n, name, got } = frame;
  const pr = child(n, `${name}Pr`);
  const seen = ([, p]) => p.s || p.cells || p.lead || p.trail;
  if (HOLDS.has(name) && name !== 'mr') return part;
  if (name === 'phant' && child(pr, 'show') && !on(pr, 'show')) return part;
  const lead = !(name === 'nary' || name === 'rad' || (name === 'd' && val(pr, 'begChr') !== '')) && leads(got.find(seen)?.[1]);
  const trail = !(name === 'd' && val(pr, 'endChr') !== '') && trails(got.findLast(seen)?.[1]);
  return lead || trail ? { ...part, lead, trail } : part;
}

function element({ n, name, got, align }, write, lose) {
  const all = (kind) => got.filter(([k]) => k === kind).map(([, p]) => ({ ...p, s: trimmed(p.s) }));
  const one = (kind) => all(kind)[0] ?? NONE;
  const pr = child(n, `${name}Pr`);
  const e = one('e');
  switch (name) {
    case 'f': return write.frac(one('num'), one('den'), val(pr, 'type') !== 'noBar');
    case 'sSup': case 'sSub': case 'sSubSup': return write.scripts(e, one('sub'), one('sup'));
    case 'sPre': return write.before(e, one('sub'), one('sup'));
    case 'rad': return write.root(e, on(pr, 'degHide') ? NONE : one('deg'));
    case 'nary': return write.big(val(pr, 'chr') ?? '∫', one('sub'), one('sup'), e);
    case 'd': return write.fence(val(pr, 'begChr') ?? '(', val(pr, 'endChr') ?? ')', val(pr, 'sepChr') ?? '|', all('e'));
    case 'm': return write.grid(all('mr').map((r) => r.cells ?? [r]));
    case 'mr': return { ...NONE, cells: all('e') };
    case 'eqArr': return write.lines(all('e'));
    case 'func': return write.func(one('fName'), e);
    case 'limLow': case 'limUpp': return write.limit(e, one('lim'), name === 'limLow' ? 'sub' : 'sup');
    case 'acc': {
      const accent = ACCENTS.find(([signs]) => signs.includes(val(pr, 'chr') || '\u0302'));
      return accent ? write.accent(e, accent) : { ...e, lost: true };
    }
    case 'bar': return write.bar(e, val(pr, 'pos') === 'top');
    case 'groupChr': return write.brace(e, val(pr, 'chr') ?? '⏟', val(pr, 'pos') === 'top');
    case 'box': return e;
    // A frame with a side taken off, or a line struck through what it holds, says more than a frame.
    case 'borderBox': return { ...write.box(e, true), lost: !!pr?.children.some((c) => localName(c.name) !== 'ctrlPr') };
    case 'phant': return child(pr, 'show') && !on(pr, 'show') ? write.hidden(e) : e;
    default: {
      if (!HOLDS.has(name)) lose();
      const all = got.map(([, p]) => p).filter((p) => p.k !== 'none' || p.lead || p.trail);
      if (all.every((p) => p.gap || p.k === 'none')) return { ...NONE, align, lead: all.length > 0, trail: all.length > 0 };
      const parts = spaced(all, write);
      const row = parts.length > 1 ? write.row(parts) : parts[0] ?? NONE;
      return { s: row.s, k: row.k, align, lead: leads(all[0]), trail: trails(all.at(-1)) };
    }
  }
}
