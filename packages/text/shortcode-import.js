// SPDX-License-Identifier: Apache-2.0
// Hugo shortcodes, as a Hugo site's Markdown carries its media and callouts, as blocks. A shortcode
// is `{{< name args >}}` or `{{% name args %}}`, its arguments positional or named, quoted ("…" or
// `…`) or bare. The import reads (from-markdown.js):
//   a paragraph that is one figure, youtube or vimeo shortcode   a figure, image or video block
//   {{< highlight lang "opts" >}} … {{< /highlight >}}             a code block of the lines between
//   {{< notice type >}} … {{< /notice >}}                          a callout of the Markdown between
// (notice, alert, hint, callout and admonition alike). A paragraph that is any other one shortcode
// stays as written, and the import names it. In a fence or indented code nothing changes.

import { toneOf } from './admonition-import.js';
import { safeUrl, str } from './util.js';

/** The code of the notice that a paragraph of one shortcode the import does not read is kept as written. */
export const SHORTCODE_KEPT_AS_TEXT = 'shortcode_kept_as_text';
/** The code of the notice that a shortcode was read without some of its options: no block field holds them. */
export const SHORTCODE_OPTIONS_DROPPED = 'shortcode_options_dropped';

// A shortcode line is short; a cap keeps the scan of a long one bounded. The pattern is linear in it too:
// a run of white space is one step of the arguments, the name ends where its characters do, and each
// \s* before or after a slash is the only one there. With \s*\/?\s* twice and the arguments taken one
// space at a time, a line of spaces that is no shortcode cost a cube: 2,000 of them took seconds.
const MAX_LINE = 2048;
const LINE = /^\{\{([<%])\s*(\/?)(?:(?<=\/)\s*)?([A-Za-z][\w./-]*)(?![\w./-])((?:[^"`<>%\s]|\s+(?!\s)|"(?:[^"\\]|\\.)*"|`[^`]*`)*?)\s*(?:\/\s*)?([>%])\}\}$/;
const ARG = /(?:([A-Za-z_][\w-]*)\s*=\s*)?("(?:[^"\\]|\\.)*"|`[^`]*`|[^\s"`]+)/g;
const PAIRED = new Set(['notice', 'alert', 'hint', 'callout', 'admonition']);

const unquote = (v) => (v.startsWith('"') ? v.slice(1, -1).replace(/\\(.)/g, '$1') : v.startsWith('`') ? v.slice(1, -1) : v);

/**
 * One line that is one shortcode as { name, close, pos, named }: its name in lower case, whether it
 * is a closing one ({{< /name >}}), its positional arguments and a Map of its named ones; else null.
 */
export function shortcodeOf(line) {
  const s = str(line).trim();
  if (s.length > MAX_LINE) return null;
  const m = LINE.exec(s);
  if (!m || (m[1] === '<') !== (m[5] === '>')) return null;
  const pos = [];
  const named = new Map();
  for (const a of m[4].matchAll(ARG)) {
    if (a[1] === undefined) pos.push(unquote(a[2]));
    else if (!named.has(a[1].toLowerCase())) named.set(a[1].toLowerCase(), unquote(a[2]));
  }
  return { name: m[3].toLowerCase(), close: m[2] === '/', pos, named };
}

// The arguments a shortcode was given that the block has no field for, as written: `k=v` and positional.
function droppedOf(sc, kept, from = Infinity) {
  const out = [...sc.pos.slice(from)];
  for (const [k, v] of sc.named) if (!kept.includes(k)) out.push(`${k}=${v}`);
  return out;
}
const dropNotice = (name, dropped) => (dropped.length ? [{ code: SHORTCODE_OPTIONS_DROPPED, name, options: dropped.join(' ') }] : []);

// An address as the import takes one; a bare relative path (`a.png`, `img/a.png`) as `./a.png`, as Hugo resolves it beside the page.
const address = (src) => safeUrl(/^[\w-][^:?#]*$/.test(src) ? `./${src}` : src);
const length = (v) => (/^\d{1,9}$/.test(v) ? Number(v) : v);

// {{< figure src alt caption title width height link >}}: an image, in a figure when it has a caption or title.
function figure(sc, nests) {
  const src = address(sc.named.get('src') ?? '');
  if (src === null) return null;
  const image = { type: 'image', src };
  for (const k of ['alt', 'width', 'height']) {
    const v = (sc.named.get(k) ?? '').trim();
    if (v) image[k] = k === 'alt' ? v : length(v);
  }
  const caption = [sc.named.get('title'), sc.named.get('caption')].map((v) => (v ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(': ');
  if (caption && !nests) return null;
  return { block: caption ? { type: 'figure', child: image, caption } : image, dropped: droppedOf(sc, ['src', 'alt', 'caption', 'title', 'width', 'height'], 0) };
}

// {{< youtube id >}} and {{< vimeo id >}} (or id="…"): a video block of the player's address (ADR 0014:
// embed is no public core type), in a figure captioned with its title.
const PLAYERS = {
  youtube: { id: /^[\w-]{1,64}$/, url: (id) => `https://www.youtube.com/embed/${id}` },
  vimeo: { id: /^\d{1,20}$/, url: (id) => `https://player.vimeo.com/video/${id}` },
};
function player(sc, nests) {
  const { id: pattern, url } = PLAYERS[sc.name];
  const id = (sc.named.get('id') ?? sc.pos[0] ?? '').trim();
  if (!pattern.test(id)) return null;
  const video = { type: 'video', src: url(id) };
  const title = (sc.named.get('title') ?? '').replace(/\s+/g, ' ').trim();
  if (title && !nests) return null;
  return { block: title ? { type: 'figure', child: video, caption: title } : video, dropped: droppedOf(sc, ['id', 'title'], sc.named.has('id') ? 0 : 1) };
}

/**
 * A paragraph's source that is one shortcode as { blocks, notices }: a figure, youtube or vimeo one
 * as its block, with a SHORTCODE_OPTIONS_DROPPED notice when some arguments have no field; any other
 * opening one (or one whose address or id the import refuses) as a paragraph of it as written, with
 * a SHORTCODE_KEPT_AS_TEXT notice naming it. `nests` is whether a figure may sit there. Else null.
 */
export function loneShortcode(source, nests) {
  if (/\n/.test(str(source))) return null;
  const sc = shortcodeOf(source);
  if (!sc || sc.close) return null;
  const read = sc.name === 'figure' ? figure(sc, nests) : Object.hasOwn(PLAYERS, sc.name) ? player(sc, nests) : null;
  if (read) return { blocks: [read.block], notices: dropNotice(sc.name, read.dropped) };
  return { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: str(source).trim() }] }], notices: [{ code: SHORTCODE_KEPT_AS_TEXT, name: sc.name }] };
}

// ── highlight: a markdown-it block rule, so its lines stay as typed ─────

const lineText = (state, l) => state.src.slice(state.bMarks[l] + state.tShift[l], state.eMarks[l]);
const isCloser = (line, name) => {
  const sc = shortcodeOf(line);
  return sc !== null && sc.close && sc.name === name;
};

// A search for {{< /highlight >}} that found none: every opener after it in the same tokenize call
// finds none either, so unclosed openers cost one scan, not one each.
const misses = new WeakMap();
function highlightEnd(state, start, endLine) {
  const miss = misses.get(state);
  if (miss && miss.endLine === endLine && miss.indent === state.blkIndent && start > miss.from && start < miss.stop) return -1;
  let l = start + 1;
  for (; l < endLine; l++) {
    if (!state.isEmpty(l) && state.sCount[l] < state.blkIndent) break;
    if (isCloser(lineText(state, l), 'highlight')) return l;
  }
  misses.set(state, { endLine, indent: state.blkIndent, from: start, stop: l });
  return -1;
}

// {{< highlight lang "opts" >}} up to {{< /highlight >}}: a fence of the lines between, so every
// reader reads it as a fence. Its options (line numbers, highlighted lines) go, and the import names them.
function highlight(state, startLine, endLine, silent) {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  if (state.src.charCodeAt(state.bMarks[startLine] + state.tShift[startLine]) !== 0x7b) return false; // {
  const sc = shortcodeOf(lineText(state, startLine));
  if (!sc || sc.close || sc.name !== 'highlight') return false;
  const close = highlightEnd(state, startLine, endLine);
  if (close < 0) return false;
  if (silent) return true;
  const lang = (sc.named.get('lang') ?? sc.pos[0] ?? '').trim();
  const tok = state.push('fence', 'code', 0);
  tok.info = /^[\w+#.-]+$/.test(lang) ? lang : '';
  tok.markup = '```';
  tok.content = state.getLines(startLine + 1, close, state.sCount[startLine], true);
  tok.map = [startLine, close + 1];
  tok.meta = { shortcode: 'highlight', dropped: droppedOf(sc, ['lang'], sc.named.has('lang') ? 0 : 1) };
  state.line = close + 1;
  return true;
}

/** The highlight rule, as a markdown-it plugin. It interrupts no paragraph: it starts after a blank line. */
export function shortcodes(md) {
  md.block.ruler.before('lheading', 'hugo_highlight', highlight);
}

/** The notices of a fence read from a highlight shortcode (empty for any other fence). */
export const highlightNotices = (tok) => (tok.meta?.shortcode === 'highlight' ? dropNotice('highlight', tok.meta.dropped) : []);

// ── notice, alert, hint, callout, admonition: paired, around Markdown ───

const firstLine = (source) => {
  const s = str(source);
  const nl = s.indexOf('\n');
  return nl === -1 ? s : s.slice(0, nl);
};
const lastLine = (source) => str(source).slice(str(source).lastIndexOf('\n') + 1);
// A paragraph's source as markdown-it keeps it, or null for any other node.
export const paragraphSource = (node) => (node?.type === 'paragraph' ? str(node.children[0]?.tok?.content) : null);

// A paragraph's paired opener ({ sc, closed: its own last line closes it }), or null.
function openerOf(node) {
  const source = paragraphSource(node);
  if (source === null) return null;
  const sc = shortcodeOf(firstLine(source));
  if (!sc || sc.close || !PAIRED.has(sc.name)) return null;
  return { sc, closed: source.includes('\n') && isCloser(lastLine(source), sc.name) };
}

// Each opening paragraph's index among `nodes` to the index of the paragraph that closes it, by depth.
const pairs = new WeakMap();
function pairsOf(nodes) {
  let found = pairs.get(nodes);
  if (found) return found;
  found = new Map();
  const stack = [];
  // Each name's openers' places in `stack`, in order, so a closer finds its opener without a walk
  // down the stack: openers of other names left open would make that a square.
  const places = new Map();
  nodes.forEach((node, j) => {
    const open = openerOf(node);
    if (open?.closed) return;
    if (open) {
      const { name } = open.sc;
      if (!places.has(name)) places.set(name, []);
      places.get(name).push(stack.length);
      return void stack.push({ j, name });
    }
    const source = paragraphSource(node);
    const closer = source === null ? null : shortcodeOf(lastLine(source));
    if (!closer?.close) return;
    const at = places.get(closer.name)?.at(-1);
    if (at === undefined) return;
    // The openers above it close with it: each is the last of its name's places.
    const closed = stack.splice(at);
    for (const o of closed) places.get(o.name).pop();
    found.set(closed[0].j, j);
  });
  pairs.set(nodes, found);
  return found;
}

/**
 * The paired callout shortcode that opens at nodes[i] as { blocks: [callout], end }, `end` the index
 * of the paragraph that closes it, else null. Its tone is its type word (type=, color=, or its first
 * positional) as a `> [!type]` marker's (toneOf), its title its title= or second positional. The
 * Markdown between is read as a quote's callout is: the first paragraph its `content`
 * (`readInline(source)`), the rest its `slots.body`, read by `convert` with `state` moved there.
 * `nests` is whether a callout may sit there.
 */
export function shortcodeCallout(nodes, i, state, convert, readInline, nests) {
  const open = nests ? openerOf(nodes[i]) : null;
  if (!open) return null;
  const end = open.closed ? i : pairsOf(nodes).get(i);
  if (end === undefined) return null;
  const { sc } = open;
  const lines = str(paragraphSource(nodes[i])).split('\n').slice(1, open.closed ? -1 : undefined);
  const tail = end === i ? [] : str(paragraphSource(nodes[end])).split('\n').slice(0, -1);
  let middle = nodes.slice(i + 1, end);
  let content = [];
  if (lines.length) content = readInline(lines.join('\n'));
  else if (paragraphSource(middle[0]) !== null && !shortcodeOf(firstLine(paragraphSource(middle[0])))) [content, middle] = [readInline(paragraphSource(middle[0])), middle.slice(1)];
  else if (!middle.length && tail.length) content = readInline(tail.splice(0).join('\n'));
  const { at, blocks } = state;
  state.depth++;
  state.level += 3; // the callout's slots, its body, and the body's blocks
  state.blocks = `${at}/slots/body`;
  const body = convert(middle, state);
  if (tail.length) {
    const words = readInline(tail.join('\n'));
    if (words.length) body.push({ type: 'paragraph', content: words });
  }
  state.blocks = blocks;
  state.level -= 3;
  state.depth--;
  state.at = at;
  const word = sc.named.get('type') ?? sc.named.get('color') ?? sc.pos[0] ?? '';
  const title = (sc.named.get('title') ?? sc.pos[1] ?? '').replace(/\s+/g, ' ').trim();
  const callout = { type: 'callout', tone: toneOf(word), ...(title && { title }), content };
  return { blocks: [body.length ? { ...callout, slots: { body } } : callout], end };
}
