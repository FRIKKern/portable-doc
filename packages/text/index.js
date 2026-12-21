// SPDX-License-Identifier: Apache-2.0
// @portable-doc/text: a PortableDoc document as Markdown, plain text, or another writer's form.

import { MAX_DEPTH, TOO_DEEP, codeSpan, escInline, escLineStart, fence, fullUrl, isMap, listOut, mdUrl, str, wrapText } from './util.js';
import { renderInline } from './inline.js';
import { proseHandlers, unknown } from './blocks-prose.js';
import { layoutHandlers } from './blocks-layout.js';
import { dataHandlers } from './blocks-data.js';
import { docLang } from './route-stats.js';
import { appHandlers } from './blocks-apps.js';
import { frontMatterOf, roundTrip } from './round-trip.js';
import { FENCE_TYPES as FENCE_TYPE_SET } from './from-markdown.js';
import { sectionOf } from './section.js';
import { TABS_IMPORT } from './callout-flavors.js';
import { HUGO_NOTICES, hugoRef, hugoText } from './hugo-flavor.js';
import { linkedIdsOf, notesOf } from './obsidian-flavor.js';
import { targetIdsOf, mystLineStart, mystLink } from './myst-flavor.js';
import { isLayout, jekyllFront, jekyllLineStart, jekyllText } from './jekyll-flavor.js';
import { gitlabLineStart } from './gitlab-flavor.js';
import { notionLineStart } from './notion-flavor.js';

const HANDLERS = { ...proseHandlers, ...layoutHandlers, ...dataHandlers, ...appHandlers };

/** Every block type (aliases included) with its own text handler. */
export const BLOCK_TYPES = Object.freeze(Object.keys(HANDLERS).sort());
/** The block types a ```portabledoc fence may hold, sorted; the importer's own list. */
export const FENCE_TYPES = Object.freeze([...FENCE_TYPE_SET].sort());

// `state` is shared by the whole render: the embeds being expanded and how many
// have been, so a document that embeds itself, or doubles its embeds level by
// level, stays small. `width` is the line length in terminal cells for prose
// (0: no wrapping); `narrow(n)` is the context for blocks indented n cells.
function makeCtx(md, options, depth, state, width = 0) {
  // Reference links (Markdown) and link notes (plain text): each address its number, the first time it is linked (state.refs).
  const ref = state.refs ? (url) => state.refs.get(url) ?? state.refs.set(url, state.refs.size + 1).get(url) : null;
  // An excerpt (toExcerpt) writes a link as its words alone.
  const bare = state.excerpt === true;
  // The baseUrl option: each relative address written full against it.
  const base = state.base ?? null;
  // Round-trip Markdown and flavor: 'obsidian' write a note embed as ![[target]] (inline.js).
  const embeds = md && isMap(options) && (options.mode === 'round-trip' || options.flavor === 'obsidian');
  // flavor: 'obsidian': links to .json docs as wikilinks, footnote markers as [^n] (obsidian-flavor.js).
  const obsidian = md && isMap(options) && options.flavor === 'obsidian' ? state.obsidian ?? null : null;
  // The resolveWikilink option: a wikilink it gives an address is a Markdown link (inline.js).
  const wikilink = state.wikilink ?? null;
  // flavor: 'hugo': a link to a relative .json doc is {{< ref "x.md" >}} (hugo-flavor.js).
  const page = md && isMap(options) && options.flavor === 'hugo' ? hugoRef : null;
  // flavor: 'myst': links as {ref} and {doc} roles, the words escaped for MyST (myst-flavor.js).
  const myst = md && isMap(options) && options.flavor === 'myst' ? state.myst ?? { ids: new Set() } : null;
  // flavor: 'jekyll': the words escaped for kramdown (jekyll-flavor.js).
  const jekyll = md && isMap(options) && options.flavor === 'jekyll';
  // flavor: 'gitlab': the words escaped for GitLab (gitlab-flavor.js).
  const gitlab = md && isMap(options) && options.flavor === 'gitlab';
  // flavor: 'notion': the words escaped for Notion's paste (notion-flavor.js).
  const notion = md && isMap(options) && options.flavor === 'notion';
  // toMarkdown's style: the markers it writes (styleOf); plain text and excerpts take the defaults.
  const style = (md && state.style) || STYLE;
  const marks = { strong: style.strong, em: style.emphasis };
  const ctx = {
    md,
    options,
    depth,
    state,
    width,
    wrap: (s) => (width ? wrapText(s, width, md) : s),
    narrow: (n) => (width ? makeCtx(md, options, depth, state, Math.max(width - n, 1)) : ctx),
    style,
    inline: (nodes, o) => renderInline(nodes, md, { ...o, ref, bare, base, embeds, wikilink, page, obsidian, myst, jekyll, gitlab, notion, marks }),
    text: (s, o) => renderInline(str(s), md, { ...o, ref, bare, base, embeds, wikilink, page, obsidian, myst, jekyll, gitlab, notion, marks }),
    // A string as one line that starts a line: escaped so it cannot open a block.
    line: (s) => renderInline(str(s), md, { oneLine: true, lineStart: true, ref, bare, base, embeds, wikilink, page, obsidian, myst, jekyll, gitlab, notion, marks }),
    // An already-rendered string placed at a line start.
    start: (s) => (md ? s.replace(/^[^\n]*/, myst ? mystLineStart : jekyll ? jekyllLineStart : gitlab ? gitlabLineStart : notion ? notionLineStart : escLineStart) : s),
    // An excerpt reads a list as its items' words, with no markers or boxes.
    list: (items, o) =>
      bare
        ? items.flatMap((i) => [i.head ?? '', i.body ?? '']).join('\n')
        : listOut(md ? items.map((i) => ({ ...i, head: ctx.start(i.head ?? '') })) : items, { ...o, wrap: width, md, bullet: style.bullet, one: style.orderedNumbering === 'one' }),
    blocks: (list) => renderBlocks(list, makeCtx(md, options, depth + 1, state, width)),
    bold: (t) => (md && t !== '' ? `${style.strong}${t}${style.strong}` : t),
    // A fenced code block in the style's fence: ``` or ~~~, longer than any run of it inside.
    fence: (source, lang) => fence(source, lang, style.fence[0]),
    code: (s) => (md ? codeSpan(s) : s),
    // An address as written in the mode's text, made full against the base.
    url: (u) => (md ? mdUrl(fullUrl(u, base)) : fullUrl(u, base)),
    // `label` is already rendered for the mode; `url` already passed safeUrl.
    link: (label, href) => {
      const shortcode = page && page(href);
      if (shortcode) return `[${label || escInline(href)}](${shortcode})`;
      const role = myst && !ref ? mystLink(label, href, myst.ids) : null;
      if (role) return role;
      const url = fullUrl(href, base);
      if (md) return `[${label || escInline(url)}]${ref ? `[${ref(url)}]` : `(${mdUrl(url)})`}`;
      if (bare) return label || url;
      if (label === '' || label === url) return url;
      // As inline links: a mailto or tel address equal to the label is not repeated.
      if (url.startsWith('#') || label === url.replace(/^(mailto|tel):/i, '')) return label;
      return ref ? `${label} [${ref(url)}]` : `${label} (${url})`;
    },
  };
  return ctx;
}

// What an excerpt leaves out, at any depth: code, tables, the table of contents, images and dividers.
const EXCERPT_SKIP = new Set(['code', 'code-tabs', 'terminal', 'diff', 'chat-tool-diff', 'table', 'sheet', 'toc', 'image', 'divider']);

function renderBlock(b, ctx) {
  if (!isMap(b)) return '';
  if (ctx.depth >= MAX_DEPTH) return TOO_DEEP;
  const type = str(b.type);
  if (ctx.state.excerpt && EXCERPT_SKIP.has(type)) return '';
  const handler = Object.hasOwn(HANDLERS, type) ? HANDLERS[type] : unknown;
  try {
    const out = handler(b, ctx);
    return typeof out === 'string' ? out : '';
  } catch {
    return '';
  }
}

const LIST_LINE = /^(?:([-*+])|\d{1,9}([.)]))(?: |$)/;
const listKind = (line) => {
  const m = LIST_LINE.exec(line);
  return m ? m[1] ?? m[2] : null;
};
const topLevel = (s) => s.split('\n').filter((l) => l !== '' && !/^\s/.test(l));
const SWAP = { '-': '*', '*': '-', '+': '-', '.': ')', ')': '.' };

/** Two Markdown lists in a row would merge into one: switch the second's marker. */
function separateList(prev, cur) {
  const last = topLevel(prev).at(-1);
  const kind = last === undefined ? null : listKind(last);
  if (kind === null || listKind(cur.split('\n')[0]) !== kind) return cur;
  let inList = true;
  return cur
    .split('\n')
    .map((l) => {
      if (!inList || l === '' || /^\s/.test(l)) return l;
      if (listKind(l) !== kind) return (inList = false), l;
      return /^\d/.test(l) ? l.replace(/^(\d+)[.)]/, `$1${SWAP[kind]}`) : SWAP[kind] + l.slice(1);
    })
    .join('\n');
}

// The blocks whose lines plain text writes as they are.
const AS_WRITTEN = new Set(['code', 'code-tabs', 'diff']);

/** `s` without the line ends that close it, scanned back from its end: /\n+$/ retries at each
 * line end of a run not at the end, so a long one inside the block cost quadratic time. */
function dropLineEnds(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return end === s.length ? s : s.slice(0, end);
}

function renderBlocks(list, ctx) {
  if (!Array.isArray(list)) return '';
  const chunks = [];
  for (const b of list) {
    // omitTypes: a block of a type the options name is skipped, at any depth.
    if (ctx.state.omit && isMap(b) && ctx.state.omit.has(b.type)) continue;
    const raw = renderBlock(b, ctx);
    // Plain text writes code as it is, so only the line ends after it go, never its last line's spaces or its first blank lines.
    const out = !ctx.md && isMap(b) && AS_WRITTEN.has(b.type) ? dropLineEnds(raw) : raw.trimEnd().replace(/^\n+/, '');
    if (out === '') continue;
    chunks.push(ctx.md && chunks.length ? separateList(chunks.at(-1), out) : out);
  }
  return chunks.join('\n\n');
}

/** A doc's blocks: the array itself, or `blocks` of an object. */
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** The `omitTypes` option: absent, or an array of block type strings (a Set, null when empty), else a TypeError. */
function omitTypesOf(options, name) {
  const v = isMap(options) ? options.omitTypes : undefined;
  if (v === undefined) return null;
  if (!Array.isArray(v) || !v.every((t) => typeof t === 'string')) throw new TypeError(`${name}: omitTypes must be an array of strings`);
  return v.length ? new Set(v) : null;
}

/** The `width` option: absent, or a whole number of cells from 20 to 1000. */
function widthOf(options, name) {
  const w = isMap(options) ? options.width : undefined;
  if (w === undefined) return 0;
  if (!Number.isInteger(w) || w < 20 || w > 1000) throw new TypeError(`${name}: width must be a whole number from 20 to 1000`);
  return w;
}

/** Markdown's `headingOffset` option: absent, or a whole number of levels from 0 to 5. */
function headingOffsetOf(options) {
  const n = isMap(options) ? options.headingOffset : undefined;
  if (n === undefined) return 0;
  if (!Number.isInteger(n) || n < 0 || n > 5) throw new TypeError('toMarkdown: headingOffset must be a whole number from 0 to 5');
  return n;
}

/** Markdown's `links` option: absent or 'inline' (false), or 'reference' (true); plain text's 'notes' is ignored. */
function referenceLinksOf(options) {
  const v = isMap(options) ? options.links : undefined;
  if (v === undefined || v === 'inline' || v === 'notes') return false;
  if (v !== 'reference') throw new TypeError("toMarkdown: links must be 'inline' or 'reference'");
  return true;
}

/** Plain text's `links` option: absent or 'inline' (false), or 'notes' (true); Markdown's 'reference' is ignored. */
function linkNotesOf(options) {
  const v = isMap(options) ? options.links : undefined;
  if (v === undefined || v === 'inline' || v === 'reference') return false;
  if (v !== 'notes') throw new TypeError("toPlainText: links must be 'inline' or 'notes'");
  return true;
}

/** Markdown's `headingIds` option: absent or a boolean, else a TypeError. */
function headingIdsOf(options) {
  const v = isMap(options) ? options.headingIds : undefined;
  if (v !== undefined && typeof v !== 'boolean') throw new TypeError('toMarkdown: headingIds must be true or false');
  return v === true;
}

/** Markdown's `frontMatter` option: absent, a boolean, 'toml' or 'yaml', else a TypeError; flavor 'hugo' makes absent 'toml', 'jekyll' any but false 'yaml'. */
function frontMatterFlagOf(options, flavor) {
  const v = isMap(options) ? options.frontMatter : undefined;
  if (v !== undefined && typeof v !== 'boolean' && v !== 'toml' && v !== 'yaml') throw new TypeError("toMarkdown: frontMatter must be true, false, 'toml' or 'yaml'");
  if (flavor === 'jekyll') {
    if (v === 'toml') throw new TypeError("toMarkdown: flavor 'jekyll' writes YAML front matter; give frontMatter 'yaml', true or false");
    return v === false ? false : 'yaml';
  }
  return v === undefined ? (flavor === 'hugo' ? 'toml' : false) : v;
}

/** Markdown's `flavor` option and the options only it takes: absent, 'notion', 'gitlab', 'jekyll', 'hugo', 'myst' or 'obsidian', else a TypeError. */
function flavorOf(options) {
  const { flavor, callouts, hugoNotice, hugoHighlight, blockIds, linkedIds, jekyllLayout } = isMap(options) ? options : {};
  if (flavor !== undefined && !['notion', 'gitlab', 'jekyll', 'hugo', 'myst', 'obsidian'].includes(flavor)) throw new TypeError("toMarkdown: flavor must be 'notion', 'gitlab', 'jekyll', 'hugo', 'myst' or 'obsidian'");
  if (jekyllLayout !== undefined && (flavor !== 'jekyll' || !isLayout(jekyllLayout))) throw new TypeError("toMarkdown: jekyllLayout is for flavor 'jekyll', a layout name such as 'post'");
  const hugo = flavor === 'hugo';
  if (flavor !== undefined && callouts !== undefined) throw new TypeError(`toMarkdown: flavor '${flavor}' writes its own callouts; give callouts or flavor, not both`);
  const obsidian = flavor === 'obsidian';
  if (blockIds !== undefined && (!obsidian || (blockIds !== 'linked' && blockIds !== 'all'))) throw new TypeError("toMarkdown: blockIds is for flavor 'obsidian', 'linked' or 'all'");
  if (linkedIds !== undefined && (!obsidian || !Array.isArray(linkedIds) || !linkedIds.every((id) => typeof id === 'string'))) throw new TypeError("toMarkdown: linkedIds is for flavor 'obsidian', an array of strings");
  if (hugoNotice !== undefined && (!hugo || !HUGO_NOTICES.includes(hugoNotice))) throw new TypeError(`toMarkdown: hugoNotice is for flavor 'hugo', one of ${HUGO_NOTICES.map((n) => `'${n}'`).join(', ')}`);
  if (hugoHighlight !== undefined && (!hugo || typeof hugoHighlight !== 'boolean')) throw new TypeError("toMarkdown: hugoHighlight is for flavor 'hugo', true or false");
  return flavor ?? null;
}

/** The `images` option: absent or 'inline' (the default), 'alt' or 'none', else a TypeError. */
function imagesOf(options, name) {
  const v = isMap(options) ? options.images : undefined;
  if (v === undefined) return 'inline';
  if (v !== 'inline' && v !== 'alt' && v !== 'none') throw new TypeError(`${name}: images must be 'inline', 'alt' or 'none'`);
  return v;
}

/** The `baseUrl` option: absent (null), or an absolute http or https address, else a TypeError. */
function baseUrlOf(options, name) {
  const v = isMap(options) ? options.baseUrl : undefined;
  if (v === undefined) return null;
  const u = typeof v === 'string' && URL.canParse(v) ? new URL(v) : null;
  if (u === null || (u.protocol !== 'http:' && u.protocol !== 'https:')) throw new TypeError(`${name}: baseUrl must be an absolute http or https address`);
  return u.href;
}

const CALLOUTS = ['label', 'github', 'mkdocs', 'docusaurus'];

// Markdown's `style` option: each key and the markers it takes, the first today's default.
const STYLES = { bullet: ['-', '*', '+'], emphasis: ['*', '_'], strong: ['**', '__'], heading: ['atx', 'setext'], fence: ['```', '~~~'], orderedNumbering: ['increment', 'one'] };
const STYLE = Object.freeze(Object.fromEntries(Object.entries(STYLES).map(([k, v]) => [k, v[0]])));

/** Markdown's `style` option: absent, or an object of STYLES keys each one of its markers, else a TypeError. */
function styleOf(options) {
  const v = isMap(options) ? options.style : undefined;
  if (v === undefined) return STYLE;
  if (!isMap(v)) throw new TypeError('toMarkdown: style must be an object');
  for (const [k, x] of Object.entries(v)) {
    if (!Object.hasOwn(STYLES, k)) throw new TypeError(`toMarkdown: style takes ${Object.keys(STYLES).join(', ')}, not ${k}`);
    if (!STYLES[k].includes(x)) throw new TypeError(`toMarkdown: style.${k} must be one of ${STYLES[k].map((m) => `'${m}'`).join(', ')}`);
  }
  return Object.freeze({ ...STYLE, ...v });
}

/**
 * The Markdown flavours toMarkdown writes, each { name, label, options }: the options that give
 * it (a site's callouts, or a whole flavor). One list, so a new flavour reaches every picker.
 */
export const MARKDOWN_FLAVORS = Object.freeze(
  [
    ['github', 'GitHub', { callouts: 'github' }],
    ['gitlab', 'GitLab', { flavor: 'gitlab' }],
    ['mkdocs', 'MkDocs', { callouts: 'mkdocs' }],
    ['docusaurus', 'Docusaurus', { callouts: 'docusaurus' }],
    ['obsidian', 'Obsidian', { flavor: 'obsidian' }],
    ['hugo', 'Hugo', { flavor: 'hugo' }],
    ['myst', 'MyST', { flavor: 'myst' }],
    ['jekyll', 'Jekyll', { flavor: 'jekyll' }],
    ['notion', 'Notion', { flavor: 'notion' }],
  ].map(([name, label, options]) => Object.freeze({ name, label, options: Object.freeze(options) })),
);
/** Markdown's `callouts` option: absent or 'label' (the default), 'github', 'mkdocs' or 'docusaurus', else a TypeError. */
function calloutsOf(options) {
  const v = isMap(options) ? options.callouts : undefined;
  if (v !== undefined && !CALLOUTS.includes(v)) throw new TypeError("toMarkdown: callouts must be 'label', 'github', 'mkdocs' or 'docusaurus'");
  return v ?? 'label';
}

function render(doc, md, options, width = 0, references = false) {
  const key = isMap(options) ? options.section : undefined;
  if (key !== undefined && typeof key !== 'string') throw new TypeError(`${md ? 'toMarkdown' : 'toPlainText'}: section must be a string`);
  const all = blocksOf(doc);
  const { from, blocks } = key === undefined ? { from: 0, blocks: all } : sectionOf(all, key, (b) => toPlainText([b]).trim());
  // Each heading anchor written so far (toMarkdown's headingIds), so a repeat takes -2, -3.
  const anchors = md && headingIdsOf(options) ? new Set() : null;
  const omit = omitTypesOf(options, md ? 'toMarkdown' : 'toPlainText');
  const base = baseUrlOf(options, md ? 'toMarkdown' : 'toPlainText');
  const opts = isMap(options) ? options : {};
  // A section's headings keep the anchors the whole doc gives them: the blocks before it take theirs first, unwritten.
  if (anchors && from > 0) renderBlocks(all.slice(0, from), makeCtx(md, opts, 0, { open: [], expanded: 0, refs: null, anchors, omit }, width));
  const wikilink = md && typeof opts.resolveWikilink === 'function' ? opts.resolveWikilink : null;
  // flavor: 'obsidian': the ids written as ^id (every one with blockIds 'all'), and how many footnotes the [^n] markers name.
  const obsidian = md && opts.flavor === 'obsidian' ? { all: opts.blockIds === 'all', ids: linkedIdsOf(all, opts.linkedIds), notes: notesOf(all) } : undefined;
  // flavor: 'myst': the heading ids written as (id)= targets, which a #link names as {ref}.
  const myst = md && opts.flavor === 'myst' ? { ids: targetIdsOf(all) } : undefined;
  // lang: the doc's meta.lang, for the separators of the numbers a route writes (route-stats.js).
  const state = { open: [], expanded: 0, refs: references ? new Map() : null, anchors, omit, base, wikilink, obsidian, myst, lang: docLang(doc), style: md ? styleOf(opts) : STYLE };
  const out = renderBlocks(blocks, makeCtx(md, opts, 0, state, width));
  if (out === '') return '';
  // Each numbered address under the text, in number order: a Markdown definition or a plain note.
  const note = ([url, n]) => (md ? `[${n}]: ${mdUrl(url)}` : `[${n}] ${url}`);
  const defs = state.refs?.size ? `\n\n${[...state.refs].map(note).join('\n')}` : '';
  // Docusaurus tabs need their components imported at the top of the page.
  return `${state.tabsImport ? `${TABS_IMPORT}\n\n` : ''}${out}${defs}\n`;
}

export { currentNames } from './current-names.js';
export { toEmailHtml } from './email-html.js';
export { toLatex } from './latex.js';
export { citeDoc } from './citations.js';
export { toConfluence } from './confluence.js';
export { toMan } from './man.js';
export { toWikitext } from './wikitext.js';
export { toRst } from './rst.js';
export { toOrg } from './org.js';
export { toAsciiDoc } from './asciidoc.js';
export { toDocBook } from './docbook.js';
export { toOpml } from './opml.js';
export { toJira } from './jira.js';
export { toTypst } from './typst.js';
export { toDita } from './dita.js';
export { toTextile } from './textile.js';
export { toBBCode } from './bbcode.js';
export { toRtf } from './rtf.js';
export { toSsml } from './ssml.js';
export { toMjml } from './mjml.js';
export { toRevealJs } from './revealjs.js';
export { CHAT_LIMITS, toChatMessages } from './chat.js';
export { SLACK_BLOCK_LIMITS, toSlackBlocks } from './slack-blocks.js';
export { toChunks } from './chunks.js';
export { aliasTable } from './read-aliases.js';
export { footnoteBlock, footnoteMarkers, renumberMarkers } from './footnote-import.js';
export { safeUrl } from './util.js';
export { hideUrlPassword, urlPasswords } from './url-secret.js';
export { BLOCK_ID_USED, COMMENTS_DROPPED, FENCE_KEPT_AS_CODE, HTML_TABLE_KEPT_AS_TEXT, HTML_TABLE_SPANS_SPREAD, IFRAME_NOT_EMBEDDED, IMPORT_FELL_BACK, IMPORT_WORK, LINE_NOTICES_CAPPED, LIST_ITEM_SPLIT, MAX_LINE_NOTICES, NESTING_KEPT_AS_TEXT, OLD_NAME_DROPPED, SHORTCODE_KEPT_AS_TEXT, SHORTCODE_OPTIONS_DROPPED } from './from-markdown.js';
export { fromMarkdown, readMarkdown } from './heading-attrs.js';
export { fromHtml, readHtml } from './from-html.js';
export { fromOrg } from './org-import.js';
export { fromLatex } from './latex-import.js';
export { fromConfluence } from './confluence-import.js';
export { fromAsciiDoc } from './asciidoc-import.js';
export { fromRst } from './rst-import.js';
export { fromWikitext } from './wikitext-import.js';
export { fromDokuWiki } from './dokuwiki-import.js';
export { OUTLINER_PROPERTIES_DROPPED, OUTLINER_REF_KEPT_AS_TEXT, fromOutliner, isOutliner } from './outliner-import.js';
export { OPML_NESTING_FLATTENED, fromOpml } from './opml-import.js';
export { fromDocBook } from './docbook-import.js';
export { fromPlainText } from './text-import.js';
export { fromRtf } from './rtf-import.js';
export { fromJira } from './jira-import.js';
export { fromGemtext } from './gemtext-import.js';
export { fromZim } from './zim-import.js';
export { fromBibtex } from './bibtex-import.js';
export { fromBBCode } from './bbcode-import.js';
export { fromTypst } from './typst-import.js';
export { fromDita } from './dita-import.js';
export { fromCanvas } from './canvas-import.js';
export { QUARTO_ECHO_FALSE, QUARTO_OPTIONS_DROPPED, fromQuarto } from './quarto-import.js';
export { htmlMeta, importMeta } from './import-meta.js';
export { meterFor } from './import-work.js';
export { asideTone } from './aside-import.js';
export { LIQUID_TAG_KEPT_AS_TEXT } from './liquid-import.js';
export { MYST_DIRECTIVE_KEPT_AS_CODE, MYST_INCLUDE_NOT_FOLLOWED, MYST_TOCTREE_PLACEHOLDER } from './myst-import.js';
export { PANDOC_CITATIONS_KEPT, PANDOC_DIV_UNWRAPPED } from './pandoc-import.js';
export { MDX_COMPONENT_KEPT_AS_TEXT, MDX_ESM_DROPPED, MDX_EXPRESSION_KEPT_AS_CODE, readMdx } from './mdx-import.js';
export { PAGE_PARTS_LEFT_OUT } from './from-html-content.js';
export { OFFICE_HTML_READ } from './from-html-office.js';

/**
 * The document as CommonMark with GFM tables, task lists and strikethrough: readable, one way.
 * With `{ mode: 'round-trip' }`, { markdown, lost }: Markdown that fromMarkdown reads back as the
 * same blocks, for each block import accepts, and the blocks it could not keep that way (round-trip.js).
 * A doc's string title and meta open it as front matter; a value that cannot be written so is in `lost`.
 * With `{ headingOffset: n }` (0 to 5, else a TypeError) each heading is n levels deeper, capped at
 * ######, so the doc nests under a page's own title; round-trip mode refuses an offset.
 * With `{ links: 'reference' }` each link is written [text][n], and `[n]: address` under the text,
 * one number per address; images stay inline; round-trip mode refuses it. Any other value but
 * 'inline' (the default) is a TypeError.
 * With `{ width }` (20 to 1000, else a TypeError) paragraphs, list items and quotes wrap at that
 * many cells, as toPlainText's do, so a file kept in git changes by lines; a break never falls in a
 * link's text or a code span, nor before a word that would open a block. Headings, tables and
 * code are never wrapped; round-trip mode refuses a width.
 * With `{ headingIds: true }` each heading line ends in {#anchor}, the id the React renderer's
 * headingIds gives it, for Hugo, Pandoc and kramdown; round-trip mode refuses it.
 * With `{ images: 'alt' }` each image is its alt text alone, with no address; 'none' leaves it out
 * (a figure keeps its caption). 'inline' is the default; round-trip mode refuses the others.
 * With `{ frontMatter: true }` readable Markdown opens with the same --- block round-trip mode
 * writes (title, then each meta key: a string, a list of them, true, false or a number), for a static site's page; a value round-trip would
 * list in `lost` is left out. Round-trip mode always writes it and ignores the option.
 * With `{ section: 'install' }` only the top-level heading with that id (else that anchor) and the
 * blocks under it, up to the next heading of its level or higher, are written; '' when none has it.
 * With `{ callouts: 'github' }` each callout is a GitHub alert: `> [!NOTE]`, `[!TIP]`, `[!WARNING]`
 * or `[!CAUTION]` alone on its first line, its title in bold, then its text and body in the quote.
 * With `{ callouts: 'mkdocs' }` each callout is an admonition, `!!! note "Title"` (`???` folded,
 * `???+` open) with its text and body four spaces in, and tabs and code tabs are `=== "Label"`
 * content tabs; with 'docusaurus' a callout is `:::note[Title]` ... `:::` (more colons outside
 * an inner one) and tabs are <Tabs><TabItem> MDX, its imports opening the page. Tones are each
 * site's types: info, neutral and peace note, success tip, warning warning, danger and loss danger.
 * 'label' (the default) writes `> **Warning:** text`; round-trip mode refuses the others.
 * With `{ omitTypes: ['chat-thinking'] }` blocks of those types are left out wherever they sit (a
 * section, a callout's body, a tab), as the React renderer's omitTypes does; toPlainText takes it
 * too. Not an array of strings is a TypeError; round-trip mode refuses it.
 * With `{ baseUrl: 'https://docs.example.com/guide/' }` each relative address (./a.json, ../b,
 * /img/c.png, ?tab=2) in links, images, actions, cards, video and reference links is written as
 * the full address new URL gives; #anchors and full addresses stay. toPlainText takes it too. Not an
 * absolute http or https address is a TypeError; round-trip mode refuses it.
 * With `{ resolveWikilink: (target) => address or null }` each [[target]] it gives an address is
 * written [words](address), so a site follows it; one it gives none stays [[target]]. Not a
 * function is a TypeError; round-trip mode refuses it.
 * With `{ flavor: 'hugo' }` the Markdown is a Hugo page (hugo-flavor.js): a figure of an image is
 * {{< figure src alt caption width height >}}, a YouTube or Vimeo video or embed {{< youtube id >}}
 * or {{< vimeo id >}} (a figure's caption its title), a callout {{< notice type "Title" >}} …
 * {{< /notice >}} (`hugoNotice`: 'alert', 'hint', 'admonition' or 'callout' names it instead),
 * code with a filename {{< highlight lang "title=a.js" >}} when `hugoHighlight: true`, a link to
 * a relative .json doc [words]({{< ref "x.md" >}}), and the title and meta open it as +++ TOML
 * (`frontMatter: 'yaml'` for ---, false for none). fromMarkdown reads each back, a video as the
 * player's embed. It takes no `callouts`; round-trip mode refuses it. `frontMatter: 'toml'` or
 * 'yaml' picks the form without the flavor too.
 * With `{ flavor: 'obsidian' }` the Markdown is an Obsidian note (obsidian-flavor.js), as import reads
 * a vault: a callout `> [!tip]- Title` (- folded, + foldable), a link to a relative .json doc
 * [[x]], [[x|words]] or [[x#a]], an image or video of the vault ![[name|300]], a note embed
 * ![[Note]], an equation $$ … $$ or $tex$, footnotes [^n] and `[^n]: text`, and the id of a paragraph
 * or list item a trailing ^id when a link in the doc names it, or `linkedIds` (ids other notes link
 * to) does; `blockIds: 'all'` writes every one. It takes no `callouts`; round-trip mode refuses it.
 * With `{ flavor: 'myst' }` the Markdown is MyST, for Jupyter Book and Sphinx (myst-flavor.js): a
 * callout ```{note}, {tip}, {warning} or {danger} (```{admonition} Title with :class: when titled),
 * code with a filename ```{code-block} lang with :caption:, a figure ```{figure} src with :alt: and
 * its caption, an equation ```{math} or {math}`tex`, a heading with an id after an (id)= target, a
 * #link to it {ref}`words <id>`, and a link to a relative .json doc {doc}`words <path>`. A fence is
 * longer than any inside it, and $, {{ and line-start %, +++, ::: and (x)= in the words are escaped.
 * fromMarkdown reads each back. It takes no `callouts`; round-trip mode refuses it.
 * With `{ flavor: 'jekyll' }` the Markdown is a Jekyll page, kramdown and Liquid (jekyll-flavor.js):
 * a callout a quote (its title a bold first line) then {: .note }, .warning, .important or
 * .highlight by tone, code with a filename its bold name then {% highlight lang %}, a heading with
 * an id {: #id } under it, and --- YAML front matter with the title, a layout (`jekyllLayout`, else
 * the meta's, else page) and the meta (`frontMatter: false` for none). Each {{ and {% of the doc's
 * text is in {% raw %}, so Liquid runs none. fromMarkdown reads each back. It takes no `callouts`;
 * round-trip mode refuses it.
 * With `{ flavor: 'gitlab' }` the Markdown is GitLab Flavored Markdown (gitlab-flavor.js): a toc block
 * [[_TOC_]], a callout > [!note] Title (tip, important, caution or warning by tone), an equation
 * $`tex`$ or ```math, and an expandable <details><summary>, its summary HTML-escaped. $, ::include and
 * line-start ;;; and +++ in the words are escaped. fromMarkdown reads the toc, callout, maths and
 * expandable back. It takes no `callouts`; round-trip mode refuses it.
 * With `{ flavor: 'notion' }` the Markdown pastes into Notion as blocks (notion-flavor.js): a callout
 * > 💡 **Title** (✅ ⚠️ 🛑 by tone), an expandable - ▸ summary with its body indented under it, an
 * equation $$ … $$ or $tex$; checklists, code, tables and headings as Markdown writes them. $ and a
 * line-start ▸ in the words are escaped. It takes no `callouts`; round-trip mode refuses it.
 * With `{ style: { bullet, emphasis, strong, heading, fence, orderedNumbering } }` the Markdown
 * takes a repo's own lint style: bullet '-' (the default), '*' or '+'; emphasis '*' or '_';
 * strong '**' or '__'; heading 'atx' (#) or 'setext' (=== and --- under levels 1 and 2); fence
 * '```' or '~~~', longer than any run of it in the code; orderedNumbering 'increment' (1. 2. 3.)
 * or 'one' (each item its list's first number). A mark inside a word keeps * (_ cannot open
 * there), and two lists in a row still switch the second's marker so they do not merge. Each
 * key left out keeps today's marker; any other key or value is a TypeError. Round-trip mode
 * takes it too: import reads every style back as the same blocks.
 */
export const toMarkdown = (doc, options) => {
  const offset = headingOffsetOf(options);
  const references = referenceLinksOf(options);
  const width = widthOf(options, 'toMarkdown');
  const ids = headingIdsOf(options);
  const images = imagesOf(options, 'toMarkdown');
  const flavor = flavorOf(options);
  const hugo = flavor === 'hugo';
  const withFront = frontMatterFlagOf(options, flavor);
  const callouts = calloutsOf(options);
  styleOf(options);
  omitTypesOf(options, 'toMarkdown');
  const base = baseUrlOf(options, 'toMarkdown');
  const wiki = isMap(options) ? options.resolveWikilink : undefined;
  if (wiki !== undefined && typeof wiki !== 'function') throw new TypeError('toMarkdown: resolveWikilink must be a function');
  if (!isMap(options) || options.mode !== 'round-trip') {
    // flavor: 'hugo': a {{< or {{% from the doc's text is written as words Hugo shows (hugo-flavor.js);
    // 'jekyll': each {{ and {% in {% raw %}, and the front matter names a layout (jekyll-flavor.js).
    const text = render(doc, true, options, width, references);
    const out = hugo ? hugoText(text) : flavor === 'jekyll' ? jekyllText(text) : text;
    const front = flavor === 'jekyll' ? jekyllFront(doc, options.jekyllLayout) : doc;
    return withFront ? frontMatterOf(front, withFront === true ? undefined : withFront).text + out : out;
  }
  // Import reads the shortcodes back, but not as every block (a video's watch address comes back as its player's).
  if (flavor) throw new TypeError(`toMarkdown: round-trip mode cannot take flavor: '${flavor}'`);
  // Deeper headings would not read back as the same levels.
  if (offset) throw new TypeError('toMarkdown: round-trip mode cannot take a headingOffset');
  // Round-trip Markdown keeps its own link form.
  if (references) throw new TypeError("toMarkdown: round-trip mode cannot take links: 'reference'");
  // Round-trip Markdown keeps each paragraph's own lines.
  if (width) throw new TypeError('toMarkdown: round-trip mode cannot take a width');
  // Import would read {#anchor} as part of the heading's text.
  if (ids) throw new TypeError('toMarkdown: round-trip mode cannot take headingIds');
  // An image written as its alt, or not at all, would not read back as the image.
  if (images !== 'inline') throw new TypeError(`toMarkdown: round-trip mode cannot take images: '${images}'`);
  // Round-trip Markdown keeps its own > [!tone] callouts, which import reads back.
  if (callouts !== 'label') throw new TypeError(`toMarkdown: round-trip mode cannot take callouts: '${callouts}'`);
  // Part of the doc would not read back as the doc.
  if (options.section !== undefined) throw new TypeError('toMarkdown: round-trip mode cannot take a section');
  if (options.omitTypes !== undefined) throw new TypeError('toMarkdown: round-trip mode cannot take omitTypes');
  // Import would keep the full addresses, not the doc's own relative ones.
  if (base) throw new TypeError('toMarkdown: round-trip mode cannot take a baseUrl');
  // Import reads [[target]] back as the wikilink, not a link to the page.
  if (wiki) throw new TypeError('toMarkdown: round-trip mode cannot take resolveWikilink');
  // The doc's title and meta open the Markdown as front matter, as import reads them back.
  const front = frontMatterOf(doc);
  const { markdown, lost } = roundTrip(blocksOf(doc), (blocks) => render(blocks, true, options));
  return { markdown: front.text + markdown, lost: [...front.lost, ...lost] };
};

/** The document as readable plain text: no markup, links as "text (url)". With `{ width }`,
 * paragraphs, list items, quotes and callouts wrap at that many terminal cells. With
 * `{ links: 'notes' }` each link is written "text [n]", and "[n] address" under the text, one
 * number per address, as plain-text email does; 'inline' is the default, Markdown's 'reference'
 * is ignored, and any other value is a TypeError. `{ images: 'alt' }` writes each image as its alt
 * alone, 'none' leaves it out, as toMarkdown's do. `{ section }` writes one heading's section, and
 * `{ baseUrl }` makes each relative address full (notes too), as toMarkdown's do. */
export const toPlainText = (doc, options) => (imagesOf(options, 'toPlainText'), render(doc, false, options, widthOf(options, 'toPlainText'), linkNotesOf(options)));

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
// A word counts when it holds a letter, a digit or a picture, so a lone "-", "§" or "—" is not one.
const WORDY = /[\p{L}\p{N}\p{Extended_Pictographic}]/u;

/** Push `text`'s words onto `words`, split only between graphemes that are all whitespace, until there are more than `limit`. */
function pushWords(text, words, limit) {
  let word = '';
  const end = () => {
    if (WORDY.test(word)) words.push(word);
    word = '';
  };
  for (const { segment } of graphemes.segment(text)) {
    if (!/^\s+$/.test(segment)) {
      word += segment;
      continue;
    }
    end();
    if (words.length > limit) return;
  }
  end();
}

/** The first `words` words (1 to 500) of a doc's readable text as one line, ending in "…" when it cut.
 * With `chars` (20 to 1000) it cuts at a whole word so the line, "…" included, is at most that many
 * graphemes, so an emoji is never split; a first word too long for that is cut at a grapheme. Given
 * both, the shorter cut wins; neither, or one out of range, is a TypeError. It skips code, tables, the
 * toc, images and dividers, keeps a link's words but not its address and a list's items but not their
 * markers, and walks the blocks in order, stopping once it has enough. A doc with no words gives ''.
 * `embeds` works as it does for toPlainText. `section` excerpts only the blocks under that heading,
 * as toMarkdown's section cuts it; no such heading gives ''; a non-string is a TypeError. */
export function toExcerpt(doc, options) {
  const { words: most, chars } = isMap(options) ? options : {};
  const bad = (v, lo, hi) => v !== undefined && !(Number.isInteger(v) && v >= lo && v <= hi);
  if (bad(most, 1, 500)) throw new TypeError('toExcerpt: words must be a whole number from 1 to 500');
  if (bad(chars, 20, 1000)) throw new TypeError('toExcerpt: chars must be a whole number from 20 to 1000');
  if (most === undefined && chars === undefined) throw new TypeError('toExcerpt: give words, chars or both');
  // Each word is at least one grapheme, so `chars` words always reach past a `chars` cut.
  const limit = Math.min(most ?? chars, chars ?? most);
  const ctx = makeCtx(false, options, 0, { open: [], expanded: 0, refs: null, excerpt: true });
  const key = options.section;
  if (key !== undefined && typeof key !== 'string') throw new TypeError('toExcerpt: section must be a string');
  // A section is the blocks under its heading, the heading's own words left out.
  const all = blocksOf(doc);
  const blocks = key === undefined ? all : sectionOf(all, key, (b) => toPlainText([b]).trim()).blocks.slice(1);
  const words = [];
  for (const b of blocks) {
    if (words.length > limit) break;
    pushWords(renderBlock(b, ctx), words, limit);
  }
  let n = Math.min(words.length, limit);
  if (chars !== undefined) {
    // ends[k]: graphemes in the first k words joined by spaces.
    const ends = [0];
    for (const w of words.slice(0, n)) ends.push(ends.at(-1) + (ends.length > 1 ? 1 : 0) + [...graphemes.segment(w)].length);
    while (n > 0 && ends[n] + (words.length > n ? 1 : 0) > chars) n--;
    if (n === 0 && words.length) return [...graphemes.segment(words[0])].slice(0, chars - 1).map((g) => g.segment).join('') + '…';
  }
  return words.slice(0, n).join(' ') + (words.length > n ? '…' : '');
}
