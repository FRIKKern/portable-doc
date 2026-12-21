// SPDX-License-Identifier: Apache-2.0
// MyST Markdown (Jupyter Book, Sphinx with myst-parser), read by the Markdown import. One pass over
// the lines, before the parse, writes Markdown the import already reads:
//   ```{note} … ``` (tip, warning, danger, important, caution, attention, hint, error, seealso)
//   and ```{admonition} Title (its :class: the tone), or :::{note} … :::   `!!! type "Title"`, the
//                                                      body four columns in: a callout of blocks
//   ```{code-block} python (or {code}, {sourcecode}), :caption: a.py      a fence with title="a.py"
//   ```{figure} path, :alt: text, then a caption paragraph   {{< figure src alt caption >}}
//   ```{image} path, :alt: text                        {{< figure src alt >}}: an image
//   ```{math} … ```                                    a ```math fence: a display equation
//   ```{toctree} (:maxdepth: n)                        a ```{toctree} fence: a toc block, a notice: its entries go
//   ```{include} or {literalinclude} path              never followed: its lines stay as text, a notice
//   any other directive                                its content as a code block, a notice
//   (label)= on the line before a heading              ` {#label}` after the heading: its id
//   {ref}`label` or {ref}`words <label>`               [words](#label)
//   {doc}`path` or {doc}`words <path>`                 [path](./path.json), a link beside the doc
//   {math}`x`                                          $`x`$: an equation when it is all the paragraph
// Option lines (:key: value) right after a directive's line are read where named above and go
// elsewhere. Nothing changes in a code fence or inline code, nor a role after a backslash. Each
// written line keeps the source line it came from. Nothing is fetched and no file is read.

import { codeSpans } from './liquid-import.js';

/** The code of the notice that a MyST directive the import does not read kept its content as a code block. */
export const MYST_DIRECTIVE_KEPT_AS_CODE = 'myst_directive_kept_as_code';
/** The code of the notice that a MyST {include} or {literalinclude} was not followed: its lines stay as text. */
export const MYST_INCLUDE_NOT_FOLLOWED = 'include_not_followed';
/** The code of the notice that a MyST {toctree} became a toc block of the doc's own headings, its entries left out. */
export const MYST_TOCTREE_PLACEHOLDER = 'myst_toctree_placeholder';

// Callouts open at once; one past it stays as written, so the indent stays small.
const MAX_OPEN = 32;
// The longest shortcode line the import reads (shortcode-import.js); a longer figure is an image and a paragraph.
const MAX_SHORTCODE = 2048;

const CALLOUTS = new Set(['note', 'tip', 'warning', 'danger', 'important', 'caution', 'attention', 'hint', 'error', 'seealso', 'admonition']);
const CODE = new Set(['code-block', 'code', 'sourcecode']);
const INCLUDE = new Set(['include', 'literalinclude']);

const MYST = /^ {0,3}(?:`{3,}|~{3,}|:{3,})\{[A-Za-z]|\{(?:ref|doc|math)\}`|^ {0,3}\([^()\s]+\)=[ \t]*$/m;
// A line holding U+2028 or U+2029 (which . and $ do not pass) is none of these. Each first asks that once,
// with (?=.*$) at its start, so a match that cannot reach the end fails there instead of trying every split
// of a long run before it: the run of a fence's marker, the spaces before an argument, or an option's value.
const DIRECTIVE = /^(?=.*$) {0,3}(`{3,}|~{3,}|:{3,})\{([A-Za-z][\w:.+-]*)\}[ \t]*(.*)$/;
const FENCE = /^(?=.*$)[ \t]*(`{3,}|~{3,})(.*)$/;
// The value ends at its last character that is not a space or tab: one try, where a lazy value tried the
// trailing [ \t]* once per character.
const OPTION = /^(?=.*$)[ \t]*:([\w-]+):(?:[ \t]+((?:.*[^ \t])?))?[ \t]*$/;
const TARGET = /^ {0,3}\(([^()\s{}<>`]+)\)=[ \t]*$/;
const HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const ROLE = /\{(ref|doc|math)\}`([^`]+)`/g;
const LABEL = /^[\w.:/-]+$/;
const PATH = /^[\w./-]+$/;

const oneLine = (v) => (v ?? '').replace(/\s+/g, ' ').trim();
const quoted = (v) => `"${v.replace(/[\\"]/g, '\\$&')}"`;
const linkText = (v) => v.replace(/[\\[\]]/g, '\\$&');

/** Whether `line` closes a fence or directive of `f` ({ char, len }): only its marker, at least as long. */
function closes(line, f) {
  const t = line.trim();
  if (t.length < f.len) return false;
  for (let i = 0; i < t.length; i++) if (t[i] !== f.char) return false;
  return true;
}

/**
 * A role's text as { words, target }: `words <target>`, or the target alone. Read from its last <, in
 * one pass: a lazy match of the words before an optional run of spaces tries that run once per space.
 */
function roleParts(s) {
  const open = s.lastIndexOf('<');
  const words = open > 0 ? s.slice(0, open).trim() : '';
  const target = s.endsWith('>') ? s.slice(open + 1, -1) : '';
  return words && target && !target.includes('>') ? { words, target: target.trim() } : { words: s.trim(), target: s.trim() };
}

/** One role as Markdown, or null to keep it as written. */
function role(name, s) {
  if (name === 'math') return s.trim() ? `$\`${s}\`$` : null;
  const { words, target } = roleParts(s);
  if (name === 'ref') return LABEL.test(target) ? `[${linkText(words)}](#${target})` : null;
  if (!PATH.test(target) || target.split('/').includes('')) return null;
  const path = target.replace(/\.(?:md|ipynb|rst|txt)$/, '');
  return `[${linkText(words)}](${/^\.\.?\//.test(path) ? path : `./${path}`}.json)`;
}

/** `line` with its {ref}, {doc} and {math} roles as Markdown; none in inline code or after a backslash. */
function roles(line) {
  if (!line.includes('}`')) return line;
  const spans = codeSpans(line);
  let out = '';
  let i = 0;
  let span = 0;
  for (const m of line.matchAll(ROLE)) {
    while (span < spans.length && spans[span][1] <= m.index) span++;
    if ((span < spans.length && spans[span][0] <= m.index) || line[m.index - 1] === '\\') continue;
    const md = role(m[1], m[2]);
    if (md === null) continue;
    out += line.slice(i, m.index) + md;
    i = m.index + m[0].length;
  }
  return out + line.slice(i);
}

/**
 * Markdown with MyST directives, roles and targets as { markdown, from, notices }: the Markdown the
 * import reads, `from[k]` the source line (1-based) of its line k + 1, and one { code, path, line,
 * lines, name } per directive name read with a notice (MYST_DIRECTIVE_KEPT_AS_CODE,
 * MYST_INCLUDE_NOT_FOLLOWED, MYST_TOCTREE_PLACEHOLDER), at its first one. Null when the text holds
 * none of them, so nothing changes. `meter` is the import's (import-work.js): each line read is
 * charged its length and the indent a body adds; where it runs out (or at `meter.stop`, a source
 * line) the rest stays as written and `meter.stop` is its first line here.
 */
export function mystToMarkdown(md, meter = null) {
  if (!MYST.test(md)) return null;
  const lines = md.split(/\r\n?|\n/);
  const out = [];
  const from = [];
  const notices = [];
  const named = new Set();
  const frames = []; // the open callouts and code fences: { kind, char, len }
  const skipped = []; // the callouts past MAX_OPEN, kept as written: { char, len }
  let depth = 0; // the callouts open, four columns each
  let head = null; // a callout's line waiting for its options: { name, arg, char, len, at, opts, raw }
  let block = null; // a directive read whole at its end: { name, arg, char, len, at, raw }
  let target = null; // a (label)= line waiting for its heading: { label, s, at, blanks }

  const emit = (s, at) => {
    const pad = s.trim() === '' ? 0 : 4 * depth;
    out.push(pad ? '    '.repeat(depth) + s : depth ? '' : s);
    from.push(at + 1);
    if (pad) meter?.spend(pad);
  };
  const blank = (at) => {
    if (out.length && out.at(-1).trim() !== '') emit('', at);
  };
  const notice = (code, name, at, end, extra = {}) => {
    if (named.has(name)) return;
    named.add(name);
    notices.push({ code, path: '/blocks', line: at + 1, lines: end - at + 1, name, ...extra });
  };
  const fenceOf = (body) => {
    let longest = 2;
    for (const l of body) longest = Math.max(longest, /^[ \t]*(`*)/.exec(l.s)[1].length);
    return '`'.repeat(longest + 1);
  };
  const code = (info, body, at, end) => {
    const ticks = fenceOf(body);
    blank(at);
    emit(ticks + info, at);
    for (const l of body) emit(l.s, l.at);
    emit(ticks, end);
    blank(end);
  };

  // A callout's line, once its options are read.
  const openCallout = () => {
    const { name, arg, opts, at } = head;
    const type = name === 'admonition' ? (opts.get('class') ?? '').split(/\s+/).find(Boolean) ?? 'note' : name;
    const title = name === 'admonition' ? oneLine(arg).replaceAll('"', "'") : '';
    blank(at);
    emit(`!!! ${/^[A-Za-z][\w-]*$/.test(type) ? type : 'note'}${title ? ` "${title}"` : ''}`, at);
    frames.push({ kind: 'callout', char: head.char, len: head.len });
    depth++;
    head = null;
    // A note's argument is the first line of its body.
    if (name !== 'admonition' && arg.trim()) emit(roles(arg.trim()), at);
  };

  // A directive read whole: its leading option lines, then its body.
  const finish = (end) => {
    const { name, arg, at, raw } = block;
    block = null;
    const opts = new Map();
    let k = 0;
    for (; k < raw.length; k++) {
      const m = OPTION.exec(raw[k].s);
      if (!m) break;
      opts.set(m[1].toLowerCase(), oneLine(m[2]));
    }
    // Without its blank lines at either end, found by index: a shift per blank line moved the rest each time.
    let first = k;
    let last = raw.length;
    while (first < last && raw[first].s.trim() === '') first++;
    while (last > first && raw[last - 1].s.trim() === '') last--;
    const body = raw.slice(first, last);
    if (CODE.has(name)) {
      const lang = /^[\w+#.-]+$/.exec(arg.trim().split(/\s+/)[0] ?? '')?.[0] ?? '';
      const caption = (opts.get('caption') ?? '').replaceAll('"', "'");
      code(`${lang}${caption ? `${lang ? ' ' : ''}title="${caption}"` : ''}`, body, at, end);
    } else if (name === 'math') {
      code('math', body.length || !arg.trim() ? body : [{ s: arg.trim(), at }], at, end);
    } else if ((name === 'figure' || name === 'image') && oneLine(arg)) {
      const src = oneLine(arg);
      const alt = opts.get('alt') ?? '';
      const para = body.findIndex((l) => l.s.trim() === '');
      const caption = name === 'figure' ? oneLine(body.slice(0, para < 0 ? body.length : para).map((l) => l.s).join(' ')) : '';
      const legend = name === 'figure' && para >= 0 ? body.slice(para) : [];
      const parts = [`src=${quoted(src)}`, ...(alt ? [`alt=${quoted(alt)}`] : []), ...(caption ? [`caption=${quoted(caption)}`] : [])];
      const line = `{{< figure ${parts.join(' ')} >}}`;
      blank(at);
      if (line.length <= MAX_SHORTCODE) emit(line, at);
      else {
        emit(`![${linkText(alt)}](<${src.replace(/[<>]/g, '')}>)`, at);
        blank(at);
        emit(caption, at);
      }
      blank(at);
      for (const l of legend) emit(roles(l.s), l.at);
      blank(end);
    } else if (name === 'toctree') {
      // The fence reader makes it a toc block (from-markdown.js), :maxdepth: its depth.
      code('{toctree}', opts.has('maxdepth') ? [{ s: `:maxdepth: ${opts.get('maxdepth')}`, at }] : [], at, end);
      notice(MYST_TOCTREE_PLACEHOLDER, name, at, end, { entries: body.filter((l) => l.s.trim() !== '').length });
    } else if (INCLUDE.has(name)) {
      blank(at);
      emit(`{${name}}${arg.trim() ? ` ${arg.trim()}` : ''}`, at);
      for (const l of raw) if (l.s.trim() !== '') emit(l.s.trim(), l.at);
      blank(end);
      notice(MYST_INCLUDE_NOT_FOLLOWED, name, at, end, { importer: 'myst' });
    } else {
      code('', [...(arg.trim() ? [{ s: arg.trim(), at }] : []), ...raw.slice(0, k), ...body], at, end);
      notice(MYST_DIRECTIVE_KEPT_AS_CODE, name, at, end);
    }
  };

  // A (label)= line no heading came after: as written, then the blank lines after it.
  const dropTarget = () => {
    const t = target;
    target = null;
    emit(t.s, t.at);
    for (const b of t.blanks) emit('', b);
  };

  // One line of Markdown, outside any directive read whole.
  const read = (line, at) => {
    if (target) {
      if (line.trim() === '') {
        target.blanks.push(at);
        return;
      }
      if (HEADING.test(line) && !/\}[ \t]*$/.test(line)) {
        const { label, blanks } = target;
        target = null;
        for (const b of blanks) emit('', b);
        emit(`${roles(line.trimEnd())} {#${label}}`, at);
        return;
      }
      dropTarget();
    }
    const d = DIRECTIVE.exec(line);
    if (d) {
      const name = d[2].toLowerCase();
      const opener = { name, arg: d[3], char: d[1][0], len: d[1].length, at, raw: [] };
      if (!CALLOUTS.has(name)) block = opener;
      else if (depth >= MAX_OPEN) {
        skipped.push(opener);
        emit(line, at);
      } else head = { ...opener, opts: new Map() };
      return;
    }
    const f = FENCE.exec(line);
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      frames.push({ kind: 'fence', char: f[1][0], len: f[1].length });
      emit(line, at);
      return;
    }
    const t = TARGET.exec(line);
    if (t) {
      target = { label: t[1], s: line, at, blanks: [] };
      return;
    }
    emit(roles(line), at);
  };

  let at = 0;
  for (; at < lines.length && !(meter && (at >= meter.stop || meter.over)); at++) {
    const line = lines[at];
    meter?.spend(line.length + 1);
    if (block) {
      if (closes(line, block)) finish(at);
      else block.raw.push({ s: line, at });
      continue;
    }
    if (head) {
      const m = OPTION.exec(line);
      if (m) {
        head.opts.set(m[1].toLowerCase(), oneLine(m[2]));
        head.raw.push({ s: line, at });
        continue;
      }
      openCallout();
    }
    const top = frames.at(-1);
    if (top?.kind === 'fence') {
      emit(line, at);
      if (closes(line, top)) frames.pop();
      continue;
    }
    if (skipped.length && closes(line, skipped.at(-1))) {
      skipped.pop();
      emit(line, at);
      continue;
    }
    if (top?.kind === 'callout' && closes(line, top)) {
      if (target) dropTarget();
      frames.pop();
      depth--;
      blank(at);
      continue;
    }
    read(line, at);
  }
  if (at < lines.length) {
    // Stopped: what was waiting and the rest as written, each line its own, and the parse keeps it as plain text from here.
    meter.stop = out.length;
    const waiting = head ?? block;
    if (waiting) {
      out.push(lines[waiting.at]);
      from.push(waiting.at + 1);
      for (const l of waiting.raw) {
        out.push(l.s);
        from.push(l.at + 1);
      }
    }
    if (target) {
      out.push(target.s);
      from.push(target.at + 1);
      for (const b of target.blanks) {
        out.push('');
        from.push(b + 1);
      }
    }
    for (; at < lines.length; at++) {
      out.push(lines[at]);
      from.push(at + 1);
    }
  } else {
    if (head) openCallout();
    if (block) finish(lines.length - 1);
    if (target) dropTarget();
  }
  return { markdown: out.join('\n'), from, notices };
}
