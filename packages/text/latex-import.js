// SPDX-License-Identifier: Apache-2.0
// fromLatex and readLatex: a LaTeX article as a PortableDoc doc, the way back from toLatex. The body
// (between \begin{document} and \end{document}, else the whole file) is read as blocks: sections,
// paragraphs, lists, display equations, tabular tables, verbatim and listings code, images, figures,
// quotes and footnotes; \title, \author and \date give the title and meta. Nothing in it is run:
// \input and \include are not followed, and a command it does not know keeps its argument's words.

import { MAX_DEPTH, MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { safeUrl } from './util.js';

export const LATEX_COMMAND_KEPT_AS_TEXT = 'latex_command_kept_as_text';
export const LATEX_INPUT_NOT_FOLLOWED = 'latex_input_not_followed';

const set = (s) => new Set(s.split(' '));
const HEADINGS = { chapter: 1, section: 1, subsection: 2, subsubsection: 3, paragraph: 4, subparagraph: 5 };
// Display math, and the inner environment that holds its rows in the equation's TeX ('' none).
const MATH = { equation: '', displaymath: '', align: 'aligned', gather: 'gathered', multline: 'gathered', eqnarray: 'aligned', flalign: 'aligned' };
const RAW = /\\begin\{(verbatim\*?|lstlisting|minted)\}/;
const IS_RAW = /^(?:verbatim\*?|lstlisting|minted)$/;
const LISTS = set('itemize enumerate description');
const FLOATS = set('figure figure* table table* wrapfigure');
// Environments read as if their blocks stood outside them, with no notice.
const PLAIN_ENVS = set('center flushleft flushright abstract framed minipage multicols');
// Commands with no words and no arguments, and commands with no words whose arguments are skipped.
const SWITCH = set('maketitle tableofcontents listoffigures listoftables newpage clearpage cleardoublepage par medskip bigskip smallskip noindent centering appendix protect relax small footnotesize scriptsize large Large LARGE huge normalsize bfseries itshape ttfamily normalfont raggedright hline toprule midrule bottomrule hfill vfill nonumber notag bf it tt em rm sf sc sl');
const SKIP = set('vspace hspace documentclass usepackage bibliographystyle bibliography setcounter setlength pagestyle thispagestyle cline cmidrule index label');
// Commands whose last argument's words are kept as they are, with no notice.
const KEEP = set('textsc textrm textsf textup textnormal textmd textsl mbox text hbox multicolumn textcolor enquote');
const WRAP = { textbf: 'strong', emph: 'em', textit: 'em', sout: 'strikethrough', underline: 'underline', uline: 'underline' };
const WORD = { textbackslash: '\\', textasciitilde: '~', textasciicircum: '^', ldots: '…', dots: '…', LaTeX: 'LaTeX', TeX: 'TeX', today: '', S: '§', P: '¶', copyright: '©', textendash: '–', textemdash: '—', newline: '\n', linebreak: '\n', and: ',', quad: ' ', qquad: ' ', textless: '<', textgreater: '>' };
const REF = set('ref autoref cref Cref eqref pageref nameref');
const TEXT = (value) => ({ type: 'text', value });
const BLANK = /^[\s\uE001]*$/;
const unescape = (s) => s.trim().replace(/\\([#%&_~$])/g, '$1');
// An image path with no scheme as an in-doc address (./fig.png), so safeUrl keeps it; ../ stays refused.
const relative = (p) => (/^[a-z][a-z0-9+.-]*:|^[./#?]/i.test(p) ? p : `./${p}`);

// Comments dropped line by line, so lines keep their numbers; verbatim text stays as written. A
// line that was only a comment becomes \uE001, so it neither parts a paragraph nor shows.
function uncomment(src) {
  let raw = null;
  return src.split('\n').map((line) => {
    if (raw) {
      if (line.includes(`\\end{${raw}}`)) raw = null;
      return line;
    }
    const m = /(?<!\\)(?:\\\\)*%/.exec(line);
    const kept = m ? line.slice(0, m.index + m[0].length - 1) : line;
    const open = RAW.exec(kept);
    if (open && !kept.slice(open.index).includes(`\\end{${open[1]}}`)) raw = open[1];
    return m && kept.trim() === '' ? '\uE001' : kept;
  }).join('\n');
}

/** The words of inline nodes. */
const plain = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plain(n.children))).join('');

/** Adjacent text nodes joined, empty ones dropped; space trimmed at both ends and around line breaks. */
function tidy(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type !== 'text') out.push(n);
    else if (out.at(-1)?.type === 'text') out.at(-1).value += n.value;
    else out.push(TEXT(n.value));
  }
  for (const n of out) if (n.type === 'text') n.value = n.value.replace(/ *\n */g, '\n');
  if (out[0]?.type === 'text') out[0].value = out[0].value.trimStart();
  if (out.at(-1)?.type === 'text') out.at(-1).value = out.at(-1).value.trimEnd();
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}

function reader(S) {
  const notices = [];
  const seen = new Set();
  const ids = new Set();
  const named = new Map();
  const refs = [];
  const notes = [];
  const meta = {};
  const maths = new WeakSet();
  let float = null;
  // Each line's first index, so a notice finds its line in log time.
  const starts = [0];
  for (let k = S.indexOf('\n'); k >= 0; k = S.indexOf('\n', k + 1)) starts.push(k + 1);
  const lineOf = (i) => {
    let [lo, hi] = [0, starts.length - 1];
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= i) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const space = (i) => {
    while (/[ \t\n\uE001]/.test(S[i] ?? '')) i++;
    return i;
  };
  // The {group} (or [option]) at i, after spaces, as { from, to, end }; else null.
  function group(i, open = '{') {
    const at = space(i);
    if (S[at] !== open) return null;
    let depth = 0;
    for (let j = at; j < S.length; j++) {
      if (S[j] === '\\') j++;
      else if (S[j] === '{') depth++;
      else if (S[j] === '}') depth--;
      if (depth === 0 && S[j] === (open === '{' ? '}' : ']')) return { from: at + 1, to: j, end: j + 1 };
    }
    return { from: at + 1, to: S.length, end: S.length };
  }
  const opt = (i) => group(i, '[');
  const after = (i) => opt(i)?.end ?? i;
  const raw = (g) => (g ? S.slice(g.from, g.to).trim() : '');
  // The command at i (S[i] is \): its name, a trailing * kept, and where it ends.
  function command(i) {
    const name = /^(?:[A-Za-z]+\*?|[^])/.exec(S.slice(i + 1, i + 40))?.[0] ?? '';
    return { name, bare: name.replace(/\*$/, ''), end: i + 1 + name.length };
  }
  // Each option and brace argument after i skipped: where they end and the last brace group.
  function args(i) {
    let last = null;
    for (let g = opt(i) ?? group(i); g; g = opt(i) ?? group(i)) [i, last] = [g.end, S[space(i)] === '{' ? g : last];
    return { end: i, last };
  }
  // The environment `name` whose body starts at i: where its body ends (to) and its \end{name} (end).
  function envEnd(name, i) {
    const close = `\\end{${name}}`;
    let depth = 1;
    for (let j = i; j < S.length; j++) {
      if (!IS_RAW.test(name) && S.startsWith(`\\begin{${name}}`, j)) depth++;
      else if (S.startsWith(close, j) && --depth === 0) return { to: j, end: j + close.length };
    }
    return { to: S.length, end: S.length };
  }
  const notice = (code, i, extra, fix) => notices.push({ code, path: '/blocks', line: lineOf(i), ...extra, fix });
  const unknown = (command, i) => {
    if (!seen.has(command)) notice(LATEX_COMMAND_KEPT_AS_TEXT, i, { command }, 'its words are kept; write it as text or as a command import reads');
    seen.add(command);
  };
  const input = (i, end) => {
    const g = group(end);
    notice(LATEX_INPUT_NOT_FOLLOWED, i, { file: raw(g) }, 'paste the file’s text in its place');
    return g ? g.end : end;
  };
  // A block takes `label` as its id when no block has it yet.
  const claim = (block, label) => {
    if (!label || ids.has(label) || block.id) return;
    ids.add(label);
    block.id = label;
    if (block.type === 'heading') named.set(label, plain(block.content));
  };
  const words = (g) => (g ? plain(inline(g.from, g.to)).replace(/\s+/g, ' ').replace(/ ,/g, ',').trim() : '');

  /** The inline nodes of S from `from` to `to`, tidied; with `tt`, no -- or `` ligatures. */
  function inline(from, to, tt = false, depth = 0) {
    if (depth * 4 >= MAX_VALUE_DEPTH) return [TEXT(S.slice(from, to))];
    const out = [];
    const nest = (f, t) => {
      for (const n of inline(f, t, tt, depth + 1)) out.push(n);
    };
    let i = from;
    while (i < to) {
      const c = S[i];
      const lig = !tt && /^(?:---|--|``|'')/.exec(S.slice(i, i + 3))?.[0];
      if (c === '{') {
        const g = group(i);
        nest(g.from, Math.min(g.to, to));
        i = g.end;
      } else if (c === '$' || S.startsWith('\\(', i)) {
        const close = c === '$' ? (S[i + 1] === '$' ? '$$' : '$') : '\\)';
        const start = i + (c === '$' ? close.length : 2);
        let j = start;
        while (j < to && !S.startsWith(close, j)) j += S[j] === '\\' && c === '$' ? 2 : 1;
        const node = { type: 'code', value: S.slice(start, Math.min(j, to)).trim() };
        maths.add(node);
        out.push(node);
        i = j + close.length;
      } else if (/\s/.test(c)) {
        out.push(TEXT(' '));
        i = Math.max(space(i), i + 1);
      } else if (lig) {
        out.push(TEXT({ '---': '—', '--': '–', '``': '“', "''": '”' }[lig]));
        i += lig.length;
      } else if (c === '\\') i = inlineCommand(i, out, nest, tt, depth);
      else {
        if (c !== '}' && c !== '\uE001') out.push(TEXT(c === '~' ? '\u00a0' : c));
        i++;
      }
    }
    return tidy(out);
  }

  // The command at i as inline nodes onto out; where it ends.
  function inlineCommand(i, out, nest, tt, depth) {
    const { name, bare, end } = command(i);
    if (name === '\\') return out.push(TEXT('\n')), after(end);
    if (name.length === 1 && '#$%&_{}'.includes(name)) return out.push(TEXT(name)), end;
    if (name.length === 1 && ' \n,;:!>'.includes(name)) return out.push(TEXT(' ')), end;
    if (!/^[A-Za-z]/.test(name) || SWITCH.has(bare)) return end;
    if (Object.hasOwn(WORD, bare)) return out.push(TEXT(WORD[bare])), S.startsWith('{}', end) ? end + 2 : end;
    if (bare === 'input' || bare === 'include') return input(i, end);
    if (bare === 'verb') {
      const close = S.indexOf(S[end], end + 1);
      return close < 0 ? end : (out.push({ type: 'code', value: S.slice(end + 1, close) }), close + 1);
    }
    const g = group(after(end));
    if (!g && !SKIP.has(bare)) unknown(`\\${bare}`, i);
    if (!g) return end;
    if (Object.hasOwn(WRAP, bare) || bare === 'texttt') {
      const children = inline(g.from, g.to, tt || bare === 'texttt', depth + 1);
      if (bare === 'texttt') out.push({ type: 'code', value: plain(children) });
      else if (children.length) out.push({ type: WRAP[bare], children });
      return g.end;
    }
    if (bare === 'href' || bare === 'url' || bare === 'includegraphics') {
      const address = unescape(S.slice(g.from, g.to));
      const label = bare === 'href' ? group(g.end) : null;
      const children = label ? inline(label.from, label.to, tt, depth + 1) : [];
      const href = safeUrl(bare === 'includegraphics' ? relative(address) : address);
      if (href) out.push({ type: 'link', href, children: children.length ? children : [TEXT(address)] });
      else for (const n of children) out.push(n);
      return label ? label.end : g.end;
    }
    if (REF.has(bare)) {
      const link = { type: 'link', href: `#${raw(g)}`, children: [TEXT(raw(g))] };
      refs.push(link);
      return out.push(link), g.end;
    }
    if (bare === 'footnote') {
      notes.push({ text: words(g) });
      return out.push(TEXT(`[${notes.length}]`)), g.end;
    }
    const { end: past, last } = args(end);
    if (SKIP.has(bare)) return past;
    if (!KEEP.has(bare)) unknown(`\\${bare}`, i);
    nest(last.from, last.to);
    return past;
  }

  // A paragraph of S: one inline equation alone is an equation block.
  function paragraph(out, from, to) {
    const content = inline(from, to);
    if (content.length === 1 && maths.has(content[0])) out.push({ type: 'equation', tex: content[0].value, display: false });
    else if (content.length) out.push({ type: 'paragraph', content });
  }

  // A display equation's TeX: its \label the block's id, its rows inside `rows` when named.
  function math(tex, rows) {
    let label = '';
    const body = tex.replace(/\\label\s*\{([^}]*)\}/g, (_, l) => ((label ||= l.trim()), '')).replace(/\\(?:nonumber|notag)\b/g, '').trim();
    const block = { type: 'equation', tex: rows ? `\\begin{${rows}}\n${body}\n\\end{${rows}}` : body, display: true };
    claim(block, label);
    return block;
  }

  /** The blocks of S from `from` to `to`. */
  function blocks(from, to, depth = 0) {
    const out = [];
    let para = null;
    const flush = (at) => {
      if (para !== null) paragraph(out, para, at);
      para = null;
    };
    if (depth * 2 >= MAX_DEPTH) return paragraph(out, from, to), out;
    let i = from;
    while (i < to) {
      const c = S[i];
      if (c === '\n' && /^\n[ \t]*\n/.test(S.slice(i, i + 80))) flush(i++);
      else if (c === '$' && S[i + 1] === '$') {
        flush(i);
        const j = S.indexOf('$$', i + 2);
        const close = j < 0 || j > to ? to : j;
        out.push(math(S.slice(i + 2, close), ''));
        i = close + 2;
      } else if (c !== '\\') {
        if (para === null && !BLANK.test(c)) para = i;
        i = c === '{' ? group(i).end : c === '$' ? (S.indexOf('$', i + 1) + 1 || to) : i + 1;
      } else i = blockCommand(i, out, depth, para !== null, flush, (at) => (para ??= at));
    }
    flush(to);
    return out;
  }

  // The command at i as blocks onto out, else the start of a paragraph (start); where it ends.
  function blockCommand(i, out, depth, inPara, flush, start) {
    const { name, bare, end } = command(i);
    if (name === '[') {
      flush(i);
      const j = S.indexOf('\\]', end);
      out.push(math(S.slice(end, j < 0 ? S.length : j), ''));
      return j < 0 ? S.length : j + 2;
    }
    const known = name === 'begin' || Object.hasOwn(HEADINGS, bare) || ['caption', 'title', 'author', 'date', 'input', 'include', 'hrule', 'par'].includes(bare);
    const alone = !inPara && (SWITCH.has(bare) || SKIP.has(bare) || bare === 'includegraphics');
    if (!known && !alone) return start(i), end;
    flush(i);
    if (bare === 'label') {
      const g = group(end);
      if (float) float.label ||= raw(g);
      else if (out.length) claim(out.at(-1), raw(g));
      return g ? g.end : end;
    }
    if (SWITCH.has(bare)) return end;
    if (SKIP.has(bare)) return args(end).end;
    if (bare === 'hrule') return out.push({ type: 'divider' }), end;
    if (bare === 'input' || bare === 'include') return input(i, end);
    if (name === 'begin') {
      const g = group(end);
      return g ? environment(raw(g), g.end, out, depth) : end;
    }
    const g = group(after(end));
    if (!g) return end;
    if (Object.hasOwn(HEADINGS, bare)) {
      const content = inline(g.from, g.to);
      if (content.length) out.push({ type: 'heading', level: HEADINGS[bare], content });
    } else if (bare === 'includegraphics') {
      const src = safeUrl(relative(unescape(S.slice(g.from, g.to))));
      if (src) out.push({ type: 'image', src });
    } else if (bare === 'caption') {
      if (float) float.caption = words(g);
      else paragraph(out, g.from, g.to);
    } else if (words(g)) meta[bare] = words(g);
    return g.end;
  }

  // The environment `env` whose \begin{env} ends at i: its blocks onto out; where it ends.
  function environment(env, i, out, depth) {
    const { to, end } = envEnd(env, i);
    const bare = env.replace(/\*$/, '');
    if (Object.hasOwn(MATH, bare)) out.push(math(S.slice(i, to), MATH[bare]));
    else if (IS_RAW.test(env)) out.push(code(env, i, to));
    else if (LISTS.has(env)) {
      const list = items(env, after(i), to, depth);
      if (list) out.push(list);
    } else if (/^(?:tabular\*?|tabularx|longtable)$/.test(env)) {
      let at = after(i);
      for (let n = /^(?:tabular|longtable)$/.test(env) ? 1 : 2; n > 0; n--) at = group(at)?.end ?? at;
      out.push(table(at, to));
    } else if (FLOATS.has(env)) {
      const outer = float;
      float = { caption: '', label: '' };
      const inner = blocks(after(i), to, depth + 1);
      const { caption, label } = float;
      float = outer;
      if (caption && inner.length === 1) inner[0] = { type: 'figure', child: inner[0], caption };
      else if (caption) inner.push({ type: 'paragraph', content: [TEXT(caption)] });
      if (inner.length) claim(inner[0], label);
      for (const b of inner) out.push(b);
    } else {
      const quote = env === 'quote' || env === 'quotation';
      if (!quote && !PLAIN_ENVS.has(env)) unknown(`\\begin{${env}}`, i);
      const inner = blocks(/^(?:minipage|multicols)$/.test(env) ? args(i).end : i, to, depth + 1);
      if (quote && inner.length && inner.every((b) => b.type === 'paragraph')) {
        // toLatex writes a quote's cite as its last paragraph, after ---.
        const cite = inner.length > 1 && plain(inner.at(-1).content).startsWith('—') ? plain(inner.pop().content).slice(1).trim() : '';
        out.push({ type: 'blockquote', content: tidy(inner.flatMap((b, n) => (n ? [TEXT('\n'), ...b.content] : b.content))), ...(cite ? { cite } : {}) });
      } else for (const b of inner) out.push(b);
    }
    return end;
  }

  function code(env, i, to) {
    let lang = '';
    let at = i;
    const o = env === 'verbatim' || env === 'verbatim*' || S[i] !== '[' ? null : opt(i);
    if (o) [at, lang] = [o.end, /(?:^|,)\s*language\s*=\s*\{?([^,}\]]+)/i.exec(raw(o))?.[1] ?? ''];
    const g = env === 'minted' && S[at] === '{' ? group(at) : null;
    if (g) [at, lang] = [g.end, raw(g)];
    const value = S.slice(at, to).replace(/^[ \t]*\n/, '').replace(/\n[ \t]*$/, '').replaceAll(`\\end {${env}}`, `\\end{${env}}`);
    lang = lang.trim().toLowerCase();
    return lang ? { type: 'code', value, lang } : { type: 'code', value };
  }

  // A list's \items: a description's [term] in bold, a [$\boxtimes$] or [$\square$] a task's box.
  function items(env, from, to, depth) {
    const starts = [];
    for (let i = from; i < to; i++) {
      if (S[i] === '{') i = group(i).end - 1;
      else if (S.startsWith('\\begin{', i)) i = envEnd(raw(group(i + 6)), group(i + 6).end).end - 1;
      else if (S.startsWith('\\item', i) && !/[A-Za-z]/.test(S[i + 5] ?? '')) starts.push(i);
      else if (S[i] === '\\') i++;
    }
    if (!starts.length) return null;
    const counter = /\\setcounter\{enum[iv]+\}\{(\d+)\}/.exec(S.slice(from, starts[0]));
    const read = starts.map((s, n) => {
      const o = S[space(s + 5)] === '[' ? opt(s + 5) : null;
      const box = /^\$\\(boxtimes|square)\$$/.exec(raw(o))?.[1];
      const children = blocks(o ? o.end : s + 5, starts[n + 1] ?? to, depth + 1);
      const first = children[0]?.type === 'paragraph' ? children.shift().content : [];
      const term = env === 'description' && o ? inline(o.from, o.to) : [];
      const content = term.length ? tidy([{ type: 'strong', children: term }, TEXT(' '), ...first]) : first;
      return { content, children, box, mark: raw(o) };
    });
    // A top-level enumerate numbered [1.], [2.] ... is the footnote block toLatex writes for notes no marker placed.
    if (env === 'enumerate' && !depth && read.every((it, n) => it.mark === `${n + 1}.` && !it.children.length)) return { type: 'footnote', notes: read.map((it) => ({ text: plain(it.content) })) };
    const task = read.every((it) => it.box);
    const list = { type: 'list', ordered: env === 'enumerate' && !task };
    if (task) list.task = true;
    if (counter && list.ordered) list.start = Number(counter[1]) + 1;
    list.items = read.map(({ content, children, box }) => {
      const item = { content, ...(task ? { checked: box === 'boxtimes' } : {}), ...(children.length ? { children } : {}) };
      return Object.keys(item).length === 1 ? content : item;
    });
    return list;
  }

  // A tabular's rows split at \\ and cells at &; the first row is the head when \hline or \midrule follows it.
  function table(from, to) {
    const rows = [];
    let row = [];
    let cell = from;
    let head = false;
    const rules = (f, t) => BLANK.test(S.slice(f, t).replace(/\\(?:[hc]line|[a-z]*rule)\b(?:\([^)]*\))?(?:\{[^}]*\})?/g, ''));
    const endRow = (at) => {
      row.push({ from: cell, to: at });
      if (!row.every((r) => rules(r.from, r.to))) rows.push(row);
      row = [];
    };
    for (let i = from; i < to; i++) {
      if (S[i] === '{') i = group(i).end - 1;
      else if (S[i] === '&') {
        row.push({ from: cell, to: i });
        cell = i + 1;
      } else if (S.startsWith('\\\\', i)) {
        endRow(i);
        cell = after(i + 2);
        i = cell - 1;
      } else if (S[i] === '\\') {
        const { name, end } = command(i);
        if (rows.length === 1 && !row.length && /^(?:hline|midrule)$/.test(name) && rules(cell, i)) head = true;
        i = end - 1;
      }
    }
    endRow(to);
    const cells = rows.map((r) => r.map((c) => inline(c.from, c.to)));
    return head ? { type: 'table', head: cells[0], rows: cells.slice(1) } : { type: 'table', rows: cells };
  }

  const begin = S.indexOf('\\begin{document}');
  const from = begin < 0 ? 0 : begin + '\\begin{document}'.length;
  // The preamble: only its \title, \author and \date are read.
  for (const m of S.slice(0, Math.max(begin, 0)).matchAll(/\\(title|author|date)\b/g)) {
    const w = words(group(after(m.index + m[0].length)));
    if (w) meta[m[1]] = w;
  }
  const out = blocks(from, begin < 0 ? S.length : envEnd('document', from).to);
  // A \ref to a labelled block links to it, a heading's words its text; else it is its label's text.
  for (const link of refs) {
    const label = link.href.slice(1);
    if (named.has(label)) link.children = [TEXT(named.get(label))];
    if (!ids.has(label)) {
      delete link.href;
      delete link.children;
      Object.assign(link, TEXT(label));
    }
  }
  if (notes.length) out.push({ type: 'footnote', notes });
  const { title, ...rest } = meta;
  return { doc: { ...(title ? { title } : {}), ...(Object.keys(rest).length ? { meta: rest } : {}), blocks: out }, notices };
}

/**
 * A LaTeX article as { doc, notices }: doc is { title?, meta?, blocks } and passes validate; each
 * notice is { code, path, line, fix }, with `command` (latex_command_kept_as_text, once a command)
 * or `file` (latex_input_not_followed, each \input or \include). Never throws.
 */
export function readLatex(tex) {
  const src = typeof tex === 'string' ? tex.replace(/\r\n?/g, '\n') : '';
  try {
    return reader(uncomment(src));
  } catch {
    return { doc: { blocks: src.trim() ? [{ type: 'code', value: src, lang: 'latex' }] : [] }, notices: [] };
  }
}

/** A LaTeX article as a PortableDoc doc: readLatex's doc. */
export const fromLatex = (tex) => readLatex(tex).doc;
