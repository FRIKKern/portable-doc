// SPDX-License-Identifier: Apache-2.0
// fromLatex: a LaTeX article as a doc. The body between \begin{document} and \end{document} (else
// the whole file) is read; \title, \author and \date, wherever they are, give the title and meta.
//   \section to \subparagraph (starred too)       headings, a \label after one its id
//   blank lines, \par                              paragraphs
//   \textbf \emph \textit \texttt \sout \underline \uline marks; \href{url}{words} and \url links, \ref a #link
//   itemize, enumerate, description                lists (a description item: its bold term, then its text;
//                                                  an enumerate's \setcounter{enumi} its start)
//   equation, align, gather, \[ \], $$ $$          display equations, their TeX kept (align as aligned)
//   $…$ and \( \)                                  a paragraph of one: an equation; among words: inline code
//   tabular                                        a table, the first row its head when \hline or \midrule follows it
//   verbatim, lstlisting                           code, lstlisting's language= as lang
//   figure and table floats                        a figure: \includegraphics an image, \caption the caption
//   \footnote                                      [n] in the text and one footnote block at the end
//   framed                                         a callout; a bold Warning: or Warning — Title: first, as
//                                                  toLatex writes it, its tone and title
// A % comment is dropped. Any other command keeps its arguments' words, and any other environment
// its blocks, with one notice per name; \input and \include are not followed, a notice each.

import { MAX_DEPTH } from '@portable-doc/validate';
import { TONE_LABELS } from './callout-tone.js';
import { inlineText } from './inline.js';
import { importMeta } from './import-meta.js';
import { budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

// A comment line's place: it keeps the line count for notices and never makes a blank line.
const HIDDEN = '\uE000';
const SECTIONS = { section: 1, subsection: 2, subsubsection: 3, paragraph: 4, subparagraph: 5 };
const MARKS = { textbf: 'strong', emph: 'em', textit: 'em', sout: 'strikethrough', underline: 'underline', uline: 'underline' };
const REFS = new Set(['ref', 'eqref', 'autoref', 'cref', 'Cref', 'pageref', 'nameref']);
const META = new Set(['title', 'author', 'date']);
// Commands that are their words, and accents that go on the next letter.
const WORDS = {
  '\\': '\n', newline: '\n', and: ', ', ldots: '…', dots: '…', LaTeX: 'LaTeX', TeX: 'TeX', textbackslash: '\\', textasciitilde: '~', textasciicircum: '^', textbar: '|',
  ' ': ' ', '\n': ' ', ',': ' ', ';': ' ', ':': ' ', '!': '', '-': '', '@': '', '/': '', '#': '#', $: '$', '%': '%', '&': '&', _: '_', '{': '{', '}': '}',
};
const ACCENTS = { "'": '\u0301', '`': '\u0300', '^': '\u0302', '"': '\u0308', '~': '\u0303', '=': '\u0304', '.': '\u0307', u: '\u0306', v: '\u030C', H: '\u030B', c: '\u0327' };
// Layout commands dropped with their arguments, by how many they take.
const SKIP = { maketitle: 0, tableofcontents: 0, centering: 0, noindent: 0, medskip: 0, bigskip: 0, smallskip: 0, par: 0, protect: 0, newpage: 0, clearpage: 0, today: 0, raggedright: 0, vspace: 1, hspace: 1, setcounter: 2 };
const ONE = new Set([...Object.keys(MARKS), ...REFS, ...META, 'texttt', 'url', 'label', 'footnote', 'caption', 'input', 'include', 'includegraphics']);
const MATH = { equation: '', displaymath: '', multline: '', align: 'aligned', flalign: 'aligned', eqnarray: 'aligned', gather: 'gathered' };
const LISTS = new Set(['itemize', 'enumerate', 'description']);
// enumerate's counters by how deep it nests, and a \setcounter of one: a list's start less one.
const COUNTERS = ['enumi', 'enumii', 'enumiii', 'enumiv'];
const SET_COUNTER = /\\setcounter\s*\{\s*(enumi{1,3}|enumiv)\s*\}\s*\{\s*(-?\d+)\s*\}/y;
const FLAT = new Set(['center', 'flushleft', 'flushright', 'abstract']);
// Arguments after \begin{name} that are layout, not words.
const ENV_ARGS = { tabular: 1, 'tabular*': 2, tabularx: 2, minipage: 1 };

const NAME = /\\([A-Za-z]+\*?|[^A-Za-z]?)/y;
const GAP = /[ \t]*\n?[ \t]*/y;
const SPACE = /[\s\uE000]*/y;
const BEGIN = /\\begin\{([A-Za-z]+\*?)\}/y;
// \verb's delimiter is a character LaTeX reads as one: printable ASCII, no letter, space or *. So a
// \verb that never closes on its line is one of at most a few dozen per line, each read to its end once.
const VERBATIM = /\\begin\{(verbatim\*?|lstlisting)\}[\s\S]*?\\end\{\1\}|\\verb\*?([!-)+-@[-`{-~])[^\n]*?\2/y;
const VERB = /\\verb\*?([!-)+-@[-`{-~])([^\n]*?)\1/y;
const VERBATIM_OPEN = /\\begin\{(verbatim\*?|lstlisting)\}/y;
const ENV = /\\(begin|end)\{([^{}]*)\}/g;
const BLANK = /\n[ \t]*\n/y;
const BREAKS = /\\(?:begin\{|\[|(?:sub)*section(?![A-Za-z])|(?:sub)?paragraph(?![A-Za-z])|includegraphics(?![A-Za-z])|input(?![A-Za-z])|include(?![A-Za-z])|hrule(?![A-Za-z])|par(?![A-Za-z]))|\$\$/y;
const LABEL = /[ \t]*\n?[ \t]*\\label\{([^{}]*)\}/y;
const RULES = /^(?:\[[^\]]*\])?(?:\s|\uE000|\\(?:hline|toprule|midrule|bottomrule)(?![A-Za-z])|\\(?:cline|cmidrule)(?:\([^)]*\))?\{[^}]*\})*/;

const text = (value) => ({ type: 'text', value });
const clean = (s) => s.replaceAll(HIDDEN, '');
const unescape = (s) => clean(s).trim().replace(/\\([#%&_$])/g, '$1');
const sticky = (re, s, i) => ((re.lastIndex = i), re.exec(s));

/**
 * VERBATIM at s[i], its lazy scan for an \end{verbatim} or \end{lstlisting} run only when one comes
 * after i: `ends` keeps, per name, where the last one in `s` is (found once).
 */
function verbatimAt(s, i, ends) {
  const open = s.startsWith('\\begin{', i) ? sticky(VERBATIM_OPEN, s, i) : null;
  if (open) {
    if (!ends.has(open[1])) ends.set(open[1], s.lastIndexOf(`\\end{${open[1]}}`));
    if (ends.get(open[1]) < i) return null;
  }
  return sticky(VERBATIM, s, i);
}

/** The first of the sorted `list` above `from`, else -1: a binary search. */
function firstAfter(list, from) {
  if (!list) return -1;
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] > from) hi = mid;
    else lo = mid + 1;
  }
  return lo < list.length ? list[lo] : -1;
}

/**
 * The brace depth before each character of `s`, which characters a backslash escapes, each } and ]
 * by the depth before it, and each \begin{name} and \end{name} by name: one pass each, built when
 * first asked for.
 */
function indexOf$(s) {
  let braces = null;
  let envs = null;
  return {
    braces() {
      if (braces) return braces;
      const depth = new Int32Array(s.length + 1);
      const escaped = new Uint8Array(s.length + 1);
      const closes = new Map();
      const brackets = new Map();
      const push = (map, d, k) => (map.has(d) ? map.get(d).push(k) : map.set(d, [k]));
      let d = 0;
      for (let k = 0; k < s.length; k++) {
        depth[k] = d;
        const ch = s[k];
        if (ch === '\\') {
          depth[k + 1] = d;
          escaped[k + 1] = 1;
          k++;
        } else if (ch === '{') d++;
        else if (ch === '}') push(closes, d--, k);
        else if (ch === ']') push(brackets, d, k);
      }
      return (braces = { depth, escaped, closes, brackets });
    },
    envs() {
      if (envs) return envs;
      envs = new Map();
      for (const m of s.matchAll(ENV)) {
        const key = `${m[1]} ${m[2]}`;
        if (!envs.has(key)) envs.set(key, []);
        envs.get(key).push(m.index);
      }
      return envs;
    },
  };
}

/**
 * The places of `s`, found once and kept, that answer the scans a reader would repeat at each
 * opener: group(s, i, open) for each { and [ (each }, ] and brace depth from one pass, so a page of
 * groups that never close is read once, not once per opener), the last $ and \) (an inline
 * equation whose closer never comes), and each \begin{name} and \end{name} by name. `s` is most
 * often a piece of the file at `base`: then the answers come from one index of the whole file,
 * made once (c.index) and charged its length on the meter, not from one more index per piece, so
 * text nested a hundred groups deep holds one index, not a hundred.
 */
function places(s, base = null, c = null) {
  const last = new Map();
  let view = null;
  const from$ = () => {
    if (view) return view;
    if (c && base !== null && c.src.startsWith(s, base)) {
      if (!c.index) {
        c.meter.spend(c.src.length);
        c.index = indexOf$(c.src);
      }
      // The file's pass reads s as s's own would only where it starts afresh, not on an escaped character.
      if (!c.index.braces().escaped[base]) return (view = { index: c.index, off: base });
    }
    return (view = { index: indexOf$(s), off: 0 });
  };
  return {
    /** group(s, i, open), answered from the one pass. */
    group(i, open = '{') {
      if (s[i] !== open) return null;
      const { index, off } = from$();
      const braces = index.braces();
      const p = off + i;
      const end = off + s.length;
      // A brace a backslash escapes in the pass is read as group reads it, from i.
      if (braces.escaped[p]) return group(s, i, open);
      const d = braces.depth[p];
      const within = (k) => (k !== -1 && k < end ? k : -1);
      if (open === '{') {
        const k = within(firstAfter(braces.closes.get(d + 1), p));
        return k === -1 ? null : { value: s.slice(i + 1, k - off), end: k - off + 1 };
      }
      // [ … ]: the first ] at its depth, unless a } closes a brace opened before it first.
      const k = within(firstAfter(braces.brackets.get(d), p));
      const out = within(firstAfter(braces.closes.get(d), p));
      return k !== -1 && (out === -1 || k < out) ? { value: s.slice(i + 1, k - off), end: k - off + 1 } : null;
    },
    /** s.indexOf(needle, from), -1 at once when the last `needle` in s is before `from`. */
    indexOf(needle, from) {
      if (!last.has(needle)) last.set(needle, s.lastIndexOf(needle));
      return last.get(needle) < from ? -1 : s.indexOf(needle, from);
    },
    /** s.indexOf(`\\${kind}{${name}}`, from), from the list of each by name. */
    env(kind, name, from) {
      const { index, off } = from$();
      const k = firstAfter(index.envs().get(`${kind} ${name}`), off + from - 1);
      return k !== -1 && k + kind.length + name.length + 3 <= off + s.length ? k - off : -1;
    },
  };
}

/** The text with each % comment dropped, outside verbatim, lstlisting and \verb. */
function uncomment(s) {
  const out = [];
  const ends = new Map();
  let lineBlank = true;
  for (let i = 0; i < s.length;) {
    const ch = s[i];
    if (ch === '\\') {
      const v = verbatimAt(s, i, ends);
      const piece = v ? v[0] : s.slice(i, i + 2);
      out.push(piece);
      i += piece.length;
      lineBlank = false;
    } else if (ch === '%') {
      const eol = s.indexOf('\n', i);
      i = eol === -1 ? s.length : eol;
      if (lineBlank) out.push(HIDDEN);
    } else {
      out.push(ch);
      i++;
      lineBlank = ch === '\n' || (lineBlank && (ch === ' ' || ch === '\t'));
    }
  }
  return out.join('');
}

/** The {…} (or […]) group that opens at s[i], as { value, end }, or null. */
function group(s, i, open = '{') {
  if (s[i] !== open) return null;
  let n = 0;
  for (let k = i; k < s.length; k++) {
    const ch = s[k];
    if (ch === '\\') k++;
    else if (ch === '{') n++;
    else if (ch === '}' && --n === 0 && open === '{') return { value: s.slice(i + 1, k), end: k + 1 };
    else if (n < 0) return null;
    else if (ch === ']' && n === 0 && open === '[') return { value: s.slice(i + 1, k), end: k + 1 };
  }
  return null;
}

/** The command at s[i]: its name, key (no star), [options], up to `count` {arguments} with their places, and end. `at` is places(s). */
function command(s, i, count, at$) {
  const name = sticky(NAME, s, i)[1];
  const cmd = { name, key: name.replace(/\*$/, ''), opts: [], args: [], at: [], end: NAME.lastIndex };
  if (!/^[A-Za-z]/.test(name)) return cmd;
  while (cmd.args.length < count) {
    sticky(GAP, s, cmd.end);
    const at = GAP.lastIndex;
    const g = (cmd.args.length === 0 && at$.group(at, '[')) || at$.group(at);
    if (!g) break;
    if (s[at] === '[') cmd.opts.push(g.value);
    else {
      cmd.args.push(g.value);
      cmd.at.push(at + 1);
    }
    cmd.end = g.end;
  }
  return cmd;
}

// How many {arguments} a command takes; an unknown one takes every group that follows it.
const arity = (key) => {
  if (key === 'href') return 2;
  if (key === 'multicolumn') return 3;
  if (Object.hasOwn(SKIP, key)) return SKIP[key];
  if (Object.hasOwn(WORDS, key) || Object.hasOwn(ACCENTS, key) || key === 'hrule') return 0;
  return ONE.has(key) || Object.hasOwn(SECTIONS, key) ? 1 : Infinity;
};

/** The [start, end] of each `cut` in `s` (cut(s, k) its length at k, or 0) outside braces and environments. */
function cuts(s, cut) {
  const out = [];
  const ends = new Map();
  let braces = 0;
  let envs = 0;
  for (let k = 0; k < s.length; k++) {
    const n = braces === 0 && envs === 0 ? cut(s, k) : 0;
    if (n) {
      out.push([k, k + n]);
      k += n - 1;
      continue;
    }
    const ch = s[k];
    if (ch === '\\') {
      const v = verbatimAt(s, k, ends);
      if (v) k += v[0].length - 1;
      else if (s.startsWith('begin{', k + 1)) envs++;
      else if (s.startsWith('end{', k + 1)) envs = Math.max(0, envs - 1);
      if (!v) k++;
    } else if (ch === '{') braces++;
    else if (ch === '}') braces = Math.max(0, braces - 1);
  }
  return out;
}

/** The pieces of `s` between its cuts, each { value, at } with `at` its place in s. */
function pieces(s, list) {
  const out = [];
  let from = 0;
  for (const [a, b] of list) {
    out.push({ value: s.slice(from, a), at: from });
    from = b;
  }
  out.push({ value: s.slice(from), at: from });
  return out;
}

/** Nodes with each run of text as one; `trim` drops the space at both ends, as a block's own edges do. */
function merge(nodes, trim = true) {
  const out = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (n.type === 'text' && last?.type === 'text') last.value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  if (!trim) return out;
  const [first, end] = [out[0], out.at(-1)];
  if (first?.type === 'text') first.value = first.value.trimStart();
  if (end?.type === 'text') end.value = end.value.trimEnd();
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}

// Plain words as a reader sees them: dashes and quotes, runs of space as one.
const typeset = (s) => s.replace(/---/g, '—').replace(/--/g, '–').replace(/``/g, '“').replace(/''/g, '”').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n');

/**
 * LaTeX words as inline nodes; `base` is the place of s[0] in the file, for notices. `trim` drops the
 * space at both ends; a mark reads its words untrimmed, to see the space at its own edges.
 */
function inline(s, base, c, depth, trim = true) {
  if (depth >= MAX_DEPTH || !c.meter.spend(s.length + 1)) return [text(clean(s))];
  const out = [];
  let plain = '';
  const put = (nodes) => {
    if (plain) out.push(text(typeset(plain)));
    plain = '';
    for (const n of nodes) out.push(n);
  };
  const words = (k, cmd) => inline(cmd.args[k] ?? '', base + (cmd.at[k] ?? 0), c, depth + 1);
  const at$ = places(s, base, c);
  for (let i = 0; i < s.length;) {
    const ch = s[i];
    if (ch === '$' || s.startsWith('\\(', i)) {
      const close = ch === '$' ? '$' : '\\)';
      const end = at$.indexOf(close, i + close.length);
      if (end !== -1) {
        const tex = clean(s.slice(i + close.length, end)).trim();
        if (tex) put([{ type: 'code', value: tex }]);
        i = end + close.length;
        continue;
      }
    }
    if (ch === '{') {
      const g = at$.group(i);
      if (g) {
        put(inline(g.value, base + i + 1, c, depth + 1));
        i = g.end;
        continue;
      }
    }
    if (ch !== '\\') {
      if (ch !== '}' && ch !== HIDDEN) plain += ch === '~' ? '\u00A0' : /\s/.test(ch) ? ' ' : ch;
      i++;
      continue;
    }
    const verb = sticky(VERB, s, i);
    if (verb) {
      put([{ type: 'code', value: verb[2] }]);
      i += verb[0].length;
      continue;
    }
    const cmd = command(s, i, arity(sticky(NAME, s, i)[1].replace(/\*$/, '')), at$);
    const { key } = cmd;
    const start = i;
    i = cmd.end;
    if (Object.hasOwn(ACCENTS, key)) {
      const at = sticky(GAP, s, i) && GAP.lastIndex;
      const g = at$.group(at);
      const letter = g ? clean(g.value) : (s[at] ?? '');
      if (letter && !letter.startsWith('\\')) plain += (letter + ACCENTS[key]).normalize('NFC');
      i = g ? g.end : at + 1;
    } else if (Object.hasOwn(WORDS, key)) {
      plain += WORDS[key];
      if (key === '\\') i = (at$.group(s[i] === '*' ? i + 1 : i, '[') ?? { end: s[i] === '*' ? i + 1 : i }).end;
    } else if (Object.hasOwn(SKIP, key)) continue;
    else if (Object.hasOwn(MARKS, key)) {
      // A space at a mark's edge is a space in the line (\\textbf{bold }word sets "bold word"): it
      // stands outside the mark, so the words on either side stay apart.
      const raw = inline(cmd.args[0] ?? '', base + (cmd.at[0] ?? 0), c, depth + 1, false);
      const lead = raw[0]?.type === 'text' && /^\s/.test(raw[0].value);
      const trail = raw.at(-1)?.type === 'text' && /\s$/.test(raw.at(-1).value);
      const kids = merge(raw);
      if (lead || (trail && !kids.length)) plain += ' ';
      if (kids.length) put([{ type: MARKS[key], children: kids }]);
      if (trail && kids.length) plain += ' ';
    } else if (key === 'texttt') put([{ type: 'code', value: inlineText(words(0, cmd)) }]);
    else if (key === 'href' || key === 'url') {
      const href = safeUrl(unescape(cmd.args[0] ?? ''));
      const kids = key === 'url' ? [text(unescape(cmd.args[0] ?? ''))] : merge(words(1, cmd));
      put(href === null ? kids : [{ type: 'link', href, children: kids.length ? kids : [text(href)] }]);
    } else if (REFS.has(key)) {
      const label = clean(cmd.args[0] ?? '').trim();
      const link = { type: 'link', href: `#${label}`, children: [text(label)] };
      if (label && safeUrl(link.href)) {
        put([link]);
        c.refs.push(link);
      }
    } else if (key === 'label') c.labels.push(clean(cmd.args[0] ?? '').trim());
    else if (key === 'footnote') plain += `[${c.notes.push(inlineText(words(0, cmd)).replace(/\s+/g, ' ').trim())}]`;
    else if (key === 'caption' && c.caption !== undefined) c.caption = inlineText(words(0, cmd)).replace(/\s+/g, ' ').trim();
    else if (key === 'multicolumn') put(words(2, cmd));
    else {
      if (key !== 'caption') notice(c, 'markup_kept_as_text', base + start, `\\${key}`, `\\${key} has no doc form; its argument words are kept`);
      for (let k = 0; k < cmd.args.length; k++) put(words(k, cmd));
    }
  }
  put([]);
  return merge(out, trim);
}

/** The line (from 1) of place `pos` in the file. */
function lineOf(c, pos) {
  let n = 0;
  for (let lo = 0, hi = c.breaks.length; lo < hi;) {
    const mid = (lo + hi) >> 1;
    if (c.breaks[mid] < pos) {
      n = mid + 1;
      lo = mid + 1;
    } else hi = mid;
  }
  return n + 1;
}

/** One notice; `once` names what gets one notice in the whole file. */
function notice(c, code, pos, once, fix) {
  if (once && c.seen.has(once)) return;
  if (once) c.seen.add(once);
  c.notices.push({ code, path: `/blocks/${c.top}`, line: lineOf(c, pos), fix, importer: 'latex' });
}

/**
 * Past the budget: `rest` (at `pos` in the file) as one paragraph of its plain text, and the one
 * notice, at the first cut, through the file's last line. A cut that keeps no words is the doc's.
 */
function spent(c, rest, pos, blocks, depth) {
  const words = clean(rest).replace(/\s+/g, ' ').trim();
  passedAt(c, pos, words ? (depth > 0 ? c.top : blocks.length) : null);
  if (words) blocks.push({ type: 'paragraph', content: [text(words)] });
}

/** The one budget notice, at place `pos`, its path the top-level block `at` (null: the doc's), through the file's last line. */
function passedAt(c, pos, at) {
  if (c.cut || pos >= c.end) return;
  const line = lineOf(c, pos);
  c.notices.push((c.cut = budgetNotice(c.meter, at === null ? '/blocks' : `/blocks/${at}`, line, lineOf(c, c.end - 1) - line + 1)));
}

/** A label as an id no other block has, or undefined. */
function useId(c, label) {
  if (!label || c.ids.has(label)) return undefined;
  c.ids.add(label);
  return label;
}
const withId = (block, id) => (id ? { ...block, id } : block);

function equation(raw, display, c, wrap = '') {
  const labels = [];
  let tex = clean(raw).replace(/\\label\{([^{}]*)\}/g, (_, l) => (labels.push(l.trim()), '')).trim();
  if (!tex) return null;
  if (wrap) tex = `\\begin{${wrap}}\n${tex}\n\\end{${wrap}}`;
  return withId({ type: 'equation', tex, ...(display ? { display: true } : {}) }, useId(c, labels[0]));
}

function image(raw) {
  const src = unescape(raw);
  const url = safeUrl(src) ?? (src === '' || /^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//') ? null : src);
  return url === null ? null : { type: 'image', src: url };
}

/** Where the paragraph that starts at s[i] ends: a blank line, or a block outside braces. */
function paragraphEnd(s, i) {
  let braces = 0;
  for (let k = i; k < s.length; k++) {
    const ch = s[k];
    if (ch === '\n' && sticky(BLANK, s, k)) return k;
    if (braces === 0 && k > i && sticky(BREAKS, s, k)) return k;
    if (ch === '\\') k += (sticky(VERB, s, k)?.[0].length ?? 2) - 1;
    else if (ch === '{') braces++;
    else if (ch === '}') braces = Math.max(0, braces - 1);
    else if (ch === '$' && s[k + 1] !== '$') {
      const end = s.indexOf('$', k + 1);
      if (end !== -1 && !s.slice(k, end).includes('\n\n')) k = end;
    }
  }
  return s.length;
}

function paragraph(raw, base, c, depth) {
  const one = /^\s*(?:\$([^$]+)\$|\\\(((?:(?!\\\))[\s\S])*)\\\))\s*$/.exec(clean(raw));
  if (one) return equation(one[1] ?? one[2], false, c);
  const mark = c.labels.length;
  const content = inline(raw, base, c, depth);
  if (!content.length) return null;
  return withId({ type: 'paragraph', content }, useId(c, c.labels.splice(mark)[0]));
}

/** The blocks of LaTeX `s`, which starts at `base` in the file; `depth` counts how deep it is read. */
function readBlocks(s, base, c, depth) {
  const blocks = [];
  const add = (b) => b && blocks.push(b);
  const at$ = places(s, base, c);
  // Each block is charged the bytes it read; past the budget the rest is plain text. The block that
  // passed it kept the rest of its words as text, so the notice starts there.
  let last = null;
  const passed = () => last && passedAt(c, base + last.i, depth > 0 ? c.top : last.before < blocks.length ? last.before : null);
  for (let i = 0, charged = 0; ;) {
    i = sticky(SPACE, s, i) ? SPACE.lastIndex : i;
    c.meter.spend(i - charged);
    charged = i;
    if (i >= s.length) {
      if (c.meter.over) passed();
      break;
    }
    if (depth === 0) c.top = blocks.length;
    if (c.meter.over) {
      passed();
      spent(c, s.slice(i), base + i, blocks, depth);
      break;
    }
    last = { i, before: blocks.length };
    if (s.startsWith('\\[', i) || s.startsWith('$$', i)) {
      const end = at$.indexOf(s[i] === '$' ? '$$' : '\\]', i + 2);
      if (end !== -1) {
        add(equation(s.slice(i + 2, end), true, c));
        i = end + 2;
        continue;
      }
    }
    const env = sticky(BEGIN, s, i);
    if (env) {
      const r = environment(s, i, env[1], base, c, depth, at$);
      for (const b of r.blocks) add(b);
      i = r.end;
      continue;
    }
    const key = s[i] === '\\' ? sticky(NAME, s, i)[1].replace(/\*$/, '') : '';
    const block = Object.hasOwn(SECTIONS, key) || META.has(key) || ['includegraphics', 'input', 'include', 'hrule'].includes(key) || Object.hasOwn(SKIP, key);
    if (!block) {
      const end = paragraphEnd(s, i);
      add(paragraph(s.slice(i, end), base + i, c, depth));
      i = end;
      continue;
    }
    const cmd = command(s, i, arity(key), at$);
    const arg = cmd.args[0] ?? '';
    const words = () => merge(inline(arg, base + (cmd.at[0] ?? 0), c, depth + 1));
    i = cmd.end;
    if (Object.hasOwn(SECTIONS, key)) {
      const mark = c.labels.length;
      const content = words();
      const label = sticky(LABEL, s, i);
      if (label) i = LABEL.lastIndex;
      const id = useId(c, label?.[1].trim() ?? c.labels.splice(mark)[0]);
      if (content.length) add(withId({ type: 'heading', level: SECTIONS[key], content }, id));
    } else if (META.has(key)) {
      const value = inlineText(words()).replace(/\s+/g, ' ').replace(/ ,/g, ',').trim();
      if (value && key === 'title') c.title = value;
      else if (value) c.meta[key] = value;
    } else if (key === 'includegraphics') add(image(arg));
    else if (key === 'hrule') add({ type: 'divider' });
    else if (key === 'input' || key === 'include') notice(c, 'include_not_followed', base + i, '', `\\${key}{${clean(arg).trim()}} is not read: import that file on its own, or paste it in`);
  }
  return blocks;
}

/** The environment `name` that opens at s[i], as { blocks, end }. `at$` is places(s): each \begin and \end found by name, not by a scan from each opener. */
function environment(s, i, name, base, c, depth, at$) {
  const open = `\\begin{${name}}`;
  const close = `\\end{${name}}`;
  let from = i + open.length;
  let end = at$.env('end', name, from);
  if (!/^(?:verbatim\*?|lstlisting)$/.test(name)) {
    for (let k = at$.env('begin', name, from); k !== -1 && end !== -1 && k < end; k = at$.env('begin', name, k + 1)) end = at$.env('end', name, end + 1);
  }
  if (end === -1) return { blocks: [], end: from };
  const after = end + close.length;
  const bare = name.replace(/\*$/, '');
  const read = (body, at) => readBlocks(body, base + at, c, depth + 1);
  if (depth >= MAX_DEPTH - 2) {
    notice(c, 'nesting_kept_as_text', base + i, 'nesting', `environments nest past ${MAX_DEPTH}; the deepest are kept as their text`);
    return { blocks: [{ type: 'paragraph', content: [text(clean(s.slice(from, end)).trim())] }], end: after };
  }
  if (name === 'verbatim' || name === 'verbatim*') return { blocks: [{ type: 'code', value: s.slice(from, end).replace(/^[ \t]*\n/, '').replace(/\n[ \t]*$/, '') }], end: after };
  const opt = at$.group(from, '[');
  if (opt) from = opt.end;
  for (let n = ENV_ARGS[name] ?? 0; n > 0; n--) from = at$.group(sticky(GAP, s, from) && GAP.lastIndex)?.end ?? from;
  const body = s.slice(from, end);
  const blocks = (list) => ({ blocks: list.filter(Boolean), end: after });
  if (name === 'lstlisting') {
    const lang = /(?:^|,)\s*language\s*=\s*\{?([^,}\]]+)/.exec(opt?.value ?? '')?.[1].trim().toLowerCase();
    return blocks([{ type: 'code', value: body.replace(/^[ \t]*\n/, '').replace(/\n[ \t]*$/, ''), ...(lang ? { lang } : {}) }]);
  }
  if (Object.hasOwn(MATH, bare)) return blocks([equation(body, true, c, MATH[bare])]);
  if (LISTS.has(name)) return blocks([list(body, base + from, name, c, depth)]);
  if (name === 'tabular' || name === 'tabular*' || name === 'tabularx') return blocks([table(body, base + from, c, depth)]);
  if (bare === 'figure' || bare === 'table') {
    const saved = c.caption;
    c.caption = '';
    const mark = c.labels.length;
    const inner = read(body, from);
    const caption = c.caption;
    c.caption = saved;
    const child = inner.shift();
    if (!child) return blocks([]);
    if (child.type === 'image' && caption) child.alt = caption;
    return blocks([withId({ type: 'figure', child, ...(caption ? { caption } : {}) }, useId(c, c.labels.splice(mark)[0])), ...inner]);
  }
  const inner = read(body, from);
  if (name === 'quote' || name === 'quotation') {
    // A last paragraph that starts "--- " as written is the cite toLatex puts there: its words
    // after the dash. Text never writes a bare --- (toLatex breaks it -{}-{}-), so a — or
    // -{}-{}- the quote holds stays in its text.
    const last = inner.at(-1);
    const cite = last?.type === 'paragraph' && /^---[ \t]+\S/.test(lastParagraph(body)) ? inlineText(last.content).replace(/^—\s*/, '').trim() : '';
    if (cite) inner.pop();
    const words = inner.filter((b) => b.type === 'paragraph').map((b) => b.content);
    const quote = words.length || cite ? { type: 'blockquote', content: merge(words.flatMap((w, k) => (k ? [text(' '), ...w] : w))), ...(cite ? { cite } : {}) } : null;
    return blocks([quote, ...inner.filter((b) => b.type !== 'paragraph')]);
  }
  if (name === 'framed') {
    const lead = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
    const { tone, title, content } = calloutLead(lead);
    return blocks([{ type: 'callout', tone, ...(title ? { title } : {}), content, ...(inner.length ? { slots: { body: inner } } : {}) }]);
  }
  if (!FLAT.has(name)) notice(c, 'markup_kept_as_text', base + i, `env ${name}`, `\\begin{${name}} has no doc block; its contents are kept`);
  return blocks(inner);
}

// The tone a label names, as toLatex writes it from callout-tone.js: Warning for warning.
const LABEL_TONE = new Map(Object.entries(TONE_LABELS).map(([tone, label]) => [label, tone]));
const CALLOUT_LABEL = /^(\w+)(?: — (.+))?:$/;
/**
 * A framed box's first words as a callout: a bold label first, Warning: or Warning — Title: as
 * toLatex writes it, gives the tone and the title, and the space after it goes with it. Any other
 * lead keeps its words, an info callout as before.
 */
function calloutLead(lead) {
  const first = lead[0];
  const label = first?.type === 'strong' && first.children?.length === 1 && first.children[0].type === 'text' ? CALLOUT_LABEL.exec(first.children[0].value) : null;
  const tone = label ? LABEL_TONE.get(label[1]) : undefined;
  if (tone === undefined) return { tone: 'info', content: lead };
  const content = lead.slice(1);
  if (content[0]?.type === 'text') {
    const rest = content[0].value.replace(/^[ \t\n]+/, '');
    if (rest === '') content.shift();
    else content[0] = { ...content[0], value: rest };
  }
  return { tone, title: label[2]?.trim() ?? '', content };
}

/** The source of the last paragraph of `s`: what follows its last blank line, each line looked at once from the end. */
function lastParagraph(s) {
  const t = s.trimEnd();
  for (let end = t.length, k = t.lastIndexOf('\n'); k !== -1; end = k, k = k ? t.lastIndexOf('\n', k - 1) : -1) {
    if (t.slice(k + 1, end).trim() === '') return t.slice(end).trimStart();
  }
  return t.trimStart();
}

function list(body, base, name, c, depth) {
  const [lead, ...items] = pieces(body, cuts(body, (s, k) => (s.startsWith('\\item', k) && !/[A-Za-z]/.test(s[k + 5] ?? '') ? 5 : 0)));
  // An enumerate nested in `level` others: its items' enumerates are one deeper.
  const level = c.enums;
  if (name === 'enumerate') c.enums++;
  const read = items.map(({ value, at }) => {
    const labelAt = sticky(GAP, value, 0) && GAP.lastIndex;
    const label = group(value, labelAt, '[');
    const rest = label ? value.slice(label.end) : value;
    const inner = readBlocks(rest, base + at + (label?.end ?? 0), c, depth + 1);
    let content = inner[0]?.type === 'paragraph' ? inner.shift().content : [];
    const box = /\\(boxtimes|square)\b/.exec(label?.value ?? '')?.[1];
    if (name === 'description' && label) {
      const term = merge(inline(label.value, base + at + labelAt + 1, c, depth + 1));
      if (term.length) content = merge([{ type: 'strong', children: term }, text(' '), ...content]);
    }
    return { content, children: inner, checked: box === undefined ? undefined : box === 'boxtimes', label: label?.value };
  });
  if (name === 'enumerate') c.enums--;
  if (!read.length) return null;
  const kids = (it) => (it.children.length ? { children: it.children } : {});
  if (read.some((it) => it.checked !== undefined)) {
    return { type: 'list', ordered: false, task: true, items: read.map((it) => ({ content: it.content, checked: it.checked ?? false, ...kids(it) })) };
  }
  const start = name === 'enumerate' ? startOf(lead.value, level, read[0].label) : 1;
  return { type: 'list', ordered: name === 'enumerate', ...(start !== 1 ? { start } : {}), items: read.map((it) => (it.children.length ? { content: it.content, children: it.children } : it.content)) };
}

/**
 * An enumerate's first number, as toLatex writes it: \setcounter{enumi}{n-1} before the first \item
 * (enumii, enumiii, enumiv as it nests in others, the last one for its own level counting), or past
 * enumerate's four counters the first item's [n.] label. Else 1.
 */
function startOf(lead, level, label) {
  // A number the doc holds exactly; -0 as 0.
  const whole = (n) => (Number.isSafeInteger(n) ? n + 0 : null);
  let start = 1;
  if (level < COUNTERS.length) {
    // Command by command, a backslash's escaped character passed over: \\setcounter is a line break and words.
    for (let i = lead.indexOf('\\'); i !== -1; i = lead.indexOf('\\', i)) {
      const m = sticky(SET_COUNTER, lead, i);
      if (!m) {
        i += 2;
        continue;
      }
      i = SET_COUNTER.lastIndex;
      const counter = whole(Number(m[2]));
      if (m[1] === COUNTERS[level] && counter !== null && whole(counter + 1) !== null) start = counter + 1;
    }
  } else {
    const n = /^(-?\d+)\.$/.exec((label ?? '').trim());
    start = (n && whole(Number(n[1]))) ?? 1;
  }
  return start;
}

function table(body, base, c, depth) {
  const rows = [];
  let head = false;
  for (const { value, at } of pieces(body, cuts(body, (s, k) => (s.startsWith('\\\\', k) ? 2 : 0)))) {
    const lead = RULES.exec(value)[0];
    if (rows.length === 1 && /\\(?:hline|midrule)(?![A-Za-z])/.test(lead)) head = true;
    const row = value.slice(lead.length);
    if (clean(row).trim() === '') continue;
    const start = at + lead.length;
    rows.push(pieces(row, cuts(row, (s, k) => (s[k] === '&' ? 1 : 0))).map((cell) => merge(inline(cell.value, base + start + cell.at, c, depth + 1))));
  }
  if (!rows.length) return null;
  return head && rows.length > 1 ? { type: 'table', head: rows[0], rows: rows.slice(1) } : { type: 'table', rows };
}

// The next index of `ch` at `from` or after, a pointer per character that only moves on: `from` only grows.
function nextOf(s) {
  const at = new Map();
  return (ch, from) => {
    const k = at.get(ch);
    if (k !== undefined && (k === -1 || k >= from) && at.get(`${ch} from`) <= from) return k;
    const j = s.indexOf(ch, from);
    at.set(ch, j);
    at.set(`${ch} from`, from);
    return j;
  };
}

// /\\usepackage\[([^\]]*)\]\{babel\}/'s option list, each \usepackage[ read to its first ] once.
function babelOptions(head) {
  const next = nextOf(head);
  for (let p = head.indexOf('\\usepackage['); p !== -1; p = head.indexOf('\\usepackage[', p + 1)) {
    const q = next(']', p + 12);
    if (q === -1) return undefined;
    if (head.startsWith(']{babel}', q)) return head.slice(p + 12, q);
  }
  return undefined;
}

// /\\setdefaultlanguage(?:\[[^\]]*\])?\{([^}]+)\}/'s language, each one read to its first ] and } once.
function defaultLanguage(head) {
  const next = nextOf(head);
  const name = '\\setdefaultlanguage';
  for (let p = head.indexOf(name); p !== -1; p = head.indexOf(name, p + 1)) {
    let b = p + name.length;
    if (head[b] === '[') {
      const q = next(']', b + 1);
      if (q !== -1 && head[q + 1] === '{') b = q + 1;
    }
    if (head[b] !== '{') continue;
    const r = next('}', b + 1);
    if (r > b + 1) return head.slice(b + 1, r);
  }
  return undefined;
}

/**
 * A LaTeX article's text as { doc, notices }: the doc { title?, meta?, blocks } and one notice
 * { code, path, line, fix } for each command or environment kept as words, and each \input or
 * \include not followed. `limits` are readMarkdown's (merged over IMPORT_WORK): the import's work
 * is counted on one meter (import-work.js), and from the block where it passes the budget the rest
 * of the text is one paragraph of plain text with one { code: 'import_work_spent', rule: 'budget',
 * path, line, lines } notice. Never throws.
 */
export function fromLatex(latex, limits) {
  const src = uncomment((typeof latex === 'string' ? latex : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
  const end = src.endsWith('\n') ? src.length - 1 : src.length;
  const c = { notices: [], seen: new Set(), notes: [], refs: [], labels: [], ids: new Set(), meta: {}, title: undefined, caption: undefined, top: 0, enums: 0, breaks: [], meter: meterFor(limits), cut: null, end, src, index: null };
  for (let k = src.indexOf('\n'); k !== -1; k = src.indexOf('\n', k + 1)) c.breaks.push(k);
  const begin = src.indexOf('\\begin{document}');
  const from = begin === -1 ? 0 : begin + '\\begin{document}'.length;
  const stop = src.indexOf('\\end{document}', from);
  if (begin !== -1) {
    const at$ = places(src, 0, c);
    for (const m of src.slice(0, begin).matchAll(/\\(?:title|author|date)(?![A-Za-z])/g)) readBlocks(src.slice(m.index, command(src, m.index, 1, at$).end), m.index, c, 0);
    // The language: babel's last option (its main one, or main=), else polyglossia's default.
    const head = src.slice(0, begin);
    const babel = babelOptions(head)?.split(',').map((o) => o.trim()).filter(Boolean);
    const lang = babel?.find((o) => o.startsWith('main='))?.slice(5) ?? babel?.filter((o) => !o.includes('=')).at(-1) ?? defaultLanguage(head);
    if (lang) c.meta = { lang: lang.trim(), ...c.meta };
  }
  const blocks = readBlocks(src.slice(from, stop === -1 ? src.length : stop), from, c, 0);
  // A \ref to a heading reads as the heading's words.
  const titles = new Map(blocks.filter((b) => b.type === 'heading' && b.id).map((b) => [b.id, inlineText(b.content)]));
  for (const link of c.refs) if (titles.has(link.href.slice(1))) link.children = [text(titles.get(link.href.slice(1)))];
  if (c.notes.length) blocks.push({ type: 'footnote', notes: c.notes.map((t) => ({ text: t })) });
  const doc = importMeta({ ...(c.title ? { title: c.title } : {}), ...(Object.keys(c.meta).length ? { meta: c.meta } : {}), blocks });
  return { doc, notices: c.notices };
}
