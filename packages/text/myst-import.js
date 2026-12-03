// SPDX-License-Identifier: Apache-2.0
// MyST Markdown (Jupyter Book, Sphinx with myst-parser), read by the Markdown import. One pass before
// Pandoc's (pandoc-import.js) writes Markdown the import already reads, each line where its source line
// was, so every notice keeps its line: an admonition directive (backticks or colons) a ::: callout
// whose colons fit its nesting; {code-block} a code fence, :caption: its filename; {figure} a <figure>
// (media-import.js); {math} a ```math fence; {toctree} a ```toc fence read as a toc block (`tocs`);
// (label)= before a heading its {#label}; {ref} a #label link, {doc} a path.json link, {math} $`x`$.
// {include} and {literalinclude} are never followed; any other directive stays code; each says so in a
// notice. Every line read or written is charged on the import's meter (import-work.js); from where it
// runs out the lines stay as written.

import { codeSpans } from './liquid-import.js';
import { MAX_HTML } from './image-import.js';
import { codeSpan, escInline, safeUrl } from './util.js';

/** The code of the notice that a directive the import does not read was kept as a code block: `name` names it. */
export const MYST_DIRECTIVE_KEPT = 'myst_directive_kept_as_code';
/** The code of the notice that an {include} or {literalinclude} was not followed: its lines stay as text. */
export const MYST_INCLUDE_NOT_FOLLOWED = 'myst_include_not_followed';
/** The code of the notice that a {toctree} became a toc block of this doc's headings: `entries` lists its documents. */
export const MYST_TOCTREE = 'myst_toctree_as_toc';

const TONES = new Set(['note', 'tip', 'warning', 'danger', 'important', 'caution', 'hint', 'attention', 'error', 'seealso']);
const CODE = new Set(['code-block', 'code', 'sourcecode']);
const INCLUDE = new Set(['include', 'literalinclude']);
const MAX_ENTRIES = 50;

const OPEN = /^([ \t]*)(`{3,}|~{3,}|:{3,})[ \t]*\{([A-Za-z][\w-]*)\}([^]*)$/;
const PLAIN = /^([ \t]*)(`{3,}|~{3,})([^]*)$/;
const OPTION = /^[ \t]*:([\w-]+):(?:[ \t]([^]*))?$/;
const TARGET = /^[ ]{0,3}\(([\w][\w.:-]*)\)=[ \t]*$/;
const HEADING = /^([ ]{0,3}#{1,6})[ \t]+([^]*)$/;
const ROLE = /\{(ref|doc|math)\}$/;
const LABEL = /^[\w.:-]+$/;
const PATH = /^(?:\.{0,2}\/)?[\w.-]+(?:\/[\w.-]+)*$/;
const ANY = /(?:`{3}|~{3}|:{3})[ \t]*\{[A-Za-z]|\{(?:ref|doc|math)\}`|^[ ]{0,3}\([\w][\w.:-]*\)=[ \t]*$/m;

const blank = (s) => s.trim() === '';
const html = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// A closing fence for `fence` (a run of one character): that character at least as many times, alone.
const closes = (line, fence) => {
  const t = line.trim();
  return t.length >= fence.length && t[0] === fence[0] && [...t].every((c) => c === t[0]);
};
// A bare path is read beside the doc: ./ before it, as the import's addresses need.
const near = (p) => (/^(?:\/|\.\.?\/)/.test(p) ? p : `./${p}`);
// A heading's text without its closing #s, as CommonMark reads it; by hand, as a regex for it backtracks on a run of spaces.
function headingText(raw) {
  const t = raw.trim();
  let k = t.length;
  while (k > 0 && t[k - 1] === '#') k--;
  return k === t.length || (k > 0 && t[k - 1] !== ' ' && t[k - 1] !== '\t') ? t : t.slice(0, k).trim();
}
// `words <to>` as [words, to], else [null, all]; by hand, for the same reason.
function pairOf(inner) {
  const lt = inner.lastIndexOf('<');
  if (lt < 0 || !inner.endsWith('>')) return [null, inner];
  const words = inner.slice(0, lt).trim();
  const to = inner.slice(lt + 1, -1).trim();
  return /[<>]/.test(words + to) || !to ? [null, inner] : [words, to];
}

/**
 * MyST Markdown as { markdown, tocs, notices }: the Markdown the import reads, line for line, the
 * lines (from 0) of the ```toc fences it wrote, and a notice per directive kept or not followed and
 * per toctree, by line. Null when the text has none of it. `meter` is the import's: each line read is
 * charged its bytes, and from where it runs out the lines stay as written and `meter.stop` says where.
 */
export function mystToMarkdown(md, meter = null) {
  if (!ANY.test(md)) return null;
  const lines = md.split(/\r\n?|\n/);
  const out = [...lines];
  const n = lines.length;
  const code = new Array(n).fill(false);
  const tocs = new Set();
  const notices = [];
  const titles = new Map();
  let stop = meter ? meter.stop : Infinity;
  // Each line read is charged once a loop; false where the meter runs out, and the pass stops there.
  const read = (k) => {
    if (k >= stop) return false;
    if (meter && !meter.spend(lines[k].length + 1)) stop = k;
    return k < stop;
  };
  // Each line written is charged its bytes too; where the meter runs out, the pass stops at `from`.
  const put = (k, s, from = k) => {
    if (k >= stop) return;
    if (meter && !meter.spend(s.length + 1)) stop = Math.min(stop, from);
    else out[k] = s;
  };
  // The line after the fence opened at `i` ends (closed by `fence`), or n; -1 where the meter ran out.
  const closer = (i, fence) => {
    for (let j = i + 1; j < n; j++) {
      if (!read(j)) return -1;
      if (closes(lines[j], fence)) return j;
    }
    return n;
  };
  // The option lines right after line i, as { end, options }: the first line after them.
  // Lines up to `end` are read already, unless `charge`.
  const optionsAfter = (i, end, charge = false) => {
    const options = new Map();
    let k = i + 1;
    for (let m; k < end && (!charge || read(k)) && (m = OPTION.exec(lines[k])); k++) options.set(m[1], (m[2] ?? '').trim());
    return { end: k, options };
  };
  const note = (code, i, j, more) => notices.push({ code, path: '/blocks', line: i + 1, lines: Math.min(j, n - 1) - i + 1, ...more });

  // The callouts open, innermost last. Each is written once closed: an outer ::: callout needs more
  // colons than the ones inside it, so each gets 3 and one more for each level nested in it. One
  // never closed stays as written.
  const open = [];
  const shut = (c, j) => {
    const colons = ':'.repeat(3 + c.height);
    put(c.line, `${c.indent}${colons}${c.tone}${c.title ? ` ${c.title}` : ''}`, c.line);
    put(j, `${/^[ \t]*/.exec(lines[j])[0]}${colons}`, c.line);
    if (open.length) open[open.length - 1].height = Math.max(open[open.length - 1].height, c.height + 1);
  };
  for (let i = 0; i < n && read(i); i++) {
    const line = lines[i];
    if (open.length && closes(line, open[open.length - 1].fence)) {
      shut(open.pop(), i);
      continue;
    }
    const target = TARGET.exec(line);
    if (target) {
      const head = i + 1 < n && read(i + 1) ? HEADING.exec(lines[i + 1]) : null;
      const words = head ? headingText(head[2]) : '';
      if (words && !words.endsWith('}')) {
        put(i, '');
        put(i + 1, `${head[1]} ${words} {#${target[1]}}`);
        if (!/[[\]]/.test(words)) titles.set(target[1], words);
        i++;
      }
      continue;
    }
    const m = OPEN.exec(line);
    if (!m) {
      const plain = PLAIN.exec(line);
      if (!plain || (plain[2][0] === '`' && plain[3].includes('`'))) continue;
      const j = closer(i, plain[2]);
      if (j < 0) break;
      code.fill(true, i, Math.min(j + 1, n));
      i = j;
      continue;
    }
    const [, indent, fence, raw, rest] = m;
    const name = raw.toLowerCase();
    const args = rest.trim();
    if (fence[0] === '`' && rest.includes('`')) continue;
    const colon = fence[0] === ':';
    if (TONES.has(name) || name === 'admonition') {
      const { end } = optionsAfter(i, n, true);
      for (let k = i + 1; k < end; k++) put(k, '');
      open.push({ fence, line: i, end, indent, tone: name === 'admonition' ? 'note' : name, title: args, height: 0 });
      i = end - 1;
      continue;
    }
    const j = closer(i, fence);
    if (j < 0) break;
    const { end, options } = optionsAfter(i, j);
    let start = end; // the first line of the body, past blank lines
    while (start < j && blank(lines[start])) start++;
    // A colon directive's code gets a backtick fence longer than any fence inside it.
    let longest = 2;
    for (let k = i + 1; k < j; k++) longest = Math.max(longest, /^[ \t]*(`*)/.exec(lines[k])[1].length);
    const own = colon ? '`'.repeat(longest + 1) : fence;
    // The new opener on the last option line, the lines before it blank; the closer as the opener's fence.
    const opener = (s) => {
      for (let k = i; k < start - 1; k++) put(k, '');
      put(start - 1, `${indent}${s}`);
      if (j < n) put(j, `${/^[ \t]*/.exec(lines[j])[0]}${own}`);
    };
    const figure = name === 'figure' && args && safeUrl(near(args)) ? figureOf(lines, end, j, near(args), options.get('alt') ?? '') : null;
    if (!figure) code.fill(true, i, Math.min(j + 1, n));
    if (figure) {
      put(i, `${indent}${figure.html}`);
      for (let c = i + 1; c < figure.end; c++) put(c, '');
      if (j < n) put(j, '');
    } else if (CODE.has(name)) {
      const lang = /^[\w+#.-]+/.exec(args)?.[0] ?? '';
      const caption = (options.get('caption') ?? '').replace(/["`]/g, '');
      opener(`${own}${lang}${caption ? ` title="${caption}"` : ''}`);
    } else if (name === 'math') {
      opener(`${own}math`);
    } else if (name === 'toctree') {
      opener(`${own}toc`);
      tocs.add(start - 1);
      const entries = lines.slice(end, j).map((l) => l.trim()).filter((l) => l && !OPTION.test(l)).slice(0, MAX_ENTRIES);
      note(MYST_TOCTREE, i, j, { entries });
    } else if (INCLUDE.has(name)) {
      const shown = (k) => (k === i ? `{${raw}} ${args}`.trim() : lines[k].trim());
      for (let k = i; k < Math.min(j + 1, n); k++) put(k, blank(lines[k]) || k === j ? '' : `${indent}${codeSpan(shown(k))}`);
      note(MYST_INCLUDE_NOT_FOLLOWED, i, j, { name, target: args });
    } else {
      if (colon) opener(`${own}{${raw}}${rest.replace(/`/g, '')}`);
      note(MYST_DIRECTIVE_KEPT, i, j, { name });
    }
    i = j;
  }

  for (const c of open) for (let k = c.line + 1; k < c.end; k++) out[k] = lines[k];

  // The roles, outside code: each {name} right before a code span.
  for (let i = 0; i < n && i < stop; i++) {
    if (code[i] || !out[i].includes('}`') || !read(i)) continue;
    const s = out[i];
    let line = '';
    let at = 0;
    for (const [a, b] of codeSpans(s)) {
      const role = ROLE.exec(s.slice(Math.max(at, a - 6), a));
      if (!role) continue;
      const r = /^`+/.exec(s.slice(a))[0].length;
      const inner = s.slice(a + r, b - r).trim();
      const written = roleOf(role[1], inner, titles);
      if (written === null) continue;
      line += s.slice(at, a - role[0].length) + written;
      at = b;
    }
    if (at) put(i, line + s.slice(at));
  }

  for (let k = stop; k < n; k++) out[k] = lines[k];
  const stopped = meter !== null && stop < meter.stop;
  if (meter) meter.stop = stop;
  if (!stopped && out.every((l, k) => l === lines[k])) return null;
  notices.sort((a, b) => a.line - b.line);
  return { markdown: out.join('\n'), tocs, notices };
}

// A role's Markdown, or null when it stays as written.
function roleOf(name, inner, titles) {
  if (inner === '') return null;
  if (name === 'math') return `$${codeSpan(inner)}$`;
  const [words, to] = pairOf(inner);
  if (name === 'ref') {
    if (!LABEL.test(to)) return null;
    return `[${words ? escInline(words) : titles.get(to) ?? escInline(to)}](#${to})`;
  }
  if (!PATH.test(to)) return null;
  return `[${escInline(words || to)}](${near(to.replace(/\.(?:md|ipynb|rst)$/, ''))}.json)`;
}

// A figure's one-line <figure> and the line after its caption, or null past what media-import.js reads
// (MAX_HTML): then the directive is kept as code. The caption is the first paragraph after the options.
function figureOf(lines, end, j, src, alt) {
  let k = end;
  while (k < j && blank(lines[k])) k++;
  const from = k;
  while (k < j && !blank(lines[k])) k++;
  const caption = lines.slice(from, k).map((l) => l.trim()).join(' ');
  const written = `<figure><img src="${html(src)}" alt="${html(alt)}">${caption ? `<figcaption>${html(caption)}</figcaption>` : ''}</figure>`;
  return written.length > MAX_HTML ? null : { html: written, end: k };
}
