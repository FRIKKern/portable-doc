// SPDX-License-Identifier: Apache-2.0
// Prose blocks: headings, paragraphs, lists, quotes, callouts, code, media,
// buttons. Each handler takes (block, ctx) and returns a string ('' = nothing).

import { anchor } from './heading-anchors.js';
import { flavorOf, flavoredCallout } from './callout-flavors.js';
import { gitlabCallout, gitlabOf } from './gitlab-flavor.js';
import { notionCallout, notionOf, notionQuoteStart } from './notion-flavor.js';
import { calloutLabel, calloutTone } from './callout-tone.js';
import { hugoCallout, hugoFigure, hugoHighlight, hugoOf, hugoVideo } from './hugo-flavor.js';
import { inlineText, spaced, unknownPieces } from './inline.js';
import { jekyllCallout, jekyllCode, jekyllHeadingId, jekyllOf } from './jekyll-flavor.js';
import { mystCallout, mystCode, mystFigure, mystOf, mystTarget } from './myst-flavor.js';
import { embedImage, embedVideo } from './obsidian-embed.js';
import { blockIdOf, obsidianCallout, obsidianOf } from './obsidian-flavor.js';
import { fieldOf, itemOf, namesOf, readItem } from './read-aliases.js';
import { asList, cellWidth, isMap, listIndent, MAX_MD_MARKER, nonblank, paras, quote, safeImageUrl, safeUrl, str } from './util.js';

/**
 * The inline body of a block or an item of `owner` whose `text` is an old name for `content`,
 * read through read-aliases.js: an inline array as it is, a `text` as a string; a `content` that
 * is not an array (read only when no name holds a value of its type) shows nothing.
 */
export function bodyOf(item, owner) {
  const { name, value } = readItem(item, owner, 'content');
  return Array.isArray(value) ? value : name === 'content' ? '' : str(value);
}

/**
 * A block's inline body: bodyOf on a block type whose `text` is an old name for `content`; on any
 * other, a non-empty `content` array, else its `text`.
 */
export function body(b) {
  if (typeof b.type === 'string' && namesOf(b.type, 'content').length > 1) return bodyOf(b, b.type);
  return Array.isArray(b.content) && b.content.length ? b.content : str(b.text);
}

/** Set by round-trip mode on a heading it keeps in its own Markdown with its id as ` {#id}`, and a paragraph with it as ` ^id`. */
export const NAMED = Symbol('a heading written with its id as {#id}, a paragraph as ^id');

function heading(b, ctx) {
  const t = ctx.inline(body(b), { oneLine: true });
  // toMarkdown's headingIds: every heading takes an anchor, an empty one too, as the React renderer counts them.
  const seen = ctx.md ? ctx.state.anchors : null;
  const named = ctx.md && b[NAMED] === true ? ` {#${b.id}}` : '';
  const id = seen ? ` {#${anchor(seen, b.id, inlineText(body(b)))}}` : named;
  if (t === '' || !ctx.md) return t;
  // A safe integer or an all-digit string from 1 to 6, else 2: '0x3', true, [3], ' 3 ' are 2.
  const n = typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level;
  const level = Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
  // toMarkdown's headingOffset (checked there: 0 to 5) nests the doc deeper, capped at 6.
  const offset = ctx.options.headingOffset ?? 0;
  const shown = Math.min(level + offset, 6);
  // toMarkdown's style heading 'setext': levels 1 and 2 underlined with = and -, the line escaped as any line start.
  const setext = ctx.style.heading === 'setext' && shown <= 2;
  const line = setext ? `${ctx.start(t)}${id}` : `${'#'.repeat(shown)} ${t.replace(/(^|\s)(#+)$/, '$1\\$2')}${id}`;
  const under = setext ? `\n${(shown === 1 ? '=' : '-').repeat(Math.max(3, cellWidth(line)))}` : '';
  // flavor: 'myst': its id as an (id)= target on the line before it; 'jekyll': as {: #id } under it.
  return `${mystTarget(ctx, b)}${line}${under}${seen ? '' : jekyllHeadingId(ctx, b)}`;
}

const headingAt = (level) => (b, ctx) => heading({ ...b, level }, ctx);

function paragraph(b, ctx) {
  const t = ctx.wrap(ctx.inline(body(b)));
  // Obsidian's block id, which import reads back as the paragraph's id; flavor 'obsidian' writes a linked one.
  if (t === '') return t;
  return ctx.md && b[NAMED] === true ? `${t} ^${b.id}` : t + blockIdOf(ctx, b);
}

function pullquote(b, ctx) {
  const t = ctx.inline(body(b));
  if (t === '') return '';
  return ctx.md ? quote(notionQuoteStart(ctx.narrow(2).wrap(t))) : ctx.wrap(`“${t}”`);
}

function blockquote(b, ctx) {
  const t = ctx.inline(body(b));
  const cite = ctx.text(nonblank(fieldOf(b, 'cite')));
  if (t === '' && cite === '') return '';
  // Markdown wraps inside the quote's `> `.
  // A callout emoji opening it as its character reference, or the import reads a Notion callout (notion-flavor.js).
  if (ctx.md) return quote(notionQuoteStart(ctx.narrow(2).wrap(paras(t, cite && `— ${cite}`))));
  return ctx.wrap([t && `“${t}”`, cite && `— ${cite}`].filter(Boolean).join('\n'));
}

const byline = (b, ctx) =>
  ctx.line(Array.isArray(b.items) ? b.items.map(str).filter(Boolean).join(' · ') : str(b.text));

/* ── lists ── */

// Every spelling of a list block; an item of any of them reads its fields as list.items[].
export const LIST_TYPES = ['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'ordered-list', 'numbered_list'];

/**
 * The blocks under an item, in order: nested lists, and any other block (a heading, a callout,
 * a code block). A list with no `items` array, or a child that is not a typed block, is skipped.
 */
const listChildren = (item) =>
  isMap(item) ? asList(item.children).filter((c) => isMap(c) && typeof c.type === 'string' && (Array.isArray(c.items) || !LIST_TYPES.includes(c.type))) : [];

/** A list item stored as a JSON-encoded inline array decodes to that array. */
function itemContent(item) {
  if (typeof item === 'string' && item.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(item.trim());
      if (Array.isArray(parsed) && parsed.length && isMap(parsed[0])) return parsed;
    } catch {
      /* plain text */
    }
  }
  return isMap(item) ? bodyOf(item, 'list.items[]') : item;
}

/**
 * Whether a body opens with a list that cannot break into the item's words above it (CommonMark):
 * one numbered from other than 1, or whose first item is empty. Under the words it would read as
 * more of them, its items and its start gone.
 */
function quietList(body) {
  // (?! ): the spaces are all taken before the words, so a \r after them fails at once, not again from each space.
  const m = /^(?:[-*+]|(\d{1,9})[.)])(?: +(?! )(.*))?$/.exec(body.split('\n')[0]);
  return m !== null && ((m[1] !== undefined && Number(m[1]) !== 1) || (m[2] ?? '').trim() === '');
}

function list(b, ctx) {
  const ordered = b.ordered === true;
  const task = b.task === true;
  const validStart = Number.isInteger(b.start) && (!ctx.md || (b.start >= 0 && b.start <= MAX_MD_MARKER));
  const start = ordered && !task && validStart ? b.start : 1;
  const inner = ctx.narrow(listIndent(asList(b.items).length, { ordered, start, md: ctx.md }));
  const items = asList(b.items).map((item) => {
    const words = ctx.inline(itemContent(item));
    // flavor: 'obsidian': a linked item's id as its trailing ^id.
    const head = words !== '' && isMap(item) ? words + blockIdOf(ctx, item) : words;
    const body = inner.blocks(listChildren(item));
    // Such a list after the item's words gets a blank line before it, so it stays a list.
    return { head, checked: isMap(item) && item.checked === true, body, loose: head.trim() !== '' && quietList(body) };
  });
  return ctx.list(items, { ordered, start, task });
}

const orderedList = (b, ctx) => list({ ...b, ordered: true }, ctx);

/* ── callout, code, divider ── */

/** Set by round-trip mode on a callout it keeps in its own `> [!tone]` Markdown. */
export const QUOTED = Symbol('a callout written as a > [!tone] quote');

// toMarkdown's callouts: 'github': each tone's GitHub alert; info, neutral and peace are NOTE.
const ALERTS = { success: 'TIP', warning: 'WARNING', danger: 'CAUTION', loss: 'CAUTION' };

function callout(b, ctx) {
  if (ctx.md && b[QUOTED] === true) return marked(b, ctx);
  // The tone (an alias read as its tone) leads, its label from the one table (callout-tone.js), then the title.
  const tone = calloutTone(b.tone);
  const label = ctx.text(calloutLabel(b), { oneLine: true });
  const content = ctx.inline(body(b));
  // callouts: 'mkdocs' or 'docusaurus': that site's admonition (callout-flavors.js).
  if (flavorOf(ctx)) return flavoredCallout(b, ctx, tone, content, isMap(b.slots) ? asList(b.slots.body) : []);
  // flavor: 'hugo': a paired notice shortcode around its text and body (hugo-flavor.js).
  if (hugoOf(ctx)) return hugoCallout(b, ctx, tone, content, ctx.blocks(isMap(b.slots) ? asList(b.slots.body) : []));
  // flavor: 'myst': a {note}, {tip}, {warning}, {danger} or titled {admonition} directive (myst-flavor.js).
  if (mystOf(ctx)) return mystCallout(b, ctx, tone, content, ctx.blocks(isMap(b.slots) ? asList(b.slots.body) : []));
  // Markdown wraps inside the quote's `> `.
  const within = ctx.md ? ctx.narrow(2) : ctx;
  const rest = within.blocks(isMap(b.slots) ? asList(b.slots.body) : []);
  // flavor: 'obsidian': `> [!tip]- Title`, its fold sign kept (obsidian-flavor.js).
  if (obsidianOf(ctx)) return obsidianCallout(b, ctx, tone, within.wrap(content), rest);
  // flavor: 'jekyll': a quote with {: .note } under it (jekyll-flavor.js).
  if (jekyllOf(ctx)) return jekyllCallout(b, ctx, tone, within.wrap(content), rest);
  // flavor: 'gitlab': `> [!warning] Title`, GitLab's alert (gitlab-flavor.js).
  if (gitlabOf(ctx)) return gitlabCallout(b, ctx, tone, within.wrap(content), rest);
  // flavor: 'notion': `> 💡 **Title**`, which Notion pastes as a callout (notion-flavor.js).
  if (notionOf(ctx)) return notionCallout(b, ctx, tone, within.wrap(content), rest);
  // A GitHub alert: its marker alone on the first line, the title in bold under it, then text and body.
  if (ctx.md && ctx.options.callouts === 'github') {
    const title = ctx.bold(ctx.text(nonblank(b.title), { oneLine: true }));
    return quote(paras([`[!${ALERTS[tone] ?? 'NOTE'}]`, title].filter(Boolean).join('\n'), within.wrap(content), rest));
  }
  const head = ctx.bold(`${label}:`);
  const after = (inner) => (inner === '' ? head.replace(/:(\**)$/, '$1') : /\n/.test(inner) ? `${head}\n\n${inner}` : `${head} ${inner}`);
  // Its content after the label, then each block of its body: a callout imported from Markdown carries both.
  // The label and content wrap; the body's blocks wrap (or not) by their own kind.
  const out = content === '' ? after(rest) : paras(within.wrap(after(content)), rest);
  return ctx.md ? quote(out) : out;
}

/**
 * A callout as import reads it: `> [!tone] content`, then each block of its body inside the
 * quote. Only round-trip mode writes it so, for a callout it marks with QUOTED where that reads
 * back as the block; any other callout is written as in readable mode.
 */
function marked(b, ctx) {
  const tone = /^\w+$/.test(str(b.tone)) ? str(b.tone) : 'info';
  const head = ctx.inline(body(b));
  return quote(paras(head === '' ? `[!${tone}]` : `[!${tone}] ${head}`, ctx.blocks(isMap(b.slots) ? asList(b.slots.body) : [])));
}

/** A code block's source: its `value`, read through read-aliases.js; an inline array as its text. */
export function codeSource(b) {
  const v = fieldOf(b, 'value');
  return Array.isArray(v) ? v.map((n) => (typeof n === 'string' ? n : isMap(n) ? str(itemOf(n, 'inline:text', 'value')) : '')).join('') : str(v);
}

/**
 * `s` without its trailing line breaks, as `s.replace(/\n+$/, '')` gives it, by a walk back from the end:
 * that regex retries from each break of a long run in the middle of a source, a square on a hostile one.
 */
function dropTrailingBreaks(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return s.slice(0, end);
}

// An empty code block is a real block: Markdown writes its empty fence (with its
// language), so it imports back as the same block. Plain text writes nothing.
function code(b, ctx) {
  const source = codeSource(b);
  const lang = str(fieldOf(b, 'lang'));
  if (source.trim() === '') return ctx.md ? ctx.fence(source, lang) : '';
  const titled = hugoOf(ctx) ? hugoHighlight(b, ctx, source, lang) : mystOf(ctx) ? mystCode(b, ctx, source, lang) : jekyllOf(ctx) ? jekyllCode(b, ctx, source, lang) : null;
  if (titled) return titled;
  return ctx.md ? ctx.fence(source, lang) : dropTrailingBreaks(source);
}

const divider = (_b, ctx) => (ctx.md ? '---' : '§');

/* ── media and buttons ── */

/** `label` linked to `href` when its scheme is allowed, else the label alone. */
export function linked(ctx, label, href) {
  const url = safeUrl(href);
  return url === null ? label : ctx.link(label, url);
}

/** Whether the render is toMarkdown's round-trip mode. */
const roundTripMode = (ctx) => isMap(ctx.options) && ctx.options.mode === 'round-trip';

function image(b, ctx) {
  const src = str(b.src).trim();
  if (src === '') return '';
  // A path with no scheme ('my pic.png') is kept, as every writer keeps it; javascript:, data: and //host are refused.
  const url = safeImageUrl(src);
  const alt = ctx.text(str(b.alt), { oneLine: true });
  // images 'alt': the words alone, for a prompt or a text email; 'none': nothing.
  const images = ctx.options?.images;
  if (images === 'none') return '';
  if (images === 'alt') return ctx.md ? ctx.start(alt) : alt;
  // Round-trip Markdown and flavor 'obsidian' write a vault image as an Obsidian embed, ![[name|300]], which keeps its name and size.
  const embed = ctx.md && (roundTripMode(ctx) || obsidianOf(ctx)) ? embedImage(b) : null;
  if (embed) return embed;
  if (ctx.md) return url === null ? ctx.start(alt) : `![${alt}](${ctx.url(url)})`;
  // Like a link, an address already shown as the alt is not written twice.
  const shown = url && ctx.url(url);
  return [alt ? `Image: ${alt}` : 'Image', shown && shown !== alt && `(${shown})`].filter(Boolean).join(' ');
}

function caption(b, ctx) {
  // Markdown keeps it on one line, so the emphasis holds and import reads it back as the caption.
  const c = ctx.text(str(b.caption), { oneLine: ctx.md });
  return c === '' ? '' : ctx.md ? `*${c}*` : c;
}

const inlineImages = (ctx) => (ctx.options.images ?? 'inline') === 'inline';
const figure = (b, ctx) =>
  (hugoOf(ctx) && inlineImages(ctx) && hugoFigure(b)) || (mystOf(ctx) && inlineImages(ctx) && mystFigure(b, ctx)) || paras(isMap(b.child) ? ctx.blocks([b.child]) : '', caption(b, ctx));

function diagram(b, ctx) {
  const source = str(b.source);
  // Like code, an empty diagram writes its empty fence in Markdown, so it round-trips.
  const src = ctx.md ? ctx.fence(source, 'mermaid') : source.trim() === '' ? '' : dropTrailingBreaks(source);
  return paras(src, caption(b, ctx));
}

function asciicast(b, ctx) {
  const cap = ctx.text(str(b.caption), { oneLine: true });
  // A blank or refused src (javascript:, //host) renders no player, so with no caption write none.
  if (cap === '' && safeUrl(b.src) === null) return '';
  const label = linked(ctx, cap || (ctx.md ? 'Terminal recording' : ''), b.src);
  return cap || !ctx.md ? `Terminal recording: ${label}`.trimEnd().replace(/:$/, '') : label;
}

function video(b, ctx) {
  // Round-trip Markdown writes a vault video as ![[clip.mp4]], which import reads back as the block.
  const embed = ctx.md && (roundTripMode(ctx) || obsidianOf(ctx)) ? embedVideo(b) : null;
  if (embed) return embed;
  const player = hugoOf(ctx) ? hugoVideo(b.src) : null;
  if (player) return player;
  // A blank or refused address (javascript:, //host) renders no video, so write none.
  const url = safeUrl(str(b.src).trim());
  return url === null ? '' : ctx.link('Video', url);
}

const action = (b, ctx) => ctx.start(linked(ctx, ctx.text(str(b.label), { oneLine: true }), str(b.href)));

/**
 * An unknown block, as a doc from a newer app carries: one paragraph of its words, its title, text,
 * content, items and children in that order (unknownPieces), or nothing. Every other text writer
 * writes such a block as this plain text, so none drops its words or dumps it as data.
 */
export const unknown = (b, ctx) => ctx.inline(spaced(unknownPieces(b)));

/**
 * A pre-gate badge's words as the React renderer reads them: its label, its tone (warning, else
 * neutral: any other value draws the neutral badge) and its title, the hover text it shows.
 */
export function badgeWords(b) {
  return { label: str(b.label).trim(), tone: str(b.tone) === 'warning' ? 'warning' : 'neutral', title: str(b.title).trim() };
}

/** A badge's label and tone in brackets, "[label: tone]": the tone word always, never colour alone. */
export const badgeHead = (label, tone) => `[${label === '' ? tone : `${label}: ${tone}`}]`;

// "[Beta: warning] its title", or nothing when it has neither label nor title. Its placement
// (anchor: byline tucks it under the byline) and its colour are styling no text format has.
function preGateBadge(b, ctx) {
  const { label, tone, title } = badgeWords(b);
  if (label === '' && title === '') return '';
  const one = (s) => ctx.text(s, { oneLine: true });
  return ctx.wrap(`${badgeHead(one(label), tone)}${title === '' ? '' : ` ${one(title)}`}`);
}

// A kicker above the heading it introduces: an italic line in Markdown, a plain line in text.
function eyebrow(b, ctx) {
  const t = ctx.inline(body(b), { oneLine: ctx.md }).trim();
  if (t === '') return '';
  return (ctx.md ? `*${t}*` : ctx.wrap(t)) + blockIdOf(ctx, b);
}

export const proseHandlers = {
  heading,
  h1: headingAt(1),
  h2: headingAt(2),
  h3: headingAt(3),
  paragraph,
  eyebrow,
  ingress: paragraph,
  pullquote,
  blockquote,
  quote: blockquote,
  byline,
  'pre-gate-badge': preGateBadge,
  list,
  bulletList: list,
  bullet_list: list,
  'bulleted-list': list,
  bulleted_list: list,
  'ordered-list': orderedList,
  numbered_list: orderedList,
  callout,
  code,
  divider,
  image,
  figure,
  diagram,
  asciicast,
  video,
  action,
};
