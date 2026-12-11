# @portable-doc/text

A PortableDoc document as Markdown or as plain text: for LLM prompts, the
plain-text part of an email, search indexes, readable diffs and terminals.
And back: GFM Markdown as PortableDoc blocks. Every block type in
[`spec/blocks.schema.json`](../../spec/blocks.schema.json) has a handler,
aliases included. Plain JavaScript. `fromMarkdown` uses [markdown-it](https://github.com/markdown-it/markdown-it)
15.0.3 (MIT, pinned) and [`@portable-doc/validate`](../validate/CODES.md).
`toMarkdown` and `toPlainText` stop at validate's depth limits (`MAX_DEPTH`,
`MAX_VALUE_DEPTH`), and their round-trip mode reads its own output back
through `fromMarkdown`, so it uses markdown-it too.

Not yet on npm. Inside this repo it is the `@portable-doc/text` workspace.

```js
import { toMarkdown, toPlainText } from '@portable-doc/text';

const doc = { blocks: [
  { type: 'heading', level: 2, text: 'Release notes' },
  { type: 'paragraph', content: [
    { type: 'text', value: 'Read ' },
    { type: 'text', value: 'the docs', marks: [{ type: 'link', href: 'https://example.com' }] },
  ] },
] };

toMarkdown(doc);  // '## Release notes\n\nRead [the docs](https://example.com)\n'
toPlainText(doc); // 'Release notes\n\nRead the docs (https://example.com)\n'
```

Both take the blocks array itself or `{ blocks: [...] }`. The option
`embeds` maps an `embed` block's `target` to the document shown in its place.
An embed inside its own document, or past the first 100 in one render, shows
its target instead: a web address (a video, a map, a form) as a link to it, any
other target (a doc's name, javascript:, data:, file:) as its words.

`toMarkdown` has two modes:

- **Readable**, the default, writes Markdown for people and reads one way.
- **Round trip**, `toMarkdown(doc, { mode: 'round-trip' })`, returns
  `{ markdown, lost }`. Every block import accepts comes back the same, and the
  rest are written readably and reported in `lost`. The types it keeps are
  listed under [Round trip](#round-trip). A doc's string title and meta (meta
  also lists of strings, `true`, `false` and numbers) open it as front matter (`---` lines, or
  Hugo's `+++` TOML or JSON when meta `frontMatterForm` names it), which `readMarkdown`, `fromMarkdown` and
  `portable-doc import` leave out of the blocks; a value it cannot write so is
  in `lost` with reason `front_matter`.

## The rules

- **Output.** Blocks are separated by one blank line. The result ends with
  exactly one newline, or is `''` when nothing shows. Same input, same output.
- **Markdown** is CommonMark with GFM tables, task lists (`- [x]`) and
  strikethrough. A line break inside a table cell is written `<br>`, which
  GFM shows as a break and import reads back as one. Headings keep their
  level (1 to 6), code is fenced with the first word of its language (an
  empty code block is an empty fence), quotes and callouts are `>` blocks,
  math is its TeX in a ` ```math ` fence or a `` $`…`$ `` span (import reads
  both back as equations), images are
  Markdown images with their alt text, dividers `---`.
- **Outline.** Every text writer keeps the doc's headings in order, the ones in
  a tab, a callout or an expandable too: a tab is its label in bold over its
  blocks, so a heading in it stays a heading. Where a format cannot say a
  heading or its level (plain text, a man page's two, a heading inside an Org
  or AsciiDoc block, an rst rubric), `writers-keep-headings.test.mjs` says why.
- **Number columns.** A table column of type `num` or `delta` (from `cols`
  or `columns`) is right-aligned, as the renderer shows it: `---:` under its
  head in Markdown, its cells padded on the left in plain text.
- **Plain text** has no markup. Links read "text (url)", once; a link whose
  text is its URL, or that points inside the page (`#…`), shows the text only,
  and so does a `mailto:` or `tel:` link whose text is its address.
  Lists use `- ` and `1. `, tables are space-aligned columns under a dashed
  rule (a column's width counts terminal cells per grapheme, so an accent or
  emoji sequence is one character; a wide CJK character, fullwidth form or
  picture emoji takes two cells; a line break inside a cell is a space),
  quotes sit in “…”
  with "— cite" below, a divider is `§`.
  `toPlainText(doc, { width: 72 })` wraps paragraphs, list items (hanging under
  the marker), quotes and callouts at that many terminal cells (20 to 1000, else
  a TypeError), breaking only at spaces, so a long word or URL stays whole;
  tables, code and diffs are never wrapped.
  `toMarkdown(doc, { width: 80 })` wraps Markdown's paragraphs, list items and
  quotes the same way, so a file kept in git changes by lines: a break never
  falls inside a link's text or a code span, nor before a word that would open
  a block (`#`, `>`, `-`, `1.`); headings, tables and code are never wrapped,
  and round-trip mode refuses a width.
  `toMarkdown(doc, { headingOffset: 1 })` writes each heading one level deeper
  (`#` as `##`, capped at `######`), so a doc nests under a page's own title;
  0 to 5, else a TypeError, and round-trip mode refuses an offset.
  `toMarkdown(doc, { headingIds: true })` ends each heading line with
  `{#install}`, the anchor the React renderer's `headingIds` gives it, so a
  Hugo, Pandoc or kramdown page keeps its links; a boolean, and round-trip
  mode refuses it.
  `toMarkdown(doc, { frontMatter: true })` opens readable Markdown with the
  doc's title and string meta as a `---` block, as round-trip mode writes it,
  for a Hugo, Jekyll or Astro page; a value it cannot write is left out. A
  boolean; plain text ignores it, and round-trip mode always writes it.
  `toMarkdown(doc, { links: 'reference' })` writes `[the docs][1]` in the text
  and `[1]: https://example.com` under it, one number per address, so a long
  doc reads cleanly in a terminal; images stay inline. `'inline'` is the
  default; any other value is a TypeError, and round-trip mode refuses it.
  `toPlainText(doc, { links: 'notes' })` writes `Read the docs [1]` in the text
  and `[1] https://example.com` under it, one number per address in order of
  first use, as plain-text email keeps lines short; an in-page (`#…`) link
  stays its text. Each writer ignores the other's value (`'notes'`,
  `'reference'`), so one options object serves both.
  `{ images: 'alt' }` writes each image as its alt text alone, with no address,
  for a model prompt or a plain email, and `'none'` leaves it out (a figure
  keeps its caption), in both writers; a field-image block writes its label
  alone under `'alt'` and nothing under `'none'`. `'inline'` is the default; any other
  value is a TypeError, and round-trip mode refuses all but `'inline'`.
  `toMarkdown(doc, { style: { bullet: '*', emphasis: '_', heading: 'setext' } })`
  writes a repo's own Markdown lint style: bullet `-`, `*` or `+`; emphasis `*`
  or `_`; strong `**` or `__`; heading `atx` or `setext` (levels 1 and 2
  underlined); fence three backticks or `~~~`, longer than any run of it in
  the code; orderedNumbering `increment` or `one` (`1.` for every item). A key left
  out keeps today's marker, and every style reads back as the same blocks.
  `toMarkdown(doc, { callouts: 'github' })` writes each callout as a GitHub
  alert, `> [!WARNING]` alone on its first line (info, neutral and peace are
  `[!NOTE]`, success `[!TIP]`, danger and loss `[!CAUTION]`), its title in bold,
  then its text and body, so GitHub draws a colored box, and `fromMarkdown`
  reads it back with its tone, title, text and body. `'label'` (the
  default) writes `> **Warning:** text`, and a titled callout
  `> **Warning — Title:** text`: every text writer leads a callout with its
  tone's label from one table (`callout-tone.js`), an alias (`warn`, `tip`,
  `caution`, `error`, `note`, `important`) as its tone, then its title. Any
  other value is a TypeError, and
  round-trip mode refuses all but `'label'`. `{ callouts: 'mkdocs' }` writes
  MkDocs Material admonitions, `!!! note "Title"` (`???` folded, `???+` open)
  with the text and body four spaces in, and tabs and code tabs as
  `=== "Label"` content tabs; `'docusaurus'` writes `:::note[Title]` ... `:::`
  (more colons outside an inner one) and tabs as `<Tabs><TabItem>` MDX, the
  page opening with their two imports. Info, neutral and peace are `note`,
  success `tip`, warning `warning`, danger and loss `danger`; `fromMarkdown`
  reads the MkDocs form back as the same callouts and tabs.
  `toMarkdown(doc, { flavor: 'hugo' })` writes a Hugo page: the title and meta
  as `+++` TOML front matter (`frontMatter: 'yaml'` for `---`, `false` for
  none), a figure of an image as `{{< figure src alt caption width >}}`, a
  YouTube or Vimeo video or embed as `{{< youtube id >}}` or
  `{{< vimeo id >}}`, a callout as `{{< notice warning "Title" >}}` ...
  `{{< /notice >}}` (`hugoNotice` names `alert`, `hint`, `admonition` or
  `callout` instead), code with a filename as
  `{{< highlight js "title=a.js" >}}` when `hugoHighlight: true`, and a link to
  `./x.json` as `{{< ref "x.md" >}}`. `fromMarkdown` reads it back as the same
  blocks, a video as its player's embed. It takes no `callouts`, and
  round-trip mode refuses it.
  `toMarkdown(doc, { flavor: 'obsidian' })` writes an Obsidian note, so a vault
  imported and written back is a vault again: a callout as `> [!tip]- Title`
  (`-` folded, `+` foldable), a link to `./x.json#a` as `[[x#a]]` or
  `[[x|words]]`, a vault image or video as `![[img.png|300]]`, a note embed as
  `![[Note]]`, an equation as `$$ … $$` or `$tex$`, footnotes as `[^1]` and
  `[^1]: text`, and the id of a paragraph or list item as a trailing `^id`
  when a link in the doc names it, or `linkedIds` (the ids other notes link
  to) does; `blockIds: 'all'` writes every id. `fromMarkdown` reads each back,
  `$$ … $$` as a display equation. It takes no `callouts`, and round-trip mode
  refuses it.
  `toMarkdown(doc, { flavor: 'myst' })` writes MyST for Jupyter Book and Sphinx:
  a callout as a `{note}`, `{tip}`, `{warning}` or `{danger}` directive (titled,
  `{admonition} Title` with `:class:`), code with a filename as
  `{code-block} js` with `:caption: a.js`, a figure of an image as
  `{figure} src` with `:alt:` and its caption, an equation as a `{math}`
  directive or role, a heading's id as an `(id)=` target above it, a link to it
  as a `{ref}` role and a link to `./x.json` as a `{doc}` role. Each fence is
  longer than any inside it, and the doc's words never become a role, maths, a
  target or a directive's options. `fromMarkdown` reads each back. It takes no
  `callouts`, and round-trip mode refuses it.
  `toMarkdown(doc, { flavor: 'jekyll' })` writes a Jekyll page for Just the
  Docs, Minimal Mistakes or GitHub Pages: `---` YAML front matter with the
  title, a layout (`jekyllLayout`, else the meta's, else `page`) and the meta
  (`frontMatter: false` for none), a callout as a quote, its title a bold first
  line, followed by `{: .note }`, `{: .warning }`, `{: .important }` (danger,
  loss) or `{: .highlight }` (success), code with a filename as its bold name
  and `{% highlight js %}` ... `{% endhighlight %}`, and a heading's id as
  `{: #id }` on the line under it. Each `{{` and `{%` in the doc's own text,
  code too, is wrapped in `{% raw %}`, so Liquid runs none of it, and words
  kramdown would read as a table, maths or an attribute list are escaped.
  `fromMarkdown` reads the callouts, code and ids back. It takes no
  `callouts`, and round-trip mode refuses it.
  `toMarkdown(doc, { flavor: 'gitlab' })` writes GitLab Flavored Markdown: a
  toc block as `[[_TOC_]]`, a callout as `> [!note] Title` (`tip`,
  `important`, `caution` or `warning` by tone), an equation as a `$`-wrapped
  code span or a `math` fence, and an expandable as `<details><summary>` with
  its body as Markdown inside. The summary is HTML-escaped, and `$`,
  `::include` and a line opening with `;;;` or `+++` in the doc's words are
  escaped. `fromMarkdown` reads the callout, maths and expandable back. It
  takes no `callouts`, and round-trip mode refuses it.
  `toMarkdown(doc, { flavor: 'notion' })` writes Markdown that pastes into
  Notion as blocks: a callout as a quote led by its tone's emoji and title,
  `> 💡 **Title**` (✅ success, ⚠️ warning, 🛑 danger), an expandable as a
  `- ▸ summary` toggle with its body indented under it, and an equation as
  `$$` lines or `$tex$`. Checklists, code with its language, headings and
  tables are Markdown's own, and footnotes numbered text at the end. `$` and
  a `▸` opening a line in the doc's words are escaped. A body that opens with
  anything but a bullet list is set off from its toggle line by a blank line.
  `fromMarkdown` reads the callouts and expandables back. It takes no
  `callouts`, and round-trip mode refuses it.
  `{ section: 'install' }` writes only the top-level heading with id `install`
  (else with that anchor, as `headingIds` writes it, `#install` too, else the
  top-level heading `/blocks/<n>` points at) and the blocks under it, up
  to the next heading of the same or a higher level, as the React renderer's
  `section` option cuts it, in both writers; no such heading writes `''`. With
  `headingIds` its headings keep the anchors the whole doc gives them. A
  string, else a TypeError, and round-trip mode refuses it.
  `{ baseUrl: 'https://docs.example.com/guide/' }` writes each relative address
  (`./setup.json`, `../faq.json`, `/img/a.png`, `?tab=2`) as the full address
  `new URL(address, baseUrl)` gives, in links, images, actions, cards, video,
  reference links and link notes, in both writers, so Markdown pasted into
  another site or text sent by email still links; `#…` anchors and full
  addresses stay as written. An absolute http or https address, else a
  TypeError, and round-trip mode refuses it.
  `{ resolveWikilink: (target) => address }` (Markdown) writes each
  `[[target]]` it gives an address as `[words](address)`, so a site follows
  it; one it gives `null` stays `[[target]]`. A function, else a TypeError,
  and round-trip mode refuses it.
- **Escaping.** In Markdown, prose is escaped so it cannot turn into markup:
  backslash, backtick, `*`, `[`, `]`, `~` and `_` (outside a word) anywhere,
  `<` before a tag, `&` before an entity, and `#`, `>`, `-`, `+`, `1.`, `1)`,
  `===` or a table delimiter row at the start of a line. A `//` before a
  letter or digit, and not after one (nor after `_`, `:` or `/`), is written
  `/\/`, so a reader that links bare URLs cannot link it. A `!` right before a link
  is written `\!`, so `![` cannot open an image. A table cell's `|` is
  escaped, and so are `&` and backslash in a link URL. Plain text is never
  escaped.
- **Old names.** A field may still be stored under an old name: a heading's
  `text` for `content`, a code block's `code`, `content` or `text` for `value`,
  a table's `header` for `head`, and the other rows of the one alias table in
  `alias-table.js` (the pack's `spec/read-aliases.json`, until it is synced
  here). Every renderer reads such a field through that table, by one rule,
  written here from `alias-table.js` by `scripts/write-readme.mjs` at the
  repository root:
  <!-- alias-rule:start -->
  For each field, read the names in order: the current name first, then the old names in table order. Skip a name that is missing, null, or holds the wrong type. Where the row's column 'a whitespace-only value under the current name wins' says yes, take the first remaining name whose value holds any character, whitespace included. Where it says no, take the first remaining name whose value holds a non-whitespace character, else the first that holds any character. If none does, take the first remaining name as stored. If no name remains, the field is empty. A string holds the characters it has; a non-empty array, a number or a non-empty object holds a non-whitespace character.
  <!-- alias-rule:end -->
  A name's type is the one the schema gives it; a field the schema types as
  text reads a string or a finite number. The column is yes for a text leaf,
  an inline code node, a code tab, a table column's label and a task
  criterion. A table's `cols` gives only each column's type, beside or in
  place of `columns`.
- **Links.** Only the schemes the renderer allows become links: `http`,
  `https`, `mailto`, `tel`, a root-relative `/path` (not `//host`), and `#`,
  `?`, `./`, `../`. Any other link (`javascript:`, `data:`, …) shows its text only.
- **Rich blocks say what they hold.** A chart is its title and a table of its
  series; a heatmap, sheet or duel a table; stats, gauges and bars a list of
  label and number; a heatmap's table has its row and column labels, each
  value as the renderer shows it (one decimal), and with marginals a Σ column
  and row of totals; one of over 20 columns and fewer rows is written turned,
  under a note that says so, and plain text with a width cuts a wider grid
  into bands of columns, each with the row labels; a task board or task list its stored snapshot (never a
  query) as a checklist per status, in the board's column order, done tasks
  checked and each task's owner after its title; a form its
  numbered questions with `( )` or `[ ]` choices; a chat tool diff a `diff`
  block; fields read "Label: value". An empty data block shows the same "no
  data" line the renderer does, except a route: the renderer shows "no data"
  for a route without a track, while its text keeps its caption and stats and
  shows "no data" only when those are blank too. A route is its caption, then
  its stats (sport, distance, duration, elevation) as one line in plain text and
  chat, or a two-column table in Markdown and email; a stat with no value is
  left out. A stat written as text shows as written; a number is read as metres
  or seconds (`10.2 km`, `52 min`, `120 m climb`), its separators those of the
  doc's `meta.lang`. The map is dropped: the polyline is never written.
- **Eyebrows and badges.** An eyebrow is a label line above the heading it
  introduces: italic in Markdown and chat, plain in text, small uppercase in
  email. A pre-gate badge is `[label: tone]`, then its title. Its tone is read
  as the renderer reads it (`warning`, else `neutral`) and is always written as
  a word, so colour never carries it alone. Its `anchor` is a placement
  (`byline` tucks it under the byline), not an address, so it is not linked.
- **Unknown block types** never throw. A block of an unknown type, as a doc
  from a newer app carries, shows the words of its `title`, `text`, `content`,
  `items` and `children`, in that order, as one paragraph, and nothing when
  it has none; an unknown inline node shows the same words inline. Every text
  writer (LaTeX, Confluence, man, wikitext, reStructuredText, Org, AsciiDoc)
  writes them so, wherever the block sits, and round-trip Markdown keeps the
  block whole in a `portabledoc` fence, listed as lost since import cannot
  splice that type back. Blocks nested deeper than 100 levels show "Nested
  too deep to show".

## Render formats

Each format `portable-doc render --format` writes is one file: `writers/<name>.js` here when
this package writes it, else `../cli/render-formats/<name>.js`. The file exports `writer`: its
`order` in render's list, its `format` (what render, MCP render, the playground's tabs and the
docs site read) and the registry's writers it runs (the writers every writers-keep test walks).
A format is added by adding its file and nothing else. `@portable-doc/text/writers/<name>` is a
writer of this package as a module (typed by `writers.d.ts`). The table is written from the files.

<!-- writers:start -->
<!-- Built from packages/text/writers/*.js and packages/cli/render-formats/*.js by `node packages/cli/writers-readme.mjs`; the housekeeping job keeps it current on main. -->

| Format | What it writes | Ending | Its file | Playground tab | MCP render |
|---|---|---|---|---|---|
| `html` | the reader's HTML | `.html` | `../cli/render-formats/html.js` | no | yes |
| `markdown` | Markdown | `.md` | `writers/markdown.js` | Markdown | yes |
| `text` | plain text | `.txt` | `writers/text.js` | Text | yes |
| `email` | an email body, HTML styled inline for mail apps | `.html` | `writers/email.js` | Email | yes |
| `latex` | a LaTeX article; build one you did not write with pdflatex -no-shell-escape, openin_any=p and openout_any=p, in an empty folder, never lualatex | `.tex` | `writers/latex.js` | LaTeX | yes |
| `confluence` | Confluence storage format | `.xml` | `writers/confluence.js` | Confluence | yes |
| `man` | a roff man page | `.1` | `writers/man.js` | Man page | yes |
| `wikitext` | MediaWiki markup | `.wiki` | `writers/wikitext.js` | Wikitext | yes |
| `rst` | reStructuredText for Sphinx | `.rst` | `writers/rst.js` | reStructuredText | yes |
| `org` | an Emacs Org file | `.org` | `writers/org.js` | Org | yes |
| `asciidoc` | AsciiDoc for Asciidoctor and Antora | `.adoc` | `writers/asciidoc.js` | AsciiDoc | yes |
| `docbook` | a DocBook 5 article for DocBook XSL, Oxygen and publishing pipelines | `.xml` | `writers/docbook.js` | no | yes |
| `opml` | an OPML outline for Workflowy, Dynalist, OmniOutliner and other outliners | `.opml` | `writers/opml.js` | no | yes |
| `jira` | Jira wiki markup to paste into an issue or a comment | `.txt` | `writers/jira.js` | no | yes |
| `typst` | Typst markup for papers and reports, to compile with typst compile | `.typ` | `writers/typst.js` | no | yes |
| `dita` | a DITA topic for DITA-OT and other DITA publishing tools | `.dita` | `writers/dita.js` | no | yes |
| `textile` | Textile for Redmine issues and wikis and other Textile wikis | `.textile` | `writers/textile.js` | no | yes |
| `dokuwiki` | DokuWiki markup, the text of a DokuWiki page | `.txt` | `writers/dokuwiki.js` | no | yes |
| `creole` | WikiCreole 1.0, the common markup many wikis take | `.creole` | `writers/creole.js` | no | yes |
| `bbcode` | BBCode for phpBB, vBulletin, Steam and game forums | `.txt` | `writers/bbcode.js` | no | yes |
| `rtf` | Rich Text Format for WordPad, TextEdit and any word processor | `.rtf` | `writers/rtf.js` | no | yes |
| `ssml` | SSML for text-to-speech services such as Azure, Google and Polly | `.ssml` | `writers/ssml.js` | no | yes |
| `mjml` | MJML for newsletters, which mjml and email platforms compile to responsive email | `.mjml` | `writers/mjml.js` | no | yes |
| `revealjs` | reveal.js slides, a section per top-level section and vertical slides for subsections, with speaker notes | `.html` | `writers/revealjs.js` | no | yes |
| `rdoc` | RDoc markup for a Ruby gem's README.rdoc | `.rdoc` | `writers/rdoc.js` | no | yes |
| `gemtext` | Gemini gemtext for Gemini capsules | `.gmi` | `writers/gemtext.js` | no | yes |
| `fountain` | a Fountain screenplay for Highland, Beat or Final Draft | `.fountain` | `writers/fountain.js` | no | yes |
| `marp` | a Marp slide deck in Markdown, a slide per section, with speaker notes | `.md` | `writers/marp.js` | no | yes |
| `zim` | a Zim desktop wiki page, header and all, for a Zim notebook | `.txt` | `writers/zim.js` | no | yes |
| `markua` | Markua, the manuscript markup of a Leanpub book | `.md` | `writers/markua.js` | no | yes |
| `tid` | a TiddlyWiki .tid tiddler, header and all, to drag into a wiki | `.tid` | `writers/tid.js` | no | yes |
| `djot` | Djot, the light markup Pandoc and djot.js read | `.dj` | `writers/djot.js` | no | no |
| `mindmap` | a Mermaid mindmap of the doc's outline: the title as the root, headings as branches, list items as leaves | `.mmd` | `writers/mindmap.js` | no | yes |
| `pandoc-json` | Pandoc's JSON document tree, for pandoc -f json to turn into Word, LaTeX, EPUB or any Pandoc output | `.json` | `writers/pandoc-json.js` | no | yes |
| `pod` | Perl's POD, =pod to =cut, for a module's documentation on CPAN | `.pod` | `writers/pod.js` | no | yes |
| `tana` | Tana Paste, to paste into Tana as a tree of nodes | `.txt` | `writers/tana.js` | no | yes |
| `tei` | a TEI P5 document for digital editions, archives and text corpora | `.xml` | `writers/tei.js` | no | yes |
| `docx` | a Word file | `.docx` | `../cli/render-formats/docx.js` | no | yes |
| `gift` | Moodle GIFT quiz questions: a heading that ends in "?" over a task list, a definition list or one answer paragraph | `.gift` | `writers/gift.js` | no | yes |
| `kanban` | an Obsidian Kanban board of the doc's task lists: a lane for each heading with tasks, a card for each task | `.md` | `writers/kanban.js` | no | yes |
| `anki` | Anki flashcards to import as a deck: definition list items, headings that end in "?" and paragraphs with highlights as cloze cards | `.txt` | `writers/anki.js` | no | yes |
| `canvas` | an Obsidian JSON Canvas board: a card for each section on a grid, edges in reading order and to the sections it links to | `.canvas` | `writers/canvas.js` | no | no |
| `texinfo` | a Texinfo manual with a node and a menu for each heading, to build with makeinfo into Info, HTML or PDF | `.texi` | `writers/texinfo.js` | no | yes |
| `thread` | a numbered social post thread for Mastodon or Bluesky, each post under --limit characters, cut at sentence ends with links kept whole | `.txt` | `writers/thread.js` | no | yes |
| `muse` | Emacs Muse text, as Amusewiki publishes books and libraries from, with #title directives | `.muse` | `writers/muse.js` | no | yes |
| `moinmoin` | MoinMoin 1.9 wiki text | `.moin` | `writers/moinmoin.js` | no | yes |
| `pmwiki` | PmWiki page text, with a (:title:) line, to paste into a PmWiki site | `.pmwiki` | `writers/pmwiki.js` | no | yes |
| `vimwiki` | a VimWiki page to browse and edit in Vim, with %title, = headings =, [[links]] and {{images}} | `.vimwiki` | `writers/vimwiki.js` | no | no |
| `odt` | an OpenDocument Text file for LibreOffice | `.odt` | `../cli/render-formats/odt.js` | no | yes |
| `haddock` | Haddock markup for a Haskell package page on Hackage, with = headings, @code@, <links> and > code | `.haddock` | `writers/haddock.js` | no | no |
| `norg` | a Neorg note for Neovim, with @document.meta, * headings, {links}[words], - ( ) tasks and @code blocks | `.norg` | `writers/norg.js` | no | no |
| `txt2tags` | txt2tags markup (.t2t) that the txt2tags tool turns into man pages, LaTeX and HTML sites | `.t2t` | `writers/txt2tags.js` | no | no |
| `ipynb` | a Jupyter notebook | `.ipynb` | `../cli/render-formats/ipynb.js` | no | yes |
| `slack-blocks` | Slack Block Kit messages as JSON, for a bot to send; nothing is sent | `.json` | `writers/slack-blocks.js` | no | yes |
| `slack` | Slack mrkdwn chat messages, each under 4000 characters, as a JSON list | `.json` | `writers/slack.js` | no | yes |
| `discord` | Discord Markdown chat messages, each under 2000 characters, as a JSON list | `.json` | `writers/discord.js` | no | yes |
| `chunks` | JSON lines for a search or embedding index, one a section with its heading path, anchor, plain text, words and links | `.jsonl` | `writers/chunks.js` | no | yes |
| `slides` | one offline HTML page, a slide per top-level section, keys to move and a slide per printed page | `.html` | `../cli/render-formats/slides.js` | no | no |
| `pptx` | a PowerPoint deck, a slide per top-level section as slides cuts them, for PowerPoint and Keynote | `.pptx` | `../cli/render-formats/pptx.js` | no | no |
<!-- writers:end -->

## Excerpt

`toExcerpt(doc, { words: 40 })` gives the first 40 words of a doc's readable
text as one line, ending in `…` when it cut: for a link preview, a search
result or a page's meta description. `words` is a whole number from 1 to 500,
else a TypeError. It reads the blocks in order, so a heading's words come
before the paragraph under it, and stops once it has enough.

`toExcerpt(doc, { chars: 160 })` cuts after a whole word instead, so the line,
`…` included, is at most 160 characters: a meta description's size. It counts
graphemes, so an emoji is never split; a first word longer than that is cut
between graphemes. `chars` is a whole number from 20 to 1000. Given `words`
and `chars`, the shorter cut wins; given neither, it is a TypeError.

`toExcerpt(doc, { words: 30, section: 'install' })` reads only the blocks under
the top-level heading with that id or anchor, the cut toMarkdown's `section`
makes, without the heading's own words: a link preview to `#install`. No such
heading gives `''`; a `section` that is not a string is a TypeError.

```js
import { toExcerpt } from '@portable-doc/text';

toExcerpt(doc, { words: 5 }); // 'Release notes Read the docs'
toExcerpt(doc, { chars: 20 }); // 'Release notes Read…'
```

- Code, code tabs, terminals, diffs, tables, sheets, the toc, images and
  dividers are left out, at any depth.
- A link keeps its words, not its address. A list keeps its items' words,
  not their markers or boxes.
- Words split only at whitespace, so an emoji or accent sequence stays whole.
  A lone mark with no letter, digit or picture (`-`, `§`, `—`) is no word.
- A doc with no words gives `''`. `embeds` works as it does for `toPlainText`.

## Email

`toEmailHtml(doc)` writes the doc as the HTML body of an email: one 600px
column, every element styled inline, with the style strings of
[`goldens/email.html`](../../goldens/email.html), so a mail app with no
stylesheet shows it as written. Headings, paragraphs, lists, quotes, callouts,
expandables (a `<details>`, its summary then its body, open when the block is),
code, dividers, images, tables, links and inline marks; a heatmap as a table
of its labels and values, with marginals its totals; a task board or task
list's stored snapshot as a bold label per status over its tasks, ☑ when done,
else ☐; agent chat blocks as a transcript (a plan or question a card with its
status label, Approved or Pending, todos a checklist, an approval one line of
tool, summary and outcome, a tool diff its rows in a `<pre>`); another block
reads as a paragraph of its words. Text is escaped; a link keeps only an http, https or
mailto address, an image only http or https (any other is its alt as a
paragraph). `portable-doc render --format
email` prints it.

## Citations

`citeDoc(doc, references, { style })` turns the doc's `[@key]` citations (inline
code, as import keeps Pandoc's) into references from `references`, a doc whose
block ids are the keys, as `fromBibtex` writes one: `'numeric'` (the default)
numbers each key by its first use, `[1]` and `[2, 1]`; `'author-year'` writes
`(Knuth 1984; Lamport 1994)` from each entry's opening `Authors (year)`;
`[-@key]` is the year alone and a locator such as `, p. 4` is kept. Each label
links to its entry under a References heading added at the end, the cited
entries in number order or sorted. It makes only text, link, heading and
paragraph nodes, so every writer escapes them as its own. A citation of a key
the references doc has not is kept as written and named in `missing`.
`toLatex(doc, { bibliography: { name, keys } })` instead writes each citation of
those keys as `\cite{key}` and ends with `\bibliography{name}`.

## LaTeX

`toLatex(doc)` writes the doc as a LaTeX article for `pdflatex`: the article
class with utf8, amsmath, graphicx, booktabs, listings, framed, ulem and
hyperref, babel in the language of `meta.lang` when babel names it, the doc's
title as `\maketitle` (not when its first block is a heading that says it),
then its blocks. `toLatex(doc, { body: true })` writes the blocks alone, to
place in a document of your own.
Headings are `\section`, `\subsection`, `\subsubsection` and `\paragraph` by
level; lists itemize and enumerate (the start kept, a checklist with boxes);
tables tabular with booktabs rules and each column's align; code lstlisting in
a language listings knows, else verbatim, as terminal blocks' code is, code
tabs and diffs too, a source holding one form's `\end` written in the other; an
equation `equation*` (display) or `$…$` with its TeX as written; links
`\href`; images `\includegraphics` with the alt as a comment and a pixel width as `px`; figure captions
`\caption`; a callout a framed quote led by its label in bold; and each `[n]`
marker the note of the doc's footnote block as `\footnote[n]`, a later marker of
the same note `\footnotemark[n]`, and one in a heading or a table cell
`\footnotemark[n]` with its `\footnotetext[n]` after the block. The composed blocks
each have a form of their own too, and read their fields as plain text does, so
they keep the same words:

| Block | LaTeX form |
| --- | --- |
| `steps` | `enumerate`, each step's title in bold, then its blocks |
| `tabs`, `code-tabs` | each tab a `\paragraph` of its label, then its body, in order |
| `columns` | two or three side by side, each a top-aligned `minipage`; one or more than three one after another, parted by a rule |
| `cards`, `card` | each card `framed`, its title in bold, then its body |
| `callout` | `framed`, led by its tone's label and its title in bold |
| `expandable` | its summary in bold, then its body |
| `stat`, `stats`, `stat-grid` | a small `tabular` of label and value (and body); a stat's trend and sources under it |
| `chart`, `bar-chart` | a `tabular` of the data: a chart's caption and kind, a row per x label and a column per series; a bar per row |
| `quote`, `pullquote` | `quote`, its attribution under it |
| `terminal` | its title in bold, its blocks (code as verbatim), its footer |
| `diff` | its file and language, then the diff in verbatim, each `+` and `-` kept |
| `filetree` | the tree in verbatim, then its legend |

In a minipage or a frame a figure is centred where it stands, since a float
cannot sit there. A stat or chart with no data, and any other block, is its
plain text, an equation in it kept as math. Every special character (`# $ %
& _ { } ~ ^ \`) is escaped outside math and verbatim. `portable-doc render
--format latex` prints it.

pdflatex runs every command in the .tex, so an equation is written as math
only when each command in it is on a list of math commands (amsmath and
amssymb symbols, `\frac`, `\sqrt`, `\left`, `\text`, `\mathbb`,
`\operatorname` and the like; `latex-math.js` holds the list), each
environment it opens is one of `aligned`, `gathered`, `split`, `cases`,
`array` and the matrices, and it holds no `$`, `%`, `#` or `^^`. Any other
equation, such as `\input{/etc/passwd}`, `\UseName{input}{x}`,
`\pdffiledump`, `\directlua` or `\ExplSyntaxOn`, is written as escaped text
with a notice. An image is included from a web address or a path inside the
doc's folder only; `/etc/…`, `~/…`, `../…` or `|cmd` gives its alt text.

**Building a doc you did not write.** Run `pdflatex -no-shell-escape` (never
lualatex, whose Lua reads any file), with `openin_any=p` and `openout_any=p`
set in the environment: TeX Live's default is `openin_any=a`, any file, and
`p` only refuses absolute and parent paths and dot files, so build in an empty
folder holding only the .tex and its images, as a user who can read nothing
else. A web image is written as a link, since pdflatex cannot fetch it.

## Confluence

`toConfluence(doc)` writes the doc's blocks as Confluence storage format, the
XHTML a Confluence page body is saved as, to paste in the storage format editor
or send as a page body. Headings are `<h1>` to `<h6>`; paragraphs keep strong,
em, s, u, code and `<a href>`; lists `<ul>` and `<ol start>`; a checklist an
`ac:task-list` with each task `complete` or `incomplete`; tables a `<th>` head
row; code the `code` macro with its language as Confluence names it (`py` is
`python`, an unknown one `none`) and the source in CDATA, each `]]>` in it split
across two sections, a code tab's or diff's under its label or file; an equation the `code` macro in `latex`; a callout the
`info` (info, neutral), `tip` (success), `note` (warning, Confluence's yellow
panel) or `warning` (danger, loss, its red one) macro with its title and its
content and body as rich text; an expandable the `expand` macro with its summary
as title; images `ac:image` with `ri:url` and a pixel `ac:width` and `ac:height`; dividers `<hr />`. Any other block is
its plain text, an equation in it kept as its TeX in a code span. Text is
escaped for XML, and a character XML cannot hold is U+FFFD. `portable-doc render
--format confluence` prints it.

## Man page

`toMan(doc, { name, section })` writes the doc as a roff man page: `.TH` from
`name` (else the title), `section` (default `1`), `meta.date` and
`meta.version`; NAME from the first h1 and first paragraph; `.SH`, `.SS`, `.IP`
lists, `.EX` code (code tabs and diffs too) and tbl tables, every line escaped so man shows it as
written. `portable-doc render --format man` prints it.

## Wikitext

`toWikitext(doc, { title, pagePrefix, calloutTemplate })` writes the doc as
MediaWiki wikitext for a company wiki: the title as a bold lead line (`title:
false` leaves it to the page's own title; a doc whose first block is a heading
saying it gets none), `= headings =` with one `=` a level, `''italic''`,
`'''bold'''`, `<s>` and `<code>`; `[https://… words]` for web links,
`[[#Section|words]]` for anchors and `[[Page|words]]` for a wikilink or a
relative `.json` link (the page its file name, after `pagePrefix`); `*` and `#`
lists, nested, checklists as ☐ and ☑; `{| class="wikitable"` tables with `!`
head cells and a number column right-aligned; `<syntaxhighlight lang="…">`
code, `lang` or `language` (a language it does not know written with none); callouts as a
`<div class="pd-callout pd-callout-warning">` with a bold label, or as the
`calloutTemplate` named; `[[File:x.png|thumb|alt=…|caption]]` images (a web
address is a link); a `[n]` footnote marker as a `<ref>` and `<references />`
where the notes were; `<math>` equations; `----` dividers. Text wikitext would
read as markup (`''`, `[[`, `{{`, `|`, `<`, `~~~`, a line opening with `*`,
`#`, `:`, `;`, `=` or `----`) gets `<nowiki>` around the smallest run.
`portable-doc render --format wikitext` prints it.

## reStructuredText

`toRst(doc, { title, lost })` writes the doc as reStructuredText for Sphinx and
docutils: the title over- and underlined with `=` (`title: false` leaves it
out; a doc whose first block is a heading saying it gets none); headings
underlined with `=`, `-`, `~`, `^`, `"` by rank, each at least as wide as its
text, with a `.. _id:` label before a heading that has an id (a heading in a
list or callout, where rst has no sections, is a `.. rubric::`); `**bold**`,
`*italic*` and ``` ``code`` ```; links as anonymous `` `words <url>`__ `` so
repeated words never clash, and `` :ref:`words <id>` `` for a heading's
`#id`; `*` and `#.` lists (a start other than 1 numbered), nested ones
between blank lines; `.. code-block:: lang` (a language Pygments does not
know as `text`); `.. list-table::` with the head as its header row;
callouts as `.. note::`, `.. tip::`, `.. warning::`, `.. danger::`,
`.. important::` and the other admonitions, the title in bold; `.. image::`
and `.. figure::` with `:alt:`, `:width:`, `:height:` and the caption (an
unsafe address left out); `[#note-1]_` footnote references with the notes
at the end; `.. math::` and `:math:`; `----` between two blocks. rst nests
no inline marks: a mark inside a link, or bold and italic on one run, is
written as its words, and a line for it goes in `lost` when you pass an
array. Text rst would read as markup gets a backslash: `*`, `` ` ``, `_` and
`|` at a word's edge, every `\`, and a line opening as a list, a field, a
`..` comment or ending in `::`. Other blocks keep their words as plain text
does. `portable-doc render --format rst` prints it.

## Org

`toOrg(doc)` writes the doc as an Emacs Org file, so it can go back to an Emacs
user: `#+TITLE`, `#+LANGUAGE`, `#+AUTHOR` and `#+DATE` from the doc; `*` to
`******` headings with a `:CUSTOM_ID:` property for an id; `*bold*`,
`/italic/`, `_underline_`, `+strike+` and `~code~` (`=code=` when it holds a
`~`); `[[url][words]]` links and `[[#id][words]]` anchors; `-` and `1.` lists,
nested by indent, with `[ ]` and `[X]` boxes and a start as `[@n]`;
`#+BEGIN_SRC lang` code (`#+BEGIN_EXAMPLE` with none) with a `,` before a line
opening with `*` or `#+`; `| tables |` with a `|---+---|` rule under the head;
`#+BEGIN_QUOTE`; callouts as `#+BEGIN_NOTE`, `TIP`, `WARNING`, `IMPORTANT` or
`CAUTION` with a `#+CAPTION` title; `[[file:x.png]]` images with `#+CAPTION`
and `#+ATTR_HTML: :alt … :width …`; a `[n]` footnote marker as `[fn:n]`, the
notes defined at the end; `\[…\]` and `\(…\)` equations; `-----` dividers.
Org has no escape character, so text it would read as markup (an emphasis
marker that could open, `[[`, `]]`, `[fn:`, `{{{`, `<<`, `@@`, `\`, `$`, a
line opening with `*`, `#`, `|`, `:`, `-`, `+`, `1.` or `-----`) gets a
zero-width space that breaks it, never inside a word; `#+OPTIONS: ^:{}` keeps
a `_` or `^` from reading as a sub- or superscript. `fromOrg` reads it back.
`portable-doc render --format org` prints it.

## AsciiDoc

`toAsciiDoc(doc)` writes the doc as AsciiDoc that Asciidoctor and Antora build:
`= Title`, then `:lang:`, `:author:` and `:revdate:` from the doc (and
`:stem: latexmath` when it holds an equation); `==` to `======` headings after an
`[[id]]` line; `*bold*`, `_italic_`, `` `+code+` `` and `[.line-through]#strike#`,
each doubled where a word touches it; `link:url[words]`, `<<id,words>>` for an
anchor in the doc and `xref:` for an `.adoc` page; `*` and `.` lists nested by
marker count (five at most), `[start=N]` and `* [x]` boxes; `[source,lang]` over
`----`, the delimiter longer when the source holds a line of dashes; `|===`
tables with `[cols]` carrying each column's align and `options="header"`;
callouts as `NOTE:`, `TIP:`, `WARNING:`, `CAUTION:` or `IMPORTANT:`, or as a
delimited `====` block when they have a title (`.Title`) or a body;
an expandable as a `====` block titled `.Summary` under `[%collapsible]`
(`[%collapsible%open]` when it is open);
`image::src[alt,width,height]` with a `.Caption`; a `[n]` footnote marker as
`footnote:fn-n[text]`, and `footnote:fn-n[]` where it comes again; `stem:[tex]`
and `[stem]` `++++` blocks; `'''` dividers.
Text AsciiDoc would read as markup gets a backslash where it could open a mark,
a macro or a reference, and a line that would open a block starts with
`{empty}`. `fromAsciiDoc` reads it back. `portable-doc render --format asciidoc`
prints it.

## DocBook

`toDocBook(doc)` writes the doc as a DocBook 5 article for DocBook XSL, Oxygen
and publishing pipelines: the DocBook namespace, `xml:lang` from `meta.lang` and
an `<info>` of the doc's title, an `<author>` for each name in `meta.author`,
`meta.date` as `<date>` and `meta.description` as `<abstract>`; each heading opens a `<section>` nested
by level, its id as `xml:id` (a heading inside another block is a
`<bridgehead>`); `<emphasis>`, `<emphasis role="strong">`, `<literal>`,
`<link xlink:href>` and `<link linkend>` for a section of the doc;
`<itemizedlist>`, `<orderedlist startingnumber>` and checklists as
`<itemizedlist role="checklist">` with `checked` and `unchecked` items;
`<informaltable>` with a `<thead>`; `<programlisting language>`; callouts as
`<note>`, `<tip>`, `<important>`, `<warning>` or `<caution>` with a `<title>`;
images as `<mediaobject>` with `<alt>`, a `<figure>` when captioned; a `[n]`
footnote marker as a `<footnote>`, and a `<footnoteref>` where it comes again;
equations as `<equation>` or `<inlineequation>` of a TeX `<mathphrase>`. Every
piece of the doc's text and every attribute is XML-escaped; nothing is fetched
or read. `portable-doc render --format docbook` prints it.

## OPML

`toOpml(doc)` writes the doc as an OPML 2.0 outline for outliners (Workflowy,
Dynalist, OmniOutliner): `<head>` with the doc's `<title>` and `meta.date` as
`<dateCreated>`; each heading an `<outline text>` holding the outlines of the
blocks under it, sections nesting by level; each list item an outline, its
nested lists inside it, a checklist item with `_status="checked"` or
`"unchecked"`; a paragraph right under a heading that heading's `_note`,
elsewhere its own outline; an outline holding one link has its words in `text`
and its address in `url` with `type="link"`; code, tables and other blocks are
an outline of their plain words. Every attribute value is XML-escaped; nothing
is fetched or read. `fromOpml` reads it back, and
`portable-doc render --format opml` prints it.

## Jira

`toJira(doc)` writes the doc as Jira wiki markup to paste into a Jira issue or
comment: the title as a bold lead line (none when the first heading says it);
`h1.` to `h6.` headings; `*bold*`, `_italic_`, `-struck-`, `+underlined+`,
`{{monospace}}` and `[words|url]` links, a link to a section of the doc
(`#anchor`) as its words, since an issue has no anchors; `*` and `#` lists
nested by repeating the marker, checklist items as `(/)` and `(x)`; tables with
a `||head||` row; `{code:lang}` for a language Jira names, else `{noformat}`;
callouts as `{info}`, `{tip}`, `{note}` or `{warning}` panels by tone, as
Confluence's, with `title=`; images as `!url|alt=…!` with their size, the
caption in italics under them; `----` dividers; an equation's TeX in
`{noformat}` or `{{ }}`; and the doc's footnotes as a numbered list at the end.
Text Jira would read as markup gets a backslash before `{ } [ ] | * _ - + ^ ~ !`
and a line-start `#`; a backslash, an `&` of a reference and an icon such as
`(x)` get a character reference, and a line opening with `h1.` or `bq.` a
zero-width space. Nothing is fetched or read. `portable-doc render --format
jira` prints it.

## Typst

`toTypst(doc)` writes the doc as Typst markup for papers and reports:
`#set document(title:, author:)` and `#set text(lang:)` from the doc's title and
meta, the title shown big unless the first heading says it; `=` to `======`
headings with an `<id>` label; `*strong*`, `_emph_`, `#strike`, `#underline`,
raw spans and `#link("url")[words]`, a link to a section of the doc as
`#link(<id>)[words]` when one heading holds that id (else its words: Typst
stops on a label it cannot find); `-` and `+` lists nested by indent, checklist
items as ☐ and ☒, a start as the first item's number; `#table` with a
`table.header` row; raw blocks fenced with backticks, the fence longer than any
run of backticks in the code; maths as `$ … $` (displayed) or `$…$`, written
from the TeX's common commands (`\frac`, `\sqrt`, `^`, `_`, Greek letters, `\le`
and the other symbols the plain-text writer knows), else the TeX as a string in
quotes; `#figure(image("path", alt:), caption:)` for an image file in the doc's
folder, a link for any other address; `#footnote[…]` at each `[n]` marker; and
callouts as a `#block` with a stroke, the tone's label in bold. Text Typst would
read as markup gets a backslash before it (`\ # * _ $ @ < [ ] ~ "`, a backtick,
`//`, `--` and the like, and a line-start `= - + /` or `1.`); a string escapes
`\` and `"`. Nothing is fetched or read. `portable-doc render --format typst`
prints it.

## DITA

`toDita(doc)` writes the doc as a DITA topic for DITA-OT: the topic DOCTYPE, an
`id` from the title's slug, `xml:lang` from `meta.lang`, the `<title>` and a
`<shortdesc>` of the doc's excerpt (headings and footnotes left out), then a
`<body>`. Each heading opens a `<section>` with its id; DITA nests none, so a
deeper heading inside one is a bold `<p>`. Inline: `<b>`, `<i>`, `<u>`,
`<line-through>`, `<codeph>`, `<xref scope="external">` for an address and
`<xref href="#topic/id">` for a link to a section of the doc. `<ul>` and `<ol>`
(DITA's `<ol>` has no start), a checklist as `<ul outputclass="checklist">` with
items `checked` or `unchecked`; a steps block as an `<ol>` of each step's title
over its blocks, since a generic topic has no `<steps>`; `<table>` with a
`<tgroup>`, `<thead>` and `<tbody>`; `<codeblock outputclass="language-x">`;
callouts as `<note type>` by tone, the title as a `<b>` lead; images as
`<image>` with `<alt>` and a size in px, in a `<fig>` titled by a caption; the
doc's notes as `<fn>` at their markers; equations as `<equation-block>` and
`<equation-inline>` of the TeX. Every piece of text and every attribute is
XML-escaped; nothing is fetched or read. `portable-doc render --format dita`
prints it.

## Textile

`toTextile(doc)` writes the doc as Textile for Redmine's issues and wikis and
other Textile wikis: the title as a bold lead line (none when the first heading
says it); `h1.` to `h6.` headings with `(#id)`; `*bold*`, `_italic_`,
`-struck-`, `+inserted+`, `@code@` and `"words":url` links, a link to a section
of the doc as `"words":#id`; `*` and `#` lists nested by repeating the marker,
checklist items as `☐` and `☒`; tables with a `|_. head|` row; `bc.` for code,
or `<pre><code class="lang">` when it names a language, as Redmine reads it;
`bq.` quotes; a callout as its label in bold (`*Warning — Back up first*`) over
its content and body; images as `!src(alt)!` with the caption in italics under
them; `---` dividers; an equation's TeX as code; and the doc's footnotes as
`fn1.` paragraphs at the end, so a `[1]` after a word links to its note. Every
markup character of the text (`* _ - + ^ ~ @ % | ! " [ ] { } # < > &`) is a
character reference, which Textile shows as written; a paragraph whose first
line would open a block (`h1.`, `p.`, `bq.`, `fn1.`) opens with `p.`, and an
effect that touches a word goes in `[ ]`. Nothing is fetched or read.
`portable-doc render --format textile` prints it.

## BBCode

`toBBCode(doc, { flavor })` writes the doc as BBCode for phpBB, vBulletin,
XenForo, Steam and game forums: the title and headings as `[size=200]`,
`[size=150]` and `[size=120]` round `[b]` by level, `[b]` alone below; `[b]`,
`[i]`, `[u]`, `[s]` and `[code]` inline; `[url=address]words[/url]` for http
and https links only, any other safe link its words and its address as text,
an unsafe one its words alone; `[list]` and `[list=1]` with `[*]` items, a
nested list inside its item, checklist items as `☐` and `☒`; `[quote]` for
quotes and callouts, a callout led by its label in `[b]`; `[code]` blocks and
an equation's TeX as code; a table as aligned text in `[code]`; `[img]` for
http and https images only, the alt in `[i]` under it; and the doc's footnotes
as a `[list=1]` at the end. `flavor: 'steam'` writes Steam's `[h1]` to `[h3]`,
`[strike]`, `[olist]`, `[table]` with `[tr]`, `[th]` and `[td]`, and
`[hr][/hr]`. A `[` of the text that could open a tag (any but a `[1]` footnote
marker) has a zero-width space after it, so no forum reads it as a tag, and
each `[/code` in code has one too. Nothing is fetched or read. `portable-doc
render --format bbcode` prints it, `--bbcode-flavor steam` for Steam.

## RTF

`toRtf(doc)` writes the doc as Rich Text Format, which WordPad, TextEdit and any
word processor open with no zip and no Office. The header holds a font table (a
serif, a sans and a monospace), a colour table and a stylesheet of Normal,
heading 1 to 6 (each with its `\outlinelevel`, so the word processor shows an
outline), Quote and Code; `{\info}` holds the title, the author and, when
`meta.date` opens with a date, its day. `\b`, `\i`, `\ul` and `\strike` are the
marks and `\f2` code; a link to a safe address is a `HYPERLINK` field (a `#`
link, or an address holding a `"`, is its words alone); list items are `\pntext`
bullets, numbers from the list's start or checklist boxes (`☐`, `☒`), a quarter
inch deeper for each list an item is in, a block under an item at its words'
indent; tables are `\trowd` rows with even `\cellx` widths and a bold `\trhdr`
head row; code is in the Code style, a `\line` between its lines; a callout is
a bordered paragraph led by its label in bold; a footnote marker is a `\chftn`
with its `{\footnote}`; and an image is its alt text and address, no picture
embedded. Every character of the doc's text is escaped: `\`, `{` and `}` with a
backslash, each UTF-16 unit past 127 as `\uN?`, so no text opens a control word
or a group. No clock is read: the same doc gives the same bytes. Nothing is
fetched or read. `portable-doc render --format rtf` prints it; `fromRtf` reads it
back.

## SSML

`toSsml(doc)` writes the doc as SSML 1.1 for text-to-speech services (Azure,
Google, Polly), to publish an audio version of a doc or a changelog: one
`<speak>` with `xml:lang` from `meta.lang` (`en-US` when it has none or it is
not a language tag); the title and each heading in `<emphasis level="strong">`
with a 600 ms pause before and a 300 ms one after; paragraphs as `<p>`, their
sentences as written; each list item an `<s>`, a numbered one read with its
number and a checklist item led by `Done:` or `To do:`; a code block said as
`Code example in python, 3 lines.`; a table as `Table with 2 rows and 3
columns.` and its head row; images as their alt text; links as their words;
equations as the symbols plain text writes; a callout led by its tone's label;
a divider as a 1 s pause; and the doc's footnotes at the end, each with its
number. Every piece of the doc's text is escaped XML text, and no element or
attribute comes from it. Nothing is fetched or read.
`portable-doc render --format ssml` prints it.

## MJML

`toMjml(doc)` writes the doc as MJML for newsletters, which mjml and email
platforms (Mailchimp, Brevo and others) compile to HTML that Outlook and Gmail
show: `<mj-head>` holds the title as `<mj-title>`, the excerpt as
`<mj-preview>` and `meta.lang` on `<mjml lang>`; `<mj-body>` holds one
`<mj-section>` with one `<mj-column>` per top-level section, a level 1 or 2
heading starting the next. Headings, paragraphs, lists (nested, checklist items
as `☐` and `☒`), quotes and the like are `<mj-text>` of plain HTML; code is an
`<mj-text>` in a monospace font, and an equation its TeX as code; a callout an
`<mj-text>` with a left border in its tone's colour, led by its label in bold;
a card's actions and an action block `<mj-button>`; an image `<mj-image>` with
its alt, width and height; a divider `<mj-divider>`; a table `<mj-table>` with
a head row; and the doc's footnotes a numbered list at the end. Every piece of
the doc's text is escaped for XML and HTML. A link or a button keeps only an
http, https or mailto address and an image an http or https one; an unsafe one
is its words alone, any other safe one (a path, a `#section`) its words and the
address as text. Nothing is fetched or read. `portable-doc render --format
mjml` prints it.

## reveal.js

`toRevealJs(doc, { fragments?, standalone? })` writes the doc as reveal.js
slides, cut as `render --format slides` cuts them: the blocks before the first
top-level heading make a title slide under the doc's title, then each top-level
heading starts a `<section>`, and each heading one level below it a vertical
slide, a `<section>` nested in it. Blocks are the HTML the MJML writer puts in
its `<mj-text>`; code is `<pre><code class="language-x" data-trim>` for the
highlight plugin; a notes block or a callout titled Notes is
`<aside class="notes">`, the speaker notes; the doc's footnotes are a numbered
list on a last slide. `fragments: true` gives each list item
`class="fragment"`. It writes the `<div class="slides">` for a page of your
own, or with `standalone: true` a whole page that loads reveal.js 5.1.0 and its
notes and highlight plugins from jsDelivr. Every piece of the doc's text is
escaped; links and images keep the MJML writer's safe addresses. Nothing is
fetched or read. `portable-doc render --format revealjs` prints it.

## Chat

`toChatMessages(doc, { flavor: 'slack' | 'discord' })` writes the doc as chat
messages: Slack's mrkdwn (`*bold*`, `_italic_`, `~strike~`, `<url|words>`) or
Discord's Markdown. Headings become bold lines, lists keep their bullets and
numbers, code keeps its fence, a table or heatmap becomes aligned text in a code
fence and an image its alt and address. The messages are split between blocks under the
platform's limit (`CHAT_LIMITS`: Slack 4000, Discord 2000); a code fence is
never cut, a long one is closed and opened again.

`toSlackBlocks(doc)` writes the doc as Slack Block Kit messages,
`{ messages: [{ blocks }] }`, for an app or bot to send: h1 and h2 as header
blocks, deeper headings bold; paragraphs, lists, quotes, code and tables as
sections of mrkdwn, with the escaping and links `toChatMessages` writes;
dividers as divider blocks; an http or https image as an image block with its
alt; a callout as a context block of its tone's emoji and title over a
section; footnotes as a context block at the end. Each message holds at most
50 blocks and each section at most 3000 characters (`SLACK_BLOCK_LIMITS`),
split between lines and never inside a fence. Any other block is its plain
text. Nothing is sent: `portable-doc render --format slack-blocks` prints it.

## Search chunks

`toChunks(doc, { maxWords })` writes the doc as JSON lines for a search or
embedding index, one line per section: a heading and the blocks after it up to
the next heading of the same or a higher level, as the `section` option cuts
it, and the text before the first heading with an empty path. Each line holds
`path` (the heading texts from the top), `anchor` (as render `--heading-ids`
writes it), `level`, `text` (the section's plain text, code kept), `words` and
`links` (its addresses). A section over `maxWords` (400 unless given) is split
between blocks into parts with `part` and `of`. Every string is JSON-escaped,
so a word cannot end a line. Nothing is fetched: `portable-doc render --format
chunks` prints it.

## From Markdown

```js
import { fromMarkdown } from '@portable-doc/text';

fromMarkdown('## Plan\n\n- [x] parse\n- [ ] ship');
// [{ type: 'heading', level: 2, content: [{ type: 'text', value: 'Plan' }] },
//  { type: 'list', ordered: false, task: true, items: [
//    { content: [{ type: 'text', value: 'parse' }], checked: true },
//    { content: [{ type: 'text', value: 'ship' }], checked: false } ] }]
```

A heading that ends in ` {#name}`, as `toMarkdown`'s `headingIds` writes it
and Hugo, Pandoc and kramdown use, imports with `id: 'name'` and its text
without it: `## Install {#install}` is a heading with id `install` and text
`Install`. Pandoc's block with classes or `key=value` pairs and kramdown's
`{: #name}` give the id too, the rest dropped: `## Setup {#setup .unnumbered}`
and `## Setup {: #setup}` are a heading with id `setup` and text `Setup`, as
is kramdown's `{: #setup }` alone on the line under `## Setup`. A
block with no `#name`, or a name an earlier heading or a fenced block already
has, stays text.

Footnote definitions, a line `[^name]: text` outside a fence as GitHub and
Obsidian write them, become one `footnote` block at the end of the doc, its
notes in the order defined: `Text[^a].\n\n[^a]: The source.` is a paragraph
`Text[1].` and `{ type: 'footnote', notes: [{ text: 'The source.' }] }`. A
`[^name]` marker whose name has a definition becomes `[n]`, n its note's place
in that block; a marker with no definition, or in inline code or a code block,
stays as typed.

Wikilinks, as Obsidian and Barkdown notes write them, become `wikilink`
nodes, their words as children: `[[Setup]]` is
`{ type: 'wikilink', target: 'Setup', children: [{ type: 'text', value: 'Setup' }] }`,
`[[Setup|the setup]]` has the words `the setup`, and `[[Setup#Install]]`
keeps `Setup#Install` as its target. One that spans lines, holds a bracket,
sits in inline code or follows a backslash (`\[[Setup]]`) stays text. Both
Markdown modes write a wikilink back as `[[target]]`, or `[[target|words]]`
when its words (its `alias`, else its children) differ; plain text and
excerpts write its words.

Obsidian and Bear notes carry three more things. A `#tag` (letters, digits,
`_`, `-` and `/` for nesting, at least one of them no digit) after a space or
at a line's start is a `tag` node: `see #project/alpha and #2024` is the text
`see `, `{ type: 'tag', name: 'project/alpha' }` and the text ` and #2024`. In
a link's words, code, an address, a heading's `{: #id}` or after a backslash
it stays text, and `# Heading` stays a heading; front matter `tags` are read
as before. A paragraph or heading whose source ends in ` ^name` (letters,
digits and `-`) has that id, the ` ^name` taken off its text, when no block
before it has it; else it stays text with a `block_id_used` notice. So
`[[Note#^name]]`, kept as its target, names the block, as `links --check`
and the renderers find it. A `%% comment %%` in a paragraph, or a block from
a line opening with `%%` to the line ending with it, is dropped, with one
`comments_dropped` notice whose `count` says how many. Both Markdown modes
write a tag back as `#name`, and a `#` or `%%` in text that would read so as
`\#` or `\%%`; round-trip mode writes a paragraph's id as ` ^id`.

Obsidian embeds read the same way. A paragraph that is only an image embed,
`![[name.png]]` (png, jpg, jpeg, gif, webp, svg or avif), is an `image` block
whose `src` is the name, spaces as `%20`, and whose `alt` is the file name
without its extension: `![[diagram one.png|400]]` is
`{ type: 'image', src: 'diagram%20one.png', alt: 'diagram one', width: 400 }`;
`|words` sets the alt, `|300x200` the width and height, and
`![[name.png|words|300]]` both. Among words it is an inline image, as
`![alt](src)` is. `![[clip.mp4]]` (mp4, webm, ogv, mov or mkv) alone is a
`video` block. `![[Note]]` and `![[Note#Heading]]`, any other embed, are a
wikilink with `embed: true`. In inline code, a code block or after a backslash
it stays text. Round-trip Markdown writes each back as `![[…]]`; readable
Markdown writes a note embed as its link, `[[Note]]`, and escapes a `!` just
before a wikilink.

`readMarkdown(markdown, limits?)` is the same import with what it noticed:
`{ blocks, notices, work }`. `work` is the import's count from the text;
`limits` is merged over `IMPORT_WORK`, so each limit left out keeps its
default: `readMarkdown(text, { lineBytes: 4096 })` sets the line limit and
keeps the budget. Text that opens with front matter whose keys are each
`key: plain text` (or a list of it, `true`, `false` or a plain number) gives `front: { lines, keys }` and those lines are not
blocks; other front matter gives `keys: null` and reads as Markdown.

Hugo's two other forms read the same way. TOML between `+++` lines: `key =
value` lines whose value is a `"basic"` or `'literal'` string, an integer or
float, `true`, `false`, a date (kept as its text) or an inline list of those,
and `[table]` headers whose keys read as `table.key`. And JSON: a first line `{`,
then one object up to its matching `}`, each value a string, number, `true`,
`false` or a list of those. Either gives `keys` with one more, the reserved
`frontMatterForm: 'toml'` or `'json'`; the import puts it in the doc's meta, and
no form reads it from a note. Anything else in them (a multi-line string, an
inline table, `[[array]]`, a nested object, a repeated key) gives `keys: null`
as above. Round-trip `toMarkdown` reads `frontMatterForm` and writes the same
form back, top keys first and each table's under its header, so a Hugo note
comes back as written where it can; any other value of it is in `lost`.

```toml
+++
title = "Setup"
date = 2024-05-01T10:00:00Z
draft = true
tags = ["a", "b"]
[params]
x = "y"
+++
```

is the title `Setup` and the meta `{ date: '2024-05-01T10:00:00Z', draft: true,
tags: ['a', 'b'], 'params.x': 'y', frontMatterForm: 'toml' }`.

A fence that is not JSON stays code:

```js
import { readMarkdown } from '@portable-doc/text';

readMarkdown('```portabledoc\nnope\n```');
// { blocks: [{ type: 'code', value: 'nope' }],
//   notices: [{ code: 'fence_not_json', path: '/blocks/0', line: 1, lines: 3,
//               fix: 'write the fence as a JSON array of blocks' }],
//   work: … }
```

`BLOCK_TYPES` lists, sorted, every block type (aliases included) that has its
own text handler; any other type is read as an unknown block.

The rules are Barkpark's `FromMarkdown`: headings keep their level, inline
marks become `strong`, `em`, `strikethrough`, `code` and `link` nodes, in a
heading's `content` as in a paragraph's, a
bullet list with `[ ]` or `[x]` items is a checklist, an ordered list keeps
its `start`, a fence keeps the first word of its info string as `lang`, `>`
is a quote and `> [!tone]` a callout, `---` a divider. A paragraph that is
only `![alt](src)`, or an HTML block of one `<img>` (in `<p>`, `<div>` or
`<center>` tags, and no text), is an `image` block, with the tag's `alt`,
`width` and `height`; an image among words, a linked image or a row of badges
stays inline. An inline `<img>` with alt text reads as `![alt](src)` does, a
link to it labelled by its alt, and an HTML block's words hold each `<img>`'s
alt; with an address the import refuses, or none, the alt stays as words and
the address goes, as a browser shows the alt of a picture it cannot load. An
`<img>` with an empty or no alt shows nothing; past a `<template>`, `<select>`,
`<textarea>` or the like, or in a block after an `<svg>` or `<math>`, an
`<img>` reads as before, with no alt, unless the page's tags, read as a browser
reads them, show that element closed again before it (in a later block, or among
a paragraph's tags): then its alt shows. An image's alt is its label's words; an alt that holds HTML is
the alt a browser shows, an attribute, so its HTML as written, a script's or a
comment's text too. Such an image whose address is a base64 `data:image` (png, jpeg,
gif, webp or svg), as a pasted screenshot or Google Docs' `![][image1]` with
`[image1]: <data:image/png;base64,…>` at the end, keeps that address as its
`src`; `portable-doc import -o` writes it out as a file. An HTML block that is one `<figure>` holding one picture (an
`<img>` or `![alt](src)`) and at most one `<figcaption>` is a `figure` block,
the image its `child` and the caption's words its `caption`. One `<video>` (an
HTML block, or a paragraph that is only `<video …></video>`) is a `video` block:
its `src`, else its first `<source>` the import takes, its `poster`, `loop`,
and each captions or subtitles `<track>` as `{ lang, src }` in `captions`; the
block has no field for `controls` or a track's `label`. One `<iframe>` whose
`src` is a YouTube or youtube-nocookie `/embed/<id>` or a Vimeo
`player.vimeo.com/video/<id>` address is an `embed` block, that address its
`target`, in a `figure` captioned with its `title` when it has one. Any other
`<iframe>` with a web address reads as before, with one notice
`{ code: 'iframe_not_embedded', path, line, lines, host }`
(`IFRAME_NOT_EMBEDDED`) naming its host. Every address goes through the
checks images do: a refused one gives no such block, and the HTML reads as
before. A callout's first
paragraph is its `content`, and every block after it in the quote is read
into its `slots.body`. A marker names its tone, or an alias of one: `note`
and `important` are info, `tip` success, `warn` warning, `caution` and `error`
danger, any other word info. When the marker stands alone on its line and the
rest of its paragraph is one bold run, as a GitHub alert's title, that run's
words are its `title` and the next paragraph its `content`. Obsidian's fold
sign is kept: `[!note]-` gives `collapsible: true, collapsed: true`, and
`[!note]+` gives `collapsible: true`. A `<details>` HTML block with its `<summary>`, up to
the `</details>` block that closes it (paired by depth), is an `expandable`:
the summary's words its `summary`, `<details open>` gives `open: true`, and
the Markdown between read as its `blocks`; one on one line keeps its inner
words as one paragraph, and one never closed reads as other HTML.
Notion's own forms read back too: a quote whose first line opens with a
callout emoji (💡 ℹ️ 📌 info, ✅ success, ⚠️ ❗ warning, 🛑 🚨 ❌ danger) is a
callout of that tone, the rest of that line its `title` when lines follow it
(or when it is one bold run alone), else its `content`; and a bullet item
`- ▸ summary` (or `▶`) with blocks indented under it is an `expandable`, its
items around it staying lists. A quote led by any other emoji stays a quote,
and an emoji or `▸` written as a character reference reads as words.
MkDocs and Docusaurus admonitions are callouts, their type the tone as a
marker's word is: `!!! warning "Careful"` with a body indented four columns
is a warning callout with title `Careful`, `??? note` adds `collapsible:
true, collapsed: true` and `???+ note` `collapsible: true`; `:::tip[Fast]`
or `:::tip Fast` up to a line of as many colons or more is a success callout
titled `Fast` (an outer one with more colons holds an inner one; one never
closed stays text). The body's first paragraph is the `content` and the rest
its `slots.body`, read as a quote's callout body is, limits and notices alike.
Hugo shortcodes, `{{< name args >}}` or `{{% name args %}}` with quoted or
bare, positional or named arguments, are read too. A paragraph that is one
`figure` is an `image` of its `src` (a bare `a.png` as `./a.png`), `alt`,
`width` and `height`, in a `figure` captioned with its `title` and `caption`
when it has either; one `youtube` or `vimeo` (its id, or `id=`) is an `embed`
of the player's address, in a figure captioned with its `title` when given.
`{{< highlight go "opts" >}}` up to `{{< /highlight >}}` is a `code` block of
the lines between, as typed. `notice`, `alert`, `hint`, `callout` and
`admonition` up to their closing shortcode are a callout: its type word
(`type=`, `color=` or the first positional) the tone, as a marker's word is,
`title=` or the second positional its `title`, and the Markdown between its
`content` and `slots.body`, as an admonition's. Arguments no field holds (a
figure's `link`, highlight's line numbers and highlighted lines) go, with one
`{ code: 'shortcode_options_dropped', path, line, lines, name, options }`
(`SHORTCODE_OPTIONS_DROPPED`); a paragraph that is any other one shortcode
stays as written, with one `{ code: 'shortcode_kept_as_text', path, line,
lines, name }` (`SHORTCODE_KEPT_AS_TEXT`) naming it.
Jekyll and GitBook Liquid tags are read before the parse, outside fences and
inline code: `{% highlight ruby linenos %}` up to `{% endhighlight %}` is a
`code` block (`linenos` goes); `{% hint style="warning" %}` up to
`{% endhint %}` a callout of that tone; `{% tabs %}` with `{% tab title="npm" %}`
up to `{% endtab %}` a `tabs` block, each tab's Markdown its blocks;
`{% code title="a.js" %}` around a fence gives its `code` block
`filename: 'a.js'`, as a fence's own `title="a.js"` does; `{% embed url %}` an
`embed` for a YouTube or Vimeo address (never fetched), else a link;
`{% include image.html src alt caption %}` (an include named image, img,
figure or picture) an `image`, in a `figure` when captioned. A quote with
kramdown's `{: .note }` (`.warning`, `.important`, `.highlight`) on the line
after or before it is a callout of that tone. `{% raw %}` and `{% endraw %}`
go and the words between stay as written; any other tag stays as written,
with one `{ code: 'liquid_tag_kept_as_text', path, line, lines, name }`
(`LIQUID_TAG_KEPT_AS_TEXT`) per tag name.
MyST Markdown (Jupyter Book, Sphinx with myst-parser) is read before the
parse too, outside fences and inline code (`myst-import.js`), each line kept
where it was:
- ```` ```{note} ```` (`tip`, `warning`, `danger`, `important`, `caution`,
  `attention`, `hint`, `error`, `seealso`) up to its closing fence, or
  `:::{note}` up to `:::`, is a callout of that tone, its body read as
  blocks; ```` ```{admonition} Title ```` is one titled `Title`, its
  `:class: tip` the tone. Directives nest by their fences; past 32 deep a
  callout's lines stay as written.
- ```` ```{code-block} python ```` (or `{code}`, `{sourcecode}`) is a `code`
  block, its `:caption: a.py` the block's `filename`.
- ```` ```{figure} img/a.png ```` with `:alt: words` and a caption paragraph
  is a `figure` of the image (paragraphs after the caption follow it);
  `{image}` is the image alone.
- ```` ```{math} ```` is a display `equation`, and `` {math}`x` `` is
  $`x`$: an `equation` when it is the whole paragraph.
- `(label)=` on the line before a heading (blank lines between are fine) is
  the heading's `id`; `` {ref}`label` `` and `` {ref}`words <label>` `` are
  links to `#label`, `` {doc}`path` `` a link to `./path.json`.
- ```` ```{toctree} ```` is a `toc` block of the doc's own headings, its
  `:maxdepth:` the depth, with one `{ code: 'myst_toctree_placeholder', path,
  line, lines, name, entries }` (`MYST_TOCTREE_PLACEHOLDER`): the entries it
  left out.
- `{include}` and `{literalinclude}` are never followed (nothing is fetched or
  read); their lines stay as text, with one `{ code:
  'include_not_followed', path, line, lines, name, importer: 'myst' }`
  (`MYST_INCLUDE_NOT_FOLLOWED`).
- Any other directive keeps its argument, options and body as a `code`
  block, with one `{ code: 'myst_directive_kept_as_code', path, line, lines,
  name }` (`MYST_DIRECTIVE_KEPT_AS_CODE`). Each of these notices comes once
  per directive name, at its first.
Option lines (`:key: value`) right after a directive's line are read only
where named above; the rest go. Every line the pass reads is charged its
length on the import's meter, and a callout's indent the bytes it adds.
Pandoc Markdown's extras are read before the parse too, outside fences and
inline code (`pandoc-import.js`), each line kept where it was:
- A fenced div whose class names a tone, `::: {.note}` (`.tip`, `.warning`,
  `.important`, `.caution`) or Quarto's `::: {.callout-tip title="x"}`, is a
  callout of that tone, as `:::note` is; its title is `title=`, else the first
  heading inside, which then goes. Divs nest by their fences, so `:::` inside
  `:::` nests. Any other div keeps its content as blocks and its fences go,
  with one `{ code: 'pandoc_div_unwrapped', path, line, lines, classes }`
  (`PANDOC_DIV_UNWRAPPED`) each. Divs nested deeper than `MAX_DIV_DEPTH`
  (32) keep their fence lines as text, a backslash before the colons, with
  one `{ code: 'nesting_kept_as_text', path, line, lines }` for the text,
  at the first of them, so the colons each callout is given stay few.
- A definition list, a term line and then `:` (or `~`) definitions, is a
  `list` whose items are the term in bold, then the definition's blocks.
- A simple table (a dashed rule under the header, or around headerless rows)
  and a grid table (`+---+` borders, `+===+` under the head) are `table`
  blocks. A simple table's column whose header is flush right with its dashes
  is right-aligned, one inside them on both sides centered; a grid table takes
  `:` in its rule. Each right or centered cell is `{ content, align }`. A grid
  cell of several lines is one: a paragraph's lines a space apart, paragraphs
  and list items a hard break apart. Each table is charged
  `CELL_WORK` (64) a cell (rows times columns) on the import's meter before
  it is written, so a table of more cells than the budget holds is not built: the
  import keeps it and the rest of the text as plain text with the budget
  notice.
- A line block, lines that start with `| `, is a paragraph with a hard break
  after each line; a line's leading spaces are kept as no-break spaces. Each
  line it reads is charged on the meter, and one that is no line block is
  not read again from a line inside it.
- A citation, `[@smith2020, p. 4]` or `[-@doe2021]`, is inline code as
  written, with one `{ code: 'pandoc_citations_kept', path, line, lines, keys }`
  (`PANDOC_CITATIONS_KEPT`) listing every key.

Quarto (`.qmd`) is that Markdown with executable cells, and `fromQuarto(text)`
reads it into `{ doc, notices }`, one pass before the parse (`quarto-import.js`):
- Front matter `title`, `author` (a name, a list, or `- name:` items), `date`
  and `lang` are the doc's title and meta, through the shared import meta. Any
  other top-level key (`format`, `jupyter`, `execute`) is a render setting:
  one `{ code: 'quarto_options_dropped', path, line, keys }` names them.
- A cell, a fence opened with `{python}` or `{r}`, is a code block of that `lang`. Its
  leading `#|` option lines come off its source: `#| label: fig-plot` is the
  block's `id` (unless a block has it already), `#| fig-cap:` or `#| tbl-cap:`
  its `caption`, and `#| echo: false` one `quarto_echo_false` notice. A cell is
  never run and no output is made up. A plain `python` fence keeps its `#|`
  lines as code.
- `@sec-intro`, `@fig-plot` or `@tbl-sum` is a link to `#sec-intro`, its text
  the heading (`## Intro {#sec-intro}`) or the cell's caption; a reference
  nothing in the file names, one in inline code or a mail address stays as written.

Callout divs, `::: {.callout-note}`, are the Pandoc ones above. Each line the
pass reads is charged on the import's meter; where it runs out the rest is kept
as plain text with the `budget` notice. Nothing is fetched and no file is read.
`import report.qmd` reads it.

A run of MkDocs content tabs, `=== "npm"` each with a body indented four
columns, is one `tabs` block: `{ label: 'npm', blocks }` per tab. In a fence
or indented code they stay code. Five fences do more:

- ` ```mermaid ` is a `diagram` block.
- ` ```diff ` or ` ```patch ` is a `diff` block of its lines: its `file` the
  fence's `title="…"`, else the path a `+++ b/…` or `--- a/…` line names, its
  `lang` that file's by its extension (`x.js` is `javascript`). Markdown writes
  a diff back as this fence, `title="…"` only when the headers do not name its file.
- ` ```console ` or ` ```shell-session `, or ` ```sh `, ` ```bash ` or
  ` ```zsh ` whose first line is a `$ ` prompt, is a `terminal` block: one
  `console` code block per command, a `$ ` line (or `> `, when the first prompt is
  one) with the output under it, its `title` the fence's `title="…"`. A shell
  fence of plain script stays code; past `MAX_DEPTH` a session stays code too.
  Markdown writes a terminal of `console` code blocks alone, with no footer and
  not live, back as one ` ```console ` fence.
- ` ```math ` is a display `equation` block of its TeX (a blank ` ```math `
  fence stays an empty code block), and a paragraph that is only a `` $`tex`$ `` span is an
  inline one; such a span among other words stays inline code.
- A paragraph that is only `$$ tex $$`, on one line or with the `$$` lines
  alone around the TeX (as GitHub, Obsidian and Jupyter write display maths),
  is a display `equation` block of that TeX. `$$` among other words, a `\$$`
  and a `$$` in code or a fence stay text; a single `$` is text too.
- ` ```portabledoc ` holds a JSON array of up to 50 blocks, spliced in when
  every block in it is of a fence type (`FENCE_TYPES`, listed under
  [Round trip](#round-trip)) and its blocks fit where they would sit (under
  `MAX_DEPTH` blocks and `MAX_VALUE_DEPTH` JSON levels, counted in the doc):
  at the top, in a callout's `slots.body`, and in a list item's `children`,
  as a nested list is (text after it starts a new item). Otherwise the fence
  stays code: a code block at block level, inline code in a list item. A quote
  holds no blocks, so a fence in one is inline code; a fence in text the
  import reads flat (a quote in a list item, a list in a quote, lists past
  `MAX_DEPTH`) is part of that text. Each fence kept so adds one notice
  (`FENCE_KEPT_AS_CODE`, under `readMarkdown`). A spliced block's old names
  (the alias table, as in `spec/read-aliases.json`) come in under their
  current names, picked and
  converted by the rule every reader uses, so the current name wins when it
  holds a value. Only what the readers read is folded: the blocks, the places
  the schema puts blocks and inline nodes in them, a table's cells where its
  reader takes them, and the item paths the alias table names; data under any
  other key (`meta` and the like) stays as written.
  A table's `cols` and `header: true` stay as they are too. Each value that
  loses adds an `old_name_dropped` notice (`OLD_NAME_DROPPED`) with its fix,
  `write <current>`; a value that holds no text (a blank string, an empty
  array) adds none.

It never throws. The result always passes `@portable-doc/validate`; if the
parser or the walk ever fails, the whole input comes back as one code block.

Where it differs from Barkpark, on purpose:

- A picture on a line of its own (`![alt](src)` alone, or one `<img>` in an
  HTML block) is an `image` block, not a link to it.
- `<details><summary>…</summary> … </details>` is an `expandable` block
  holding its body as blocks.
- A raw `<figure>`, `<video>` or YouTube or Vimeo `<iframe>` is a `figure`,
  `video` or `embed` block, not its words.
- Only URLs the renderer allows become links; any other link or image keeps
  its text, and an image with no alt text leaves none. An image's alt is its
  label's words only and never shows its Markdown source: a label with no
  words gives no alt. An address the import refuses is shown nowhere, as a
  link or as text. A portabledoc fence
  must also validate, hold only allowed URLs in every address field (`href`,
  `src`, `poster`, `url`, at any depth), reuse no `id` from an earlier fence,
  and fit where its blocks would sit, within `MAX_DEPTH` and `MAX_VALUE_DEPTH`
  from `@portable-doc/validate` (100 blocks, 1000 JSON levels, counted in the
  doc), or it stays code.
- A heading, paragraph, list item or quote that import leaves with no text
  (say, an unsafe image, a script or a blank code span) is dropped, never kept
  empty. "No text" is `toMarkdown`'s measure: it would write nothing for it. A
  list whose items all drop goes too; an item with a nested list stays, and so
  does an item or quote that holds a fence kept with a notice (an empty one
  too), so the notice names a block that is there. Table cells stay as they are.
- A hard line break is a `"\n"` in the text, a soft one a space. A list
  item's paragraphs are joined by a space, and a nested list stays a list in
  the item's `children`.
- An item's text always comes before its children, so text after an item's
  nested list starts a new item at the same level, keeping the words in source
  order; more text after a later nested list splits again. In an ordered list
  the new item takes the next number, and the numbers after it continue from
  there. Each split adds a `list_item_split` notice (`LIST_ITEM_SPLIT`). The
  notices come by kind: any `budget` or `line` notice, then the splits, a
  fence's dropped old names, fences kept as code (`FENCE_KEPT_AS_CODE`) and
  nesting kept as text in source order, then a `net` one.
- Should reading the text fail, `readMarkdown` keeps the whole text as one code
  block and says so with one `import_fell_back` notice (`IMPORT_FELL_BACK`),
  its `lines` the text's line count. That is a bug to report.
- A callout's blocks after its first paragraph are its `slots.body`, read as
  blocks: lists, code, fences, callouts in callouts, as deep as validate's
  `MAX_DEPTH` (100) allows; the deepest callout keeps its body as text, as a
  list that deep does. Barkpark's importer joins them into the callout's text. A plain `>` quote holds inline content only, so
  its blocks stay one run of text in both.
- What `toMarkdown` writes reads back: a quote's last paragraph `— Name` is
  its `cite`, and an emphasised paragraph right after a mermaid fence is the
  diagram's `caption`.
- Raw HTML keeps its visible text; tags, comments, scripts and styles go.
  Character references in it decode, but a backslash stays as typed: HTML
  has no backslash escapes. An inline `<br>`, `<br/>` or `<br />` is a hard
  break (`"\n"`), so `foo<br>bar` reads as two lines; so is a `<br>` with
  attributes (`<br class="x">`) and `</br>`, which browsers read as `<br>`.
  An HTML block's line wraps are spaces, as soft breaks are, and its `<br>`
  and block tags (`div`, `p`, `li`, `td`, ...) leave a space between the
  words on each side, so `<div>foo</div><div>bar</div>` reads `foo bar`. An
  inline `<script>` or `<style>` opened in a link's label or in a mark
  (emphasis, strong, strikethrough), or in a wikilink a browser reads as
  text and a tag (`[[<style>]]`), and not closed there, runs on as a
  browser's raw text does: past the label or mark, to the first close of it
  in the HTML the browser gets. A close in a code span, a link's address or
  an image's alt is none. The words up to the close are hidden, in later
  blocks too, and the words after it show. With no close after it, the rest
  of the text is hidden. Where the import cannot tell which of its own
  tokens holds that close, the rest of the block is the browser's text, as
  plain text. So is the whole block where a browser opens such a raw text in
  a label the import reads otherwise (an image where a browser reads a
  link, say) and the import would show a word the browser hides. A link or
  mark inside a script or style goes with it, whole. Text kept as text
  reads them the same way. This holds in blocks that end
  before the first line that opens an `<svg>`, `<math>`, `<template>`,
  `<select>` or an element whose text is raw or RCDATA; past that, such a
  raw text ends with its label or mark, as before.

  - `a [<script>](/x) b` → `a ` and the link (`b` is hidden).
  - `a [<script>](/x) b </script> c` → `a `, the link and ` c`.

  During Markdown import, the body of a closed `<style>`, `<script>` or HTML
  comment is opaque, but for one a link's label or a mark opens (above), and
  for a backtick in a `<style>` or `<script>` (below).
  Its text never becomes visible, and any `*`, `_` or `]` inside the body
  cannot pair with Markdown outside it.
  In a block with a backtick, a `<style>` or `<script>` ends where a
  browser's does, as its markdown-it reads that block. A backtick in the body
  can open a code span that takes the close, which is then no close: the raw
  text runs on to the next close outside code, or to the end of the text. A
  mark the body opens can pair past the close too. From the close the block
  reads as the import reads it where its tokens are the browser's, else as
  the text the browser shows. This holds in blocks that end before the first
  line that opens an `<svg>`, `<math>`, `<template>`, `<select>` or an
  element whose text is raw or RCDATA; past that, the body stays opaque.
  A nested tag has the same result as its escaped form (`<span>` or `\<span>`).
  Only HTML whitespace (tab, line feed, form feed, carriage return and space)
  can separate the closing tag name from `>`. A no-break space in `</style >`
  leaves the raw body open, as in a browser.

  - `a*<style>*hidden</style>z` → `a*z` (the asterisk stays literal).
  - `` a <style>/**`</style>b` c `` → `a ` (the close is code, and the raw
    text runs to the end).
  - `` a <style>`x</style> b `` → `a  b` (no run pairs with the backtick).
  - `` [a<script>const s = `x](/inner)y`;</script> b](/outer) `` → `a b`
    (the link still points to `/outer`).

  As in a browser, a close inside a tag's attribute or a comment ends the
  raw text, and the rest of that tag shows: its text, and bare tags (`<i>`)
  as tags. So does a close in the label of a link opened in the raw body (a
  browser reads the anchor as raw text), and an end tag with attributes
  (`</style a=b>`). Where the import cannot show that the rest reads as a
  browser reads it, the later close still ends the raw text.

  - `a <script><b title="</script x>">b</script> c` → `a ">b c`.

  A `<style>`, `<script>` or comment that a block leaves open runs on, as in
  a browser, through the blocks after it: paragraphs, quotes, list items,
  headings, code and tables go, to the block it closes in, or to the end of
  the text. That block keeps its text from the close on, as the browser
  shows it (plain text where the import's own reading would show other
  words). A `<textarea>` or `<title>` left open hides nothing. A `<select>`
  the block closes, with only text and `<option>`, `<optgroup>` and `<hr>`
  tags in it, is read through as well. Past any other `<select>` or a
  `<template>`, a comment, `<style>` or `<script>` that a later block leaves
  open still hides the blocks after it, to its close, where the import can
  tell the page's elements there (no `<svg>` or `<math>` it cannot place, no
  tag left open across blocks). So does a quoted value a later block leaves
  open (`<a title="`), to where its tag ends, where no `<svg>`, `<math>` or
  `<select>` is open around the tag. Else the blocks after it read as each
  does on its own. A bogus
  comment (`<?x`, `<!x`) left open ends at the next `>`: the next block tag,
  or, where none comes between, in the next block's text. In an HTML block
  read from plain HTML, on any page, a tag, quoted value or bogus comment
  left open (`</1 b`, `<div title='a`) hides the rest of the block, as it
  does in a browser, in `<svg>` and `<math>` too (where `<![CDATA[` is text
  instead). Past a `<textarea>`, `<title>`, `<xmp>`, `<iframe>`,
  `<noembed>`, `<noframes>` or `<noscript>` the block closes, too: its text
  up to its first close shows as text (a comment or a quote in it too), and
  a close whose quote is left open hides the rest. Past a `<script>`, too:
  it ends where a browser ends it, at its first close, or, where an escaped
  comment in it holds a `<script>` (`<script><!--<script></script>`), later
  or not at all. It runs on through the
  blocks after it, as a browser's markdown-it writes them, to the `>` or
  quote that ends it: a `"` from a link, an image, a fence's language, a
  list's start or a column's align, a `'` from any text, a `>` from any tag
  (a `"` in text is written `&quot;` and ends nothing). The blocks inside it
  go, and the block it ends in shows its text from there on. An `<img>` left
  open shows its alt where its tag ends, the words of the blocks inside it
  included. Where the import reads a block unlike a browser's markdown-it
  (an admonition, a tab, a `%%` comment), what is left open is not known,
  and the rest of the text goes.
  [#3109](https://github.com/FRIKKern/portable-doc/issues/3109)

  - `<div align="center>` + a blank line + `w1x` → nothing: the quote runs
    to the end, as in a browser.

  - `a <style>` + a blank line + `b </style> c` → `a ` and ` c`.

  A self-closed `<style/>` or `<script/>` reads as `<style>` or `<script>`:
  a browser ignores the slash on an HTML element and opens raw text, inline,
  in a link's label and across blocks. Where the import reads that open tag
  unlike a browser (a no-break-space close it recovers at, say), and the
  reading would show a word the tag read closed hides, the paragraph reads
  the tag closed instead. In `<svg>` or `<math>` the slash closes the tag,
  and it hides nothing; but not in an element there whose content is HTML
  (`<title>`, `<desc>` or `<foreignObject>` in `<svg>`; `<mi>`, `<mo>`,
  `<mn>`, `<ms>` or `<mtext>` in `<math>`), nor after a `</p>` or `</br>`,
  which leaves them. In an HTML block where a tag or comment may end
  elsewhere than in a browser (`<g =">`, where the `=` starts a name and
  the tag ends at the first `>`), the tag hides, as an HTML one does.

  - `a <style/> b` → `a `.
  - `<div>` + `<svg><style/> a</svg> b` + `</div>` → `a b`.
- The parser is markdown-it, not Earmark. No visible word is ever left out,
  however deep it is nested. Blocks nest as deep as validate's `MAX_DEPTH`
  (100): one Markdown level is one format level, a list, a list in a list
  item and a callout's body each one, counted together. A list nested deeper
  is kept as the text of the deepest item, its items and their blocks one
  space apart, as Barkpark does. Marks inside marks keep their shape as deep
  as validate's `MAX_VALUE_DEPTH` (1000 value levels, two a mark) allows them
  where they sit; deeper ones are their plain text. Barkpark's importer still
  nests blocks to 50. A plain quote keeps all its text, as one run, at
  any depth.
- A block that keeps deeper levels as text, by either limit, adds one notice
  `{ code: 'nesting_kept_as_text', path, line, lines }` (`NESTING_KEPT_AS_TEXT`):
  the block's path and its source lines.
- An HTML block that is one `<table>` (with or without `<thead>`, `<tbody>`
  and `<tfoot>`) is a table block. Its first `<thead>` row, else a first row
  of only `<th>` cells, is the head; `<tfoot>` rows come last. Each cell's
  inline HTML (`<a>`, `<b>`, `<strong>`, `<i>`, `<em>`, `<code>`, `<del>`,
  `<br>`) is read as its Markdown form is; its words are HTML text, so
  `*a*`, `` `c` `` or `[d](e)` in a cell stay those words. Its tags and
  comments are read as a browser's tokenizer reads them: `<https://e.x>` in a
  cell is a tag, not a link, and shows nothing; a tag markdown-it would show as
  text is dropped; and a comment, tag or quoted value left open ends the table
  there, since a browser hides the rest. A table after an HTML block that
  leaves a tag or quoted value open, which a browser may read from inside that
  tag, is read as before. A column's first `align` or
  `text-align` style (center or right) is set on each of its cells as
  `{ content, align }`. A `colspan` or `rowspan` cell (up to 100) is spread
  over empty cells, and one in the body is kept as the table's `spans`
  (`{ row, col, rowspan, colspan }`, row 0 the first body row). One in the head
  row, cut at the last row, or overlapping another is noticed once:
  `{ code: 'html_table_spans_spread', path, line, lines }`
  (`HTML_TABLE_SPANS_SPREAD`). A table holding a nested table, a
  list, a block element in a cell, or words outside its cells is kept as its
  words, as before, with one notice
  `{ code: 'html_table_kept_as_text', path, line, lines, why }`
  (`HTML_TABLE_KEPT_AS_TEXT`), `why` one of `nested_table`, `list`, `block`,
  `text_outside_cells` or `too_big` (its spans would spread past 100,000 cells). Both come in source order with the splits.
- The import counts its work from the text, before it parses, so every
  importer of the same text cuts it at the same line. Lines are those
  markdown-it reads: `\n`, `\r\n` and a lone `\r` each end a line, and a NUL
  counts as U+FFFD (its core rule `normalize`). Each line costs
  (depth + 1) × (2 + its UTF-8 bytes). Its depth is its quote and list markers
  plus one per 2 columns of indentation among them, a tab running to the next
  stop of 4; a blank line keeps the depth before it, and a line right after a
  non-blank line keeps at least that line's depth, as it may be lazy. The
  tests check the count is never below what markdown-it does to read the same
  lines: hostile shapes, seeded sweeps, and a seeded neighbour search
  (`import-work-search.test.mjs`). The budget is 16,000,000 (`IMPORT_WORK`);
  an ordinary 500 kB document uses at most a third of it
  (`ordinary-work.test.mjs`, nine shapes).
- Two rules keep text as plain text, every word, with Markdown syntax and tags
  in it shown as literal text, and `readMarkdown` says so with
  `{ code: 'import_work_spent', rule, path, line, lines }`: the path of the
  plain paragraph its first line went to, that line (from 1), and how many
  lines from it were kept as text. The budget gives one such notice; the line
  rule one per run of cut lines, a run being cut lines with consecutive
  numbers (any line not cut ends it), for the first `MAX_LINE_NOTICES` runs.
  Past those, one notice
  `{ code: 'import_line_notices_capped', rule: 'line', path, line, lines, runs, cut }`
  (`LINE_NOTICES_CAPPED`) stands for every later run: the paragraph of its
  first cut line, that line, `lines` up to the last cut line it stands for,
  and the `runs` and `cut` lines inside. In every notice, `line` to
  `line + lines - 1` is what it covers. So the line notices are at most
  `MAX_LINE_NOTICES` + 1, and the run notices' `lines` plus its `cut` add up
  to every cut line. They come in source order:
  - From the line where the work passes the budget, the rest of the text is
    one top-level paragraph, whitespace collapsed. Containers open at that
    line close there.
  - A line longer than `lineBytes` is one top-level paragraph, as typed.
    `IMPORT_WORK.lineBytes` is `null` until the shared pack sets it, and with
    `null` this rule cuts nothing; it applies only when the caller's `limits`
    give a number. The text before it and the text after
    it are each read as a document, so a quote, list or table open at that
    line ends there; the line makes no setext heading and defines no link
    reference. It is charged its bytes once. Inside an open code fence, the
    code after it starts with the fence's opening line again, so it stays
    code; in a list item that opening line makes a new item.
- One import, one budget. Each import makes one work meter from the same
  limits (`workMeter` in `import-work.js`), and everything it runs draws
  from it: the Liquid, MyST, Pandoc and MDX passes before the parse are charged
  the bytes they write (a body's indent, a table's cells, a callout's
  colons), and the parse's budget is what they left. A pass that runs out
  stops where it is: the lines from there on stay as written, and the parse
  keeps them as one plain paragraph with the same `budget` notice.
  `fromAsciiDoc`, `fromRst`, `fromLatex`, `fromWikitext` and `fromOrg` take
  the same `limits` as a second argument, `readHtml` as `options.limits` and
  `fromOutliner` and `readMdx` hand theirs to `readMarkdown`; each charges
  the bytes it reads and each run of inline text it parses (an attribute's
  expansion, a page's styles and each anchor tried too). Where the work
  passes the budget, the inline text still to read in that block is kept
  as written, and every block after it is one paragraph of plain text,
  every word, with one
  `{ code: 'import_work_spent', rule: 'budget', path, line, lines }` notice:
  the block where it passed (the doc's own path when nothing is kept), its
  first line and how many lines from there to the end. `readHtml` puts the
  notice at the first element kept as words. None of them throws past it.
- Behind the text's count, markdown-it's own count runs as a net. It counts
  each container as markdown-it enters it; should that pass the budget where
  the text's count said it would not, that container and the rest, at any
  level, the top one included, are kept as plain text, every word, with one
  notice of rule `net`. The shared cases never fire it; one
  in the wild means the text's count is wrong, and is a bug to report.
- Each list item split off at text after its nested list adds a notice
  `{ code: 'list_item_split', path, line, lines }`: the new item's path, its
  text's first source line (from 1) and how many lines it spans. Each value a
  fence's block loses as its old names fold adds
  `{ code: 'old_name_dropped', path, line, lines, name, current, fix }`: the
  dropped key's path, the fence's lines, the name dropped, the current name and
  `write <current>`. A ```` ```portabledoc ```` fence the import does not
  splice adds `{ code, path, line, lines, fix }` (`FENCE_KEPT_AS_CODE`): the
  path of the block that keeps it (the code block at block level; the list
  item or quote where it is inline code; the block whose text holds it), the
  fence's lines and the fix. Its code names the reason: `fence_not_json`,
  `fence_block_count` (not 1 to 50 blocks), `fence_too_deep` (as written, or
  where its blocks would sit), `fence_block_type`, `fence_unsafe_address`,
  `fence_invalid` (validate refuses it), `fence_id_used` (an earlier fence uses
  a block id) or `fence_place` (in a quote, or in text read flat, which hold no
  blocks). These come in source order, after any `budget` or `line` notice and
  before a `net` one. No portabledoc fence is kept as code or text without a
  notice: one of these, or, where the import keeps text whole past its limits
  or on a fall-back, the `import_work_spent`, `import_line_notices_capped` or
  `import_fell_back` notice that says why. Within the first
  `MAX_LINE_NOTICES` runs, a cut fence opening has a notice on its own line;
  past that, the capped notice covers it.
  Every notice's path names a value in the blocks, but `old_name_dropped`'s:
  the key it names was dropped, so it is not there, and the value that held it
  is.

## MDX

`readMdx(mdx, limits?)` reads MDX, Markdown with JSX as Docusaurus, Nextra and
Astro sites keep docs, as `readMarkdown` reads Markdown. Top-level `import` and
`export` statements are left out (one `mdx_esm_dropped` notice);
`<Tabs>` with `<TabItem value label>` children is a `tabs` block, each item's
Markdown its blocks; `<Admonition type title>` (and `<Callout>`, `<Aside>`) is a
callout, as Docusaurus' `:::tip` is; `{/* comments */}` are left out; any other
component's tags are left out and its children kept, one
`mdx_component_kept_as_text` notice naming it; an `{expression}` among words
keeps its source as inline code (one `mdx_expression_kept_as_code` notice).
Lowercase HTML (`<details>`) reads as in Markdown, and nothing changes in a
code fence or inline code.

## From HTML

```js
import { fromHtml, readHtml } from '@portable-doc/text';

fromHtml('<h2>Plan</h2><ul><li><input type="checkbox" checked> parse</li><li><input type="checkbox"> ship</li></ul>');
// the same blocks as fromMarkdown('## Plan\n\n- [x] parse\n- [ ] ship')
readHtml('<title>Notes</title><p>Hi <b>there</b></p>');
// { blocks: [{ type: 'paragraph', content: [...] }], notices: [], title: 'Notes' }
```

A page saved from a browser, a CMS export or a Google Docs HTML export reads
with no DOM: a small tokenizer, closing an open `<p>` before the next block and
an `<li>` before the next item as a browser does. `<h1>` to `<h6>` are
headings; `<p>` paragraphs; `<ul>` and `<ol>` lists, nested, an `<ol start>`
kept, and an item that opens with `<input type="checkbox">` (`checked` or not)
makes the list a checklist; `<blockquote>` a quote of its words and marks;
`<pre>` (or `<pre><code class="language-js">`, its language kept) code, with
its white space; `<hr>` a divider; an `<img>` on its own an image (its alt,
and a plain number width and height); a `<figure>` of one picture with its
`<figcaption>` a figure. A `<table>` is a table block, read as
[`fromMarkdown`](#from-markdown) reads a raw HTML table: its head row, cell
marks and links, align, and body spans kept as its `spans` (others spread with
an `html_table_spans_spread` notice); one holding a list, a block or a nested table keeps its words, as
before, with an `html_table_kept_as_text` notice naming why. A `<details>`
with a `<summary>` is an expandable (`open` kept), its body read as blocks. A
rendered alert box is a callout: GitHub's `div.markdown-alert-note` (`tip`,
`important`, `warning`, `caution`), Docusaurus' `div.theme-admonition-<type>`
or `div.admonition-<type>`, MkDocs Material's `div.admonition <type>`, and a
`role="note"` or `role="alert"` element. Its tone comes from the type as a
`> [!type]` marker's does; its title element (`p.markdown-alert-title`,
`p.admonition-title`, Docusaurus' heading) is its title unless it only names
the type; its first paragraph is its content and the rest its body. A custom
element holding a block (GitHub's table wrapper) reads as a `<div>`.
Inline, `<b>`/`<strong>`, `<i>`/`<em>`,
`<s>`/`<del>`/`<strike>` and `<code>` (and `<kbd>`, `<samp>`) are marks and
code, `<a href>` a link (only a safe address, as a Markdown link's), `<br>` a
line break, and an `<img>` among words a link to it labelled by its alt. White
space runs together as a browser shows it; entities are decoded. Script,
style, template and title text and comments are left out; any other tag
(`<div>`, `<span>`) keeps its words, a block-level one as its own
paragraphs. `readHtml` gives `{ blocks, notices, title }`, `title` the page's
`<title>`, its notices in line order; elements nested more than 64 deep keep
their words only, with one `nesting_kept_as_text` notice. Neither throws, and
the blocks pass `validate`.

A saved web page reads as its article only: the one `<main>`, else the one
`<article>`, else the one `role="main"`, else the container whose paragraphs
score best by length and commas, less its share of link words, when the words
outside it are a tenth of its own at most. Left out, inside it too: `<nav>`,
`<header>` and `<footer>` outside a `<main>` or `<article>`, an `<aside>`
mostly of links, `role` navigation, banner, contentinfo and complementary, an
id or class naming a cookie, consent, share, social, newsletter, breadcrumb,
sidebar or toc part, and hidden elements (`hidden`, `aria-hidden="true"`,
`display: none`). One `page_parts_left_out` notice counts what was left out
by kind, `{ code, path, line, left: { navigation: 1, cookie: 1, ... }, fix }`.
The title is the article's first h1 when the `<title>` holds it and more
(`Slow bread | Crumb blog`). `readHtml(html, { wholePage: true })` (and
`fromHtml`'s) reads the whole page, as before.

A page Word (Save as Web Page) or Google Docs (Download as HTML) wrote, told
by its generator meta, `mso-` styles or Docs' class names, is read by its
styles and classes too: a span's bold (600 or more), italic, line-through or
monospace font is a mark, Word's `mso-list` paragraphs and Docs' `lst-kix_`
lists are nested lists (ordered by the marker), Title, Subtitle and Heading 1
to 6 classes are headings (Title the doc's `title` too), and `<o:p>` filler is
dropped. One `office_html_read` notice names the generator, `word` or
`google-docs`. Each class counts once however often an element names it, and
each `<style>` rule is read once for the four properties marks come from, so
an element costs its own class names and style, never its rules' text again.

So `portable-doc lint` finds no problem the page's markup made, a paragraph
with no words (`<p>&nbsp;</p>`, `<p><b><br></b></p>`) is left out, headings
move up to start at h1 or h2 with no jump (a page's h1 over h3 sections reads
h1 over h2), and a heading whose anchor an earlier one has gets a numbered id
(`usage-2`), as `ids --dedupe` numbers it; each base remembers its next free
number, so a page of n such headings costs n tries. Each is one notice with its
`count`: `empty_paragraphs_dropped`, `heading_levels_moved`,
`heading_anchors_numbered`. A page that starts at h1 or h2, never jumps and
repeats no heading reads as written.

## From Org

`fromOrg(org)` reads an Emacs Org file into `{ doc, notices }`. `#+TITLE` is the
doc's `title`; `#+AUTHOR`, `#+DATE`, `#+LANGUAGE` and `#+FILETAGS` go under `meta`
as `author`, `date`, `lang` and `tags`. `*` to `******` are headings, a `TODO` or
`DONE`, a `[#A]` priority and `:tags:` kept as the heading's `meta`. Lists nest by
indent, and a `[ ]`, `[X]` or `[-]` box makes a checklist (`[-]` not checked, with
a notice). `#+BEGIN_SRC lang` and `#+BEGIN_EXAMPLE` are code, `#+BEGIN_QUOTE` a
blockquote, `#+BEGIN_NOTE`, `TIP`, `WARNING`, `IMPORTANT` and `CAUTION` callouts.
A `|---+---|` rule under a table's first row makes it the head. `*bold*`, `/italic/`,
`_underline_`, `+strike+`, `=verbatim=` and `~code~` are marks; `[[url][words]]`
and `[[url]]` links, `[[file:other.org]]` as `./other.org`. `[fn:1]` markers read
as `[1]`, their definitions one footnote block at the end. A drawer
(`:PROPERTIES:` … `:END:`) and any other `#+KEYWORD` line are dropped, and
`#+INCLUDE` kept as text, each with a notice. A mark's closer and a link's `]`
are found from lists made in one pass over each run of text, and marks nested
past validate's `MAX_DEPTH` are their text. `fromOrg(org, limits)` takes the
same limits as `readMarkdown`, with the same budget notice past them.

## From LaTeX

`fromLatex(latex)` reads a LaTeX article into `{ doc, notices }`: the body between
`\begin{document}` and `\end{document}` (else the whole file), `\title` as the doc's
`title`, `\author` and `\date` under `meta`. `\section` to `\subparagraph` are headings,
a `\label` after one its `id`; `\textbf`, `\emph`, `\textit`, `\texttt`, `\sout` and
`\underline` marks; `\href`, `\url` links and `\ref{label}` a `#label` link. itemize,
enumerate and description are lists, equation, align and `\[ \]` display equations that
keep their TeX, and a paragraph of one `$…$` an equation. tabular is a table (the first row
its head when `\hline` or `\midrule` follows it), verbatim and lstlisting code, a figure
with `\includegraphics` an image under its `\caption`, and `\footnote` a `[n]` marker with
one footnote block at the end. `%` comments are dropped. Any other command keeps its
argument words, any other environment its blocks, one notice per name; `\input` and
`\include` are not followed, a notice each. What `toLatex` writes reads back to the same
block types. Each `{…}` and `[…]` group's end, each `$` and `\(` closer and each
`\begin{name}` and `\end{name}` is found from one pass over the text it is in, so a page of
openers that never close is read once, not once per opener. `\verb`'s delimiter is a
printable ASCII character other than a letter or `*` (LaTeX reads a non-ASCII one as several
bytes); with any other, `\verb` is a command kept as its words.

## From AsciiDoc

`fromAsciiDoc(adoc)` reads an AsciiDoc file, such as an Antora page, into `{ doc, notices }`.
`= Title` is the doc's `title`; each `:name: value` entry goes under `meta` (an author line
under the title as `author`), and `{name}` is replaced in the text. `==` to `======` are
headings 2 to 6, and `[[id]]` or `[#id]` before a block (or `[[id]]` opening a heading) its
`id`. `*`, `.` and `-` lists nest by marker, a block after a `+` line is in the item above it,
and `[start=N]` or `1.` sets an ordered list's start. `[source,lang]` with `----` is code in that language, `....`
and an indented paragraph code too. `|===` is a table, `[cols]` its column count, its first row
the head with `options="header"` (or `%header`) or when a blank line follows it. `NOTE:`,
`TIP:`, `IMPORTANT:`, `WARNING:` and `CAUTION:` paragraphs and `[NOTE]` `====` blocks are
callouts in the tones `> [!type]` uses, a `.Title` their title, and `'''` is a divider. `*bold*`, `_italic_` and `` `code` `` are marks; `link:url[words]`,
`https://url[words]` and `<<id,words>>` links (`xref:other.adoc[]` as `./other.adoc`), and
`image::src[alt,width,height]` an image. Anything else keeps its words: a block macro or
directive (`ifdef::`, `include::`) and a description list as a paragraph, an example, sidebar,
quote or passthrough block its blocks, one `asciidoc_kept_as_text` notice per kind.
An attribute's value, its references replaced, is cut at `MAX_ATTRIBUTE` (65,536)
characters, with one such notice of kind `attribute value`; each value pasted is
charged on the import's meter, so references past the budget stay as written.
A `[cols]` naming more than `MAX_COLUMNS` (1,024) columns, or none, is not read:
the table takes its first line's columns. Marks and link words nested past
validate's `MAX_DEPTH` are their text.

## From reStructuredText

`fromRst(rst)` reads a reStructuredText file, such as a Sphinx page, into `{ doc, notices }`.
Section titles are underlined (or overlined too); their levels follow the order each adornment
is first seen, and a first title no other shares an adornment with is the doc's `title`. A field
list at the top (`:author: A. Writer`) goes under `meta`. `.. _label:` before a block is its `id`,
its case kept, and `` :ref:`label` `` a `#label` link with the section's words. `-`, `*`, `+`, `1.`, `#.` and
`(1)` lists nest by indent, a first number other than 1 their `start`. A paragraph ending in `::`
and `.. code-block:: lang` (`.. code::`, `.. sourcecode::`) give code (`text`, as `toRst` writes
code with no language, none), grid and simple tables a table with the rows above `+===+` (or
between the first two borders) its head, `.. list-table::` a table with its first row the head
under `:header-rows:`, `.. note::`, `tip`, `warning`, `danger`, `important`, `caution`,
`attention`, `hint`, `error` and `.. admonition:: Title` callouts in the tones `> [!type]` uses (a
bold first paragraph with more after it the title, as `toRst` writes one), and `.. image::` and
`.. figure::` an image (`:alt:`, `:width:`) or a figure with its caption. `**bold**`, `*italic*`
and ` ``code`` ` are marks; `` `words <url>`_ `` and `name_` with a `.. _name: url` target links.
Anything else keeps its words (another directive such as `toctree` its entries, a role its text),
one `rst_kept_as_text` notice per kind. A grid or simple table is charged `CELL_WORK` (64) a cell,
rows times columns, on the import's meter before it is built, so a table wider and longer than
the budget holds is not built: it and the rest are plain text with the budget notice. Marks and
links find their closers from lists made in one pass over each run of text, and label lines their
section in one pass from the end, so neither walks the rest of the page.

## From MediaWiki

`fromWikitext(wikitext)` reads a MediaWiki page's wikitext (MediaWiki, Fandom, a company wiki's
export) into `{ doc, notices }`. `=` to `======` headings take their level from the `=` count, and
a first `= Title =`, when no other heading has one `=`, is the doc's `title`. `''italic''`,
`'''bold'''` and `'''''both'''''` are marks, `<code>` code. `[[Page]]` and `[[Page|words]]` are
wikilinks, so `links --check` and `graph` work across an imported wiki; `[[File:x.png|thumb|caption]]`
is an image, a figure when framed with a caption; `[https://x words]` and bare URLs are links. `*`,
`#` and `*#` lists nest by marker count; `; term : text` (or a `:` line after it) is an item with the
term in bold. `{| … |}` tables read `|-` rows, `||` and `!!` cells, a first row of `!` cells the head
(a table of that row alone a head with no rows). `<ref>…</ref>` (and `<ref name=a />` again) is an
`[n]` marker, the notes one footnote block where `<references/>` (or `{{reflist}}`) stands, else at
the end; refs all named `fn-1` to `fn-n`, as `toWikitext` writes them, keep those numbers. `<syntaxhighlight lang>` and
`<source lang>` are code with that `lang`; `<pre>` and lines opening with a space code. `<nowiki>`
text is kept as written, `----` is a divider, `__TOC__` a toc block, and each `[[Category:X]]`
goes in `meta.tags`. A template `{{name|a|b}}` keeps its name and plain arguments as text, one
`wikitext_template_kept` notice per name; comments are left out. Templates are replaced in one
pass, innermost first, as replacing them round after round would: each notice is at the name's
first use in the order those rounds meet them. Each tag's close (`</ref>`, `</pre>`, `</code>`,
`</nowiki>`), a mark's closing quotes and a `[url`'s `]` are found from lists made in one pass
over the text, never by a scan from each opener; each template read is charged on the import's
meter, so templates nested past the budget stay as written.

## From Logseq or Roam

`fromOutliner(markdown)` reads a Logseq or Roam page, Markdown written as one outline, into
`{ doc, notices }`; read as plain Markdown the whole page would be one deep list. Leading
`key:: value` lines (or a first bullet of nothing but them) are the page's properties: `title::` is
the doc's `title`, `tags::` `meta.tags` and `alias::` `meta.aliases` (comma lists, `[[…]]` and `#`
taken off), any other key `meta` under its name, as `importMeta` reads it. A `# ` bullet (or one with
`heading:: true`, or `heading:: 3`) is a heading, its children its section; any other top-level
bullet is a paragraph, its children a nested list under it; a fenced bullet is code; `TODO` and
`DONE` bullets (`DOING`, `NOW`, `LATER`, `WAITING`, Roam's `{{[[TODO]]}}`) are a checklist, `DONE`
checked. A paragraph's or heading's `id:: uuid` is its id, and `((uuid))` a `#uuid` link worded with
its first words; a ref to a block that carries no id keeps its words (or the ref) as text, one
`outliner_ref_kept_as_text` notice each. `[[Page]]`, `#Page` and `#[[Long page]]` are wikilinks and
tags as `fromMarkdown` reads Obsidian's. `collapsed::` is dropped; other block properties are left
out, one `outliner_properties_dropped` notice naming their keys. The rest is `fromMarkdown`'s, its
notices at the page's own lines. `isOutliner(markdown)` says whether a note reads as one: a
`key:: value` line leads it, or it opens with a bullet, more than half its lines are bullets and it
has a `key::` line, a `((ref))`, a `#` heading bullet or a `TODO`/`DONE`; `import` reads such a note
with `fromOutliner`, and any with `--outliner`.

## From OPML

`fromOpml(opml)` reads an outline exported as OPML (Workflowy, Dynalist, OmniOutliner) into
`{ doc, notices }`. `<head>`'s `<title>` is the doc's `title` and `<dateCreated>` its `meta.date`. An
outline at the first two levels with children is an h2 or h3, its children its section; one without
is a list item; deeper outlines are nested list items. `_note` is a paragraph under its outline,
`type="link"` with `url` a link (the address kept, never fetched), and `_status="checked"` or a
`complete`/`_complete` attribute a checklist item. Entities are decoded and inline HTML in `text`
(`<b>`, `<i>`, `<a href>`, ...) read as marks. The parse charges each tag its bytes times its depth on
the import's meter, and each `<outline>` 2,048 more, so many short items are cut too; where it runs
out the rest of the outline's words are one paragraph, with the `budget` notice. Outlines past 16 levels are read as siblings, one `nesting_flattened` notice.
A file whose root is not `<opml>` gives `{ doc: null, failure }`. `import outline.opml` reads it.

## From DocBook

`fromDocBook(xml)` reads a DocBook 5 file whose root is an article, book, chapter or section into
`{ doc, notices }`. `<info>`'s `<title>`, `author` and `pubdate` are the doc's `title`, `meta.author`
and `meta.date`. Sections (and a book's chapters) are headings by depth, h2 first, each `xml:id` the
heading's id; `para`, `emphasis` (`role="strong"` bold), `literal` and its kin as code, and `link` with
`xlink:href` or `linkend` (a `#link`). Itemized, ordered (`startingnumber` kept) and variable lists,
tables (the `thead` row the head), `programlisting` and `screen` as code with their `language`, `note`,
`tip`, `warning`, `caution` and `important` as callouts with their title, figures as images (`fileref`
kept as a relative address, never read) and footnotes as markers with one footnote block. Any other
element keeps its words, one `markup_kept_as_text` notice per name. A DOCTYPE is never read and no
entity but the five XML ones is expanded, so nothing is fetched. The parse charges each tag its bytes
times its depth on the import's meter, as `fromOpml` does. Any other root gives `{ doc: null, failure }`.
`import guide.dbk` reads it, and so does a `.xml` file with one of those roots.

## From DokuWiki

`fromDokuWiki(text, limits, { page })` reads a DokuWiki page, a `.txt` file under `data/pages/`, into
`{ doc, notices }`. `======` to `==` are headings (six `=` level 1), and a lone first level 1 is the
`title`. `**bold**`, `//italic//`, `__underline__`, `''monospace''` and `<del>` are marks; `%%…%%`
and `<nowiki>` text is kept as written. `[[ns:page#part|words]]` links to `./ns/page.json#part`,
relative to the namespace of `page` (`ns:sub:name`), so the docs of a folder import link to each
other; `[[https://x|words]]` is a web link. `{{ns:x.png?200|alt}}` is an image at `./ns/x.png` with
its width; nothing is fetched or read. `<code lang>` is code, `<file lang name>` a figure of it with the
name as caption. Lines led by two spaces and `*` or `-` are list items nested by indent (8 levels),
other indented lines code; `^` and `|` rows are a table, a first row of `^` cells its head; `>` lines a
quote and `----` a divider. Each `~~NOTOC~~` or other macro is left out, one `dokuwiki_macro_dropped`
notice per name. Every line and inline run is charged to the import's meter. `import` reads a `.txt`
file under a `data/pages/` folder this way, and a folder import keeps the namespace folders.

## From plain text

`fromPlainText(text)` reads a plain `.txt` note, the shapes `toPlainText` writes and people type, into
`{ doc, notices }`. A line followed by a line of only `=` (h1) or only `-` (h2), at least half its
width, is a heading; `- `, `* `, `1. ` and `1) ` lines are list items, one level nested by indent; a
block indented four spaces or a tab, where no paragraph is open, is code; everything else is
paragraphs split on blank lines, soft wraps joined by a space. Marks, links and addresses stay text as
typed; nothing is fetched. Every line is charged to the import's meter; where it runs out the rest is
one paragraph, with the `budget` notice. `import note.txt` reads it.

## From RTF

`fromRtf(text)` reads an RTF file, as WordPad, TextEdit and older Word save it, into `{ doc, notices }`.
`\par` ends a paragraph and `\line` breaks a line; `\b`, `\i`, `\strike` and `\ul` are strong, em,
strikethrough and underline. A paragraph in a `\stylesheet` style named heading 1 to 6, or at
`\outlinelevel` 0 to 5, is a heading; one with a `\pntext` or `\listtext` marker is a list item (ordered
when the marker is a number); `\trowd` … `\cell` … `\row` are table rows (`\trhdr` the head); a
`HYPERLINK "url"` field is a link, its address kept when `safeUrl` keeps it and never fetched. `\info`'s
title and author are the doc's `title` and `meta.author`. `\'hh` is read in the `\ansicpg` code page and
`\uN` as Unicode, its `\ucN` fallback skipped. The font and colour tables, headers, footers and `\*`
destinations are skipped; `\pict` and `\object` too, with one `rtf_object_skipped` notice per kind; any
other group keeps its text. Every token is charged its length times its group depth on the import's meter;
where it runs out the rest keeps its words as one paragraph, with the `budget` notice. `import note.rtf`
reads it.

## From BibTeX

`fromBibtex(text)` reads a BibTeX or BibLaTeX `.bib` file into `{ doc, notices }`: a doc titled
References with one paragraph per entry, its `id` the citation key, so a `[@key]` citation (as the
Markdown import keeps Pandoc's) names it. Its words are "Authors (year). Title. Venue.", past three
authors the first and "et al."; its `doi` and `url` follow as links, never fetched. `@string` macros
and `#` joins are expanded, LaTeX accents (`\"{o}` to ö), `\ss` and its kin, escapes, dashes and braces
decoded; `@comment` and `@preamble` are skipped. The paragraphs go by first author's last name, then
year and title; a key met again keeps its line but not the id. Every character, macro expansion and
entry is charged on the import's meter; where it runs out the rest of the text is one paragraph, with
the `budget` notice. `import refs.bib` reads it.

## From BBCode

`fromBBCode(text)` reads a forum post in BBCode, as phpBB, vBulletin, XenForo and Steam take it and
`toBBCode` writes it, into `{ doc, notices }`; tags are read whatever their case. `[h1]` to `[h3]` are
headings, and so is a line all in `[b]`, its level from a `[size=N]` round it (200 a level 1, 150 a 2,
120 a 3, none a 4). `[b]`, `[i]`, `[u]`, `[s]` and `[code]` are marks, `[sup]` and `[sub]` text marks;
`[url=x]words[/url]` and `[url]x[/url]` are links and `[img]x[/img]` an image, each address kept when
`safeUrl` or `safeImageUrl` keeps it and never fetched. `[list]`, `[list=1]` and `[olist]` with `[*]`
items are lists, nested; `[quote]`, `[quote="name"]` and `[quote=name;id]` blockquotes with the name as
`cite` (a quote inside one is read before it); `[code]` or `[code=lang]` on its own a code block;
`[table]` with `[tr]`, `[th]` and `[td]` a table, a first row of `[th]` its head; `[spoiler]` an
expandable and `[hr]` a divider. `[color]`, `[font]`, `[size]` and any other tag are left out, their
words kept, with one `markup_kept_as_text` notice per kind. A tag left open closes at its parent's end.
Every tag and run of text is charged its length times the open tags on the import's meter, each table
cell more; where it runs out the rest keeps its words as one paragraph, with the `budget` notice.
`import post.bbcode` reads it.

## From Jira

`fromJira(text)` reads Jira wiki markup, the text of a Jira issue or comment, into `{ doc, notices }`,
and reads back what `toJira` writes with its words. `h1.` to `h6.` are headings; `*bold*`, `_italic_`,
`-strike-`, `+underline+` and `{{monospace}}` are marks, `^sup^` and `~sub~` text marked `sup` or `sub`;
`[words|url]`, `[url]` and bare addresses are links when `safeUrl` keeps them, else their words; `*` and
`#` lines are lists, nested by repeating the marker (`**`, `#*`); `||head||` and `|cell|` rows are a table,
a first row of head cells its head; `{code:lang}` and `{noformat}` are code, `{quote}` and `bq.`
blockquotes, `{info}` `{tip}` `{note}` `{warning}` and `{panel:title=…}` callouts with their tone and
title; `!url!` and `!url|alt=…!` are images, kept as their address and never fetched (a `..` path is its
words); `----` is a divider and `\x` and `&#n;` the character. Any other `{macro}` is dropped and its
words kept, one `markup_kept_as_text` notice per name. Every line, inline run, table cell, macro body
and closer search is charged on the import's meter; where it runs out the rest is one paragraph, with
the `budget` notice. `import issue.jira` and `convert --from jira` read it.

## From Gemtext

`fromGemtext(text)` reads a Gemini capsule's page (gemtext, `.gmi` or `.gemini`) into `{ doc, notices }`.
`#`, `##` and `###` lines are headings, a `#` on the first line the doc's title; `* ` lines a list and
`>` lines one blockquote per run; a ```` ``` ```` line opens and closes a code block, its alt text the
language when it is one word. `=> address words` is a link: a run of them right after a paragraph whose
words hold each link's words, in order, puts the links on those words, and any other run is a list of
links; an address ending in an image type is an image, its words the alt. `gemini://` and relative
addresses are kept as written (a path with a `..` step keeps only its words), any other when `safeUrl`
keeps it. No address is fetched and no file read. Every line and link search is charged on the import's
meter; where it runs out the rest is one paragraph, with the `budget` notice. `import capsule.gmi` and
`convert --from gemtext` read it.

## From Zim

`fromZim(text, limits, { page })` reads a Zim desktop wiki page (a notebook's `.txt` that opens with
`Content-Type: text/x-zim-wiki`) into `{ doc, notices }`. The header lines up to the first blank give
`meta.date` from `Creation-Date`. `======` to `==` lines are headings, six `=` level 1 and the first of
those the doc's title; `**bold**`, `//italic//`, `__highlight__`, `~~strike~~`, `''verbatim''`, `^{sup}`
and `_{sub}` are marks. `[[Page:Sub#part|words]]` links to `./Page/Sub.json#part` and `[[+Child]]` to
`./<page>/Child.json`, as the folder import names those docs (`page` is the page's file name); a web
address is kept when `safeUrl` keeps it. `{{./image.png?width=200}}` is an image with its width, kept as
written and never read. `*`, `1.` and `a.` items nest by tab; `[ ]`, `[*]`, `[x]` and `[>]` items make a
checklist, `[*]` checked, `[x]` struck out and `[>]` moved kept unchecked with one `markup_kept_as_text`
notice. `'''` blocks and `{{{code: lang="python"` objects are code; any other `{{{object` keeps its words,
one `markup_kept_as_text` notice per kind. A tab-indented run is a blockquote and `@tag` a tag, gathered
in `meta.tags`. A path with a `..` step, or led by `/` or `~`, keeps only its words. Every line and inline
run is charged on the import's meter; where it runs out the rest is one paragraph, with the `budget`
notice. `import Home.txt` reads a `.txt` with that header line as Zim and any other as plain text;
`convert --from zim` reads it too.

## From Typst

`fromTypst(text)` reads a Typst paper or report into `{ doc, notices }`, reading the markup and running
none of it. `=` to `======` are headings, a trailing `<label>` the heading's id; `*strong*`, `_emph_`,
`` `raw` ``, `#strike[…]` and `#underline[…]` are marks; `#link("url")[words]`, `#link(<label>)[words]` and
bare `https://` addresses are links (`safeUrl`). `-` and `+` lists nest by indent, ☐ and ☒ making a
checklist; `/ Term: description` lines and `#table(columns: n, table.header(…), […], …)` are tables;
```` ```lang ```` blocks are code; `$ … $` on its own line is an equation and `$…$` among words inline code,
both kept as their Typst source, with one `typst_math_kept` notice where TeX would read it otherwise.
`#figure(image("path"), caption: […])` is an image with the caption as its alt, and only a path inside
the doc's folder is kept (`typst_image_dropped` otherwise); `#footnote[…]` is a `[n]` marker and a note
in a footnote block; `#set document(title:, author:)` gives the title and `meta.author`. `#let`, `#show`,
`#import`, `#include`, `#eval` and any other code keep the words of their `[…]` content, with one
`typst_code_not_run` notice per kind; no file is read and no address fetched. Every line, bracket match
and table cell is charged on the import's meter; where it runs out the rest is one paragraph, with the
`budget` notice. `import paper.typ` reads it.

## From DITA

`fromDita(xml)` reads a DITA topic, concept, task or reference, as DITA-OT reads it, into
`{ doc, notices }`. `<title>` is the doc's `title`; `xml:lang` and the `<prolog>`'s `author`, `created`
and last `revised` dates are `meta.lang`, `meta.author`, `meta.date` and `meta.modified`. `shortdesc`
is the first paragraph; `section`, `example` and a nested topic are headings one level down (h2 first),
each `id` the heading's id. `p`, `b`, `i`, `codeph`, `uicontrol` and their kin are paragraphs and marks;
`ul`, `ol`, `sl`, `dl` and `steps` (each step's `cmd`, then its `info`) are lists; `note type` a callout
of its tone; `codeblock` code in its `outputclass="language-x"`; `simpletable` and CALS tables have their
`thead` or `sthead` row as the head. An `xref href` is a link (`#topic/id` as `#id`, `file.dita#id` as
`./file.dita#id`); an `image href` an image kept only as a web address or a relative one inside the
folder, never read. A `conref` is never resolved, one notice; any other element keeps its words, one
`markup_kept_as_text` notice per name. The parse is `fromDocBook`'s: a DOCTYPE is never read and no
entity but the five XML ones is expanded. A table is charged its whole grid on the import's meter before
it is built. What `toDita` writes reads back with its words. `import topic.dita` reads it.
## From an Obsidian canvas

`fromCanvas(text, limits, { title })` reads an Obsidian JSON Canvas board (`.canvas`) into `{ doc, notices }`,
`title` the file name. Each group node is a heading (its label) over the nodes whose box lies inside it, a
group inside another one level down; the nodes inside no group come first, under no heading, and each set
goes top to bottom, then left to right. A text node's Markdown is read by `readMarkdown` on the same meter;
a file node is a link to its path, a `.md` or `.canvas` as the relative `.json` the vault import writes and
an image as an image block, and is never read; a path that leaves the canvas's folder stays words. A link
node is a link to its url (`safeUrl`). Colours are dropped. The edges are a last Connections list, each
"from words → to words: label". The JSON's text, each node, each containment test, each text node and each
edge are charged on the import's meter; where it runs out the rest keeps its words as one paragraph, with
the `budget` notice. Text that is not JSON Canvas is a usage failure. Nothing is fetched.
`import board.canvas` reads it.

## From Confluence

`fromConfluence(xml)` reads Confluence storage format, the XHTML a page is saved as,
into `{ doc, notices }`. A fragment is read inside a root that declares the `ac` and `ri`
namespaces. `h1` to `h6` are headings; `p`, `strong`, `em`, `s`, `u`, `code` and `a href`
paragraphs, marks and links; an `ac:link` to an `ri:page` a wikilink to that page's title.
`ul` and `ol` are lists and `ac:task-list` a checklist (`complete` checked). A table's first
row of `th` is its head. The `code` macro is code in its `language` (`latex` an equation),
its CDATA body as written; `info`, `tip`, `note`, `warning` and `panel` are callouts with
their `title`; `expand` is an expandable and `toc` a toc block. An `ac:image` with `ri:url`
is an image when `safeImageUrl` keeps the address (a safe one, or a path with no scheme), else
only its words, and with `ri:attachment` one at `./<file>`, with a notice to copy it beside the
doc. Any other macro keeps its body's words, one notice per macro name. What `toConfluence`
writes reads back to the same block types. `fromConfluence(xml, limits)` takes the import limits
the other importers take: past the work budget the rest of the page is one paragraph of its
words, with one `import_work_spent` notice.

## Import formats

Each format `portable-doc import` reads is one file: `formats/<id>.js` here when this
package reads it, else `../cli/import-formats/<id>.js`. The file exports `format`: its
`order`, `id`, `name`, endings and how it reads a file. `import`, `convert --from`, the
MCP `import` tool and the playground take their formats from those files, so a format is
added by adding its file and nothing else. `@portable-doc/text/formats/<id>` is a format
of this package as a module: `format.read(text, { name, limits })` reads a file's text as
`portable-doc import` does (typed by `formats.d.ts`). The table is written from the files.

<!-- import-formats:start -->
<!-- Built from packages/text/formats/*.js and packages/cli/import-formats/*.js by `node packages/cli/import-formats-readme.mjs`; the housekeeping job keeps it current on main. -->

| Id | Format | Endings | Its file | Playground opens it |
|---|---|---|---|---|
| `markdown` | Markdown (GFM) | `.md`, `.markdown` | `../cli/import-formats/markdown.js` | yes |
| `html` | HTML page | `.html`, `.htm` | `../cli/import-formats/html.js` | yes |
| `notebook` | Jupyter notebook | `.ipynb` | `../cli/import-formats/notebook.js` | yes |
| `asciidoc` | AsciiDoc | `.adoc`, `.asciidoc` | `formats/asciidoc.js` | yes |
| `rst` | reStructuredText | `.rst` | `formats/rst.js` | yes |
| `mdx` | MDX | `.mdx` | `../cli/import-formats/mdx.js` | yes |
| `csv` | CSV table | `.csv` | `../cli/import-formats/csv.js` | yes |
| `tsv` | TSV table | `.tsv` | `../cli/import-formats/tsv.js` | yes |
| `org` | Emacs Org | `.org` | `formats/org.js` | yes |
| `latex` | LaTeX article | `.tex` | `formats/latex.js` | yes |
| `feed` | RSS or Atom feed | `.rss`, `.atom`, `.xml` | `../cli/import-formats/feed.js` | no |
| `confluence` | Confluence storage format | `.confluence`, `.xml` | `formats/confluence.js` | yes |
| `wikitext` | MediaWiki page | `.wiki`, `.mediawiki` | `formats/wikitext.js` | yes |
| `opml` | OPML outline | `.opml` | `formats/opml.js` | yes |
| `quarto` | Quarto document | `.qmd` | `formats/quarto.js` | yes |
| `marp` | Marp or Slidev deck | `.marp`, `.md` | `formats/marp.js` | yes |
| `docbook` | DocBook 5 | `.dbk`, `.xml` | `formats/docbook.js` | yes |
| `text` | Plain text note | `.txt` | `../cli/import-formats/text.js` | yes |
| `zim` | Zim wiki page | `.txt` | `formats/zim.js` | yes |
| `rtf` | RTF document | `.rtf` | `formats/rtf.js` | yes |
| `bibtex` | BibTeX references | `.bib` | `formats/bibtex.js` | yes |
| `bbcode` | BBCode forum post | `.bbcode`, `.bb` | `formats/bbcode.js` | yes |
| `jira` | Jira wiki markup | `.jira` | `formats/jira.js` | yes |
| `gemtext` | Gemini gemtext page | `.gmi`, `.gemini` | `formats/gemtext.js` | yes |
| `canvas` | Obsidian JSON Canvas | `.canvas` | `formats/canvas.js` | yes |
| `slack` | Slack channel export | `.slack`, `.json` | `formats/slack.js` | yes |
| `asyncapi` | AsyncAPI description | `.asyncapi`, `.json` | `formats/asyncapi.js` | yes |
| `insomnia` | Insomnia export (v4) | `.insomnia`, `.json` | `formats/insomnia.js` | yes |
| `jsonschema` | JSON Schema | `.jsonschema`, `.json` | `formats/jsonschema.js` | yes |
| `openapi` | OpenAPI 3 description | `.openapi`, `.json` | `formats/openapi.js` | yes |
| `openrpc` | OpenRPC document | `.openrpc`, `.json` | `formats/openrpc.js` | yes |
| `postman` | Postman collection (v2.1) | `.postman_collection`, `.json` | `formats/postman.js` | yes |
| `vtt` | WebVTT captions | `.vtt` | `formats/vtt.js` | yes |
| `composer` | PHP composer.json | `.composer`, `.json` | `formats/composer.js` | yes |
| `srt` | SubRip captions | `.srt` | `formats/srt.js` | yes |
| `chat-export` | ChatGPT or Claude conversation export | `.json` | `../cli/import-formats/chat-export.js` | no |
| `creole` | WikiCreole page | `.creole` | `formats/creole.js` | yes |
| `textile` | Textile page | `.textile` | `formats/textile.js` | yes |
| `typst` | Typst document | `.typ` | `formats/typst.js` | yes |
| `man` | roff man page | `.man`, `.1`, `.2`, `.3`, `.4`, `.5`, `.6`, `.7`, `.8` | `formats/man.js` | yes |
| `moinmoin` | MoinMoin wiki page | `.moin` | `formats/moinmoin.js` | yes |
| `djot` | Djot page | `.dj`, `.djot` | `formats/djot.js` | yes |
| `fountain` | Fountain screenplay | `.fountain`, `.spmd` | `formats/fountain.js` | yes |
| `muse` | Emacs Muse text | `.muse` | `formats/muse.js` | yes |
| `vimwiki` | VimWiki page | `.vimwiki` | `formats/vimwiki.js` | yes |
| `haddock` | Haddock markup | `.haddock` | `formats/haddock.js` | yes |
| `jats` | JATS journal article | `.nxml`, `.jats` | `formats/jats.js` | yes |
| `norg` | Neorg note | `.norg` | `formats/norg.js` | yes |
| `pmwiki` | PmWiki page | `.pmwiki` | `formats/pmwiki.js` | yes |
| `pod` | Perl POD | `.pod`, `.pm` | `formats/pod.js` | yes |
| `rdoc` | RDoc markup | `.rdoc` | `formats/rdoc.js` | yes |
| `twiki` | TWiki or Foswiki topic | `.twiki`, `.foswiki` | `formats/twiki.js` | yes |
| `xwiki` | XWiki page | `.xwiki` | `formats/xwiki.js` | yes |
| `pandoc-json` | Pandoc JSON AST | `.pandoc`, `.json` | `formats/pandoc-json.js` | yes |
| `tei` | TEI P5 XML | `.tei` | `formats/tei.js` | yes |
| `markua` | Markua manuscript | `.markua` | `formats/markua.js` | yes |
| `dita` | DITA topic | `.dita` | `formats/dita.js` | yes |
| `graphql` | GraphQL schema | `.graphql`, `.graphqls`, `.gql` | `formats/graphql.js` | yes |
| `proto` | Protocol Buffers | `.proto` | `formats/proto.js` | yes |
| `sql` | SQL schema | `.sql` | `formats/sql.js` | yes |
| `dockerfile` | Dockerfile | `.dockerfile` | `formats/dockerfile.js` | yes |
| `makefile` | Makefile or justfile | `.mk`, `.just` | `formats/makefile.js` | yes |
| `terraform` | Terraform module | `.tf` | `formats/terraform.js` | yes |
| `dotenv` | dotenv example file | `.env` | `formats/dotenv.js` | yes |
| `http` | HTTP request file | `.http`, `.rest` | `formats/http.js` | yes |
| `brewfile` | Homebrew Brewfile | `.brewfile` | `formats/brewfile.js` | yes |
| `bruno` | Bruno request file | `.bru` | `formats/bruno.js` | yes |
| `caddyfile` | Caddyfile | `.caddyfile` | `formats/caddyfile.js` | yes |
| `codeowners` | CODEOWNERS file | `.codeowners` | `formats/codeowners.js` | yes |
| `nginx` | nginx config | `.nginx` | `formats/nginx.js` | yes |
| `systemd` | systemd unit file | `.service`, `.timer`, `.socket`, `.path` | `formats/systemd.js` | yes |
| `txt2tags` | txt2tags source | `.t2t` | `formats/txt2tags.js` | yes |
| `editorconfig` | EditorConfig file | `.editorconfig` | `formats/editorconfig.js` | yes |
| `pyrequirements` | pip requirements file | `.in` | `formats/pyrequirements.js` | yes |
| `csproj` | .NET project file | `.csproj`, `.fsproj`, `.vbproj` | `formats/csproj.js` | yes |
| `gomod` | Go module file | `.mod` | `formats/gomod.js` | yes |
| `packagejson` | npm package.json | `.packagejson`, `.json` | `formats/packagejson.js` | yes |
| `securitytxt` | security.txt (RFC 9116) | `.securitytxt` | `formats/securitytxt.js` | yes |
| `pom` | Maven pom.xml | `.pom` | `formats/pom.js` | yes |
| `sitemap` | Sitemap (sitemaps.org) | `.sitemap` | `formats/sitemap.js` | yes |
| `epub` | EPUB book | `.epub` | `../cli/import-formats/epub.js` | no |
| `docx` | Word file | `.docx` | `../cli/import-formats/docx.js` | no |
| `odt` | OpenDocument text | `.odt` | `../cli/import-formats/odt.js` | no |
| `xlsx` | Excel workbook | `.xlsx` | `../cli/import-formats/xlsx.js` | no |
| `pptx` | PowerPoint deck | `.pptx` | `../cli/import-formats/pptx.js` | no |
| `mhtml` | MHTML web archive | `.mhtml`, `.mht` | `../cli/import-formats/mhtml.js` | no |
| `enex` | Evernote export | `.enex` | `../cli/import-formats/enex.js` | no |
| `bear` | Bear backup | `.bear2bk` | `../cli/import-formats/bear.js` | no |
| `textbundle` | TextBundle or TextPack | `.textbundle`, `.textpack` | `../cli/import-formats/textbundle.js` | no |
| `scrivener` | Scrivener project (.scriv) | a folder | `../cli/import-formats/scrivener.js` | no |
| `sidebar-site` | Docsify or VuePress site | a folder | `../cli/import-formats/sidebar-site.js` | no |
| `github-wiki` | GitHub or GitLab wiki clone | a folder | `../cli/import-formats/github-wiki.js` | no |
| `joplin` | Joplin export folder | a folder | `../cli/import-formats/joplin.js` | no |
| `keep` | Google Keep export folder | a folder | `../cli/import-formats/keep.js` | no |
| `zettel` | Zettelkasten folder | a folder | `../cli/import-formats/zettel.js` | no |
| `medium` | Medium export folder | a folder | `../cli/import-formats/medium.js` | no |
| `notion` | Notion export folder | a folder | `../cli/import-formats/notion.js` | no |
| `confluence-html` | Confluence space HTML export folder | a folder | `../cli/import-formats/confluence-html.js` | no |
| `bundle` | portable-doc bundle (.pdoc.zip) | `.zip` | `../cli/import-formats/bundle.js` | no |
| `avro` | Avro schema | `.avsc` | `formats/avro.js` | yes |
| `har` | HAR (HTTP Archive) | `.har` | `formats/har.js` | yes |
| `crontab` | crontab | `.crontab`, `.cron` | `formats/crontab.js` | yes |
| `redirects` | _redirects file | `.redirects` | `formats/redirects.js` | yes |
| `vercel` | Vercel vercel.json | `.vercel`, `.json` | `formats/vercel.js` | yes |
| `gemfile` | Ruby Gemfile | `.gemfile` | `formats/gemfile.js` | yes |
| `renovate` | Renovate config | `.renovaterc`, `.json` | `formats/renovate.js` | yes |
| `tsconfig` | TypeScript tsconfig.json | `.tsconfig`, `.json` | `formats/tsconfig.js` | yes |
| `turbo` | Turborepo turbo.json | `.turbo`, `.json` | `formats/turbo.js` | yes |
| `prettierrc` | Prettier config | `.prettierrc`, `.json` | `formats/prettierrc.js` | yes |
| `eslintrc` | ESLint config | `.eslintrc`, `.json` | `formats/eslintrc.js` | yes |
| `firebase` | Firebase firebase.json | `.firebase`, `.json` | `formats/firebase.js` | yes |
<!-- import-formats:end -->

## Import notices

Every importer here emits notice codes only from one table, `NOTICE_CODES` in
`notice-codes.js`, so a script reading `import --json` can rely on a code. One
situation has one code: the notices of `markup_kept_as_text`,
`include_not_followed` and `nesting_flattened`, and `nesting_kept_as_text`'s
from Confluence and LaTeX, name their importer in `importer`. The Markdown
readers (mdx, quarto, opml, outliner) may emit any `markdown` code too. The
table below is written from that file; `notice-codes.test.mjs` fails when it
is stale or an importer emits a code not in it.

<!-- notice-codes:start (written from notice-codes.js) -->
| Code | Meaning | Importers |
| --- | --- | --- |
| `import_work_spent` | the import's work meter ran out (`rule`: budget, line or net): the rest is kept as plain text | every importer |
| `import_line_notices_capped` | past the cap on line notices, one notice covers the rest of the long lines | markdown |
| `import_fell_back` | the whole text is kept as one code block | markdown |
| `nesting_kept_as_text` | blocks nested past the limits keep their words in the block above | markdown, html, confluence, latex |
| `nesting_flattened` | elements or outlines nested past the limit are read one level up; every word is kept | docbook, opml |
| `markup_kept_as_text` | a command, environment, macro or element with no doc form keeps its words | latex, confluence, docbook, bbcode, jira |
| `include_not_followed` | an include is kept as written; the file it names is never read | markdown, latex, org |
| `list_item_split` | a list item's text is split into a new item | markdown |
| `old_name_dropped` | a field under an old name is dropped for its current name | markdown |
| `block_id_used` | a `{#id}` an earlier block has stays as text | markdown |
| `comments_dropped` | HTML comments are left out; `count` says how many | markdown |
| `fence_not_json` | a portabledoc fence that is not JSON is kept as code | markdown |
| `fence_block_count` | a portabledoc fence with no blocks or too many is kept as code | markdown |
| `fence_too_deep` | a portabledoc fence nested past validate's limits is kept as code | markdown |
| `fence_block_type` | a portabledoc fence with a block type a fence may not hold is kept as code | markdown |
| `fence_unsafe_address` | a portabledoc fence with an unsafe address is kept as code | markdown |
| `fence_invalid` | a portabledoc fence validate refuses is kept as code | markdown |
| `fence_id_used` | a portabledoc fence with an id an earlier fence uses is kept as code | markdown |
| `fence_place` | a portabledoc fence where no blocks may sit is kept as code or text | markdown |
| `html_table_kept_as_text` | an HTML table that cannot be read keeps its words (`why`) | markdown, html |
| `html_table_spans_spread` | colspan or rowspan cells that could not be kept as body spans are spread over empty cells | markdown, html |
| `iframe_not_embedded` | an `<iframe>` is kept as before, not embedded (`host`) | markdown |
| `shortcode_kept_as_text` | a Hugo shortcode with no doc form is kept as written | markdown |
| `shortcode_options_dropped` | a Hugo shortcode is read without some of its arguments (`options`) | markdown |
| `liquid_tag_kept_as_text` | a Liquid tag with no doc form is kept as written | markdown |
| `myst_directive_kept_as_code` | a MyST directive with no doc form is kept as code | markdown |
| `myst_toctree_placeholder` | a MyST `{toctree}` is a toc of the doc's own headings; its entries are not read | markdown |
| `pandoc_div_unwrapped` | a Pandoc `:::` div with no callout class is unwrapped (`classes`) | markdown |
| `pandoc_citations_kept` | Pandoc `[@key]` citations are kept as inline code (`keys`) | markdown |
| `mdx_esm_dropped` | import and export lines are left out (`count`) | mdx |
| `mdx_component_kept_as_text` | a JSX component with no doc form keeps its words | mdx |
| `mdx_expression_kept_as_code` | a `{expression}` is kept as inline code (`count`) | mdx |
| `quarto_options_dropped` | render settings in the front matter are left out (`keys`) | quarto |
| `quarto_echo_false` | a cell Quarto hides with echo: false is kept as code | quarto |
| `empty_paragraphs_dropped` | empty paragraphs are left out (`count`) | html |
| `heading_levels_moved` | heading levels are moved so they start at the top and do not skip | html |
| `heading_anchors_numbered` | headings with the same anchor get a number after it | html |
| `page_parts_left_out` | the parts around the article are left out (`left`); --whole-page keeps them | html |
| `office_html_read` | the page is read as office HTML (`generator`) | html |
| `org_block_kept_as_code` | a `#+BEGIN_` block with no doc form is kept as code | org |
| `org_keyword_dropped` | a `#+KEYWORD` line with no place in a doc is left out | org |
| `org_drawer_dropped` | a `:DRAWER:` is left out | org |
| `org_checkbox_partial` | a `[-]` checkbox is read as not checked | org |
| `confluence_attachment_relative` | an attachment is kept as a relative address; copy it beside the doc | confluence |
| `docbook_image_dropped` | an image whose fileref is not inside the folder is left out; its words are kept | docbook |
| `docbook_doctype_ignored` | the DOCTYPE is never read: no entity it declares is expanded | docbook |
| `docbook_entity_kept` | an entity other than the five XML ones is kept as written | docbook |
| `asciidoc_kept_as_text` | AsciiDoc with no doc form keeps its words (`kind`) | asciidoc |
| `rst_kept_as_text` | reStructuredText with no doc form keeps its words (`kind`) | rst |
| `wikitext_template_kept` | a template keeps its name and plain arguments as text (`name`) | wikitext |
| `outliner_ref_kept_as_text` | a block reference with no block to link is kept as text (`id`) | outliner |
| `rtf_object_skipped` | a picture or embedded object is left out, never run (`kind`, `count`) | rtf |
| `outliner_properties_dropped` | block properties other than id, heading and collapsed are left out (`keys`) | outliner |
<!-- notice-codes:end -->

## Import meta

Every importer gives a source's title and metadata the same doc fields, whatever the
format calls them. `importMeta(doc)` (`import-meta.js`) is that mapping, and each importer
ends with it:

| Field | What it holds | From |
|---|---|---|
| `title` | the title, trimmed | front matter `title:`, `<title>`, `#+TITLE`, `\title`, `= Title`, a lone first rST title, a notebook's metadata title, `dc:title` |
| `meta.lang` | a BCP 47 tag: `Norwegian`, `norsk` and `NB` as `nb`, `en_us` as `en-US`; a name it does not know as written | `lang:` or `language:`, `<html lang>`, `#+LANGUAGE`, babel's main option, `:lang:`, `dc:language` |
| `meta.author` | a string, or a list when the source names more than one | `author:` or `authors:`, `<meta name="author">`, `#+AUTHOR`, `\author`, the AsciiDoc author line, `dc:creator`, a notebook's `authors` |
| `meta.date` | ISO 8601 when it reads as a date (`2 December 2026`, `December 2, 2026`, `02.12.2026`, `<2026-12-02 Wed>`), else as written | `date:`, a date meta tag, `#+DATE`, `\date`, `:revdate:`, `dc:date`, Word's created date |
| `meta.tags` | a list; `docs, guide` as `[docs, guide]` | `tags:` or `keywords:`, a keywords meta tag, `#+FILETAGS`, Evernote tags |
| `meta.source` | where it came from | a web address `import` fetched, Evernote's source URL |

`language`, `locale` and `dc:language` are read as `lang`; `authors` and `creator` as
`author`; `keywords` and `tag` as `tags`; `revdate` as `date`, unless the source has that
key too. Any other key stays under `meta` as the source wrote it. `htmlMeta(html)` reads an
HTML page's head (`<html lang>`, and `author`, `date` and `keywords` meta tags) for it.
Confluence storage format and CSV hold no title or metadata of their own.

## Round trip

In readable mode, heading, paragraph, list, code, table,
blockquote, divider, diagram, equation (its `tex` and `display: true`, or no
`display`) and an image of `src` and `alt` come back from `fromMarkdown(toMarkdown(doc))`
as an equivalent doc: the same blocks once ids are dropped, and inline content
compared as text runs with their marks. Every other type comes back as whatever
its Markdown reads as, such as a callout or pullquote as a quote.

Round-trip mode decides per block by trying it: it writes the block, reads it
back and compares, never by a list of types.

- A block is written in its own Markdown when that reads back as exactly the
  block, ids and all.
- Otherwise it goes in a portabledoc fence, when import splices that fence
  (`checkFence`, the importer's own rule).
- Otherwise it is written readably and listed in `lost` as
  `{ path, id, type, reason }`, with a `fix` when the reason is
  `old_name_dropped`.
- A block whose neighbour changes how it reads, such as an emphasised
  paragraph right after a diagram, is fenced.
- A fence reusing an earlier fence's id is lost, as import would keep it back.
- A heading with an id is written as `## Install {#install}`, which import
  reads back as its id. One whose id import would not take (a space or a brace
  in it) is fenced; one reusing an earlier heading's or fence's id is lost.
- A callout is written as a `> [!tone]` quote with each block of its body
  inside, decided the same way, so one that cannot be kept is listed under its
  own path (`/blocks/0/slots/body/1`); a callout that line cannot hold (a
  title, a tone import does not know) is fenced whole.
- A footnote that ends the doc is written as `[^1]: The source.` lines, which
  import reads back into one footnote at the end. One anywhere else, inside a
  callout, or whose note holds a line break or more than its text, is lost.
- A list is written as indented items with their blocks inside exactly when
  that reads back as the list. An item's blocks are written in their own
  Markdown, and of those import keeps only nested lists as an item's blocks,
  so a list whose item holds any other block is fenced whole, or listed
  in `lost` as a whole when a fence cannot hold it (an image, an unsafe link).

<!-- round-trip-types:start -->
<!-- Built from the fence types and the forms that read back in their own Markdown by `node packages/text/scripts/write-readme.mjs`; `npm run check` fails when this part is stale. -->
The round trip is lossless only for blocks of these types, and only where import accepts the block:

- in their own Markdown or a portabledoc fence: `callout`, `chart`, `code`, `diagram`, `divider`, `eyebrow`, `heading`, `heatmap`, `list`, `paragraph`, `pullquote`, `stat`, `stats`, `table`;
- in their own Markdown only, for the forms that read back as themselves: `blockquote`, `diff`, `equation`.
<!-- round-trip-types:end -->

Round-trip mode reads the Markdown back once per block and once for the whole.
On the block goldens, round-trip costs tenths of a millisecond of CPU a block
once warm, and about a millisecond on a cold first call; readable mode costs
microseconds a block, so round-trip costs tens of times as much.
`node packages/text/bench-round-trip.mjs [runs]` measures it on your machine,
taking the median of `runs` warm runs (default 7); anything but a positive whole
number stops it with a usage line.

The round-trip test checks this on every block type the schema names, with
forms read from the schema and the goldens, not a hand list:

- each golden, with canonical key names and as the pack writes it;
- each value of a boolean or enum and of a small range (every heading level),
  and a sample for the other keys;
- the type empty, and with each array key empty;
- every string as whitespace.

Each form is tried bare, as a list item's child and inside a callout. A form of
a type a fence may not hold must be reported lost, unless its own Markdown
reads back as it, so a type is kept only once import accepts it.

`node --test packages/text/*.test.mjs` runs every text test. Among them, they
check that every spec type has a handler, that every golden renders to clean
text, and the import rules, round trip and hostile input. The import-work
test sweeps 300 seeded documents; `IMPORT_WORK_SWEEP=20000` runs a longer
sweep (several minutes).
