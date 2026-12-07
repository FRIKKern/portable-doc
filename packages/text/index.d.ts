/** One block of a PortableDoc document: a `type` plus that type's fields. */
export type Block = { type: string } & Record<string, unknown>;

/** A document: the blocks array itself, or an object with a `blocks` array. */
export type Doc = Block[] | { blocks: Block[] };

export interface TextOptions {
  /**
   * Documents to show in place of `embed` blocks, keyed by the block's
   * `target`. A target with no entry shows as `↪ target`, a web address as a link to it.
   */
  embeds?: Record<string, Doc>;
  /**
   * toMarkdown and toPlainText: 'alt' writes each image as its alt text alone, with no
   * address; 'none' leaves it out (a figure keeps its caption). 'inline' (the default) writes
   * the image as before. Any other value is a TypeError; round-trip mode refuses all but 'inline'.
   */
  images?: 'inline' | 'alt' | 'none';
  /**
   * toMarkdown only: write each heading this many levels deeper, capped at ######, so a doc
   * nests under a page's own title. A whole number from 0 to 5 (else a TypeError); default 0.
   * Round-trip mode refuses any offset but 0 with a TypeError.
   */
  headingOffset?: number;
  /**
   * toMarkdown only: end each heading line with {#anchor}, the id the React renderer's
   * headingIds gives it (its own id, else a slug of its text; -2, -3 for repeats), for Hugo,
   * Pandoc and kramdown. A boolean (else a TypeError); round-trip mode refuses true.
   */
  headingIds?: boolean;
  /**
   * toMarkdown only: 'github' writes each callout as a GitHub alert, `> [!NOTE]`, `[!TIP]`,
   * `[!WARNING]` or `[!CAUTION]` alone on its first line (info, neutral, peace: NOTE; success: TIP;
   * warning: WARNING; danger, loss: CAUTION), its title in bold, then its text and body in the
   * quote. 'label' (the default) writes `> **Warning:** text`. Any other value is a TypeError;
   * round-trip mode keeps its own `> [!tone]` form and refuses all but 'label'.
   * 'mkdocs' writes MkDocs Material admonitions, `!!! note "Title"` (`???` folded, `???+` open)
   * with the text and body four spaces in, and tabs and code tabs as `=== "Label"` content tabs;
   * 'docusaurus' writes `:::note[Title]` ... `:::` (more colons outside an inner one) and tabs as
   * `<Tabs><TabItem>` MDX, its two imports opening the page. Types: info, neutral, peace note;
   * success tip; warning warning; danger, loss danger.
   */
  callouts?: 'label' | 'github' | 'mkdocs' | 'docusaurus';
  /**
   * toMarkdown only: the markers it writes, so the Markdown passes a repo's own linter. bullet
   * '-' (default), '*' or '+'; emphasis '*' or '_' (a mark inside a word keeps *); strong '**' or
   * '__'; heading 'atx' or 'setext' (=== and --- under levels 1 and 2); fence '```' or '~~~',
   * longer than any run of it in the code; orderedNumbering 'increment' (1. 2. 3.) or 'one' (each
   * item its list's first number). A key left out keeps the default; any other key or value is a
   * TypeError. Round-trip mode takes it too, and import reads every style back as the same blocks.
   */
  style?: {
    bullet?: '-' | '*' | '+';
    emphasis?: '*' | '_';
    strong?: '**' | '__';
    heading?: 'atx' | 'setext';
    fence?: '```' | '~~~';
    orderedNumbering?: 'increment' | 'one';
  };
  /**
   * toMarkdown only: open readable Markdown with the doc's title and string meta as front
   * matter, the same --- block round-trip mode writes; a value it cannot write is left out.
   * true, false, or 'toml' (Hugo's +++ form) or 'yaml' (---) to pick the form, else a TypeError;
   * default false, 'toml' with flavor 'hugo', 'yaml' with 'jekyll' (which refuses 'toml'). Round-trip mode always writes it.
   */
  frontMatter?: boolean | 'toml' | 'yaml';
  /**
   * toMarkdown only: 'hugo' writes a Hugo page: figures, YouTube and Vimeo videos and embeds and
   * callouts as shortcodes, relative .json links as {{< ref "x.md" >}}, front matter as +++ TOML.
   * 'obsidian' writes an Obsidian note: callouts as `> [!tip]- Title`, relative .json links as
   * [[x]] or [[x|words]], vault images and videos as ![[name|300]], equations as $$ … $$ or $tex$,
   * footnotes as [^n], and a linked paragraph's or list item's id as a trailing ^id.
   * 'myst' writes MyST for Jupyter Book and Sphinx: callouts, code with a filename, figures and
   * equations as directives, a heading's id as an (id)= target, #links to it as {ref} and relative
   * .json links as {doc} roles.
   * 'jekyll' writes a Jekyll page: callouts as quotes with {: .note } under them, code with a
   * filename as {% highlight lang %}, a heading's id as {: #id } under it, --- YAML front matter
   * with a layout, and each {{ and {% of the doc's text in {% raw %}.
   * 'gitlab' writes GitLab Flavored Markdown: a toc as [[_TOC_]], callouts as `> [!note] Title`,
   * equations as $`tex`$ or a math fence, and expandables as <details><summary>.
   * 'notion' writes Markdown that pastes into Notion as blocks: callouts as `> 💡 **Title**`,
   * expandables as `- ▸ summary` toggles with their body indented, equations as $$ … $$ or $tex$.
   * Any other value is a TypeError; it takes no `callouts`, and round-trip mode refuses it.
   */
  flavor?: 'hugo' | 'obsidian' | 'myst' | 'jekyll' | 'gitlab' | 'notion';
  /** With flavor 'obsidian': 'linked' (default) writes ^id only where a link in the doc, or linkedIds, names it; 'all' every id. */
  blockIds?: 'linked' | 'all';
  /** With flavor 'obsidian': ids other notes of the vault link to, written as ^id too. */
  linkedIds?: string[];
  /** With flavor 'hugo': the paired shortcode a callout is written as; default 'notice'. */
  hugoNotice?: 'notice' | 'alert' | 'hint' | 'admonition' | 'callout';
  /** With flavor 'hugo': code with a filename as {{< highlight lang "title=…" >}}; default false, a fence. */
  hugoHighlight?: boolean;
  /** With flavor 'jekyll': the front matter's layout, such as 'post'; default the meta's layout, else 'page'. */
  jekyllLayout?: string;
  /**
   * Write only the top-level heading whose id is this (else whose anchor, as headingIds writes it,
   * with or without a leading #, else the top-level heading /blocks/<n> points at) and the blocks under it, up to the next heading of the same or a higher level, as the React
   * renderer's section option cuts it; '' when no top-level heading has it. A string (else a
   * TypeError); round-trip mode refuses it.
   */
  section?: string;
  /**
   * toMarkdown: 'reference' writes each link as [text][n] and `[n]: address` under the
   * text, one number per address in the order first linked; images stay inline. 'inline' (the
   * default) writes [text](address); 'notes' is ignored. Round-trip mode refuses 'reference'.
   * toPlainText: 'notes' writes each link as "text [n]" and "[n] address" under the text, one
   * number per address in the order first linked, for email; 'inline' (the default) writes
   * "text (address)"; 'reference' is ignored. Any other value is a TypeError in either.
   */
  links?: 'inline' | 'reference' | 'notes';
  /**
   * toMarkdown and toPlainText: leave out every block of these types wherever it sits (a
   * section, a callout's body, a tab), as the React renderer's omitTypes does. An array of
   * strings (else a TypeError); round-trip mode refuses it, as the doc would not read back whole.
   */
  omitTypes?: readonly string[];
  /**
   * toMarkdown and toPlainText: write each relative address (./a.json, ../b.json, /img/c.png,
   * ?tab=2) in links, images, actions, cards, video, reference links and link notes as the full
   * address new URL(address, baseUrl) gives, for a page or an email outside the doc's folder.
   * #anchors and full addresses stay as written. An absolute http or https address (else a
   * TypeError); round-trip mode refuses it.
   */
  baseUrl?: string;
  /**
   * toMarkdown only: each [[target]] wikilink this gives an address is written [words](address),
   * so a site follows it; one it gives null or undefined stays [[target]]. Round-trip mode refuses it.
   */
  resolveWikilink?: (target: string) => string | null | undefined;
  /**
   * toMarkdown only. 'round-trip' writes Markdown that fromMarkdown reads back as the same
   * blocks, for each block import accepts, and returns { markdown, lost } instead of a string. The default is readable
   * Markdown, one way.
   */
  mode?: 'readable' | 'round-trip';
  /**
   * Wrap paragraphs, list items (with a hanging indent), quotes and callouts at this many
   * terminal cells, a whole number from 20 to 1000. A word or URL longer than that stays whole;
   * headings, tables, code, diagrams and diffs are never wrapped. Absent: no wrapping. In
   * Markdown a break never falls inside a link's text or a code span, nor before a word that
   * would open a block; round-trip mode refuses a width.
   */
  width?: number;
}

/**
 * A block round-trip mode could not keep, in the shape of the importer's kept-back fences: its
 * path in the doc ("/blocks/3"), its id and type (null when it has none), and why. The
 * reason is the fence's (`type`: a type a fence may not hold, here or nested; `address`: an
 * address import does not allow; `invalid`; `depth`; `id`: an id an earlier fence used;
 * `count`), or `changed` (the fence reads back different), `neighbours` (the blocks around
 * it change how it reads), `not-a-block` or `old_name_dropped` (folding an old name into the
 * current one loses a value; `fix` then says how to keep it). It is written readably.
 * `front_matter`: the doc's title or a meta value ("/title", "/meta/<key>", or "/meta" when it is
 * not an object) that front matter cannot hold: not a string, a line break in it, a meta
 * `title` or a key that is not a name. It is left out.
 */
export interface LostBlock {
  path: string;
  id: string | null;
  type: string | null;
  reason: 'type' | 'address' | 'invalid' | 'depth' | 'id' | 'count' | 'changed' | 'neighbours' | 'not-a-block' | 'old_name_dropped' | 'front_matter';
  /** Only with `old_name_dropped`: how to keep the value the fold drops. */
  fix?: string;
}

/** Every block type, aliases included, that has its own text handler. */
export const BLOCK_TYPES: readonly string[];
/**
 * The Markdown flavours toMarkdown writes, in picker order: each its name (github, gitlab, mkdocs,
 * docusaurus, obsidian, hugo, myst, jekyll), a label, and the toMarkdown options that give it.
 */
export const MARKDOWN_FLAVORS: readonly Readonly<{ name: string; label: string; options: Readonly<Pick<TextOptions, 'callouts' | 'flavor'>> }>[];

/** The block types a ```portabledoc fence may hold, sorted: at the top and nested anywhere the schema puts blocks. */
export const FENCE_TYPES: readonly string[];

/**
 * The document as CommonMark with GFM tables, task lists and strikethrough.
 * Returns '' for a document with nothing to show, else text ending in exactly
 * one newline. Throws a TypeError only for a bad `headingOffset`, `links` or `width` (or a width
 * in round-trip mode); otherwise never throws.
 */
export function toMarkdown(doc: Doc | unknown, options: TextOptions & { mode: 'round-trip' }): { markdown: string; lost: LostBlock[] };
export function toMarkdown(doc: Doc | unknown, options?: TextOptions): string;

/**
 * The document as plain text: no markup, links as "text (url)", lists with
 * "- " and "1. ", tables as space-aligned columns, an equation's TeX as symbols (E = mc²,
 * (a+b)/2, α ≤ π; tex-text.js), an unknown macro as written. Same ending rule as
 * toMarkdown. Throws a TypeError only for a `width` that is not a whole number
 * from 20 to 1000, or a bad `links`; otherwise never throws.
 */
export function toPlainText(doc: Doc | unknown, options?: TextOptions): string;

/**
 * The document as the HTML body of an email: one 600px column, every element styled inline (no
 * stylesheet or class), with the style strings of goldens/email.html. Headings, paragraphs, lists,
 * quotes, callouts, code, dividers, images, tables, links and inline marks; another block reads
 * as a paragraph of its words. Text is escaped; a link keeps only an http, https or mailto address,
 * an image only http or https. Never throws.
 */
export function toEmailHtml(doc: Doc | unknown): string;

/**
 * The document as a LaTeX article (article class, utf8, amsmath, graphicx, booktabs, listings,
 * framed, ulem, hyperref), or with `{ body: true }` its body alone. Headings are section to
 * paragraph, lists itemize and enumerate, tables tabular with booktabs rules, code lstlisting or
 * verbatim, equations their TeX as written, and each [n] marker its footnote. Every special
 * character is escaped outside math and verbatim. Throws a TypeError when `body` is not a boolean.
 */
export function toLatex(doc: Doc | unknown, options?: { body?: boolean; bibliography?: { name?: string; keys: Iterable<string> } }): string;

/**
 * The doc with its [@key] citations (inline code, as import keeps Pandoc's) as references from
 * `references`, a doc whose block ids are the keys: 'numeric' [1] and [2, 1] by first use, or
 * 'author-year' (Knuth 1984; Lamport 1994); [-@key] the year alone. Each label links to its entry
 * under a References heading added at the end. A citation of a key the references doc has not is
 * kept as written and named in `missing`, once a key, at most 100 (`more` counts the rest).
 */
export function citeDoc(doc: Doc | unknown, references: Doc | unknown, options?: { style?: 'numeric' | 'author-year' }): {
  doc: Doc | unknown;
  keys: Set<string>;
  missing: { key: string; path: string }[];
  more: number;
};

/**
 * The document as Confluence storage format, the XHTML a Confluence page body is saved as:
 * headings h1 to h6, lists (a start kept) and task lists, tables with a th head row, code and
 * equations as the code macro (in a language Confluence names, else none; the source in CDATA),
 * callouts as the info, tip, note or warning macro with their title, expandables as the expand
 * macro, and images as ac:image. A block with no storage form is its plain text. Text is escaped for XML.
 */
export function toConfluence(doc: Doc | unknown): string;

/**
 * The document as a roff man page: .TH from `name` (else the title, else the first h1) upper-cased,
 * `section` (default 1), meta.date and meta.version; NAME from the first h1 (else the title) with
 * the first paragraph as its description; h1 and h2 as .SH, deeper as .SS; lists as .IP, nested in
 * .RS/.RE; code as .EX/.EE; tables through tbl. A block with no man form is its plain text.
 */
export function toMan(doc: Doc | unknown, options?: { name?: string; section?: string }): string;

/**
 * The document as MediaWiki wikitext: the title as a bold lead line (none with `title: false`, or
 * when the first block is a heading saying it); headings as = signs by level; '' ''' <s> <code>;
 * [url words], [[#anchor|words]] and [[Page|words]] for a relative .json link (`pagePrefix` before
 * the page); * and # lists; wikitable tables; <syntaxhighlight>; callouts as a div, or the
 * `calloutTemplate` named; [[File:…|thumb]] images; <ref> footnotes; <math>; ----. Text wikitext
 * reads as markup is wrapped in <nowiki>.
 */
export function toWikitext(doc: Doc | unknown, options?: { title?: boolean; pagePrefix?: string; calloutTemplate?: string }): string;

/**
 * The document as reStructuredText for Sphinx: the title over- and underlined with = (none with
 * `title: false`, or when the first block is a heading saying it); headings underlined = - ~ ^ "
 * by rank, a `.. _id:` label before one with an id (a heading in a list or callout is a rubric);
 * **bold**, *italic*, ``code``; anonymous `words <url>`__ links and :ref:`words <id>` for a
 * heading's #id; * and #. lists; .. code-block::; .. list-table::; .. note:: and the other
 * admonitions; .. image:: and .. figure::; [#note-n]_ footnotes with their notes at the end;
 * .. math:: and :math:; ----. Text rst reads as markup gets a backslash. `lost`, an array, gets
 * a line for each thing rst cannot say as the doc does (a mark nested in another).
 */
export function toRst(doc: Doc | unknown, options?: { title?: boolean; lost?: string[] }): string;

/**
 * The document as an Emacs Org file: #+TITLE, #+LANGUAGE, #+AUTHOR and #+DATE from the doc; * to
 * ****** headings, an id as :CUSTOM_ID:; *bold* /italic/ _underline_ +strike+ ~code~; [[url][words]]
 * and [[#id][words]]; - and 1. lists with [ ] and [X] boxes; #+BEGIN_SRC with , escapes; | tables |
 * with a |---+---| rule under the head; #+BEGIN_QUOTE; callouts as #+BEGIN_NOTE, TIP or WARNING with
 * a #+CAPTION title; [[file:x.png]] images with #+CAPTION and #+ATTR_HTML; [fn:n] notes defined at
 * the end; \[…\] and \(…\) equations; -----. Text Org reads as markup gets a zero-width space.
 */
export function toOrg(doc: Doc | unknown): string;

/**
 * The document as AsciiDoc for Asciidoctor and Antora: = title, :lang:, :author: and :revdate: from
 * the doc (:stem: latexmath when it holds an equation); == to ====== headings after an [[id]];
 * *bold* _italic_ `+code+` [.line-through]#strike# (doubled inside a word); link:url[words],
 * <<id,words>> and xref:; * and . lists nested by marker count, [start=N], * [x] boxes; [source,lang]
 * ---- code with a longer delimiter when the source holds one; |=== tables with [cols] align and
 * options="header"; NOTE: or a [WARNING] ==== block with a .Title; image::src[alt,width,height]
 * with a .Caption; footnote:[text] at its marker; stem:[tex] and [stem] ++++; '''. Text AsciiDoc
 * would read as markup gets a backslash, or {empty} at a line start. fromAsciiDoc reads it back.
 */
export function toAsciiDoc(doc: Doc | unknown): string;

/**
 * The document as a DocBook 5 article: the DocBook namespace, xml:lang from meta.lang and an
 * <info> of the title, meta.author as <author>s, meta.date as <date> and meta.description as
 * <abstract>; headings as nested <section>s with their id as xml:id (a <bridgehead> inside a
 * block); <emphasis>, <literal> and <link xlink:href> or <link linkend>; <itemizedlist>,
 * <orderedlist startingnumber> and checklists with a role; <informaltable> with <thead>;
 * <programlisting language>; <note>, <tip>, <important>, <warning> and <caution> with a <title>;
 * <mediaobject> images with <alt>, a <figure> when captioned; <footnote> at its marker; <equation>
 * and <inlineequation> of a TeX <mathphrase>. Every piece of text and attribute is XML-escaped.
 */
export function toDocBook(doc: Doc | unknown): string;

/**
 * The document as an OPML 2.0 outline: <head> with the doc's <title> and meta.date as
 * <dateCreated>; each heading an <outline text> holding the outlines of the blocks under it,
 * sections nesting by level; each list item an outline, its nested lists inside it, a checklist
 * item with _status="checked" or "unchecked"; a paragraph right under a heading that heading's
 * _note, elsewhere its own outline; one link's words in text and its address in url with
 * type="link"; code, tables and other blocks an outline of their plain words. Every attribute
 * value is XML-escaped.
 */
export function toOpml(doc: Doc | unknown): string;

/**
 * The document as Jira wiki markup for an issue or a comment: the title as a bold lead line;
 * h1. to h6. headings; *bold*, _italic_, -strike-, +underline+, {{monospace}} and [words|url]
 * links (a #anchor link is its words); * and # lists nested by repeating the marker, checklist
 * items as (/) and (x); ||head|| and |cell| rows; {code:lang}, or {noformat} for another
 * language; callouts as {info}, {tip}, {note} or {warning} with title=; !url|alt=…! images;
 * ---- dividers; the doc's footnotes as a numbered list at the end. Every piece of text is
 * escaped: a backslash before { } [ ] | * _ - + ^ ~ ! and a line-start #.
 */
export function toJira(doc: Doc | unknown): string;

/**
 * The document as Typst markup for papers and reports: #set document(title:, author:) and #set
 * text(lang:) from the doc's title and meta; = to ====== headings with an <id> label; *strong*,
 * _emph_, `raw`, #link("url")[words] and #link(<id>)[words] for a #anchor; - and + lists nested by
 * indent, checklist items as ☐ and ☒; #table with a table.header; ``` raw blocks, the fence longer
 * than any run of backticks in the code; $ … $ maths from the TeX's common commands, else the TeX as
 * a string; #figure(image("path", alt:), caption:) for a file beside the doc; #footnote at each [n]
 * marker; callouts as a stroked #block with the tone in bold. Every piece of text is escaped.
 */
export function toTypst(doc: Doc | unknown): string;

/**
 * The document as a DITA topic for DITA-OT: an id from the title's slug, xml:lang, <title>, a
 * <shortdesc> of the doc's excerpt, then a <body> where each heading opens a <section> (a deeper
 * one inside it a bold <p>); <b>, <i>, <codeph> and <xref>; <ul> and <ol>, a checklist's items
 * outputclass checked or unchecked; steps as an <ol>; <table> with <thead>; <codeblock>; a
 * callout as <note type> led by its title in <b>; <fig> with <image> and <alt>; footnotes as <fn>.
 * Every piece of text is XML-escaped.
 */
export function toDita(doc: Doc | unknown): string;

/**
 * The document as Textile for Redmine and older wikis: the title as a bold lead line; h1. to h6.
 * headings with (#id); *bold*, _italic_, -strike-, +inserted+, @code@ and "words":url links
 * ("words":#id for a section); * and # lists nested by repeating the marker, checklist items as
 * ☐ and ☒; |_. head| and |cell| rows; bc., or <pre><code class="lang"> for a language; bq. quotes;
 * a callout as its label in bold over its body; !src(alt)! images; --- dividers; the doc's
 * footnotes as fnN. paragraphs at the end. Every markup character of the text is a character
 * reference, and a paragraph that would open a block opens with p.
 */
export function toTextile(doc: Doc | unknown): string;

/**
 * The document as BBCode for phpBB, vBulletin, XenForo, Steam and game forums: the title and
 * headings as [size=] and [b] by level, or [h1] to [h3] with flavor steam; [b], [i], [u], [s]
 * ([strike] on Steam) and [code] inline; [url=address]words[/url] for http and https links only;
 * [list] and [list=1] ([olist] on Steam) with [*] items, nested; [quote] for quotes and callouts,
 * a callout's label in [b]; [code] blocks; [table] on Steam, else a table as aligned text in [code];
 * [img] for http and https images only; the doc's footnotes as a numbered list at the end. A [ of
 * the text that could open a tag has a zero-width space after it. An unknown flavor is a RangeError.
 */
export function toBBCode(doc: Doc | unknown, options?: { flavor?: 'phpbb' | 'steam' }): string;

/**
 * The document as Rich Text Format for WordPad, TextEdit and any word processor: a font table, a colour
 * table and a stylesheet of Normal, heading 1 to 6 (with \outlinelevel), Quote and Code; {\info} with
 * the title, author and date; \b \i \ul \strike marks and \f2 code; HYPERLINK fields for safe
 * addresses; \pntext lists indented by depth; \trowd tables with a bold head row; \chftn footnotes.
 * Every character of the doc's text is escaped (\ { } with a backslash, past 127 as \uN?). Deterministic.
 */
export function toRtf(doc: Doc | unknown): string;

/**
 * The document as SSML 1.1 for text-to-speech (Azure, Google, Polly): one <speak> with xml:lang from
 * meta.lang (en-US when it has none); headings as strong emphasis with a 600 ms pause before and 300 ms
 * after; paragraphs as <p>; each list item an <s>, numbered ones read with their number; code as
 * "Code example in <lang>, N lines."; a table as "Table with R rows and C columns." and its head row;
 * images as their alt text; links as their words; equations as plain text's symbols; callouts led by
 * their tone's label. Every piece of the doc's text is escaped XML text.
 */
export function toSsml(doc: Doc | unknown): string;

/**
 * The document as MJML for newsletters, which mjml and email platforms compile to responsive email:
 * <mj-title> and <mj-preview> from the title and excerpt; one <mj-section> and <mj-column> per
 * top-level section; headings, paragraphs, lists and quotes as <mj-text>; code as <mj-text> in a
 * monospace font; a callout as an <mj-text> with a left border in its tone's colour and its label;
 * card actions and action blocks as <mj-button>; images as <mj-image> with alt and size; dividers
 * as <mj-divider>; tables as <mj-table>; the footnotes as a numbered list at the end. Every piece
 * of text is escaped; links keep only http, https and mailto addresses, images http and https.
 */
export function toMjml(doc: Doc | unknown): string;

/**
 * The document as reveal.js slides: a title slide, then a <section> per top-level section, each
 * heading one level below a vertical slide nested in it. Blocks are HTML; code is
 * <pre><code class="language-x" data-trim>; a notes block or a callout titled Notes is
 * <aside class="notes">. `fragments` gives each list item class="fragment"; `standalone` a whole
 * page loading reveal.js from a CDN at a pinned version, else the <div class="slides">. Every
 * piece of text is escaped; links and images keep only safe addresses.
 */
export function toRevealJs(doc: Doc | unknown, options?: { standalone?: boolean; fragments?: boolean }): string;

/** Each chat platform's message cap: Slack 4000, Discord 2000. */
export const CHAT_LIMITS: Readonly<{ slack: 4000; discord: 2000 }>;

/**
 * The document as chat messages: Slack mrkdwn (*bold*, _italic_, ~strike~, <url|words>) or
 * Discord Markdown. Headings become bold lines, lists keep their bullets and numbers, code keeps
 * its fence, a table becomes aligned text in a code fence, an image its alt and address. The
 * text is split between blocks into messages under the platform's limit; a fence is never cut,
 * a long one is closed and opened again. [] when the doc has nothing to say. Throws a TypeError
 * when flavor is not 'slack' or 'discord'.
 */
export function toChatMessages(doc: Doc | unknown, options: { flavor: 'slack' | 'discord' }): string[];

/** Slack's Block Kit caps: 50 blocks in a message, 3000 characters in a section's text, 150 in a header, 2000 in an image's alt. */
export const SLACK_BLOCK_LIMITS: Readonly<{ blocks: 50; section: 3000; header: 150; alt: 2000 }>;

/** One Slack Block Kit block, as toSlackBlocks writes it. */
export type SlackBlock =
  | { type: 'header'; text: { type: 'plain_text'; text: string; emoji: true } }
  | { type: 'section'; text: { type: 'mrkdwn'; text: string } }
  | { type: 'context'; elements: { type: 'mrkdwn'; text: string }[] }
  | { type: 'image'; image_url: string; alt_text: string }
  | { type: 'divider' };

/**
 * The document as Slack Block Kit messages, for an app or bot to send: h1 and h2 as header
 * blocks, deeper headings bold; paragraphs, lists, quotes, code and tables (aligned text in a
 * fence) as sections of mrkdwn with toChatMessages' escaping and links; dividers as divider
 * blocks; an http or https image as an image block with its alt; a callout as a context block of
 * its tone's emoji and title over a section; footnotes as a context block at the end. Each message
 * holds at most 50 blocks and each section at most 3000 characters, split between lines, never
 * inside a fence. Any other block is its plain text. `{ messages: [] }` when the doc has nothing to say.
 */
export function toSlackBlocks(doc: Doc | unknown): { messages: { blocks: SlackBlock[] }[] };

/**
 * The document as JSON lines for a search or embedding index, one line per section: a heading and
 * the blocks after it up to the next heading of the same or a higher level, and the text before the
 * first heading with an empty path. Each line is an object with `path`, `anchor` (null before the
 * first heading), `level` (0 there), `text`, `words` and `links`, and `part` and `of` when a section
 * over `maxWords` (400 unless given; a whole number from 1 to 100000, else a TypeError) is split
 * between blocks. '' for a doc with no text. Nothing is fetched.
 */
export function toChunks(doc: Doc | unknown, options?: { maxWords?: number }): string;

/**
 * The first `words` words of the document's readable text as one line, ending in "…" when it
 * cut: for a link preview, a search result or a page's meta description. With `chars`, the line,
 * "…" included, is at most that many graphemes, cut after a whole word (a first word too long for
 * that is cut between graphemes); given both, the shorter cut wins. Code, tables, the toc,
 * images and dividers are left out; a link keeps its words, not its address; a list keeps its
 * items' words, not their markers. Words split only at whitespace, so an emoji or accent sequence
 * stays whole. '' when the document has no words. Throws a TypeError only when neither option is
 * given, `words` is not a whole number from 1 to 500, `chars` not one from 20 to 1000 or
 * `section` not a string; otherwise never throws. With `section`, only the blocks under the
 * top-level heading with that id, anchor (#anchor too) or /blocks/<n> pointer are read, not the heading's own words; '' when none has it.
 */
export function toExcerpt(
  doc: Doc | unknown,
  options: ({ words: number; chars?: number } | { words?: number; chars: number }) & { embeds?: TextOptions['embeds']; section?: string },
): string;

/** A value the fold of old names lost: `path` the JSON pointer to its key, `name` that key, `field` the current name kept. */
export interface OldNameDrop {
  path: string;
  name: string;
  field: string;
}

/**
 * `doc` (blocks, a block, or `{ blocks }`) with each field stored under an old name moved to its
 * current name, by the one reading rule every renderer uses; other keys keep their place. Returns
 * a new value; `onDrop` is told of each stored value that lost to the current name.
 */
export function currentNames<T>(doc: T, onDrop?: (drop: OldNameDrop) => void): T;

/** The alias table: each old name, keyed "<owner>.<name>", with its current name `to` and the `reason` it was renamed. */
export function aliasTable(): { aliases: Readonly<Record<string, { to: string; reason: string; convert?: string; currentWhitespaceWins: boolean }>> };

/** Each [n] footnote marker in a text node of `blocks`, as the importers number them, in document order: `n` and `at`, the text node's JSON pointer under /blocks; code and the footnote blocks' own notes left out. */
export function footnoteMarkers(blocks: unknown): Array<{ n: number; at: string }>;

/** `blocks`' first top-level footnote block, with its index, or null when it has none. */
export function footnoteBlock(blocks: unknown): { block: { type: 'footnote'; notes: unknown[] }; index: number } | null;

/** Writes each [n] marker in a text node of `blocks` whose n `renumber` maps as [renumber.get(n)], in place; footnote blocks and code left alone. */
export function renumberMarkers(blocks: unknown, renumber: ReadonlyMap<number, number>): void;

/** The address cleaned when the renderer would link it (http, https, mailto, tel, a root-relative /path, #, ?, ./ or ../), else null. */
export function safeUrl(href: unknown): string | null;

/** `text` with the password of each URL in it (scheme://user:password@host…, any scheme) shown as (hidden), all else kept as written; a non-string is returned as is. */
export function hideUrlPassword<T>(text: T): T;

/** Where the passwords of the URLs in `text` sit, in order: the characters between user: and @. A password shown as (hidden) or [redacted …] already is left out. */
export function urlPasswords(text: unknown): { start: number; end: number }[];

/**
 * GFM Markdown as PortableDoc blocks: headings, paragraphs with marks and
 * links, lists (task lists as checklists), code, tables, quotes, callouts
 * (`> [!tone]`), dividers, ```mermaid diagrams and ```portabledoc fences.
 * The result passes @portable-doc/validate. Never throws.
 */
export function fromMarkdown(markdown: string): Block[];

/**
 * An HTML page as PortableDoc blocks, with no DOM: h1-h6 headings, paragraphs, lists (nested, an
 * <ol>'s start kept, an item opening with a checkbox <input> a checklist item), blockquotes,
 * <pre>/<code> code (its lang from a language-x class), <hr> dividers, <img> images,
 * <figure>/<figcaption> figures, <table> tables (as fromMarkdown reads a raw one), <details> as
 * expandables, and GitHub, Docusaurus and MkDocs alert boxes and role="note" or role="alert"
 * elements as callouts; <b>/<strong>, <i>/<em>, <s>/<del>, <code> and <a href> inline.
 * Script, style and comments are left out; any other tag keeps its words. Passes validate. Never throws.
 */
export function fromHtml(html: string, options?: ReadHtmlOptions): Block[];

/** `wholePage: true` reads the whole page; else only its article, the page's parts left out. */
export interface ReadHtmlOptions {
  wholePage?: boolean;
  /** readMarkdown's limits, merged over IMPORT_WORK: past the budget the rest of the page is one paragraph of its words, with an ImportWorkNotice. */
  limits?: Partial<ImportLimits>;
}

/**
 * What readHtml left out of a page around its article: `left` counts each kind (`navigation`,
 * `header`, `footer`, `sidebar`, `toc`, `cookie`, `share`, `newsletter`, `breadcrumb`, `hidden`,
 * `other` for anything else outside the article); `line` is the first one's, from 1.
 */
export interface PagePartsLeftOutNotice {
  code: 'page_parts_left_out';
  path: '/blocks';
  line: number;
  left: Record<string, number>;
  fix: string;
}

export const PAGE_PARTS_LEFT_OUT: 'page_parts_left_out';

/** readHtml read a page Word or Google Docs wrote by its styles and classes; `generator` names which. */
export interface OfficeHtmlReadNotice {
  code: 'office_html_read';
  path: '/blocks';
  line: 1;
  generator: 'word' | 'google-docs';
}

export const OFFICE_HTML_READ: 'office_html_read';

/** readHtml left out `count` paragraphs with no words (`&nbsp;`, `<br>`s, an empty mark); `line` is the first one's. */
export interface EmptyParagraphsDroppedNotice {
  code: 'empty_paragraphs_dropped';
  path: '/blocks';
  line: number;
  count: number;
}

/** readHtml moved `count` headings up so levels start at h1 or h2 and never jump; `path` and `line` are the first one's. */
export interface HeadingLevelsMovedNotice {
  code: 'heading_levels_moved';
  path: string;
  line: number;
  count: number;
  fix: string;
}

/** readHtml gave `count` repeated headings a numbered id of their own (usage-2), as `ids --dedupe` does; `path` and `line` are the first one's. */
export interface HeadingAnchorsNumberedNotice {
  code: 'heading_anchors_numbered';
  path: string;
  line: number;
  count: number;
  fix: string;
}

/**
 * fromHtml, with the page's <title> as `title` (or the article's first h1 when the <title> holds it
 * and more) and what it noticed, in line order: one `page_parts_left_out` notice counting what was
 * left out around the article (none with `wholePage`), one `nesting_kept_as_text` notice when
 * elements nest past the limit and keep their words only, and a table kept as its words or with
 * its spans spread noticed as fromMarkdown notices it. A Word or Google Docs page is read by its
 * styles and classes too, with one `office_html_read` notice naming the generator. Never throws.
 */
export function readHtml(html: string, options?: ReadHtmlOptions): {
  blocks: Block[];
  notices: (PagePartsLeftOutNotice | OfficeHtmlReadNotice | NestingKeptAsTextNotice | HtmlTableKeptAsTextNotice | HtmlTableSpansSpreadNotice | EmptyParagraphsDroppedNotice | HeadingLevelsMovedNotice | HeadingAnchorsNumberedNotice | ImportWorkNotice)[];
  title?: string;
};

/** What fromOrg dropped or kept as text: a drawer, a #+KEYWORD, #+INCLUDE, an unknown #+BEGIN block, a [-] box. */
export interface OrgNotice {
  code: 'org_drawer_dropped' | 'org_keyword_dropped' | 'include_not_followed' | 'org_block_kept_as_code' | 'org_checkbox_partial';
  /** On include_not_followed, a code other importers share (notice-codes.js). */
  importer?: 'org';
  path: string;
  line: number;
  lines?: number;
  fix?: string;
}

/**
 * An Emacs Org file as a doc: #+TITLE the title; #+AUTHOR, #+DATE, #+LANGUAGE and #+FILETAGS its
 * meta (author, date, lang, tags); * headings (TODO/DONE, [#A] and :tags: as the heading's meta),
 * paragraphs, - + 1. lists nested by indent with [ ] [X] [-] boxes, #+BEGIN_SRC and EXAMPLE as
 * code, QUOTE as a blockquote, NOTE/TIP/WARNING/IMPORTANT/CAUTION as callouts, | tables | (a
 * |---+---| rule under the head row), *b* /i/ _u_ +s+ =v= ~c~ marks, [[url][words]] links
 * ([[file:x.org]] as ./x.org), and [fn:n] footnotes as [n] and one footnote block at the end.
 */
export function fromOrg(org: string, limits?: Partial<ImportLimits>): {
  doc: { title?: string; meta?: Record<string, string | string[]>; blocks: Block[] };
  notices: (OrgNotice | ImportWorkNotice)[];
};

/** What fromLatex kept as words or did not follow: a command or environment with no doc form (one per name), \input, deep nesting. */
export interface LatexNotice {
  code: 'markup_kept_as_text' | 'include_not_followed' | 'nesting_kept_as_text';
  importer: 'latex';
  path: string;
  line: number;
  fix: string;
}

/**
 * A LaTeX article as a doc: \title the title, \author and \date its meta; \section to
 * \subparagraph headings (a \label after one its id), paragraphs, marks, \href, \url and \ref
 * links, itemize/enumerate/description lists, equation/align/\[ \] display equations with their
 * TeX, tabular tables, verbatim and lstlisting code, figures with \includegraphics and \caption,
 * and \footnote as [n] with one footnote block at the end. Never throws.
 */
export function fromLatex(latex: string, limits?: Partial<ImportLimits>): {
  doc: { title?: string; meta?: Record<string, string>; blocks: Block[] };
  notices: (LatexNotice | ImportWorkNotice)[];
};

/** What fromConfluence kept as words or as a relative path: a macro with no doc form (one per name), an attachment image, deep nesting. */
export interface ConfluenceNotice {
  code: 'markup_kept_as_text' | 'confluence_attachment_relative' | 'nesting_kept_as_text';
  /** On every code but confluence_attachment_relative: codes other importers share (notice-codes.js). */
  importer?: 'confluence';
  path: string;
  line: number;
  fix: string;
}

/** Confluence storage format, the XHTML a page is saved as, as a doc (README, "From Confluence"); past the budget in `limits` the rest of the page is one paragraph of its words, with an ImportWorkNotice. Never throws. */
export function fromConfluence(xml: string, limits?: Partial<ImportLimits>): {
  doc: { blocks: Block[] };
  notices: (ConfluenceNotice | ImportWorkNotice)[];
};

/** What fromAsciiDoc kept as words: a block macro or directive (ifdef::, include::), a description list, an example, sidebar, quote or passthrough block, deep nesting; one per kind. */
export interface AsciiDocNotice {
  code: 'asciidoc_kept_as_text';
  kind: string;
  path: string;
  line: number;
  fix: string;
}

/**
 * An AsciiDoc file (an Antora page) as a doc: `= Title` the title and each `:name: value` entry
 * under meta ({name} replaced in the text); `==` to `======` headings, `[[id]]` and `[#id]` block
 * ids, `*` `.` `-` lists nested by marker ([start=N]), `[source,lang]` `----` and `....` code,
 * `|===` tables (a head row by options="header" or a first line then a blank), NOTE: TIP:
 * IMPORTANT: WARNING: CAUTION: and `[NOTE]` `====` callouts, image:: images,
 * `*b*` `_i_` `` `c` `` marks, link:url[words], https://url[words] and `<<id,words>>` links. Never throws.
 */
export function fromAsciiDoc(adoc: string, limits?: Partial<ImportLimits>): {
  doc: { title?: string; meta?: Record<string, string | string[]>; blocks: Block[] };
  notices: (AsciiDocNotice | ImportWorkNotice)[];
};

/** What fromRst kept as words: another directive (toctree::), a role (:py:func:), a substitution, a footnote, a block quote, a field list below the top, deep nesting; one per kind. */
export interface RstNotice {
  code: 'rst_kept_as_text';
  kind: string;
  path: string;
  line: number;
  fix: string;
}

/**
 * A reStructuredText file (a Sphinx page) as a doc: section titles by their adornment, levels in
 * the order first seen, a first lone title the doc's title and a field list at the top its meta;
 * `.. _label:` ids and :ref:`label` #links, bullet and enumerated lists nested by indent, `::` and
 * `.. code-block:: lang` code, grid and simple tables, note/tip/warning/... and `.. admonition::`
 * callouts, `.. image::` and `.. figure::`, `**b**` `*i*` ``` ``c`` ``` marks and `` `words <url>`_ `` links. Never throws.
 */
export function fromRst(rst: string, limits?: Partial<ImportLimits>): {
  doc: { title?: string; meta?: Record<string, string | string[]>; blocks: Block[] };
  notices: (RstNotice | ImportWorkNotice)[];
};

/** A template fromWikitext kept as its name and plain arguments, one per template `name`, at its first `line`. */
export interface WikitextNotice {
  code: 'wikitext_template_kept';
  name: string;
  path: string;
  line: number;
  fix: string;
}

/**
 * A MediaWiki page's wikitext (MediaWiki, Fandom) as a doc: `=` to `======` headings by their
 * count, a lone first `= Title =` the title; `''` `'''` marks; `[[Page|words]]` wikilinks;
 * `[[File:x.png|thumb|caption]]` an image or figure; `[url words]` and bare URLs links; `*` `#` `;` `:`
 * lists nested by marker count; `{| |}` tables; `<ref>` notes as [n] and one footnote block at
 * `<references/>`; `<syntaxhighlight lang>`, `<source>`, `<pre>` and space-led lines code;
 * `<nowiki>` literal; `----` a divider; `__TOC__` a toc; `[[Category:X]]` `meta.tags`. Never throws.
 */
export function fromWikitext(wikitext: string, limits?: Partial<ImportLimits>): {
  doc: { title?: string; meta?: { tags: string[] }; blocks: Block[] };
  notices: (WikitextNotice | ImportWorkNotice)[];
};

/** A ~~macro~~ (page setting) fromDokuWiki left out, one per `name`, at its first `line`. */
export interface DokuWikiNotice {
  code: 'dokuwiki_macro_dropped';
  name: string;
  path: string;
  line: number;
  fix: string;
}

/**
 * A DokuWiki page (a .txt file under data/pages/) as a doc: `======` to `==` headings (six `=` level 1),
 * a lone first level 1 the title; `**` `//` `__` `''` `<del>` marks; `[[ns:page#part|words]]` a link to
 * `./ns/page.json#part`, relative to the namespace of `options.page` (`ns:sub:name`); `[[https://x|w]]`
 * a web link; `{{ns:x.png?200|alt}}` an image with its width, never read; `<code lang>` code and
 * `<file lang name>` a figure of it; indented `*` `-` lists nested by indent; `^` `|` tables; `>`
 * quotes; `----` dividers; `~~macros~~` dropped. Never throws.
 */
export function fromDokuWiki(dokuwiki: string, limits?: Partial<ImportLimits>, options?: { page?: string }): {
  doc: { title?: string; blocks: Block[] };
  notices: (DokuWikiNotice | ImportWorkNotice)[];
};

/** A ((uuid)) ref fromOutliner kept as text (`id` the ref's), or the block properties it left out (`keys`). */
export type OutlinerNotice =
  | { code: 'outliner_ref_kept_as_text'; path: string; line: number; id: string; fix: string }
  | { code: 'outliner_properties_dropped'; path: string; line: number; keys: string[]; fix: string };
export const OUTLINER_REF_KEPT_AS_TEXT: 'outliner_ref_kept_as_text';
export const OUTLINER_PROPERTIES_DROPPED: 'outliner_properties_dropped';

/**
 * A Logseq or Roam page (Markdown written as one outline) as a doc: leading `key:: value` lines its
 * title, meta.tags (tags::), meta.aliases (alias::) and other meta; a `# ` or `heading::` bullet a
 * heading, its children its section; a top-level bullet a paragraph, its children a nested list;
 * a fenced bullet code; TODO and DONE bullets a checklist; `id::` a paragraph's or heading's id and
 * `((uuid))` a #link to it; `[[Page]]`, `#Page` and `#[[Long page]]` wikilinks and tags as readMarkdown
 * reads them; collapsed:: dropped. Notices also carry readMarkdown's, at the page's lines. Never throws.
 */
export function fromOutliner(text: string, limits?: Partial<ImportLimits>): {
  doc: { title?: string; meta?: Record<string, unknown>; blocks: Block[] };
  notices: (OutlinerNotice | ImportNotice)[];
};

/**
 * An OPML outline (Workflowy, Dynalist, OmniOutliner) as a doc: <head><title> its title, <dateCreated>
 * meta.date; outlines at the first two levels h2 and h3 when they have children, else list items;
 * deeper ones nested list items; _note a paragraph; type="link" a link; _status="checked" or a
 * complete attribute a checklist item; inline HTML in text as marks. Its parse and read draw on the
 * import's one meter. A root other than <opml> gives { doc: null, failure }. Never throws.
 */
export function fromOpml(text: string, limits?: Partial<ImportLimits>): {
  doc: { title?: string; meta?: Record<string, unknown>; blocks: Block[] } | null;
  notices: ({ code: 'nesting_flattened'; importer: 'opml'; path: string; line: number; fix: string } | ImportNotice)[];
  failure?: { kind: 'opml'; message: string };
};
export const OPML_NESTING_FLATTENED: 'nesting_flattened';

/**
 * A Quarto document (.qmd) as a doc: front matter title, author, date and lang its title and meta; each
 * ```{lang} cell a code block of that lang, its #| lines off its source: label its id, fig-cap or tbl-cap
 * its caption, echo: false a notice. A cell is never run. @sec-x and @fig-x references are #links to the
 * block with that id. The rest is readMarkdown's, on the import's one meter. Never throws.
 */
export function fromQuarto(text: string, limits?: Partial<ImportLimits>): {
  doc: { title?: string; meta?: Record<string, unknown>; blocks: Block[] };
  notices: (
    | { code: 'quarto_options_dropped'; path: string; line: number; keys: string[]; fix: string }
    | { code: 'quarto_echo_false'; path: string; line: number; fix: string }
    | ImportNotice
  )[];
};
export const QUARTO_OPTIONS_DROPPED: 'quarto_options_dropped';
export const QUARTO_ECHO_FALSE: 'quarto_echo_false';

/**
 * A DocBook 5 article, book, chapter or section as a doc: <info><title> its title, author and pubdate
 * meta.author and meta.date; sections and chapters headings by depth (h2 first), xml:id their id; para,
 * emphasis (role="strong" bold), literal and links (xlink:href, or linkend as a #link); lists, tables
 * (thead its head), programlisting and screen as code, note/tip/warning/caution/important as callouts,
 * figures as images (fileref kept as a relative address, never read), footnotes as markers and one
 * footnote block. Any other element keeps its words, one notice per name. A DOCTYPE is never read and
 * no entity but the five XML ones is expanded. Its parse and read draw on the import's one meter. Any
 * other root gives { doc: null, failure }. Never throws.
 */
export function fromDocBook(text: string, limits?: Partial<ImportLimits>): {
  doc: { title?: string; meta?: Record<string, unknown>; blocks: Block[] } | null;
  notices: (
    | { code: 'markup_kept_as_text'; importer: 'docbook'; path: string; line: number; element: string; fix: string }
    | { code: 'nesting_flattened'; importer: 'docbook'; path: string; line: number; fix: string }
    | { code: 'docbook_image_dropped' | 'docbook_doctype_ignored' | 'docbook_entity_kept'; path: string; line: number; fix: string }
    | ImportNotice
  )[];
  failure?: { kind: 'docbook'; message: string };
};

/** True when Markdown reads as an outliner page: a key:: value line leads it, or it opens with a bullet, more than half its lines are bullets and it has a key:: line, a ((ref)), a # heading bullet or a TODO/DONE. */
export function isOutliner(text: string): boolean;

/**
 * A plain .txt note as a doc: a line underlined with = (level 1) or - (level 2), the underline at least
 * half its width, a heading; `- `, `* `, `1. ` and `1) ` lines list items, one level nested by indent; a
 * block indented four spaces or a tab, outside a paragraph or list, code; the rest paragraphs split on
 * blank lines, soft wraps joined by a space. Marks and addresses stay text. Every line is charged to the
 * import's work meter; past its budget the rest is one plain paragraph and a notice. Never throws.
 */
export function fromPlainText(text: string, limits?: Partial<ImportLimits>): {
  doc: { blocks: Block[] };
  notices: ImportNotice[];
};

/**
 * An RTF file (WordPad, TextEdit, old Word) as a doc: \par paragraphs and \line breaks; \b, \i, \strike
 * and \ul marks; a paragraph in a style named heading 1 to 6, or at \outlinelevel 0 to 5, a heading;
 * \pntext and \listtext paragraphs list items; \trowd … \cell … \row table rows; a HYPERLINK field a link
 * (never fetched); \info's title and author the title and meta.author. \'hh text is read in the \ansicpg
 * code page, \uN with its \ucN fallback skipped. \pict and \object are left out with a notice; any other
 * group keeps its text. Every token is charged to the import's work meter. Never throws.
 */
export function fromRtf(text: string, limits?: Partial<ImportLimits> | WorkMeter): {
  doc: { title?: string; meta?: { author: string }; blocks: Block[] };
  notices: ({ code: 'rtf_object_skipped'; path: string; line: number; kind: 'pict' | 'object'; count: number } | ImportNotice)[];
};

/**
 * A BibTeX or BibLaTeX .bib file as a doc titled References: one paragraph per @entry, its id the citation key
 * (a key met again keeps its line, not the id), its words "Authors (year). Title. Venue." (past three authors the
 * first and "et al."), its doi and url as links, never fetched. @string macros and # joins are expanded, LaTeX
 * accents, escapes and braces decoded; @comment and @preamble are skipped. The paragraphs go by first author, then
 * year. Every character, macro and entry is charged to the import's work meter. Never throws.
 */
export function fromBibtex(text: string, limits?: Partial<ImportLimits> | WorkMeter): {
  doc: { title: 'References'; blocks: Block[] };
  notices: ImportWorkNotice[];
};

/**
 * A forum post in BBCode (phpBB, vBulletin, XenForo, Steam) as a doc, read whatever the tags' case: [h1] to [h3],
 * and a line all in [b] (in [size=N] or not), headings by size; [b] [i] [u] [s] [code] marks, [sup] and [sub] as
 * text marks; [url] links and [img] images, their addresses kept when safeUrl and safeImageUrl keep them, never
 * fetched; [list], [list=1] and [olist] with [*] items, nested; [quote="name"] a blockquote with the name as
 * cite; [code=lang] blocks; [table] with a first row of [th] as head; [spoiler] an expandable; [hr] a divider.
 * [color], [font], [size] and other tags are left out, their words kept, one notice per kind. Every tag and run of
 * text is charged to the import's work meter. Never throws.
 */
export function fromBBCode(text: string, limits?: Partial<ImportLimits> | WorkMeter): {
  doc: { blocks: Block[] };
  notices: ({ code: 'markup_kept_as_text'; importer: 'bbcode'; path: string; line: number; kind: string; count: number; fix: string } | ImportWorkNotice)[];
};

/**
 * Jira wiki markup, the text of a Jira issue or comment, as a doc: h1. to h6. headings; *b* _i_ -s- +u+ and
 * {{code}} marks, ^sup^ and ~sub~ as text marked sup or sub; [words|url] links when safeUrl keeps them; * and #
 * lists nested by repeat; ||head|| and |cell| tables; {code:lang} and {noformat} code; {quote} and bq.
 * blockquotes; {info} {tip} {note} {warning} and {panel:title=…} callouts; !url|alt=…! images, never fetched;
 * ---- dividers; \x escapes and &#n; references. Any other {macro} keeps its words with one notice per name.
 * Every line, inline run, cell and macro body is charged to the import's work meter. Never throws.
 */
export function fromJira(text: string, limits?: Partial<ImportLimits> | WorkMeter): {
  doc: { blocks: Block[] };
  notices: ({ code: 'markup_kept_as_text'; importer: 'jira'; path: string; line: number; macro: string; fix: string } | ImportWorkNotice)[];
};

/**
 * A Gemini capsule's page (gemtext, .gmi) as a doc: # ## ### headings, a # on the first line the title; => links,
 * a run right after a paragraph that holds each one's words in order put on those words, else a list of links,
 * an image address an image block; * lists, > quotes and ``` blocks as code, a one-word alt its lang. gemini://
 * and relative addresses kept as written (a .. path its words), any other kept when safeUrl keeps it; nothing
 * is fetched. Every line and link search is charged to the import's work meter. Never throws.
 */
export function fromGemtext(text: string, limits?: Partial<ImportLimits> | WorkMeter): {
  doc: { title?: string; blocks: Block[] };
  notices: ImportWorkNotice[];
};

/**
 * A Zim desktop wiki page (a notebook's .txt led by Content-Type: text/x-zim-wiki) as a doc: its Creation-Date header
 * meta.date, ====== to == headings (the first level 1 the title), marks, [[Page:Sub|words]] and [[+Child]] links to the
 * docs beside it (`page`, the page's file name, holds its children), {{./image.png?width=200}} images never read, lists
 * nested by tab and [ ] [*] [x] [>] checklists, ''' and {{{code: objects as code, tab-indented runs as quotes, @tags as
 * tags and meta.tags. Every line and inline run is charged to the import's work meter. Never throws.
 */
export function fromZim(text: string, limits?: Partial<ImportLimits> | WorkMeter, options?: { page?: string }): {
  doc: { title?: string; meta?: { date?: string; tags?: string[] }; blocks: Block[] };
  notices: ({ code: 'markup_kept_as_text'; importer: 'zim'; path: string; line: number; kind: string; fix: string } | ImportWorkNotice)[];
};

/**
 * A Typst document as a doc, read and never run: = headings with their <label> ids, marks, links, lists and
 * ☐ ☒ checklists, term lists and #table as tables, raw blocks as code, maths as its Typst source, figures,
 * footnotes, and #set document's title and author. Other code keeps the words of its content with a notice per
 * kind; #include and #import read no file. All the work is charged to the import's work meter. Never fetches.
 */
export function fromTypst(text: string, limits?: Partial<ImportLimits> | WorkMeter): {
  doc: { title?: string; meta?: { author?: string | string[]; lang?: string }; blocks: Block[] };
  notices: ({ code: 'typst_code_not_run' | 'typst_math_kept' | 'typst_image_dropped'; path: string; line: number; kind?: string; src?: string; fix: string } | ImportWorkNotice)[];
};

/**
 * A DITA topic, concept, task or reference as a doc: <title> the title, xml:lang and <prolog>'s author,
 * created and last revised dates the meta (lang, author, date, modified); shortdesc and p paragraphs;
 * section, example and a nested topic headings one level down (h2 first), their id kept; ul, ol, sl, dl
 * and steps (cmd then info) lists; note type a callout of its tone; codeblock code (outputclass language-x
 * its language); simpletable and CALS tables, the thead row the head; xref and link links (#topic/id as
 * #id, file.dita#id as ./file.dita#id); image an image kept only as a web address or a relative one inside
 * the folder, never read; b, i, codeph and uicontrol marks; fn footnotes. A conref is never resolved and no
 * entity but the five XML ones is expanded, one notice each. Its parse and read draw on the import's one
 * meter. Any other root gives { doc: null, failure }. Never throws.
 */
export function fromDita(text: string, limits?: Partial<ImportLimits> | WorkMeter): {
  doc: { title?: string; meta?: Record<string, unknown>; blocks: Block[] } | null;
  notices: (
    | { code: 'markup_kept_as_text'; importer: 'dita'; path: string; line: number; element: string; fix: string }
    | { code: 'nesting_flattened'; importer: 'dita'; path: string; line: number; fix: string }
    | { code: 'dita_conref_kept'; path: string; line: number; ref: string; count: number; fix: string }
    | { code: 'dita_image_dropped' | 'dita_entity_kept'; path: string; line: number; fix: string }
    | ImportNotice
  )[];
  failure?: { kind: 'dita'; message: string };
};

/**
 * An Obsidian JSON Canvas (.canvas) as a doc: each group a heading over the nodes whose box lies inside it (a
 * group inside one a level down), nodes top to bottom then left to right, text nodes read as Markdown, file
 * nodes links (a .md or .canvas as its .json; an image an image block), link nodes links, and the edges a last
 * Connections list. All the work is charged to the import's work meter. Reads no file and never fetches.
 * Text that is not JSON Canvas gives a usage failure and no doc.
 */
export function fromCanvas(text: string, limits?: Partial<ImportLimits> | WorkMeter, options?: { title?: string }): {
  doc: { title?: string; blocks: Block[] } | null;
  notices: (ImportNotice | ImportWorkNotice)[];
  failure?: { kind: 'usage'; message: string };
};

/**
 * The import's limits, counted from the text before it parses: `budget` for the work (each
 * line (depth + 1) × (2 + its UTF-8 bytes)), `lineBytes` for one line (null until the shared
 * pack sets it), and the notice it gives past either.
 */
export interface ImportLimits {
  readonly budget: number;
  readonly lineBytes: number | null;
  readonly notice: 'import_work_spent';
}
export const IMPORT_WORK: ImportLimits;

/**
 * The work meter one import draws from (import-work.js): `spend(n)` adds n and says whether the work is
 * still within `limits.budget`. A caller that reads a container (a TextBundle) charges its own passes
 * here and hands the meter to readMarkdown, so the import as a whole stays within one budget.
 */
export interface WorkMeter {
  readonly limits: ImportLimits;
  readonly spent: number;
  spend(n: number): boolean;
  readonly over: boolean;
}
/** The meter for one import from `limits` merged over IMPORT_WORK (`limits` itself when it is a meter); never throws. */
export function meterFor(limits?: Partial<ImportLimits> | WorkMeter): WorkMeter;

/** The callout tone of the emoji at the head of `value` (a small table, else info) and the words after it, as Notion's <aside> callouts are read. */
export function asideTone(value: string): { tone: 'info' | 'success' | 'warning' | 'danger'; rest: string };

/**
 * The most 'line' run notices a text gets (import-work.js gives the value and its reason). Past
 * them, one LineNoticesCappedNotice stands for every later run.
 */
export const MAX_LINE_NOTICES: number;

/** The code of the notice that stands for every run of cut lines past MAX_LINE_NOTICES. */
export const LINE_NOTICES_CAPPED: 'import_line_notices_capped';

/** The code of the notice for a list item split at text after its nested list. */
export const LIST_ITEM_SPLIT: 'list_item_split';

/** The code of the notice that the import fell back to keeping the whole text as one code block. */
export const IMPORT_FELL_BACK: 'import_fell_back';

/**
 * A note from the import: text it kept as plain text, by `rule` ('budget': every line from
 * `line` on; 'line': each line past lineBytes; 'net': markdown-it's own count passed the
 * budget where the text's count said it would not, so the deep text from `line` on was kept,
 * a sign the text's count is wrong and a bug to report), the first such paragraph at `path`.
 * At most one each for 'budget' and 'net'; one 'line' notice per run of cut lines (consecutive
 * line numbers; any line not cut ends a run), at its first line's paragraph, for the first
 * MAX_LINE_NOTICES runs; then one LineNoticesCappedNotice. `line` counts from 1; `lines` is how
 * many lines were kept as text, from `line` on.
 */
export interface ImportWorkNotice {
  code: 'import_work_spent';
  rule: 'budget' | 'line' | 'net';
  path: string;
  line: number;
  lines: number;
}

/**
 * The last line notice, past MAX_LINE_NOTICES runs: it stands for every later run of cut lines.
 * `path` is the paragraph of its first cut line, `line` that line (from 1), and `lines` the length
 * of its range up to the last cut line it stands for: as in every notice, `line` to
 * `line + lines - 1` is what it covers. `runs` and `cut` are the runs and cut lines inside. So the
 * line notices are at most MAX_LINE_NOTICES + 1, and the run notices' `lines` plus its `cut` add
 * up to every cut line.
 */
export interface LineNoticesCappedNotice {
  code: 'import_line_notices_capped';
  rule: 'line';
  path: string;
  line: number;
  lines: number;
  runs: number;
  cut: number;
}

/**
 * A note from the import: text after a list item's nested list became the new item at `path`,
 * the next at the same level (in an ordered list, the next number). `line` is the first source
 * line of that text, from 1, and `lines` how many lines it spans.
 */
export interface ListItemSplitNotice {
  code: 'list_item_split';
  path: string;
  line: number;
  lines: number;
}

/**
 * A note from the import: reading the text failed, so the whole text was kept as one code
 * block at `path` (`/blocks` when the text is blank and nothing was kept), every line of it:
 * `line` is 1 and `lines` how many lines the text has. A bug to report.
 */
export interface ImportFallbackNotice {
  code: 'import_fell_back';
  path: string;
  line: number;
  lines: number;
}

/** The code of the notice for a value a fence's block lost when its old names folded into their current names. */
export const OLD_NAME_DROPPED: 'old_name_dropped';

/**
 * A note from the import: a ```portabledoc fence's block held a field under two names with
 * different values, and the import kept the one every reader picks (the current name, when it
 * holds a value) under the current name. `path` is the dropped key's, `name` that key, `current`
 * the field's current name and `fix` the fix, `write <current>`. `line` is the fence's first
 * source line, from 1, and `lines` how many lines the fence spans.
 */
export interface OldNameDroppedNotice {
  code: 'old_name_dropped';
  path: string;
  line: number;
  lines: number;
  name: string;
  current: string;
  fix: string;
}

/** The code of the notice for a block that keeps, as text, levels nested past the import's limits. */
export const NESTING_KEPT_AS_TEXT: 'nesting_kept_as_text';

/**
 * A note from the import: the block at `path` keeps as text, every word, levels nested past the
 * import's limits: blocks deeper than validate's MAX_DEPTH (a list in its deepest item, or a
 * callout's body), or marks inside marks past validate's MAX_VALUE_DEPTH (1000 value levels, two
 * a mark). `line` is the block's first source line, from 1, and `lines` how many lines it spans.
 */
export interface NestingKeptAsTextNotice {
  code: 'nesting_kept_as_text';
  path: string;
  line: number;
  lines: number;
}

/**
 * The code of the notice for each reason a ```portabledoc fence stays code or text, and its fix:
 * not JSON, not 1 to 50 blocks, nested too deep (as written, or where its blocks would sit), a
 * block type a fence may not hold, an address import does not allow, blocks validate refuses, a
 * block id an earlier fence uses, or a place that holds no blocks (a quote, or text read flat).
 */
export const FENCE_KEPT_AS_CODE: {
  readonly json: { readonly code: 'fence_not_json'; readonly fix: string };
  readonly count: { readonly code: 'fence_block_count'; readonly fix: string };
  readonly depth: { readonly code: 'fence_too_deep'; readonly fix: string };
  readonly type: { readonly code: 'fence_block_type'; readonly fix: string };
  readonly address: { readonly code: 'fence_unsafe_address'; readonly fix: string };
  readonly invalid: { readonly code: 'fence_invalid'; readonly fix: string };
  readonly id: { readonly code: 'fence_id_used'; readonly fix: string };
  readonly place: { readonly code: 'fence_place'; readonly fix: string };
};

/**
 * A note from the import: a ```portabledoc fence was not spliced. At block level it stays the code
 * block at `path`; in a list item or a quote it is inline code in the block at `path`, and in text
 * read flat it is part of that block's text. `code` names why (FENCE_KEPT_AS_CODE) and `fix` what
 * to change. `line` is the fence's first source line, from 1, and `lines` how many lines it spans.
 */
export interface FenceKeptAsCodeNotice {
  code: (typeof FENCE_KEPT_AS_CODE)[keyof typeof FENCE_KEPT_AS_CODE]['code'];
  path: string;
  line: number;
  lines: number;
  fix: string;
}

/** The code of the notice that a raw HTML <table> in the Markdown is kept as its words. */
export const HTML_TABLE_KEPT_AS_TEXT: 'html_table_kept_as_text';
/** The code of the notice that a raw HTML <table> had colspan or rowspan cells spread over empty cells, not kept as spans. */
export const HTML_TABLE_SPANS_SPREAD: 'html_table_spans_spread';

/**
 * A raw HTML <table> kept as its words, as before: `why` names what a table block cannot hold.
 * `path` is the paragraph that keeps them; `line` its first source line, from 1, and `lines` how many.
 */
export interface HtmlTableKeptAsTextNotice {
  code: 'html_table_kept_as_text';
  path: string;
  line: number;
  lines: number;
  why: 'nested_table' | 'list' | 'block' | 'text_outside_cells' | 'too_big';
}

/** A raw HTML <table> read as the table at `path`, with colspan or rowspan cells that could not be kept as body spans spread over empty cells. */
export interface HtmlTableSpansSpreadNotice {
  code: 'html_table_spans_spread';
  path: string;
  line: number;
  lines: number;
}

/** The code of the notice that a raw HTML <iframe> is kept as before, not embedded: its src is no YouTube or Vimeo player. */
export const IFRAME_NOT_EMBEDDED: 'iframe_not_embedded';

/** A raw HTML <iframe> kept as before, not embedded: `host` is its src's host. `path` is where it sat. */
export interface IframeNotEmbeddedNotice {
  code: 'iframe_not_embedded';
  path: string;
  line: number;
  lines: number;
  host: string;
}

/** The code of the notice that a paragraph of one Hugo shortcode the import does not read is kept as written. */
export const SHORTCODE_KEPT_AS_TEXT: 'shortcode_kept_as_text';

/** A paragraph of one Hugo shortcode kept as written at `path`: `name` is the shortcode's name. */
export interface ShortcodeKeptAsTextNotice {
  code: 'shortcode_kept_as_text';
  path: string;
  line: number;
  lines: number;
  name: string;
}

/** The code of the notice that a Hugo shortcode was read without some of its arguments: no block field holds them. */
export const SHORTCODE_OPTIONS_DROPPED: 'shortcode_options_dropped';

/** A Hugo shortcode read as the block at `path` without `options`, its dropped arguments as written. */
export interface ShortcodeOptionsDroppedNotice {
  code: 'shortcode_options_dropped';
  path: string;
  line: number;
  lines: number;
  name: string;
  options: string;
}

/** The code of the notice that a paragraph's or heading's trailing ` ^name` names an id an earlier block has: it stays text. */
export const BLOCK_ID_USED: 'block_id_used';

/** A trailing Obsidian ` ^name` kept as text: `id` is the name an earlier block has. */
export interface BlockIdUsedNotice {
  code: 'block_id_used';
  path: string;
  line: number;
  lines: number;
  id: string;
}

/** The code of the one notice that the import dropped Obsidian %%comments%%. */
export const COMMENTS_DROPPED: 'comments_dropped';

/** Obsidian %%comments%% dropped: `count` of them, in `line` to `line + lines - 1`. `path` is '/blocks'. */
export interface CommentsDroppedNotice {
  code: 'comments_dropped';
  path: string;
  line: number;
  lines: number;
  count: number;
}

/** The code of the notice that a Jekyll or GitBook Liquid tag the import does not read is kept as written. */
export const LIQUID_TAG_KEPT_AS_TEXT: 'liquid_tag_kept_as_text';

/** Liquid tags kept as written, one notice per tag `name` (its end tag counts as it), at its first `line`. `path` is '/blocks'. */
export interface LiquidTagKeptAsTextNotice {
  code: 'liquid_tag_kept_as_text';
  path: string;
  line: number;
  lines: number;
  name: string;
}

/** The code of the notice that a MyST directive the import does not read kept its content as a code block. */
export const MYST_DIRECTIVE_KEPT_AS_CODE: 'myst_directive_kept_as_code';
/** The code of the notice that a MyST {include} or {literalinclude} was not followed: its lines stay as text. */
export const MYST_INCLUDE_NOT_FOLLOWED: 'include_not_followed';
/** The code of the notice that a MyST {toctree} became a toc block of the doc's own headings, its entries left out. */
export const MYST_TOCTREE_PLACEHOLDER: 'myst_toctree_placeholder';

/** A MyST directive read with a notice, one per directive `name`, at its first `line`; `lines` its lines. `path` is '/blocks'. A toctree's names how many `entries` it left out. */
export interface MystDirectiveNotice {
  code: 'myst_directive_kept_as_code' | 'include_not_followed' | 'myst_toctree_placeholder';
  /** On include_not_followed, a code other importers share (notice-codes.js). */
  importer?: 'myst';
  path: string;
  line: number;
  lines: number;
  name: string;
  entries?: number;
}

/** The code of the notice that a Pandoc fenced div whose classes name no callout tone kept its content as blocks. */
export const PANDOC_DIV_UNWRAPPED: 'pandoc_div_unwrapped';

/** A Pandoc fenced div unwrapped: its content kept as blocks, its fences gone; `line` to `line + lines - 1` are its lines and `classes` its classes. `path` is '/blocks'. */
export interface PandocDivUnwrappedNotice {
  code: 'pandoc_div_unwrapped';
  path: string;
  line: number;
  lines: number;
  classes: string[];
}

/** The code of the one notice that Pandoc citations are kept as inline code. */
export const PANDOC_CITATIONS_KEPT: 'pandoc_citations_kept';

/** Pandoc citations ([@key], [-@key]) kept as inline code as written: every cited key in `keys`, from the first `line` with one. `path` is '/blocks'. */
export interface PandocCitationsKeptNotice {
  code: 'pandoc_citations_kept';
  path: string;
  line: number;
  lines: number;
  keys: string[];
}

export type ImportNotice = ImportWorkNotice | LineNoticesCappedNotice | ListItemSplitNotice | ImportFallbackNotice | OldNameDroppedNotice | NestingKeptAsTextNotice | FenceKeptAsCodeNotice | HtmlTableKeptAsTextNotice | HtmlTableSpansSpreadNotice | IframeNotEmbeddedNotice | ShortcodeKeptAsTextNotice | ShortcodeOptionsDroppedNotice | BlockIdUsedNotice | CommentsDroppedNotice | LiquidTagKeptAsTextNotice | MystDirectiveNotice | PandocDivUnwrappedNotice | PandocCitationsKeptNotice;

/**
 * fromMarkdown, with what it noticed: { blocks, notices, work }. `work` is the import's count
 * from the text. `notices` says what a limit cut and each list item split off, by kind: the
 * `budget` and `line` notices (LineNoticesCappedNotice among them), then the splits, a fence's dropped old names
 * (`old_name_dropped`), each fence kept as code or text (FENCE_KEPT_AS_CODE) and each block that
 * keeps nesting as text (`nesting_kept_as_text`) in source order, then a `net` one; it is empty
 * when none happened. When the import falls back to one code block, its one notice is
 * `import_fell_back`. `limits` are merged over IMPORT_WORK, so each one left out keeps its default.
 * Text that opens with front matter (`---` lines, or Hugo's `+++` TOML or JSON) also gives `front`: when each key is plain text,
 * it (or a list of plain strings) is left out of the blocks and `keys` holds them; else `keys` is null and it reads as Markdown.
 * Inline HTML in a paragraph or cell reads as its Markdown form: <a href> a link (its href kept only
 * when safe, as a Markdown link's), <b>/<strong> strong, <i>/<em> em, <del>/<s>/<strike>
 * strikethrough, <code> code, each paired with its close by depth within the inline run; a tag never
 * closed there is dropped and its words kept. An HTML block reads as its visible text. Never throws.
 */
export function readMarkdown(
  markdown: string,
  limits?: Partial<ImportLimits>,
): { blocks: Block[]; notices: ImportNotice[]; work: number; front?: { lines: number; keys: Record<string, string | string[]> | null } };

/** What readMdx left out or kept as text: import and export lines, a component's tags, an {expression}. */
export type MdxNotice =
  | { code: 'mdx_esm_dropped'; path: '/blocks'; line: number; count: number }
  | { code: 'mdx_component_kept_as_text'; path: '/blocks'; line: number; name: string }
  | { code: 'mdx_expression_kept_as_code'; path: '/blocks'; line: number; count: number };
export const MDX_ESM_DROPPED: 'mdx_esm_dropped';
export const MDX_COMPONENT_KEPT_AS_TEXT: 'mdx_component_kept_as_text';
export const MDX_EXPRESSION_KEPT_AS_CODE: 'mdx_expression_kept_as_code';

/**
 * MDX (Markdown with JSX) as readMarkdown reads Markdown: top-level import and export lines left
 * out, <Tabs>/<TabItem> a tabs block, <Admonition> a callout, {/* comments *\/} left out, any other
 * component's tags left out and its children kept, an {expression} kept as inline code. Nothing
 * changes in a code fence. Its notices come first; each line is a line of the MDX. Never throws.
 */
export function readMdx(
  mdx: string,
  limits?: Partial<ImportLimits>,
): { blocks: Block[]; notices: (MdxNotice | ImportNotice)[]; work: number; front?: { lines: number; keys: Record<string, string | string[]> | null } };

/**
 * The doc with its title and meta in the one shape every importer gives: title trimmed, meta.lang a
 * BCP 47 tag (Norwegian as nb), meta.author a string or list, meta.date ISO 8601 when it reads as a
 * date (2 December 2026 as 2026-12-02), else as written, meta.tags a list; language, locale and
 * dc:language as lang, authors and creator as author, keywords and tag as tags, revdate as date.
 * Any other meta key stays as it was.
 */
export function importMeta<T extends { title?: unknown; meta?: unknown }>(doc: T): T;

/** An HTML page's head as raw meta for importMeta: <html lang>, and author, date and keywords meta tags. */
export function htmlMeta(html: string): { lang?: string; author?: string; date?: string; tags?: string };
