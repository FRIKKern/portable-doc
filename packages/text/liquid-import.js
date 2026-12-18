// SPDX-License-Identifier: Apache-2.0
// Jekyll and GitBook Liquid tags, and kramdown's callout attributes, read by the Markdown import.
// One pass over the lines, before the parse, writes Markdown the import already reads:
//   {% highlight ruby linenos %} … {% endhighlight %}  a fence of the lines between (linenos goes)
//   {% hint style="warning" %} … {% endhint %}        `!!! warning`, the body four columns in: a callout
//   {% tabs %}{% tab title="npm" %} … {% endtab %}…    `=== "npm"` each, the body four columns in: a tabs block
//   {% code title="a.js" %} a fence {% endcode %}     the fence with title="a.js": its block's filename
//   {% embed url="…" %}                                a YouTube or Vimeo address as {{< youtube id >}}
//                                                      or {{< vimeo id >}} (a video, never fetched), else <url>
//   {% include image.html src= alt= caption= %}        {{< figure … >}}: an image, in a figure when captioned
//   a quote with {: .note } on the line after or before   `> [!note]`: a callout of that tone
//   a # heading with {: #id } on the line under it    the heading with ` {#id}`: its id
//   {% raw %} … {% endraw %}                           the tags go, the words between stay as written
// Any other tag stays as written, one notice per name. Nothing changes in a fence or in inline
// code, nor a tag after a backslash. Each written line keeps the source line it came from.

import { toneOf } from './admonition-import.js';

/** The code of the notice that a Liquid tag the import does not read is kept as written. */
export const LIQUID_TAG_KEPT_AS_TEXT = 'liquid_tag_kept_as_text';

// A tag is short; a cap keeps a line of many unclosed `{%` linear.
const MAX_TAG = 1024;
// Bodies open at once (hint, tab); one past it stays as written, so the indent stays small.
const MAX_OPEN = 64;
// A tag's head: its name. Its arguments run to the closing %}, less the spaces and `-` before it, cut
// by hand: a lazy match against a trailing `\s*` costs the square of a run of spaces in the tag.
const TAG_HEAD = /^\{%-?\s*([A-Za-z_][\w.-]*)/;
const SPACE = /\s/;
// The tag that ends a raw run, wherever it stands on the line.
const ENDRAW = /\{%-?\s*endraw\s*-?%\}/gi;
const ARG = /([A-Za-z_][\w-]*)\s*=\s*("[^"]*"|'[^']*'|[^\s"']+)|("[^"]*"|'[^']*'|[^\s"'=]+)/g;
// A fence line: its run and the rest, as [line, run, rest], or null. The rest may hold no line
// break (U+2028, U+2029: a line keeps them), as `(.*)$` would ask; a regex asking it backtracks
// the run one mark at a time and rescans the rest each time, the square of the line.
const FENCE_RUN = /^[ \t]*(`{3,}|~{3,})/;
const BREAK = /[\n\r\u2028\u2029]/;
const fenceOf = (line) => {
  const m = FENCE_RUN.exec(line);
  if (!m) return null;
  const rest = line.slice(m[0].length);
  return BREAK.test(rest) ? null : [line, m[1], rest];
};
const IAL = /^[ \t]*\{:\s*\.(note|warning|important|highlight)\s*\}[ \t]*$/i;
const QUOTE = /^[ \t]{0,3}>/;
const HEADING_ID = /^[ \t]*\{:\s*#([\w-]+)\s*\}[ \t]*$/;
// An ATX heading, not already ending in an attribute block with an id.
const ATX = /^ {0,3}#{1,6}[ \t]+\S/;
const HAS_ID = /[ \t]\{:?[ \t]*#[^{}]*\}[ \t]*$/;
const IMAGE_INCLUDE = /(?:^|\/)(?:image|img|figure|picture)[\w.-]*$/i;

const unquote = (v) => (/^(["']).*\1$/s.test(v) ? v.slice(1, -1) : v);
const quoted = (v) => `"${v.replace(/[\\"]/g, '\\$&')}"`;
const oneLine = (v) => (v ?? '').replace(/\s+/g, ' ').trim();

/** A tag's arguments as { pos, named }: positional ones in order, named ones (lower case) in a Map, quotes off. */
function argsOf(raw) {
  const pos = [];
  const named = new Map();
  for (const a of raw.matchAll(ARG)) {
    if (a[1] === undefined) pos.push(unquote(a[3]));
    else if (!named.has(a[1].toLowerCase())) named.set(a[1].toLowerCase(), unquote(a[2]));
  }
  return { pos, named };
}

/** Where a line's inline code spans run, as [start, end) pairs: a run of backticks to the next run as long. */
export function codeSpans(s) {
  const runs = [...s.matchAll(/`+/g)];
  const next = [];
  const seen = new Map();
  for (let i = runs.length - 1; i >= 0; i--) {
    next[i] = seen.get(runs[i][0].length) ?? -1;
    seen.set(runs[i][0].length, i);
  }
  const spans = [];
  for (let i = 0; i < runs.length; ) {
    if (next[i] < 0) i++;
    else {
      spans.push([runs[i].index, runs[next[i]].index + runs[next[i]][0].length]);
      i = next[i] + 1;
    }
  }
  return spans;
}

/**
 * A line's tags, one at a time: next(from) is the first tag at or past `from` as { start, end, name, args },
 * none in inline code, after a backslash or in a Hugo {{% … %}}; null when there is none. `from` only
 * grows from call to call, so a line costs one pass however its tags are taken.
 */
function tagsOf(s) {
  const spans = codeSpans(s);
  let close = -1;
  let span = 0;
  return (from) => {
    for (let i = s.indexOf('{%', from); i !== -1; i = s.indexOf('{%', i + 2)) {
      while (span < spans.length && spans[span][1] <= i) span++;
      if ((span < spans.length && spans[span][0] <= i) || s[i - 1] === '{' || s[i - 1] === '\\') continue;
      if (close < i + 2) close = s.indexOf('%}', i + 2);
      if (close < 0) return null;
      if (close - i > MAX_TAG) continue;
      const m = TAG_HEAD.exec(s.slice(i, close));
      if (!m) continue;
      const head = i + m[0].length;
      let end = close;
      if (end > head && s[end - 1] === '-') end--;
      while (end > head && SPACE.test(s[end - 1])) end--;
      return { start: i, end: close + 2, name: m[1].toLowerCase(), args: s.slice(head, end) };
    }
    return null;
  };
}

/** A YouTube or Vimeo address as the Hugo shortcode the import reads as a video, else null. */
function player(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(?:www|m)\./, '');
  const path = u.pathname;
  const yt = host === 'youtu.be' ? path.slice(1) : host === 'youtube.com' ? (path === '/watch' ? u.searchParams.get('v') : /^\/(?:embed|shorts)\/([\w-]+)\/?$/.exec(path)?.[1]) : null;
  if (yt && /^[\w-]{1,64}$/.test(yt)) return `{{< youtube ${yt} >}}`;
  const vimeo = host === 'vimeo.com' ? /^\/(\d{1,20})\/?$/.exec(path)?.[1] : host === 'player.vimeo.com' ? /^\/video\/(\d{1,20})\/?$/.exec(path)?.[1] : null;
  return vimeo ? `{{< vimeo ${vimeo} >}}` : null;
}

/**
 * Markdown with Liquid tags and kramdown callout attributes as { markdown, from, notices }: the
 * Markdown the import reads, `from[k]` the source line (1-based) of its line k + 1, and one
 * { code: LIQUID_TAG_KEPT_AS_TEXT, path, line, lines, name } per tag name kept as written. Null
 * when the text holds neither `{%` nor `{:`, so nothing changes. `meter` is the import's
 * (import-work.js): the indent a body adds is charged on it, and where it runs out (or at
 * `meter.stop`, a source line) the rest stays as written and `meter.stop` is its first line here.
 */
export function liquidToMarkdown(md, meter = null) {
  if (!md.includes('{%') && !md.includes('{:')) return null;
  const lines = md.split(/\r\n?|\n/);
  const out = [];
  const from = [];
  const notices = [];
  const named = new Set();
  const stack = []; // the open hint, tabs and tab tags: { name, pad }
  let depth = 0; // the bodies open, four columns each
  let fence = null; // an open fence's { char, len }
  let code = null; // an open highlight's { lang, lines, at }
  let raw = false;
  let title = null; // a {% code title %} waiting for its fence
  let quote = -1; // the out index of the open quote's first line
  let ial = null; // a {: .type } line waiting for a quote under it

  // A body's indent is charged on the import's meter: up to MAX_OPEN × 4 columns a line, the bytes
  // this pass adds. Where the meter runs out, or at the line a pass before it stopped, the pass stops.
  const emit = (s, at) => {
    const pad = s.trim() === '' ? 0 : 4 * depth;
    out.push(pad ? '    '.repeat(depth) + s : depth ? '' : s);
    from.push(at + 1);
    if (pad) meter?.spend(pad);
  };
  // Whether the last line written has words, kept for the line it was asked of: a long line of spaces
  // is read once, not once per tag after it.
  let asked = null;
  let words = false;
  const blank = (at) => {
    if (!out.length) return;
    const last = out.at(-1);
    if (last !== asked) words = last.trim() !== '';
    // Kept even when equal: a line of the same spaces from another source line is another string,
    // and comparing it again on each tag would read it again.
    asked = last;
    if (words) emit('', at);
  };
  const notice = (name, at) => {
    if (named.has(name) || (name.startsWith('end') && named.has(name.slice(3)))) return;
    named.add(name);
    notices.push({ code: LIQUID_TAG_KEPT_AS_TEXT, path: '/blocks', line: at + 1, lines: 1, name });
  };
  const callout = (k, type) => {
    if (!/^\s*>\s*\[!/.test(out[k])) out[k] = out[k].replace(/^(\s*>[ \t]?)/, `$1[!${type.toLowerCase()}] `);
  };
  const close = (name, at) => {
    const k = stack.findLastIndex((s) => s.name === name);
    if (k < 0) return;
    for (const s of stack.splice(k)) if (s.pad) depth--;
    blank(at);
  };
  const highlight = () => {
    // Longer than any run of backticks a line of it starts with, so no line closes it.
    let longest = 2;
    for (const l of code.lines) longest = Math.max(longest, /^[ \t]*(`*)/.exec(l.s)[1].length);
    const ticks = '`'.repeat(longest + 1);
    const end = code.end ?? code.at;
    blank(code.at);
    emit(ticks + code.lang, code.at);
    for (const l of code.lines) emit(l.s, l.at);
    emit(ticks, end);
    blank(end);
    code = null;
  };

  // One line's text and tags, in a highlight, a raw run or Markdown. Whether a tag made structure.
  const read = (line, at) => {
    const next = tagsOf(line);
    let buf = '';
    let i = 0; // the line's text is taken up to here
    let from = 0; // and its tags looked for from here
    let made = false;
    const flush = () => {
      if (buf.trim() !== '') emit(buf, at);
      buf = '';
    };
    for (;;) {
      if (raw) {
        // As Liquid reads it, raw runs to the first endraw tag, whatever the words before it hold:
        // in `{% x{% endraw %}` the {% x is words, not a tag that takes the endraw's %} as its own.
        ENDRAW.lastIndex = from;
        const e = ENDRAW.exec(line);
        if (!e) break;
        buf += line.slice(i, e.index);
        raw = false;
        i = from = e.index + e[0].length;
        continue;
      }
      const t = next(from);
      if (!t) break;
      from = t.end;
      if (code) {
        if (t.name !== 'endhighlight') continue;
        if (line.slice(i, t.start).trim() !== '') code.lines.push({ s: line.slice(i, t.start), at });
        code.end = at;
        highlight();
      } else {
        buf += line.slice(i, t.start);
        if (!tag(t, at, flush)) {
          buf += line.slice(t.start, t.end);
          i = t.end;
          continue;
        }
        made = true;
      }
      i = t.end;
    }
    const rest = line.slice(i);
    if (code) {
      if (rest.trim() !== '' || i === 0) code.lines.push({ s: i === 0 ? line : rest, at });
    } else buf += rest;
    if (buf.trim() !== '' || (!made && !code && line.trim() === '' && i === 0)) emit(buf, at);
    return made;
  };

  // A tag in Markdown: true when read (`flush` puts the words before it on their own line), false to keep it as written.
  const tag = (t, at, flush) => {
    const { pos, named: args } = argsOf(t.args);
    switch (t.name) {
      case 'raw':
        raw = true;
        return true;
      case 'highlight': {
        flush();
        const lang = pos[0] ?? '';
        code = { lang: /^[\w+#.-]+$/.test(lang) ? lang : '', lines: [], at };
        return true;
      }
      case 'hint':
      case 'tabs':
      case 'tab': {
        if (stack.length >= MAX_OPEN) break;
        flush();
        blank(at);
        if (t.name === 'hint') emit(`!!! ${toneOf(oneLine(args.get('style')) || 'info')}`, at);
        if (t.name === 'tab') emit(`=== "${oneLine(args.get('title') ?? pos[0]).replaceAll('"', "'")}"`, at);
        stack.push({ name: t.name, pad: t.name !== 'tabs' });
        if (t.name !== 'tabs') depth++;
        return true;
      }
      case 'endhint':
      case 'endtabs':
      case 'endtab':
        flush();
        close(t.name.slice(3), at);
        return true;
      case 'code':
      case 'endcode':
        title = t.name === 'code' ? oneLine(args.get('title')).replaceAll('"', "'") || null : null;
        return true;
      case 'embed': {
        const url = oneLine(args.get('url') ?? pos[0]);
        const line = player(url) ?? (/^https?:\/\/[^\s<>]+$/i.test(url) ? `<${url}>` : null);
        if (line === null) break;
        flush();
        blank(at);
        emit(line, at);
        blank(at);
        return true;
      }
      case 'include': {
        const src = oneLine(args.get('src') ?? args.get('url') ?? args.get('path'));
        if (!IMAGE_INCLUDE.test(pos[0] ?? '') || !src) break;
        const parts = [`src=${quoted(src)}`];
        for (const [k, v] of [['alt', args.get('alt')], ['caption', args.get('caption') ?? args.get('title')]]) if (oneLine(v)) parts.push(`${k}=${quoted(oneLine(v))}`);
        flush();
        blank(at);
        emit(`{{< figure ${parts.join(' ')} >}}`, at);
        blank(at);
        return true;
      }
      case 'endembed':
        return true;
    }
    notice(t.name, at);
    return false;
  };

  let at = 0;
  for (; at < lines.length && !(meter && (at >= meter.stop || meter.over)); at++) {
    const line = lines[at];
    if (fence) {
      emit(line, at);
      const m = fenceOf(line);
      if (m && m[1][0] === fence.char && m[1].length >= fence.len && m[2].trim() === '') fence = null;
      continue;
    }
    const plain = !code && !raw;
    if (ial && !(plain && QUOTE.test(line))) {
      emit(ial.text, ial.at);
      ial = null;
    }
    const f = plain ? fenceOf(line) : null;
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      fence = { char: f[1][0], len: f[1].length };
      emit(title === null ? line : `${line}${f[2].trim() ? ' ' : ''}title="${title}"`, at);
      title = null;
      quote = -1;
      continue;
    }
    // kramdown's {: #id } under a heading: its id, as a trailing {#id} the import reads.
    const h = plain && !depth ? HEADING_ID.exec(line) : null;
    if (h && from.at(-1) === at && ATX.test(out.at(-1)) && !HAS_ID.test(out.at(-1))) {
      out[out.length - 1] += ` {#${h[1]}}`;
      quote = -1;
      continue;
    }
    const k = plain ? IAL.exec(line) : null;
    if (k) {
      if (quote >= 0) callout(quote, k[1]);
      else ial = { type: k[1], text: line, at };
      quote = -1;
      continue;
    }
    const mark = out.length;
    const made = read(line, at);
    if (line.trim() === '' || made || code) quote = -1;
    else if (plain && QUOTE.test(line) && quote < 0 && out.length > mark) quote = mark;
    if (ial && quote === mark) {
      callout(mark, ial.type);
      ial = null;
    }
  }
  if (ial) emit(ial.text, ial.at);
  if (code) highlight();
  if (at < lines.length) {
    // Stopped: the rest as written, each line its own, and the parse keeps it as plain text from here.
    meter.stop = out.length;
    for (; at < lines.length; at++) {
      out.push(lines[at]);
      from.push(at + 1);
    }
  }
  return { markdown: out.join('\n'), from, notices };
}
