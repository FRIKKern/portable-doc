// SPDX-License-Identifier: Apache-2.0
// markdown-it's token stream as a tree, the plain text of any part of it, and
// its inline tokens as PortableDoc inline nodes. The node shapes are
// Barkpark's FromMarkdown: strong, em, strikethrough and link carry
// `children`, code carries `value`.

import MarkdownIt from 'markdown-it';
import { MAX_DEPTH, MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { admonitions } from './admonition-import.js';
import { pairTags } from './inline-html.js';
import { readEmbed, srcOfEmbed } from './obsidian-embed.js';
import { shortcodes } from './shortcode-import.js';
import { asList, isMap, isTagName, linkTitle, safeImageUrl, safeUrl, str } from './util.js';

// Blocks nest in the import as deep as validate allows them, MAX_DEPTH
// (packages/validate/index.js:31): one Markdown level is one format level. A list in a list
// item, and a block in a callout's body, are each one level down, counted together, as
// checkBlock counts them (packages/validate/index.js:224). Past it, the deeper levels are kept as text, with a
// NESTING_KEPT_AS_TEXT notice (from-markdown.js).

// markdown-it builds tokens to `maxNesting` levels (each list, list item and quote
// is one) and skips the lines deeper than that. The limit is set just past what
// MAX_DEPTH lists inside lists need, and the skipped lines are kept as one
// `deep_source` token: their source, with the outer quote and list markers already
// taken off, which flattenText parses when it reaches it. So no words are lost, and
// depth costs no stack: each parse goes PARSE_LEVELS deep at most.
const PARSE_LEVELS = 2 * (MAX_DEPTH + 2);
/** GFM: tables, strikethrough, bare-URL links; raw HTML read so its text can be kept. */
export const parser = new MarkdownIt('default', { html: true, linkify: true, typographer: false, maxNesting: PARSE_LEVELS });
// Every link is parsed, and its URL kept as written; util.js safeUrl decides which become links.
parser.validateLink = () => true;
parser.normalizeLink = (url) => url;
// MkDocs and Docusaurus admonitions and content tabs (admonition-import.js).
parser.use(admonitions);
// Hugo's {{< highlight >}} shortcode, as a fence (shortcode-import.js).
parser.use(shortcodes);

// A wikilink, as Barkdown and Obsidian notes write one: [[Target]], [[Target|words]] or
// [[Target#Heading]], on one line, with no bracket inside. It is read before links, so the
// outer [ never opens one; code spans and a backslash before the first [ come first and keep it text.
export const WIKILINK = /^\[\[([^[\]|\n]+)(?:\|([^[\]\n]+))?\]\]/;
parser.inline.ruler.before('link', 'wikilink', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x5b || state.src.charCodeAt(state.pos + 1) !== 0x5b) return false;
  const m = WIKILINK.exec(state.src.slice(state.pos, state.pos + 2048));
  if (!m || m[1].trim() === '' || (m[2] !== undefined && m[2].trim() === '')) return false;
  if (!silent) {
    const tok = state.push('wikilink', '', 0);
    tok.meta = { target: m[1].trim() };
    tok.content = (m[2] ?? m[1]).trim();
  }
  state.pos += m[0].length;
  return true;
});

// An Obsidian embed, ![[photo.png|300]], ![[clip.mp4]] or ![[Note#Heading]] (obsidian-embed.js): a
// wikilink token whose meta keeps the embed. Its content is its words: an image's alt, else the
// link's. Read before images, so the ! never opens one; `\![[Note]]` is a ! and a wikilink.
parser.inline.ruler.before('wikilink', 'wikiembed', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x21 || state.src.charCodeAt(state.pos + 1) !== 0x5b) return false;
  const e = readEmbed(state.src.slice(state.pos, state.pos + 2048));
  if (!e) return false;
  if (!silent) {
    const tok = state.push('wikilink', '', 0);
    tok.meta = { target: e.target, embed: e };
    tok.content = e.words;
  }
  state.pos += e.length;
  return true;
});

// An Obsidian or Bear tag, #name: letters, digits, _, - and / (nesting), at least one of them no
// digit, after a space or at a line's start. Not in a link's words, nor in a heading's attribute
// block ({: #id}); in code, an address or after a backslash the rules before it keep it text.
parser.inline.ruler.push('tag', (state, silent) => {
  const { src, pos } = state;
  if (src.charCodeAt(pos) !== 0x23 || state.linkLevel > 0 || (pos > 0 && !/\s/.test(src[pos - 1]))) return false;
  const name = (/^#([\p{L}\p{N}_-][\p{L}\p{N}_\-/]*)/u.exec(src.slice(pos, pos + 256))?.[1] ?? '').replace(/\/+$/, '');
  const before = src.slice(Math.max(0, pos - 256), pos);
  if (!isTagName(name) || before.lastIndexOf('{') > before.lastIndexOf('}')) return false;
  if (!silent) {
    const tok = state.push('tag', '', 0);
    tok.content = `#${name}`;
    tok.meta = { name };
  }
  state.pos += 1 + name.length;
  return true;
});

// An Obsidian comment, %%words%%, in a paragraph: a `comment` token the core rule below drops.
// One with no closing %% is text. A space on each side becomes one.
parser.inline.ruler.push('comment', (state, silent) => {
  const { src, pos } = state;
  if (src.charCodeAt(pos) !== 0x25 || src.charCodeAt(pos + 1) !== 0x25) return false;
  const end = src.indexOf('%%', pos + 2);
  if (end < 0) return false;
  if (!silent) state.push('comment', '', 0);
  state.pos = end + 2;
  if (pos === 0 || /[ \t]/.test(src[pos - 1])) while (/[ \t]/.test(src[state.pos] ?? '')) state.pos++;
  return true;
});

// An Obsidian comment block: a line opening with %%, to the line that ends with %% (at most
// COMMENT_LINES on), as one `comment` token. A %% with words after it is an inline comment.
const COMMENT_LINES = 500;
parser.block.ruler.before('paragraph', 'comment_block', (state, startLine, endLine, silent) => {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  const start = state.bMarks[startLine] + state.tShift[startLine];
  if (state.src.slice(start, start + 2) !== '%%') return false;
  for (let line = startLine; line < Math.min(endLine, startLine + COMMENT_LINES); line++) {
    if (line > startLine && !state.isEmpty(line) && state.sCount[line] < state.blkIndent) return false;
    const from = line === startLine ? start + 2 : state.bMarks[line] + state.tShift[line];
    const words = state.src.slice(from, state.eMarks[line]);
    const at = words.indexOf('%%');
    if (at < 0) continue;
    if (words.slice(at + 2).trim() !== '') return false;
    if (silent) return true;
    state.push('comment', '', 0).map = [startLine, line + 1];
    state.line = line + 1;
    return true;
  }
  return false;
});

// Comments are dropped once parsed: each is counted on env.comments, when the parse has one,
// as { count, first, end }: the lines of the blocks that held them, from 0 in the whole text.
parser.core.ruler.push('drop_comments', (state) => {
  const seen = state.env?.comments;
  const base = state.env?.base ?? 0;
  const note = (map) => {
    if (!seen) return;
    seen.count++;
    if (!map) return;
    seen.first = Math.min(seen.first ?? Infinity, base + map[0]);
    seen.end = Math.max(seen.end ?? 0, base + map[1]);
  };
  state.tokens = state.tokens.filter((tok) => {
    if (tok.type === 'comment') {
      note(tok.map);
      return false;
    }
    if (tok.type === 'inline' && Array.isArray(tok.children) && tok.children.some((c) => c.type === 'comment')) {
      for (const c of tok.children) if (c.type === 'comment') note(tok.map);
      tok.children = tok.children.filter((c) => c.type !== 'comment');
    }
    return true;
  });
});

// What markdown-it re-scans, counted as it parses (env.work): each tokenize call adds the
// lines it took and their characters, so a line nested d deep counts d + 1 times, in
// whichever parse reaches it. The import's budget is counted from the text before parsing
// (import-work.js), and the test checks that count is never below this one. This count is
// the net behind it (env.net, shared by the import's parses). The net counts each container
// as it is entered, from the lines it will take, and settles the count when it is done; so
// should the work pass the budget, the container that would pass it is not parsed, at any
// level, the top one included: its text is kept as plain text, every word (flattenText),
// and the import gives a notice with rule 'net'. It fires only where the text's count is
// wrong, so a notice from it is a bug to report.

// markdown-it's own tokenize, except that where it would skip the lines too deep to
// parse (from the first non-blank line in this container to its end), or the net stops
// it, they are kept. Within one call the level does not change, so checking it once on
// entry is the same.
const tokenize = parser.block.tokenize.bind(parser.block);
parser.block.tokenize = (state, startLine, endLine) => {
  const env = state.env;
  env.work ??= 0;
  const line = state.skipEmptyLines(startLine);
  const end = ownEnd(state, line, endLine);
  // The work this call will take, counted on entry: its own lines and their characters.
  const ahead = env.net ? workOf(state, startLine, end) : 0;
  if (env.net) env.net.work += ahead;
  const cut = spent(env);
  if (state.level < state.md.options.maxNesting && !cut) {
    tokenize(state, startLine, endLine);
    const work = workOf(state, startLine, state.line);
    env.work += work;
    if (env.net) env.net.work += work - ahead;
    return;
  }
  if (env.net && !cut) env.net.work -= ahead; // read later, as deep source, and counted then
  if (line >= endLine || state.sCount[line] < state.blkIndent) return void (state.line = line);
  const tok = state.push('deep_source', '', 0);
  tok.content = state.getLines(line, end, state.blkIndent, false);
  tok.meta = env; // the parse's count and net, shared by every parse of its deep source
  tok.map = [(env.base ?? 0) + line, (env.base ?? 0) + end]; // its lines in the whole text, from 0
  tok.cut = cut; // the net stopped it: kept as plain text
  state.line = end;
};

// The lines from startLine to end, and their characters. A list item or quote is given the
// outer end and stops early; bMarks keeps a last entry at the source's end (lineMax is no
// guide, as a quote shrinks it to its own end).
const workOf = (state, startLine, end) =>
  Math.max(0, end - startLine) + Math.max(0, (state.bMarks[end] ?? state.src.length) - state.bMarks[startLine]);

// The end of this container's own lines: a list item is given the outer end, and its own
// lines stop at the first line indented less than it, as markdown-it's own tokenize stops
// there. A quote's lazy lines (sCount -1, markdown-it's mark) are its own.
function ownEnd(state, line, endLine) {
  if (line >= endLine || state.sCount[line] < state.blkIndent) return line;
  let end = line;
  while (end < endLine && (state.isEmpty(end) || state.sCount[end] < 0 || state.sCount[end] >= state.blkIndent)) end++;
  return end;
}

/** Whether the parse's net is past its budget. */
const spent = (env) => env.net !== undefined && env.net.work > env.net.budget;

/** Flat open/close tokens as nodes: { type, tok, children }. Iterative. */
export function tree(tokens, count = undefined) {
  const root = { children: [] };
  const stack = [root];
  for (const tok of asList(tokens)) {
    if (count) count.tokens++;
    if (tok.nesting === -1) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const node = { type: tok.nesting === 1 ? tok.type.replace(/_open$/, '') : tok.type, tok, children: [] };
    stack.at(-1).children.push(node);
    if (tok.nesting === 1) stack.push(node);
    else if (Array.isArray(tok.children)) node.children = tree(tok.children, count);
  }
  return root.children;
}

export const attr = (node, name) => str(node.tok.attrGet?.(name));

// A character reference, as markdown-it matches one (lib/common/utils.mjs).
const ENTITY = /&([a-z#][a-z0-9]{1,31});/gi;
const decodeEntities = (s) => s.replace(ENTITY, (ref) => parser.utils.unescapeAll(ref));
/** CommonMark's HTML-block tag names (spec 4.6, kind 6), as regex parts: h[1-6] is one. */
export const BLOCK_TAGS = [
  'address', 'article', 'aside', 'base', 'basefont', 'blockquote', 'body', 'caption', 'center', 'col', 'colgroup',
  'dd', 'details', 'dialog', 'dir', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'frame',
  'frameset', 'h[1-6]', 'head', 'header', 'hr', 'html', 'iframe', 'legend', 'li', 'link', 'main', 'menu', 'menuitem',
  'meta', 'nav', 'noframes', 'ol', 'optgroup', 'option', 'p', 'param', 'search', 'section', 'summary', 'table',
  'tbody', 'td', 'tfoot', 'th', 'thead', 'title', 'tr', 'track', 'ul',
];
// A <br>, or a block tag opening or closing: the words on each side of it are apart.
// The block tags are CommonMark's HTML-block names (kinds 1 and 6).
const GAP = new RegExp(`^</?(?:br|pre|${BLOCK_TAGS.join('|')})(?=[\\s/>])`, 'i');
const RAW_TAG = /^<(\/?)(script|style)(?=[\t\n\f\r />])/i;

const inlineRules = parser.inline.ruler.__rules__;
const htmlInline = inlineRules.find((rule) => rule.name === 'html_inline').fn;
const backticks = inlineRules.find((rule) => rule.name === 'backticks').fn;
const markdownLink = inlineRules.find((rule) => rule.name === 'link').fn;
const markdownImage = inlineRules.find((rule) => rule.name === 'image').fn;
const rawCloses = { script: /<\/script[\t\n\f\r ]*>/gi, style: /<\/style[\t\n\f\r ]*>/gi };
const looseCloses = { script: /<\/script\s*>/gi, style: /<\/style\s*>/gi };
const rawOpenStarts = /<(?:script|style)(?=[\t\n\f\r />])/gi;
const rawTagStarts = /<(?:(?:script|style)(?=[\t\n\f\r />])|\/(?:script|style)(?=\s|>))/gi;
const ASCII_RAW_CLOSE = /^<\/(?:script|style)[\t\n\f\r ]*>$/i;
// Recover at markdown-it's Unicode-whitespace closing token if the raw tag has no
// visible ASCII close in its scope.
const bareRawTags = new Map(['script', 'style'].flatMap((name) => [
  [`<${name}>`, [`<${name}>`, '', name]],
  [`</${name}>`, [`</${name}>`, '/', name]],
]));
const inlineRawTag = (tag) => bareRawTags.get(tag) ?? RAW_TAG.exec(tag) ?? /^<(\/)(script|style)\s*>$/i.exec(tag);
const rawScans = new WeakMap();
const rawBackticks = new WeakMap();
const rawLabelOwners = new WeakMap();
const probes = new WeakMap();
let activeLabel;

// markdown-it reparses image alt text in a fresh state using a sliced source.
const InlineState = parser.inline.State;
parser.inline.State = class extends InlineState {
  constructor(src, md, env, tokens) {
    super(src, md, env, tokens);
    this.cache = [];
    if (md === parser && activeLabel?.image && activeLabel.rawOpen !== undefined && !activeLabel.contentState) {
      activeLabel.contentState = this;
    }
  }
};

parser.inline.parse = function (src, md, env, tokens) {
  const first = tokens.length;
  let state = new this.State(src, md, env, tokens);
  if (activeLabel?.image) {
    const offset = activeLabel.start + 2;
    state.rawLabelFallback = activeLabel.state.rawLabelFallback?.subarray(offset, offset + src.length);
  }
  this.tokenize(state);
  const span = rawBackticks.get(state)?.get(src.length);
  const ranges = rawSuffixConflicts(state, span);
  if (ranges?.length) {
    // Re-evaluate just the ambiguous labels with the ordinary raw boundaries.
    // Start with fresh tokens and skip state so neither parse borrows the other's
    // links, raw scopes or delimiter decisions.
    const fallback = new Uint8Array(src.length);
    let through = 0;
    for (const { start, end } of ranges) {
      if (end <= through) continue;
      fallback.fill(1, Math.max(start, through), end);
      through = end;
    }
    const kept = tokens.splice(first);
    const initial = state;
    state = new this.State(src, md, env, tokens);
    if (activeLabel?.contentState === initial) activeLabel.contentState = state;
    state.rawLabelFallback = fallback;
    state.rawRetryLabels = new Map();
    this.tokenize(state);
    const retry = rawBackticks.get(state)?.get(src.length);
    const hidesEarlier = retry?.end === src.length && (span?.end !== src.length || retry.open <= span.open);
    // An escaped opener should return to its enclosing suffix. Reject a retry
    // that swallows it elsewhere or puts a raw closing tag inside a nested link.
    const unresolved = ranges.some(({ start, end, escaped }) => escaped && state.rawRetryLabels.get(start) !== end);
    if (hidesEarlier || unresolved || hasNestedLinks(tokens, first)) {
      tokens.length = first;
      for (const token of kept) tokens.push(token);
      if (activeLabel?.contentState === state) activeLabel.contentState = initial;
      state = initial;
    }
  }
  for (const rule of this.ruler2.getRules('')) rule(state);
};

function tokenizeLabel(rule, marker, image) {
  return (state, silent) => {
    if (silent || !state.src.startsWith(marker, state.pos)) return rule(state, silent);
    const previous = activeLabel;
    activeLabel = { state, start: state.pos, image, contentState: image ? undefined : state };
    try {
      const accepted = rule(state, false);
      if (accepted) {
        state.rawRetryLabels?.set(activeLabel.start, state.pos);
        if (image && state.rawSuffixes) (state.parsedImages ??= []).push({ start: activeLabel.start, end: state.pos });
      }
      return accepted;
    } finally {
      activeLabel = previous;
    }
  };
}
parser.inline.ruler.at('link', tokenizeLabel(markdownLink, '[', false));
parser.inline.ruler.at('image', tokenizeLabel(markdownImage, '![', true));

function matchBackticks(state, silent) {
  const parent = probes.get(state)?.parent;
  if (!parent || state.backticksScanned) return backticks(state, silent);
  // markdown-it indexes the whole source regardless of posMax. Bounded probes
  // over that source can share the index while still matching within their limits.
  if (parent.backticksScanned) {
    state.backticks = parent.backticks;
    state.backticksScanned = true;
    return backticks(state, silent);
  }
  const matched = backticks(state, silent);
  parent.backticks = state.backticks;
  parent.backticksScanned = state.backticksScanned;
  return matched;
}

function markLiteralLink(label) {
  // An already marked label has also marked every label above it.
  for (let outer = label; outer && !outer.literalLink; outer = outer.previous) outer.literalLink = true;
}

// Keep the effect of a rejected label with markdown-it's cached advance.
// A retry uses a fresh cache, so it also gets fresh rejection markers.
const literalSkips = Symbol('literalSkips');

function rejectLiteralLabel(state, label, end) {
  if (label.previous) {
    markLiteralLink(label.previous);
    (state.cache[literalSkips] ??= [])[label.start] = label.retry ? -1 : end;
  }
  return -1;
}

const parseLinkLabel = parser.helpers.parseLinkLabel;

// As in markdown-it's label scan, an actual nested link rules out a link
// label. Reuse cached advances here so a walk over literal brackets can also
// replay their rejection without running the inline rules again.
function scanLinkLabel(state, start, disableNested, label) {
  const { src, cache, pos, posMax } = state;
  let depth = 1;
  state.pos = start + 1;
  while (state.pos < posMax) {
    const at = state.pos;
    const marker = src.charCodeAt(at);
    if (marker === 93 && --depth === 0) break;
    const end = cache[at];
    if (end === undefined) parser.inline.skipToken(state);
    else {
      const literalEnd = end === at + 1 && (marker === 91 || marker === 33) ? cache[literalSkips]?.[at] : undefined;
      if (literalEnd !== undefined) {
        if (!label.literalLink) markLiteralLink(label);
        // This rejected link already scanned a balanced label in this cache.
        // Its two brackets cancel when the closing bracket's advance is cached.
        if (marker === 91 && literalEnd >= end && literalEnd < posMax) {
          const after = cache[literalEnd];
          if (after !== undefined) {
            state.pos = after;
            continue;
          }
          depth++;
          state.pos = literalEnd;
          continue;
        }
      }
      state.pos = end;
    }
    if (marker === 91) {
      if (state.pos === at + 1) depth++;
      else if (disableNested) break;
    }
  }
  const end = depth === 0 ? state.pos : -1;
  state.pos = pos;
  return end;
}

parser.helpers.parseLinkLabel = (state, start, disableNested) => {
  if (probes.has(state)) return parseLinkLabel(state, start, disableNested);
  // A long run of opening brackets with no closer has no labels to scan.
  state.lastBracket ??= state.src.lastIndexOf(']');
  if (state.lastBracket <= start) return -1;
  const previous = state.rawLabel;
  const image = disableNested === false;
  const label = { start: image ? start - 1 : start, rule: image ? markdownImage : markdownLink, previous, retry: previous?.retry };
  state.rawLabel = disableNested === undefined ? undefined : label;
  try {
    if (disableNested === undefined) return parseLinkLabel(state, start, disableNested);
    let end = scanLinkLabel(state, start, disableNested, label);
    if (label.recover) {
      const scan = rawScans.get(state);
      if (end >= 0 && suffixEnd(state, scan, label, end) >= 0) {
        // If this link used the image's closing bracket, the image can retry
        // with the earlier boundary. A complete enclosing image keeps the scope.
        if (previous) previous.recover ??= label.recover;
      } else {
        const { cache, skipHtmlSpecial } = state;
        state.cache = [];
        try {
          label.retry = label.recover;
          end = scanLinkLabel(state, start, disableNested, label);
        } finally {
          state.cache = cache;
          state.skipHtmlSpecial = skipHtmlSpecial;
        }
      }
    }
    if (!state.rawLabelFallback && label.literalLink && end >= 0) rememberRawSuffix(state, label, end);
    // A label made only of a raw element stays literal if its apparent closing
    // bracket had to be skipped inside that element.
    const scan = rawScans.get(state);
    const ordinary = state.rawLabelFallback?.[label.start];
    const skippedClose = scan?.skippedLabelBrackets.get(start + 1);
    // A directly surrounding '[' may use a different suffix. Keep its
    // original boundary if the nested label has a destination.
    if (!ordinary && end === skippedClose?.end &&
        (previous?.start !== start - 1 || skippedClose.emptyDestination)) {
      scan.literalLabelCloses.set(start + 1, skippedClose);
      return disableNested ? rejectLiteralLabel(state, label, end) : -1;
    }
    const rawBoundary = rawBackticks.get(state)?.get(state.posMax)?.labelClose;
    if (!ordinary && end >= 0 && rawBoundary?.at === start + 1) {
      // Do not let punctuation inside a raw span pull the next label in with
      // its closing tag. A rejected nested link can cause the same reread.
      const nextImage = image && state.src.startsWith('![', rawBoundary.end);
      if (label.literalLink || nextImage) return rejectLiteralLabel(state, label, end);
    }
    if (!ordinary && disableNested && end >= 0) {
      // The next scan can skip the nested label using markdown-it's cache.
      // Remember which enclosing links were rejected to keep their syntax.
      const literalEnds = scan?.literalLinkEnds.get(label.start);
      if (literalEnds?.has(end)) return rejectLiteralLabel(state, label, end);
      if (label.literalLink && safeUrl(inlineDestination(state, end)) === null) {
        if (literalEnds) literalEnds.add(end);
        else scan.literalLinkEnds.set(label.start, new Set([end]));
        return rejectLiteralLabel(state, label, end);
      }
    }
    if (end === label.rawClose?.bracket && activeLabel?.state === state && activeLabel.start === label.start) {
      // Keep the first close in code when tokenizing the shortened label.
      const offset = activeLabel.image ? start + 1 : 0;
      activeLabel.rawOpen = label.rawClose.start - offset;
      activeLabel.end = end - offset;
    }
    return end;
  } finally {
    state.rawLabel = previous;
  }
};

// A label can restart before a previously examined closer. Index each pattern
// once so both forward and backward jumps can get the next candidate in O(1).
function indexRawCloses(src, scan, pattern) {
  if (!scan.closes.has(pattern)) {
    const positions = new Int32Array(src.length + 1);
    const closes = [];
    let start = 0;
    pattern.lastIndex = 0;
    for (let match; (match = pattern.exec(src));) {
      positions.fill(closes.length, start, match.index + 1);
      closes.push({ at: match.index, end: pattern.lastIndex });
      start = match.index + 1;
    }
    positions.fill(closes.length, start);
    closes.push({ at: Infinity, end: Infinity });
    scan.closes.set(pattern, { positions, closes });
  }
  return scan.closes.get(pattern);
}

// Find the first unmatched bracket. Record the answer at every visited boundary so
// later labels starting inside the same raw text can reuse the scan, even at EOF.
function bracketBeforeClose(state, scan, end, codeLimit) {
  const { src, pos, posMax, skipHtmlSpecial } = state;
  if (!scan.labelEnds.has(codeLimit)) scan.labelEnds.set(codeLimit, new Map());
  const byLimit = scan.labelEnds.get(codeLimit);
  if (!byLimit.has(end)) byLimit.set(end, new Map());
  const ends = byLimit.get(end);
  if (ends.has(pos)) return ends.get(pos);

  const parts = /\\[\\[\]`<]|\[|\]|<|`/g;
  parts.lastIndex = pos;
  const visited = [];
  let boundary = end;
  let depth = 0;
  state.posMax = end;
  state.skipHtmlSpecial = false;
  try {
    while (parts.lastIndex < end) {
      const from = parts.lastIndex;
      if (depth === 0 && ends.has(from)) {
        boundary = ends.get(from);
        break;
      }
      const part = parts.exec(src);
      if (!part || part.index >= end) break;
      if (part[0] === '[') depth++;
      else if (part[0] === ']') {
        if (depth === 0) {
          boundary = part.index;
          break;
        }
        depth--;
      } else if (part[0] === '<') {
        state.pos = part.index;
        if (htmlInline(state, true) && state.pos <= end) parts.lastIndex = state.pos;
      } else if (part[0] === '`') {
        state.pos = part.index;
        state.posMax = codeLimit;
        backticks(state, true);
        state.posMax = end;
        parts.lastIndex = state.pos;
      }
      visited.push({ from, at: part.index, kind: part[0] });
    }
  } finally {
    state.pos = pos;
    state.posMax = posMax;
    state.skipHtmlSpecial = skipHtmlSpecial;
  }

  // Walking back over a '[' consumes the nearest ']' seen on its right.
  const closers = [];
  for (let i = visited.length - 1; i >= 0; i--) {
    const { from, at, kind } = visited[i];
    if (kind === ']') closers.push(at);
    if (kind === '[') closers.pop();
    ends.set(from, closers.at(-1) ?? boundary);
  }
  ends.set(pos, boundary);
  return boundary;
}

// Use markdown-it to read suffixes from candidate brackets and walk the tokens
// that follow. Probes treat HTML tags as individual tokens, as Markdown does.
const suffixParser = Object.create(parser);
suffixParser.helpers = {
  ...parser.helpers,
  parseLinkLabel(state, start, disableNested) {
    if (state.labelEnd === undefined) return parseLinkLabel(state, start, disableNested);
    const end = state.labelEnd;
    state.labelEnd = undefined;
    return end;
  },
};

function probeFor(state, scan, posMax = state.posMax) {
  const { src } = state;
  if (!scan.probes.has(posMax)) {
    const tail = new parser.inline.State(src, suffixParser, state.env, []);
    tail.posMax = posMax;
    const probe = {
      parent: state, scan, tail, covering: new Map(), rawOpens: new Map(),
      steps: new Map(), htmlEnds: new Map(), closeEnds: new Map(), rawPrefixes: new Map(),
    };
    probes.set(tail, probe);
    scan.probes.set(posMax, probe);
  }
  return scan.probes.get(posMax);
}

function suffixEnd(state, scan, label, bracket) {
  if (state.src[bracket + 1] !== '(' && !state.env.references) return -1;
  const { tail } = probeFor(state, scan);
  tail.pos = label.start;
  tail.labelEnd = bracket;
  return label.rule(tail, true) ? tail.pos : -1;
}

function inlineDestination(state, bracket) {
  const { src, posMax, md } = state;
  if (src[bracket + 1] !== '(') return '';
  let pos = bracket + 2;
  while (pos < posMax && /[\t\n ]/.test(src[pos])) pos++;
  const destination = md.helpers.parseLinkDestination(src, pos, posMax);
  return destination.ok ? md.normalizeLink(destination.str) : '';
}

function rememberRawSuffix(state, label, bracket) {
  const { src } = state;
  if (src[bracket + 1] !== '(' || src[bracket + 2] === ')') return;
  const scan = rawScans.get(state);
  const { positions, closes } = indexRawCloses(src, scan, rawOpenStarts);
  const { at } = closes[positions[bracket + 2]];
  if (at >= state.posMax) return;
  const end = suffixEnd(state, scan, label, bracket);
  if (at < end && src[end - 1] === ')') (state.rawSuffixes ??= []).push({ start: label.start, end, at });
}

function hasNestedLinks(tokens, first) {
  let link = false;
  for (let i = first; i < tokens.length; i++) {
    if (tokens[i].type === 'link_open') {
      if (link) return true;
      link = true;
    } else if (tokens[i].type === 'link_close') link = false;
  }
  return false;
}

function rawSuffixConflicts(state, span) {
  if (!state.rawSuffixes) return;
  const { src } = state;
  const scan = rawScans.get(state);
  const { positions, closes } = indexRawCloses(src, scan, rawOpenStarts);
  const images = state.parsedImages;
  let image = 0;
  // A completed image has already parsed its alt in its own raw scope. Keep
  // that scope when a suffix guess would reparse the whole image.
  return state.rawSuffixes.sort((a, b) => a.start - b.start).filter((suffix) => {
    const { start, end } = suffix;
    while (images?.[image]?.start < start) image++;
    if (images?.[image]?.end <= end) return false;
    let { at } = suffix;
    while (at < end) {
      // The suffix opener escaped into the text and its raw span extends past
      // the suffix, or a later unclosed span hides the suffix opener's closer.
      const rawEnd = state.rawSpans?.get(at);
      if (rawEnd === src.length || rawEnd > end) {
        suffix.escaped = true;
        return true;
      }
      if (span?.end === src.length && end <= span.open) {
        const name = RAW_TAG.exec(src.slice(at, at + 9))[2].toLowerCase();
        const matches = indexRawCloses(src, scan, looseCloses[name]);
        const close = matches.closes[matches.positions[end]];
        if (span.start <= close.at && close.end <= src.length) return true;
      }
      at = closes[positions[at + 1]].at;
    }
    return false;
  });
}

const commentEnd = /-->/g;
const instructionEnd = /\?>/g;
const cdataEnd = /\]\]>/g;
const declarationEnd = />/g;
const shortTagTail = /[^<>"'\u0080-\uffff]{0,64}>/y;
const tagNameChar = /[a-zA-Z0-9-]/;
const attributeStart = /[a-zA-Z_:]/;
const attributeChar = /[a-zA-Z0-9:._-]/;
const unquotedAttributeChar = /[^"'=<>`\x00-\x20]/;

function asciiLetter(code) {
  const lower = code | 32;
  return lower >= 97 && lower <= 122;
}

// Index markdown-it's open_tag and close_tag grammar for candidates that can
// inspect a long suffix. Each state holds the matching end from the next
// position. Both value and whitespace can consume Unicode whitespace, so
// keep both paths when they overlap. A valid tag ends at its first unquoted >.
function indexOrdinaryTagEnds(src) {
  const ends = new Int32Array(src.length);
  let tail = 0;
  let spacedTail = 0;
  let closeTail = 0;
  let assignment = 0;
  let value = 0;
  let unquoted = 0;
  let single = 0;
  let double = 0;
  let attributeTail = 0;
  let openName = 0;
  let closeName = 0;
  let openTag = 0;
  let slashAndCloseName = 0;
  let closeTagName = 0;
  for (let i = src.length - 1; i >= 0; i--) {
    const ch = src[i];
    const space = /\s/.test(ch);
    const gt = ch === '>' ? i + 1 : 0;
    const end = gt || (ch === '/' && src[i + 1] === '>' ? i + 2 : 0);
    const nextTail = space ? spacedTail : end;
    const nextCloseTail = space ? closeTail : gt;
    const nextAssignment = space ? assignment : ch === '=' ? value : 0;
    const nextUnquoted = unquotedAttributeChar.test(ch) ? unquoted || tail : 0;
    if (ch === '<') ends[i] = openTag || slashAndCloseName;
    slashAndCloseName = ch === '/' ? closeTagName : 0;
    const letter = asciiLetter(src.charCodeAt(i));
    openTag = letter ? openName : 0;
    closeTagName = letter ? closeName : 0;
    if (!tagNameChar.test(ch)) {
      openName = nextTail;
      closeName = nextCloseTail;
    }
    spacedTail = nextTail || (attributeStart.test(ch) ? attributeTail : 0);
    if (!attributeChar.test(ch)) attributeTail = nextAssignment || nextTail;
    value = (space && value) || (ch === "'" ? single : ch === '"' ? double : nextUnquoted);
    if (ch === "'") single = tail;
    if (ch === '"') double = tail;
    tail = nextTail;
    closeTail = nextCloseTail;
    assignment = nextAssignment;
    unquoted = nextUnquoted;
  }
  return ends;
}

export function escapedTagEnd(scan, tail, start) {
  const { src, posMax } = tail;
  const p = start + 1;
  if (p + 2 >= posMax) return -1;
  const ch = src.charCodeAt(p + 1);
  if (asciiLetter(ch) || ch === 0x2f) {
    // The first '>' bounds the regex when no quote can carry it past that
    // boundary. Use the index for longer, quoted, or Unicode tag candidates.
    shortTagTail.lastIndex = p + 1;
    if (shortTagTail.test(src)) {
      tail.pos = p;
      const ok = htmlInline(tail, true);
      const end = ok && tail.pos <= posMax ? tail.pos : -1;
      tail.pos = start;
      return end;
    }
    scan.ordinaryTagEnds ??= indexOrdinaryTagEnds(src);
    const end = scan.ordinaryTagEnds[p];
    return end && end <= posMax ? end : -1;
  }

  let from;
  let pattern;
  if (ch === 0x3f) {
    from = p + 2;
    pattern = instructionEnd;
  } else if (ch !== 0x21) {
    return -1;
  } else if (src.startsWith('<!--', p)) {
    if (src[p + 4] === '>') return p + 5 <= posMax ? p + 5 : -1;
    if (src.startsWith('->', p + 4)) return p + 6 <= posMax ? p + 6 : -1;
    from = p + 4;
    pattern = commentEnd;
  } else if (src.startsWith('<![CDATA[', p)) {
    from = p + 9;
    pattern = cdataEnd;
  } else if (asciiLetter(src.charCodeAt(p + 2))) {
    from = p + 3;
    pattern = declarationEnd;
  } else {
    return -1;
  }
  const { positions, closes } = indexRawCloses(src, scan, pattern);
  const end = closes[positions[from]]?.end;
  return end <= posMax ? end : -1;
}

const probeText = /[^<`[!%\\]+/y;

function coveringStep(probe, start) {
  const { scan, tail, steps, htmlEnds } = probe;
  const cached = steps.get(start);
  if (cached) return cached;
  // Only these inline rules can cover a raw close or a backtick. The other
  // rules in silent mode have no pending text and cannot reach across them.
  probeText.lastIndex = start;
  let isTag = false;
  let escapedEnd = -1;
  let end;
  if (probeText.test(tail.src)) {
    end = Math.min(probeText.lastIndex, tail.posMax);
  } else {
    tail.pos = start;
    if (tail.src[start] === '\\' && tail.src[start + 1] === '<') {
      escapedEnd = escapedTagEnd(scan, tail, start);
    }
    const rawOpener = tail.src.startsWith('<script>', start) || tail.src.startsWith('<style>', start);
    if (rawOpener && htmlInline(tail, true)) htmlEnds.set(start, tail.pos);
    else parser.inline.skipToken(tail);
    end = tail.pos;
    isTag = htmlEnds.get(start) === end;
  }
  const token = { start, end, isTag, escapedEnd };
  steps.set(start, token);
  return token;
}

// Cache the walk to each target. Earlier labels followed by the same code span
// or destination can share the walk even if they start at different tokens.
function coveringToken(state, scan, from, at, end) {
  if (from >= at) return null;
  const probe = probeFor(state, scan);
  const { covering } = probe;
  if (!covering.has(at)) covering.set(at, new Map());
  const answers = covering.get(at);
  const visited = [];
  let token = null;
  while (from < at) {
    if (answers.has(from)) {
      token = answers.get(from);
      break;
    }
    visited.push(from);
    const step = coveringStep(probe, from);
    if (step.end >= end) token = step;
    from = step.end;
  }
  for (const pos of visited) answers.set(pos, token);
  return token;
}

function labelBoundary(state, scan, label, start, close, limit, name, allowLiteral) {
  if (start === label.retry?.start) return label.retry.bracket;
  if (close.codeEnd !== undefined) {
    // Respect a complete label after the paired ticks if treating the second
    // run as an opener would consume that label's bracket instead.
    const probe = probeFor(state, scan, Math.min(limit, close.recoveryLimit));
    const continuationEnd = coveringStep(probe, close.end).end;
    if (close.codeEnd < continuationEnd) {
      const bracket = bracketBeforeClose(state, scan, continuationEnd, limit);
      if (close.codeEnd <= bracket && bracket < continuationEnd && suffixEnd(state, scan, label, bracket) >= 0) return bracket;
    }
  }
  const bracket = bracketBeforeClose(state, scan, close.at, limit);
  if (bracket < close.at) {
    const rawOnly = allowLiteral && start === label.start + (label.rule === markdownImage ? 2 : 1) &&
      state.src.startsWith('](', close.end) && canKeepRawLabelLiteral(state, scan, close, limit, name);
    const complete = rawOnly ? suffixEnd(state, scan, label, close.end) : -1;
    const destination = state.src[complete - 1] === ')' ? inlineDestination(state, close.end) : undefined;
    const suffix = suffixEnd(state, scan, label, bracket);
    if (suffix >= 0) {
      if (suffix >= close.end) return bracket;
      const cover = coveringToken(state, scan, suffix, close.at, close.end);
      // Prefer the complete raw label when the earlier boundary would make
      // an unusable inline link and move its closing tag into the next label.
      const nextLabel = state.src[suffix] === '[' || state.src.startsWith('![', suffix);
      const preserveRaw = nextLabel && destination && safeImageUrl(destination) === null;
      if (cover && !preserveRaw && !rawCloseInsideToken(state, scan, cover, close, state.pos, name)) return bracket;
      if (close.firstCodeEnd !== undefined && close.firstCodeEnd <= bracket) {
        label.rawClose = { start, bracket };
        return bracket;
      }
      label.recover ??= { start, bracket };
    }
    // With an empty destination, preserve the syntax when a hidden opening
    // bracket would otherwise borrow the actual closing bracket.
    const nextOpen = destination === '' && suffix < 0 ? state.src.indexOf('[', bracket + 1) : -1;
    const emptyDestination = nextOpen >= 0 && nextOpen < close.at;
    if (destination || emptyDestination) scan.skippedLabelBrackets.set(start, { ...close, suffixEnd: complete, emptyDestination });
  }
  return close.end;
}

// A walk can start at a closer's end inside a Markdown token from an earlier
// walk. Cache answers at the boundaries actually visited from each start.
function nextVisibleRawOpen(state, scan, from, limit, nameFilter) {
  const { src } = state;
  const { tail, rawOpens } = probeFor(state, scan, limit);
  if (!rawOpens.has(nameFilter)) rawOpens.set(nameFilter, new Map());
  const answers = rawOpens.get(nameFilter);
  const visited = [];
  let next = limit;
  tail.pos = from;
  while (tail.pos < limit) {
    const at = tail.pos;
    if (answers.has(at)) {
      next = answers.get(at);
      break;
    }
    visited.push(at);
    parser.inline.skipToken(tail);
    if (src[at] !== '<' || tail.pos > limit || src[tail.pos - 1] !== '>' || src[tail.pos - 2] === '/') continue;
    const tag = RAW_TAG.exec(src.slice(at, at + 9));
    if (tag && !tag[1] && (nameFilter === undefined || tag[2].toLowerCase() === nameFilter)) {
      next = at;
      break;
    }
  }
  for (const at of visited) answers.set(at, next);
  return next;
}

const PLAIN = 0;
const SINGLE = 1;
const DOUBLE = 2;
const BLOCK_COMMENT = 3;
const LINE_COMMENT = 4;
const ESCAPED = 5;
// The second character of /* or */ belongs to the comment in both cases.
const COMMENT_PAIR = 8;
const rawLineEnd = /[\n\r\u2028\u2029]/;
const unchangedSyntax = Array.from({ length: COMMENT_PAIR + 1 }, (_, mode) => ({ mode, pops: 0, pushes: 0, quoteClosed: false }));

function rawSegment(src, start, end, name, initial) {
  let mode = initial;
  let pops = 0;
  let pushes = 0;
  let quoteClosed = false;
  let inInitialQuote = initial === SINGLE || initial === DOUBLE || initial === ESCAPED + SINGLE || initial === ESCAPED + DOUBLE;
  for (let pos = start; pos < end; pos++) {
    const ch = src[pos];
    const next = src[pos + 1];
    if (mode === COMMENT_PAIR) {
      mode = ch === '*' ? BLOCK_COMMENT : PLAIN;
    } else if (mode === BLOCK_COMMENT) {
      if (ch === '*' && next === '/') mode = COMMENT_PAIR;
    } else if (mode === LINE_COMMENT) {
      if (rawLineEnd.test(ch)) mode = PLAIN;
    } else if (mode >= ESCAPED) {
      mode -= ESCAPED;
    } else if (ch === '\\') {
      mode += ESCAPED;
    } else if (mode === SINGLE || mode === DOUBLE) {
      const closed = ch === (mode === SINGLE ? "'" : '"');
      if (closed || ch === '\n' || ch === '\r') {
        quoteClosed ||= inInitialQuote && closed;
        inInitialQuote = false;
        mode = PLAIN;
      }
    } else if (ch === "'" || ch === '"') {
      mode = ch === "'" ? SINGLE : DOUBLE;
    } else if (ch === '/' && next === '*') {
      mode = COMMENT_PAIR;
    } else if (ch === '/' && next === '/' && name === 'script') {
      mode = LINE_COMMENT;
    } else if (name === 'style') {
      if (ch === '{') pushes++;
      if (ch === '}') {
        if (pushes > 0) pushes--;
        else pops++;
      }
    }
  }
  return mode === initial && !pops && !pushes && !quoteClosed ? unchangedSyntax[mode] : { mode, pops, pushes, quoteClosed };
}

function startsInRawLiteral(mode, prefix, depth) {
  return mode === BLOCK_COMMENT || mode === LINE_COMMENT || mode === COMMENT_PAIR ||
    prefix.quoteClosed || (prefix.pops > 0 && depth > 0);
}

// A raw tag followed by backticks can borrow the opening run of a code span
// after the close, or a run inside markup there. Stop at the next raw region.
function codeContinuationLimit(state, scan, token, close) {
  const { src, posMax } = state;
  let opener = token.end - 1;
  while (src[opener - 1] === '`') opener--;
  if (opener < close.end) return -1;
  const limit = nextVisibleRawOpen(state, scan, close.end, posMax);
  if (token.end >= limit) return -1;
  const { tail } = probeFor(state, scan, limit);
  tail.pos = close.end;
  while (tail.pos < opener) parser.inline.skipToken(tail);
  if (tail.pos > opener) return limit;
  matchBackticks(tail, true);
  return tail.pos > token.end ? limit : -1;
}

function codeBorrowingLimit(state, scan, token, close) {
  const { src } = state;
  if (src[token.start] !== '`') return -1;
  let content = token.start;
  while (src[content] === '`') content++;
  if (src.slice(content, close.at).trim() !== '') return -1;
  if (token.continuation?.at !== close.at) {
    token.continuation = { at: close.at, limit: codeContinuationLimit(state, scan, token, close) };
  }
  return token.continuation.limit;
}

function rawStep(src, token, name, mode) {
  const key = name === 'script' ? mode : mode + COMMENT_PAIR + 1;
  if (token.rawMode === key) return token.rawStep;
  if (token.rawMode === undefined) {
    token.rawMode = key;
    token.rawStep = rawSegment(src, token.start, token.end, name, mode);
    return token.rawStep;
  }
  token.rawSteps ??= [];
  return token.rawSteps[key] ??= rawSegment(src, token.start, token.end, name, mode);
}

// Label recovery can reach a code token by starting inside an earlier Markdown
// token. Lex the prefix along the same cached steps, including a partial final
// step when the alternative path enters in the middle of a token.
function rawBeforeToken(state, scan, from, end, name) {
  const { src } = state;
  const probe = probeFor(state, scan);
  if (!probe.rawPrefixes.has(end)) probe.rawPrefixes.set(end, { script: new Map(), style: new Map() });
  const answers = probe.rawPrefixes.get(end)[name];
  let syntax = { mode: PLAIN, pops: 0, pushes: 0, followsTag: false };
  let mode = PLAIN;
  const visited = [];
  while (from < end) {
    const key = from * (COMMENT_PAIR + 1) + mode;
    if (answers.has(key)) {
      syntax = answers.get(key);
      break;
    }
    const step = coveringStep(probe, from);
    const part = step.end <= end ? rawStep(src, step, name, mode) : rawSegment(src, from, end, name, mode);
    const followsTag = (step.isTag && step.end === end) || step.escapedEnd === end;
    visited.push({ key, part, followsTag });
    mode = part.mode;
    from = step.end;
    syntax.mode = mode;
  }
  for (let i = visited.length - 1; i >= 0; i--) {
    const { key, part, followsTag } = visited[i];
    const pairs = Math.min(part.pushes, syntax.pops);
    syntax = {
      mode: syntax.mode, pops: part.pops + syntax.pops - pairs, pushes: part.pushes + syntax.pushes - pairs,
      followsTag: followsTag || syntax.followsTag,
    };
    answers.set(key, syntax);
  }
  return syntax;
}

function rawCloseInsideToken(state, scan, token, close, from, name) {
  if (token.start <= from) return false;
  const { src } = state;
  const before = rawBeforeToken(state, scan, from, token.start, name);
  const prefix = rawSegment(src, token.start, close.at, name, before.mode);
  return startsInRawLiteral(before.mode, prefix, before.pushes) ||
    (before.followsTag && codeBorrowingLimit(state, scan, token, close) >= 0);
}

function closeAnswers(probe, limit, pattern) {
  if (!probe.closeEnds.has(limit)) probe.closeEnds.set(limit, new Map());
  const byPattern = probe.closeEnds.get(limit);
  if (!byPattern.has(pattern)) byPattern.set(pattern, new Map());
  return byPattern.get(pattern);
}

function matchCloseAnswer(answer, depth, limit) {
  if (answer && answer.minDepth <= depth && depth <= answer.maxDepth && answer.through <= limit) return answer;
  const other = answer?.other;
  if (other && other.minDepth <= depth && depth <= other.maxDepth && other.through <= limit) return other;
  return undefined;
}

function rememberClose(answers, key, answer) {
  const previous = answers.get(key);
  // The first depth-dependent decision either accepts the close, or skips it
  // with an empty stack. The rest of that walk is then independent of depth.
  const sameInterval = previous?.minDepth === answer.minDepth && previous.maxDepth === answer.maxDepth;
  const other = sameInterval ? previous.other : previous;
  if (other && (other.maxDepth < answer.minDepth || other.minDepth > answer.maxDepth)) {
    answers.set(key, { ...answer, other: { ...other, other: undefined } });
  } else {
    answers.set(key, answer);
  }
}

function visibleRawClose(state, scan, name, pattern, from, limit, inRawBody, allowBorrowing = true) {
  const { src } = state;
  const { positions, closes } = indexRawCloses(src, scan, pattern);
  let close = closes[positions[from]];
  if (close.end > limit) return close;
  const probe = probeFor(state, scan);
  const byEscapedEnd = closeAnswers(probe, limit, pattern);
  const sharedByEscapedEnd = scan.probes.get(src.length)?.closeEnds.get(src.length)?.get(pattern);

  const visited = [];
  let mode = PLAIN;
  let depth = 0;
  let tag = false;
  let escapedEnd = -1;
  let minDepth = 0;
  let maxDepth = Infinity;
  let through = 0;

  while (close.end <= limit) {
    // A closer beginning at a token boundary is visible. Otherwise walk with
    // the lexical mode so raw openers that reach this boundary share the suffix.
    if (from === close.at) break;
    const followsTag = allowBorrowing && (tag || escapedEnd === from);
    if (from >= escapedEnd) escapedEnd = -1;
    // Reaching the same backtick from inside a tag does not give it the tag's
    // boundary. Keep that evidence in the suffix cache key.
    const afterTag = followsTag && src[from] === '`';
    const key = (from * (COMMENT_PAIR + 1) + mode) * 4 + 2 * Number(allowBorrowing) + Number(afterTag);
    // An opener inside an escaped attribute has a different suffix from a
    // walk that already knows where that escaped tag ends.
    let answers = byEscapedEnd.get(escapedEnd);
    if (!answers) byEscapedEnd.set(escapedEnd, answers = new Map());
    const shared = sharedByEscapedEnd?.get(escapedEnd);
    const local = matchCloseAnswer(answers.get(key), depth, Infinity);
    const answer = local ?? (shared !== answers && matchCloseAnswer(shared?.get(key), depth, limit));
    if (answer) {
      ({ close, minDepth, maxDepth } = answer);
      through = Math.max(through, answer.through);
      break;
    }
    const token = coveringStep(probe, from);
    if (token.escapedEnd > escapedEnd) escapedEnd = token.escapedEnd;
    through = Math.max(through, token.end);
    let braceDependent = false;
    if (token.end > close.at) {
      if (token.end < close.end) break;
      if (inRawBody) {
        const prefixKey = name === 'script' ? mode : mode + COMMENT_PAIR + 1;
        if (token.prefixMode !== prefixKey) {
          token.prefixMode = prefixKey;
          token.rawPrefix = rawSegment(src, from, close.at, name, mode);
        }
        const prefix = token.rawPrefix;
        const literal = startsInRawLiteral(mode, prefix, 0);
        let borrowingLimit = -1;
        if (!literal && afterTag) {
          through = state.posMax;
          borrowingLimit = codeBorrowingLimit(state, scan, token, close);
        }
        braceDependent = prefix.pops > 0;
        const borrows = borrowingLimit >= 0;
        if (literal || borrows || (braceDependent && depth > 0)) {
          if (!literal && !borrows) minDepth = 1;
          else if (borrows) close = { ...close, recoveryLimit: borrowingLimit, codeEnd: token.end };
          rememberClose(answers, key, { close, minDepth, maxDepth, through });
          break;
        }
      }
    }

    // Each lexical transition is shared even if a different CSS brace depth
    // takes a different branch at the next candidate.
    let pops = 0;
    let pushes = 0;
    let nextMode = PLAIN;
    if (inRawBody) {
      ({ pops, pushes, mode: nextMode } = rawStep(src, token, name, mode));
    }
    visited.push(answers, key, pops, pushes, braceDependent);
    depth = Math.max(0, depth - pops) + pushes;
    mode = nextMode;
    tag = token.isTag;
    from = token.end;
    close = closes[positions[from]];
  }

  // Translate each suffix's valid input depth interval back over the token.
  // Unmatched '}'s pop earlier '{'s, and unmatched '{'s add to the stack.
  // A brace-dependent skip is valid only when that incoming stack is empty.
  let answer = { close, minDepth, maxDepth, through };
  for (let i = visited.length; i > 0; i -= 5) {
    const answers = visited[i - 5];
    const key = visited[i - 4];
    const pops = visited[i - 3];
    const pushes = visited[i - 2];
    const braceDependent = visited[i - 1];
    if (braceDependent || ((pops || pushes) && (minDepth > 0 || maxDepth < Infinity))) {
      minDepth = minDepth <= pushes ? 0 : minDepth - pushes + pops;
      maxDepth = braceDependent ? 0 : maxDepth - pushes + pops;
      answer = { close, minDepth, maxDepth, through };
    }
    rememberClose(answers, key, answer);
  }
  return close;
}

function endsVisibleCode(state, scan, from, close, limit) {
  const { src } = state;
  if (close.end >= limit || src[close.end] !== '`') return false;
  const step = coveringStep(probeFor(state, scan, limit), close.end);
  if (step.openingRunEnd === undefined) {
    let runEnd = close.end + 1;
    while (runEnd < limit && src[runEnd] === '`') runEnd++;
    step.openingRunEnd = runEnd;
  }
  // A closing run in already balanced code is evidence for the earlier raw
  // close unless this run can also open code after the later raw close.
  if (step.end > step.openingRunEnd) return false;
  const token = coveringToken(state, scan, from, close.at, close.end);
  return token?.end === step.openingRunEnd && src[token.start] === '`';
}

function preferredAsciiClose(state, scan, name, loose, limit) {
  const asciiLimit = nextVisibleRawOpen(state, scan, loose.end, limit, name);
  const ascii = visibleRawClose(state, scan, name, rawCloses[name], loose.end, asciiLimit, false);
  return ascii.end <= asciiLimit ? ascii : loose;
}

function canKeepRawLabelLiteral(state, scan, close, limit, name) {
  const { positions, closes } = indexRawCloses(state.src, scan, rawTagStarts);
  // Other raw tags in the label can belong to an enclosing raw region.
  if (closes[positions[state.pos]].at < close.at) return false;
  return ASCII_RAW_CLOSE.test(state.src.slice(close.at, close.end)) ||
    preferredAsciiClose(state, scan, name, close, limit) === close;
}

function rawClose(state, scan, name, limit, inLabelLookahead, allowBorrowing) {
  const pattern = looseCloses[name];
  let loose = visibleRawClose(state, scan, name, pattern, state.pos, limit, true, allowBorrowing);
  if (loose.recoveryLimit !== undefined) {
    // Keep the first close if there is no later visible close before the next
    // raw region, or if the later close belongs to balanced Markdown code.
    const recoveryLimit = Math.min(limit, loose.recoveryLimit);
    const { positions, closes } = indexRawCloses(state.src, scan, pattern);
    if (closes[positions[loose.end]].end <= recoveryLimit) {
      const actual = visibleRawClose(state, scan, name, pattern, state.pos, recoveryLimit, true, false);
      if (actual.end <= recoveryLimit && !endsVisibleCode(state, scan, loose.end, actual, recoveryLimit)) {
        loose = { ...actual, firstCodeEnd: loose.codeEnd };
      }
    }
  }
  if (inLabelLookahead || loose.end > limit || ASCII_RAW_CLOSE.test(state.src.slice(loose.at, loose.end))) return loose;
  // Prefer a later ASCII close once the enclosing Markdown label has a known end.
  return preferredAsciiClose(state, scan, name, loose, limit);
}

function rawLabelClose(state, scan, label, start, name, limit) {
  if (start !== label.start + (label.rule === markdownImage ? 2 : 1)) return;
  const { src, pos } = state;
  const { positions, closes } = indexRawCloses(src, scan, looseCloses[name]);
  const close = closes[positions[pos]];
  if (close.end >= limit || !src.startsWith('](', close.end)) return;
  const bracket = bracketBeforeClose(state, scan, close.at, limit);
  if (bracket + 1 >= close.at) return;
  const cover = coveringToken(state, scan, bracket + 1, close.at, close.end);
  // An unmatched ']' inside this raw-only label can leave an apparent nested
  // link whose label borrows the real closing bracket. Keep the raw close.
  if (cover?.end > close.end && (src[cover.start] === '[' || src.startsWith('![', cover.start)) &&
      canKeepRawLabelLiteral(state, scan, close, limit, name) &&
      cover.end === suffixEnd(state, scan, label, close.end)) return close;
}

// A rejected raw-only label keeps its validated destination as literal text.
parser.inline.ruler.before('text', 'literal_raw_suffix', (state, silent) => {
  if (state.src[state.pos] !== ']' || silent) return false;
  const suffix = rawScans.get(state)?.literalSuffix;
  if (suffix?.end !== state.pos || suffix.suffixEnd > state.posMax) return false;
  state.pending += state.src.slice(state.pos, suffix.suffixEnd);
  state.pos = suffix.suffixEnd;
  return true;
});

// Link-label lookahead consumes closed raw bodies as a unit. Normal tokenization keeps
// their HTML boundaries so the delimiter pass can respect enclosing links and marks.
parser.inline.ruler.at('html_inline', (state, silent) => {
  const { src, pos, posMax } = state;
  if (!htmlInline(state, silent)) return false;
  const probe = probes.get(state);
  if (probe) {
    probe.htmlEnds.set(pos, state.pos);
    return true;
  }
  const raw = RAW_TAG.exec(src.slice(pos, pos + 9));
  if (!raw || raw[1] || src[state.pos - 2] === '/') {
    if (!silent) {
      const owner = rawScans.get(state)?.literalLabelOwners.get(pos);
      if (owner !== undefined) rawLabelOwners.set(state.tokens.at(-1), owner);
    }
    return true;
  }

  const label = silent ? state.rawLabel : undefined;
  if (silent && !label) return true;
  const parent = rawBackticks.get(state)?.get(posMax);
  const insideParent = parent && pos >= parent.start && pos < parent.end;
  if (!silent && insideParent) return true;
  const limit = insideParent ? parent.end : posMax;
  if (state.pos > limit) return true;
  if (!rawScans.has(state)) rawScans.set(state, {
    closes: new Map(), labelEnds: new Map(), skippedLabelBrackets: new Map(), literalLabelCloses: new Map(),
    literalLabelOwners: new Map(), literalLinkEnds: new Map(), probes: new Map(),
  });
  const scan = rawScans.get(state);
  const literalClose = scan.literalLabelCloses.get(pos);
  if (!silent && literalClose?.end < limit) {
    // A rejected raw-only label is literal text around the raw element. Leave
    // its closing tag visible to the parser instead of letting a body token own it.
    scan.literalLabelOwners.set(literalClose.at, state.tokens.length - 1);
    // A raw opener in a destination or title is still part of the syntax.
    const { positions, closes } = indexRawCloses(src, scan, rawTagStarts);
    if (closes[positions[literalClose.end]].at < literalClose.suffixEnd) scan.literalSuffix = literalClose;
    state.pos = literalClose.at;
    return true;
  }
  const name = raw[2].toLowerCase();
  const allowBorrowing = activeLabel?.contentState !== state || activeLabel.end !== posMax || activeLabel.rawOpen !== pos;
  const allowLiteral = !insideParent && !state.rawLabelFallback?.[pos];
  const close = (label && allowLiteral ? rawLabelClose(state, scan, label, pos, name, limit) : undefined) ??
    rawClose(state, scan, name, limit, silent, allowBorrowing);
  if (label) {
    if (close.end <= limit) state.pos = labelBoundary(state, scan, label, pos, close, limit, name, allowLiteral);
  } else {
    if (!rawBackticks.has(state)) rawBackticks.set(state, new Map());
    let labelClose = close.end <= limit ? close : undefined;
    if (!labelClose) {
      const { positions, closes } = indexRawCloses(src, scan, looseCloses[name]);
      const first = closes[positions[state.pos]];
      if (first.end <= limit) labelClose = first;
    }
    const end = Math.min(close.at, limit);
    rawBackticks.get(state).set(posMax, { open: pos, start: state.pos, end, labelClose });
    if (posMax === src.length) (state.rawSpans ??= new Map()).set(pos, end);
  }
  return true;
});

parser.inline.ruler.at('backticks', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x60) return false;
  const max = state.posMax;
  const span = rawBackticks.get(state)?.get(max);
  if (!span || state.pos < span.start || state.pos >= span.end || span.end === max) return matchBackticks(state, silent);
  state.posMax = span.end;
  try {
    return matchBackticks(state, silent);
  } finally {
    state.posMax = max;
  }
});

// Find the Markdown containers as they stood before hiding raw text. A tag opened
// within a link or mark can end with that container. A closing tag inside a wholly
// hidden container yields to a later close outside it.
const balancePairs = parser.inline.ruler2.__rules__.find((rule) => rule.name === 'balance_pairs').fn;

function delimiterScopes(state) {
  const copy = (delimiters) => delimiters.map((d) => ({ ...d }));
  const delimiters = copy(state.delimiters);
  const tokens_meta = state.tokens_meta.map((meta) => meta?.delimiters ? { delimiters: copy(meta.delimiters) } : null);
  balancePairs({ delimiters, tokens_meta });
  const markEnds = new Map();
  for (const list of [delimiters, ...tokens_meta.filter(Boolean).map((meta) => meta.delimiters)]) {
    for (const d of list) if (d.end >= 0) markEnds.set(d.token, list[d.end].token);
  }
  const linkEnds = new Map();
  const links = [];
  state.tokens.forEach((token, i) => {
    if (token.type === 'link_open') links.push(i);
    if (token.type === 'link_close') linkEnds.set(links.pop(), i);
  });
  return { markEnds, linkEnds };
}

parser.inline.ruler2.before('balance_pairs', 'hide_raw_delimiters', (state) => {
  if (!rawBackticks.has(state)) return;
  const { tokens } = state;
  const hasDelimiters = state.delimiters.length > 0 || state.tokens_meta.some((meta) => meta?.delimiters?.length);
  if (!hasDelimiters && !tokens.some((token) => token.type === 'html_inline' && token.content[1] === '/')) return;
  const tags = tokens.map((tok) => tok.type === 'html_inline' ? inlineRawTag(tok.content) : null);
  const closes = { script: tokens.length, style: tokens.length };
  const asciiCloses = { ...closes };
  const opens = { ...closes };
  const nextClose = new Uint32Array(tokens.length);
  const nextAsciiClose = new Uint32Array(tokens.length);
  const nextOpen = new Uint32Array(tokens.length);
  for (let i = tokens.length - 1; i >= 0; i--) {
    const tag = tags[i];
    if (!tag) continue;
    const name = tag[2].toLowerCase();
    nextClose[i] = closes[name];
    nextAsciiClose[i] = asciiCloses[name];
    nextOpen[i] = opens[name];
    if (tag[1]) {
      closes[name] = i;
      if (ASCII_RAW_CLOSE.test(tokens[i].content)) asciiCloses[name] = i;
    } else if (!tokens[i].content.endsWith('/>')) {
      opens[name] = i;
    }
  }

  const { markEnds, linkEnds } = delimiterScopes(state);
  const marks = [];
  const links = [];
  const scopes = [];
  let scope = { mark: undefined, link: undefined };
  for (let i = 0; i < tokens.length; i++) {
    while (marks.at(-1)?.end <= i) marks.pop();
    while (links.at(-1)?.end <= i) links.pop();
    const mark = marks.at(-1);
    const link = links.at(-1);
    if (mark !== scope.mark || link !== scope.link) scope = { mark, link };
    scopes.push(scope);
    if (markEnds.has(i)) marks.push({ start: i, end: markEnds.get(i) });
    if (linkEnds.has(i)) links.push({ start: i, end: linkEnds.get(i) });
  }

  const hidden = new Uint8Array(tokens.length);
  for (let i = 0; i < tokens.length; i++) {
    if (!tags[i] || tags[i][1] || tokens[i].content.endsWith('/>')) continue;
    const { mark, link } = scopes[i];
    const limit = link?.end ?? tokens.length;
    // A literal raw label still owns its own closing tag, as a link would.
    const owned = (at) => scopes[at].mark?.start > i || scopes[at].link?.start > i || rawLabelOwners.get(tokens[at]) > i;
    const asciiLimit = Math.min(limit, nextOpen[i]);
    let ascii = nextAsciiClose[i];
    while (ascii < asciiLimit && owned(ascii)) ascii = nextAsciiClose[ascii];
    const promote = ascii < asciiLimit;
    const first = promote ? ascii : nextClose[i];
    let end = Math.min(first, limit);
    // A mark can bound an unclosed tag. A mark whose sole token is the opening
    // tag also bounds it, even if a close tag appears outside that mark.
    const tagOnlyMark = mark?.start === i - 1 && mark.end === i + 1;
    if (mark && (end === limit || tagOnlyMark)) end = Math.min(end, mark.end);
    while (!promote && end < limit && end >= first && owned(end)) {
      const next = nextClose[end];
      if (next >= limit) {
        end = first;
        break;
      }
      end = next;
    }
    for (let close = nextClose[i]; close < end; close = nextClose[close]) tokens[close].content = '';
    hidden.fill(1, i + 1, end);
    i = end - 1;
  }

  const mask = (delimiters) => {
    for (const d of delimiters) if (hidden[d.token]) d.open = d.close = false;
  };
  mask(state.delimiters);
  for (const meta of state.tokens_meta) if (meta?.delimiters) mask(meta.delimiters);
});

/**
 * Where the tag opened at lt ends: its '>', skipping a quoted attribute value (title="a>b"), as a
 * browser does. A quote left open falls back to the first '>' after it. -1 if there is none. Linear:
 * lastQuote holds the last index of each quote mark, so an open quote never scans to the end twice.
 */
function tagEnd(s, lt, lastQuote) {
  let j = lt + 1;
  while (j < s.length) {
    const c = s[j];
    if (c === '>') return j;
    if (c === '=') {
      j += 1;
      while (j < s.length && /\s/.test(s[j])) j += 1;
      const q = s[j];
      if (q === '"' || q === "'") {
        const close = j < lastQuote[q] ? s.indexOf(q, j + 1) : -1;
        if (close === -1) return s.indexOf('>', j + 1);
        j = close + 1;
      }
      continue;
    }
    j += 1;
  }
  return -1;
}

/**
 * The visible text of raw HTML: tags, comments, scripts and styles dropped, entities
 * decoded. A '<' that opens no tag (1 < 2) stays as text. A backslash in HTML is literal, so Markdown's backslash escapes stay as typed. A <br>
 * or a block tag leaves a space between the words on each side, so they never glue. Linear.
 */
export function visibleText(html) {
  const s = str(html);
  let out = '';
  let gap = false; // a <br> or block tag since the last text
  const put = (raw) => {
    const chunk = decodeEntities(raw);
    if (chunk === '') return;
    if (gap && out !== '' && !/\s/.test(out.at(-1)) && !/\s/.test(chunk[0])) out += ' ';
    gap = false;
    out += chunk;
  };
  const lastQuote = { '"': s.lastIndexOf('"'), "'": s.lastIndexOf("'") };
  const noPlainClose = new Set();
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt === -1) {
      put(s.slice(i));
      break;
    }
    put(s.slice(i, lt));
    if (!/[a-z/!?]/i.test(s[lt + 1] ?? '')) {
      put('<'); // '1 < 2': a '<' not followed by a letter, '/', '!' or '?' is text, as in a browser
      i = lt + 1;
      continue;
    }
    if (s.startsWith('<!--', lt)) {
      const end = s.indexOf('-->', lt + 4);
      if (end === -1) break;
      i = end + 3;
      continue;
    }
    const gt = tagEnd(s, lt, lastQuote);
    if (gt === -1) {
      put(s.slice(lt));
      break;
    }
    const start = s.slice(lt, lt + 14);
    const hidden = RAW_TAG.exec(start);
    if (hidden && !hidden[1]) {
      const name = hidden[2].toLowerCase();
      let end = -1;
      if (!noPlainClose.has(name)) {
        const close = new RegExp(`</${name}(?=[\\t\\n\\f\\r />])`, 'gi');
        close.lastIndex = gt + 1;
        const match = close.exec(s);
        if (match) end = tagEnd(s, match.index, lastQuote);
        if (end === -1) noPlainClose.add(name);
      }
      if (end === -1) {
        // With no plain close left, recover at a Unicode-whitespace close.
        const close = looseCloses[name];
        close.lastIndex = gt + 1;
        if (close.exec(s)) end = close.lastIndex - 1;
      }
      if (end === -1) break;
      i = end + 1;
      continue;
    }
    if (GAP.test(start)) gap = true;
    i = gt + 1;
  }
  return out;
}

export const text = (value) => ({ type: 'text', value });

/** Join neighbouring text nodes and drop empty ones. */
export function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text') {
      if (n.value === '') continue;
      const last = out.at(-1);
      if (last?.type === 'text') {
        out[out.length - 1] = text(last.value + n.value);
        continue;
      }
    }
    out.push(n);
  }
  return out;
}

const BLOCK = new Set(['paragraph', 'heading', 'list_item', 'blockquote', 'th', 'td', 'fence', 'code_block', 'html_block', 'admonition_title', 'tab_label']);
const SEP = Symbol('separator');
// Where a container's children end in flattenText (a link's is its LinkEnd).
const LEAVE = Symbol('leave');

/** A fence's language: the first word of its info string ('' for any other node). */
export const langOf = (node) => (node.type === 'fence' ? str(node.tok.info).trim().split(/\s+/)[0] : '');

/**
 * The raw-text tag an inline HTML token opens or closes: given the tag being
 * skipped (or null), the one skipped after this token. Text inside an inline
 * <script> or <style> is not visible, so it is skipped like the tags.
 */
function rawTag(node, skipping) {
  if (node.type !== 'html_inline') return skipping;
  const tag = str(node.tok.content).trim();
  const m = inlineRawTag(tag);
  if (!m) return skipping;
  const name = m[2].toLowerCase();
  if (m[1]) return skipping === name ? null : skipping;
  return skipping ?? (tag.endsWith('/>') ? null : name);
}

// A <br> tag, with or without attributes or a closing slash, is a hard break: "\n", as a
// hardbreak is. So is </br>, which browsers read as <br>.
const isBr = (node) =>
  node.type === 'html_inline' && /^<\/?br(?=[\t\n\f\r />])/i.test(str(node.tok.content).trimStart());

// Any other inline tag on the GAP list (a <ul>, <li>, <div> in a paragraph or table cell) keeps the
// words on each side of it apart, as it does in an HTML block (visibleText): a space between them.
const isGap = (node) =>
  node.type === 'html_inline' && GAP.test(str(node.tok.content).trimStart());
// Whether a space is needed between text ending `before` and text starting `after`.
const apart = (before, after) => /\S$/.test(before) && /^\S/.test(after);

function leafText(node) {
  switch (node.type) {
    case 'softbreak': return ' ';
    case 'hardbreak': return '\n';
    // Its line wraps are soft: a "\n" in text would be a hard break.
    case 'html_block': return visibleText(node.tok.content).replace(/\s+/g, ' ').trim();
    case 'html_inline': case 'hr': return '';
    default: return str(node.tok.content);
  }
}

/**
 * The plain text of some nodes, block siblings joined by a space. Iterative, so depth costs no
 * stack; a deep_source is parsed here and its nodes read in its place. `count`, when given,
 * gets each node read on `visits` and each token parsed here on `tokens`. An empty link or an
 * image with no alt shows the address its kept shape shows (inlineNode), when that is safe, and
 * its span of the text goes on `spans`, when given; with `words` (WORDS_ONLY), for a test of
 * shape or an image's alt, it adds nothing. Each ```portabledoc fence read as text goes on
 * `fences`, when given, as { tok, at }: `at` is the line its parse starts at when that is a deep
 * source's (from 0 in the whole text), else undefined, the caller's own parse.
 */
export function flattenText(nodes, count = undefined, { words = false, spans = undefined, fences = undefined, inLink = false } = {}) {
  let out = '';
  let at; // the deep source being read: the line its parse starts at
  let gap = false; // a block tag (isGap) since the last text
  let linked = inLink; // already inside an active safe link: a nested link emits no fallback address
  const glue = (chunk) => {
    if (chunk === '') return;
    if (gap && apart(out, chunk)) out += ' ';
    gap = false;
  };
  const address = (url) => {
    if (words || url === '') return;
    glue(url);
    spans?.push([out.length, out.length + url.length]);
    out += url;
  };
  let skipping = null;
  const stack = [...asList(nodes)].reverse();
  while (stack.length) {
    const node = stack.pop();
    if (node === LEAVE || node instanceof LinkEnd) {
      // A raw tag opened in a container (a mark, a link's label) skips to its end only, as in the
      // kept shape, which reads each container's children on their own (inline).
      skipping = null;
      if (node !== LEAVE) {
        linked = false;
        // A link whose label gave no text shows its address, as its kept shape does (link).
        if (out.length === node.at) address(node.url);
      }
      continue;
    }
    if (node instanceof DeepEnd) {
      at = node.at;
      continue;
    }
    if (node === SEP) {
      skipping = null;
      gap = false;
      if (out !== '' && !/\s$/.test(out)) out += ' ';
      continue;
    }
    if (!isMap(node)) continue;
    if (count) count.visits++;
    if (node.type === 'deep_source') {
      const { content, meta: env } = node.tok;
      stack.push(SEP);
      if (node.tok.cut || spent(env)) {
        // The net: the rest as plain text, and the import says so: from which line, and how many.
        const { net } = env;
        net.fired = true;
        net.line = Math.min(net.line ?? Infinity, node.tok.map[0] + 1);
        net.lines = (net.lines ?? 0) + content.replace(/\n+$/, '').split('\n').length;
        if (!skipping) out += `${out === '' || /\s$/.test(out) ? '' : ' '}${content.replace(/\s+/g, ' ').trim()}`;
        continue;
      }
      const base = env.base;
      env.base = node.tok.map[0]; // the deep source's lines count from its first line
      const nodes = tree(parser.parse(content, env), count);
      env.base = base;
      stack.push(new DeepEnd(at));
      at = node.tok.map[0];
      for (let i = nodes.length - 1; i >= 0; i--) stack.push(nodes[i]);
      continue;
    }
    if (fences && langOf(node) === 'portabledoc') fences.push({ tok: node.tok, at });
    if (BLOCK.has(node.type)) stack.push(SEP);
    if (node.type === 'image') {
      if (skipping) continue;
      const alt = imageAlt(node, count);
      glue(alt);
      if (alt) out += alt;
      else address(imageSrc(node));
    } else if (node.type === 'link' || (node.children.length && !BLOCK.has(node.type))) {
      // In raw text that is skipped, a container is skipped whole (a link's label and address too),
      // as in its kept shape: a closing tag in it does not end the skip. A block ends any skip (SEP).
      if (skipping) continue;
      const url = node.type === 'link' && !linked ? safeUrl(attr(node, 'href')) : null;
      if (url !== null) {
        linked = true;
        stack.push(new LinkEnd(url, out.length));
      } else stack.push(LEAVE);
      for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
    } else if (node.children.length) for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
    else if (node.type === 'html_inline') {
      if (!skipping && isBr(node)) out += '\n';
      else if (!skipping && isGap(node)) gap = true;
      skipping = rawTag(node, skipping);
    } else if (!skipping) {
      const leaf = leafText(node);
      glue(leaf);
      out += leaf;
    }
  }
  return out;
}

// Where a deep source's nodes end in flattenText, and the deep source read before it, if any.
class DeepEnd {
  constructor(at) {
    this.at = at;
  }
}

// Where an active link's label ends in flattenText: its safe address and out's length at its start.
class LinkEnd {
  constructor(url, at) {
    this.url = url;
    this.at = at;
  }
}

/** flattenText's option for words only: no address is a word. */
export const WORDS_ONLY = Object.freeze({ words: true });
const IN_LINK = Object.freeze({ inLink: true });

// An image's alt: its words only (CommonMark), never an address and never its Markdown source: a
// label with no words gives none. Its kept shape is a link labelled by its alt, else by its address
// when that is safe (inlineNode), and so is its text.
const imageAlt = (node, count = undefined) => flattenText(node.children, count, WORDS_ONLY);
const imageSrc = (node) => (safeUrl(attr(node, 'src')) === null ? '' : attr(node, 'src'));

function link(href, children, rawTitle = undefined) {
  const url = safeUrl(href);
  if (url === null) return children;
  const title = linkTitle(rawTitle);
  return [{ type: 'link', href: url, ...(title ? { title } : {}), children: children.length ? children : [text(url)] }];
}

// A mark, link or image is written as a node over a list of children: its own level, the list's and
// its children's, as validate counts a value's levels. A link or image writes a child even with none
// in the source (its address, or its label). It keeps its shape while its children stay within
// MAX_VALUE_DEPTH; past that it is its plain text, and every word is kept. `level` is the level of
// the list the node goes into.
function inlineNode(node, level, past, inLink) {
  if ((node.children.length || ['link', 'image', 'wikilink'].includes(node.type)) && level + 3 > MAX_VALUE_DEPTH) {
    if (past) past.past = true;
    return [text(flattenText([node], undefined, inLink ? IN_LINK : undefined))];
  }
  const inner = (linked = inLink) => inline(node.children, level + 2, past, linked);
  const wrap = (type) => {
    const children = inner();
    return children.length ? [{ type, children }] : [];
  };
  switch (node.type) {
    case 'text': case 'text_special': return [text(str(node.tok.content))];
    case 'strong': return wrap('strong');
    case 'em': return wrap('em');
    case 's': return wrap('strikethrough');
    case 'code_inline': return [{ type: 'code', value: str(node.tok.content) }];
    case 'tag': return [{ type: 'tag', name: node.tok.meta.name }];
    // <code> in inline HTML (inline-html.js): its words as code, as `code` gives them.
    case 'code_html': {
      const value = flattenText(node.children, undefined, WORDS_ONLY);
      return value ? [{ type: 'code', value }] : [];
    }
    case 'softbreak': return [text(' ')];
    case 'hardbreak': return [text('\n')];
    case 'link': {
      const url = inLink ? null : safeUrl(attr(node, 'href'));
      if (url === null) return inner();
      return link(url, inner(true), attr(node, 'title'));
    }
    // [[Target|words]]: its words are its children, and [[Target]] reads as its target.
    case 'wikilink': {
      // An image or video embed among words is a link to it labelled by its words, as an inline image is.
      const e = node.tok.meta.embed;
      if (e && e.kind !== 'note') return link(srcOfEmbed(e), [text(str(node.tok.content))]);
      return [{ type: 'wikilink', target: node.tok.meta.target, ...(e ? { embed: true } : {}), children: [text(str(node.tok.content))] }];
    }
    case 'image': {
      // An image is a link to it, labelled by its alt text (Barkpark's chat rule), or by its
      // address when that is safe. An unsafe address never shows, not even as text.
      const label = imageAlt(node) || imageSrc(node);
      return link(attr(node, 'src'), label ? [text(label)] : []);
    }
    // An inline tag not paired (inline-html.js) is dropped, but a <br> is a hard break; the text
    // around it is a token of its own.
    case 'html_inline': return isBr(node) ? [text('\n')] : [];
    default: return node.children.length ? inner() : [text(str(node.tok.content))];
  }
}

/**
 * Inline nodes (the children of markdown-it `inline` nodes) as PortableDoc inline content, for a
 * list at value level `level` of the doc object ({ blocks }). Marks kept as text past
 * MAX_VALUE_DEPTH set `past.past`, when `past` is given.
 */
export function inline(nodes, level, past = undefined, inLink = false) {
  const out = [];
  let skipping = null;
  let gap = false; // a block tag (isGap) since the last node
  // The text a node starts or ends with; a node with no text of its own counts as a word.
  const edge = (node, end) => (typeof node.value === 'string' ? node.value : 'x').at(end ? -1 : 0) ?? '';
  // A paired <a>, <b>, <i>, <code>... is a node over the nodes it holds, as a Markdown mark is.
  for (const n of pairTags(asList(nodes), rawTag, decodeEntities)) {
    if (n.type === 'html_inline') {
      if (!skipping && isBr(n)) out.push(text('\n'));
      else if (!skipping && isGap(n)) gap = true;
      skipping = rawTag(n, skipping);
      continue;
    }
    if (skipping) continue;
    for (const node of n.type === 'inline' ? inline(n.children, level, past, inLink) : inlineNode(n, level, past, inLink)) {
      if (node.type === 'text' && node.value === '') continue;
      if (gap && out.length && apart(edge(out.at(-1), true), edge(node, false))) out.push(text(' '));
      gap = false;
      out.push(node);
    }
  }
  return merge(out);
}
