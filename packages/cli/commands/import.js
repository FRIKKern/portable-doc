// SPDX-License-Identifier: Apache-2.0
// `portable-doc import`: turn a Markdown, notebook, HTML or EPUB file into a doc.

import fs from 'node:fs';
import path from 'node:path';
import { fromDokuWiki, fromOrg } from '@portable-doc/text';
import { everythingIn, filesUnder, isFolder } from '../check.js';
import { isCsv, readCsv } from '../csv-import.js';
import { dataImages, writeDataImages } from '../data-images.js';
import { dryRunImport } from '../dry-run.js';
import { checkFolder, reportCheck } from '../import-check.js';
import { importSplit, splitLevel } from '../import-split.js';
import { INPUT_FORMATS, TEXT_READS, dokuPage, fileRow, formatOf, htmlDoc, markdownDoc, namedRow } from '../import-formats.js';
import { idLine, withIds } from '../import-ids.js';
import { noteReport, printReport } from '../import-report.js';
import { isNotebook, readNotebook, writeImages } from '../notebook-import.js';
import { relinkDoc } from '../import-links.js';
import { isNotion, isNotionHtml, notionDoc, notionHtml, notionLinks, notionTargets } from '../import-notion.js';
import { watchNotes } from '../import-watch.js';
import { dotRelative, fetchText, fullAddresses } from '../import-url.js';
import { isWeb } from '../links-external.js';
import { entryWriter } from '../inside-folder.js';
import { leftOut } from '../left-out.js';
import { whyNotRead } from '../refused-files.js';
import { UsageError, jsonText, parseArgs, read, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';

// Each format file's own paragraph (its `help`), in the table's order: a format added by its file says what it reads here.
const FORMAT_HELP = INPUT_FORMATS.filter((row) => row.help).map((row) => `${row.help.trim()}\n`).join('');

export const order = 6;
// Keep --from validation and help in sync with the format table.
const FILE_IDS = INPUT_FORMATS.filter((row) => !row.folder).map((row) => row.id);
const FOLDER_ROWS = INPUT_FORMATS.filter((row) => row.folder);
const FOLDER_IDS = FOLDER_ROWS.map((row) => row.id);
function wrappedIds(ids, indent = ' '.repeat(24), width = 118) {
  const words = ids.map((id, i) => (i < ids.length - 1 ? `${id},` : id));
  const lines = [];
  for (const word of words) {
    if (lines.length && lines[lines.length - 1].length + word.length + 1 <= width) lines[lines.length - 1] += ` ${word}`;
    else lines.push(`${indent}${word}`);
  }
  return lines.join('\n');
}
export const synopsis = '[file]';
export const summary = 'turn a Markdown, notebook or HTML file into a doc';
export const usage = `Usage: portable-doc import [file] [-o out] [--json] [--ids] [--allow-svg] [--keep-data-images] [--whole-page] [--all-cells] [--outliner] [--thread <ts>] [--report [--strict]] [--dry-run] [--from <format>]
       portable-doc import <https address> -o <file> [--json] [--ids]
       portable-doc import <book.epub> -o <file> [--split] [--json] [--ids]
       portable-doc import <file.docx> -o <file> [--json] [--ids]
       portable-doc import <book.xlsx> [-o <file>] [--sheet <name> | --all-sheets] [--no-head] [--json] [--ids]
       portable-doc import <notebook.enex> -o <folder> [--json] [--ids]
       portable-doc import <note.textbundle> -o <file> [--json] [--ids]
       portable-doc import <folder> -o <folder> [--json] [--ids] [--check] [--keep-links] [--notion | --no-notion] [--drafts] [--from <folder-format>] [--keep-ids] [--keep-wikilinks] [--report [--strict] [--verbose]]
       portable-doc import <folder> -o <folder> --watch [--prune] [--ids] [--keep-links]

Reads GFM Markdown and prints it as a doc, { "blocks": [...] }, that passes validate.
A settings or key file that no format reads by its name (.yaml, .npmrc, id_rsa, Dockerfile), code, and a text that looks
like settings, a password or a key are refused, exit 2; --from names a format, or markdown to take ordinary text as it is.
Text from stdin has no name: it is read as Markdown, or as --from says, and not looked over for settings, passwords or keys.
A Jupyter notebook (.ipynb, nbformat 4) imports too: Markdown cells as their blocks, code cells as code in
the kernel's language, stream, text and error outputs as terminal blocks without colour codes, and png or jpeg
outputs written beside the -o doc as image blocks named for it (-o out/a.json gives a-cell-N.png; left out
on stdout, one notice); HTML outputs are left out with a notice. Its title is the notebook's metadata title,
else the first # heading. A Markdown cell's attached image (attachment:plot.png) is written beside the -o doc as
a-cell-N-plot.png (a data: image on stdout). Jupyter Book's cell tags are honoured: remove-cell, remove-input
and remove-output leave that part out; hide-input and hide-cell fold the code into an expandable "Show code",
hide-output the outputs into "Show output"; one notebook_cell_tags notice counts them. --all-cells ignores the tags.
An HTML page (.html or .htm) imports too: headings, paragraphs, lists, quotes, code, dividers, images,
figures, tables, <details> as expandables and alert boxes as callouts, with their marks and links, as fromHtml
reads them; its <title> is the doc's title. Only the page's article is read: navigation, header, footer,
sidebars, cookie banners, share buttons and hidden parts are left out, counted in one page_parts_left_out notice.
An http or https address is fetched (10 s, 5 redirects, 5 MB at most; a github.com blob page through its raw
form) and imported as Markdown, -o required: each relative link and image becomes a full address under it,
and meta.source is the address. A body that is not text, or HTML, is refused; a failed fetch exits 2.
Only public addresses are fetched, each redirect too: localhost, loopback, private, link-local (such as
169.254.169.254), shared, multicast and reserved addresses, however written, are refused, exit 2.
An EPUB book (.epub) imports too, -o required: its spine's chapters in order, each read as an HTML page is
(the nav and a cover-only page left out), its dc:title the doc's title and dc:language, dc:creator and dc:date
its meta lang, author and date; its images written beside the doc as <doc>-images/<file>, and a link to another
chapter becomes its #anchor. A DRM-protected book (META-INF/encryption.xml) is refused, exit 2.
A Word file (.docx) imports too, -o required: Title and heading styles (or outline levels) as the title and headings,
numbered and bulleted paragraphs as nested lists (a list that goes on after other words keeps its next number), lines
with a checkbox as checklists, quote styles as quotes, tables (a header row as the head), links, bold, italic, strike,
raised, lowered and monospace runs as marks, an equation as an equation block, or as words among words, and embedded png, jpeg, gif or webp images written beside the doc as
<doc>-images/<file>, alt from the picture's description; other content keeps its words, and what is left out
is one docx_left_out notice per kind, with its count.
An OpenDocument text file (.odt, from LibreOffice or Google Docs) imports too, -o required: its Title paragraph and
text:h headings by outline level, lists nested and numbered by their list style (one that goes on from an earlier list
keeps its next number), checkbox lines as checklists, Quotations as quotes, Preformatted Text as code, tables (header rows as
the head), links, bold, italic, underline, strike, raised, lowered and monospace spans as marks, notes as [n] markers and one footnote block, and images
from Pictures/ written beside the doc as <doc>-images/<file>, alt from the description; meta.xml gives title, author
and dates. A DOCTYPE is refused; what is left out is one odt_left_out notice per kind, with its count.
A PowerPoint deck (.pptx) imports too, -o required: slides in the deck's order, each title an h2 (a title slide first,
the doc's title), text frames as paragraphs and lists by level, bold, italic and links as marks, tables (the first row
the head), pictures written beside the doc as <doc>-images/<file> with their description as alt, notes as an info
callout titled Notes; hidden slides are left out (pptx_hidden_left_out) unless --hidden, and charts, diagrams and
shapes with no text are one pptx_left_out notice per kind, named. The zip is read with the EPUB's limits.
An Evernote export (.enex) imports too, -o a folder: one doc per note, <slug of its title>.json (-2, -3 for a clash),
its title, tags, created and updated dates as title, meta.tags, meta.date and meta.updated (ISO 8601); its ENML read
as an HTML page is, en-todo lines as checklists, en-crypt left out (enex_encrypted_left_out). Each attachment is
written under <doc>-files/ by its file name, else its hash, and its en-media is an image block (png, jpeg, gif, webp)
or a link to the file; one over 25 MB is left out (enex_resource_too_large). A link to another note of the export
(evernote:///view/…, matched by its text, the note's title) becomes ./<its doc>.json, else stays (enex_note_link_kept).
The export is read a note at a time, never whole.
A TextBundle (.textbundle, from Bear, Ulysses or iA Writer) or a TextPack (.textpack, the same zipped, read with the
EPUB's limits) imports too, -o required: its text.md as a Markdown note, info.json's creatorIdentifier as meta.generator,
each assets/ file the note references copied to <doc>-assets/ beside the doc and its address pointed there; assets it
does not reference are left out (textbundle_assets_left_out). Nothing outside the bundle is read: an address leaving
assets/ stays as written, and a symlink in the bundle is not followed.
A Bear backup (.bear2bk, a zip of TextBundles) imports too, -o a folder: each note read as a TextBundle is, one doc
per note, <slug of its title>.json (-2, -3 for a clash), its #tags as meta.tags, Bear's dates as meta.date and
meta.updated, meta.pinned and meta.archived set; trashed notes are left out (bear_trashed_left_out, counted). A [[link]]
to another note of the backup becomes ./<its doc>.json. The zip is read with the EPUB's limits.
A Roam Research JSON export (a .json array of pages) imports too, -o a folder: one doc per page, <slug of its title>.json,
create-time and edit-time as meta.date and meta.updated; top-level blocks as headings (heading 1 to 3) and paragraphs,
their uids as ids, children as nested lists, {{[[TODO]]}} and {{[[DONE]]}} as checklist items; ((uid)) becomes a link to
the doc and block that holds it, or stays as written (roam_ref_kept_as_text). Nothing is fetched.
A TiddlyWiki (a saved .html wiki, or a tiddlers.json export) imports too, -o a folder: one doc per tiddler, <slug of
its title>.json, tags as meta.tags, created and modified as meta.date and meta.updated; ! headings, ''bold'', //italic//,
lists, |tables|, [[links]] as wikilinks and [img[src]] images; <<macros>> kept as text, noticed. $:/ tiddlers are skipped.
A Simplenote export (notes.json) or a Standard Notes backup (.json of items) imports too, -o a folder: one doc per
note, <slug of its first line or title>.json (-2, -3 for a clash); a short first line that is not Markdown as the title,
the rest read as Markdown; tags, pinned and dates as meta.tags, meta.pinned, meta.date and meta.updated. Trashed notes
are left out, counted; an encrypted or protected item is refused, counted, never decrypted. Nothing is fetched.
A Scrivener 3 project (a .scriv folder) imports too, -o a folder: its Draft folder (and with --research its Research
folder) as a folder of docs in binder order, one per text item, <slug of its title>.json (-2, -3 for a clash), each
read from its content.rtf as an RTF file is, synopsis.txt as meta.description, label and status as meta.label and
meta.status, and meta.compile false when it is left out of compile; each folder gets an index.json listing its items.
The Trash, snapshots and files outside the project are never read; a DOCTYPE is skipped, no entity read.
A saved RSS or Atom feed (.rss, .atom, or .xml whose root is <rss> or <feed>; a blog's export) imports too, -o a
folder: one doc per item or entry, <slug of its slug or title>.json (-2, -3 for a clash), its title, author, date
(ISO 8601), categories and link as title, meta.author, meta.date, meta.tags and meta.source; its content:encoded,
content or description read as an HTML page is, images keeping their addresses. Nothing is fetched; at most 10000.
A WordPress export (Tools > Export: an .xml feed holding a <wp:wxr_version>) imports too, -o a folder: one doc per
post or page, posts/ or pages/<its wp:post_name>.json (drafts/ when not published), its title, author, date (ISO 8601),
status, categories, tags and excerpt as title and meta; its content read as an HTML page is, block comments left out,
[caption] as a figure and [gallery] as a list of images, addresses as written. Attachments and menu items are left
out, counted (wxr_items_left_out). Nothing is fetched; entities are never resolved; at most 10000.
A Ghost export (its .json, db[0].data.posts) imports too, -o a folder: one doc per post or page, posts/ or pages/<its
slug>.json (drafts/ when not published), its title, published_at, updated_at, status, tags, authors and custom_excerpt as
title and meta; its html read as an HTML page is, __GHOST_URL__ as --base-url (else as /, one ghost_url_relative notice).
Images keep their addresses; nothing is fetched; at most 10000.
A reading list imports too: a browser's bookmarks file (.html, <!DOCTYPE NETSCAPE-Bookmark-file-1>), Pocket's
ril_export.html or CSV, or Instapaper's HTML or CSV export. One doc titled from the export: a heading per folder
(nested folders one level deeper; Unread and Read Archive as sections), under each a list of its links with their
saved titles, dates (ISO 8601) and tags as #tag nodes; --split -o a folder writes one doc per folder. Links that are
not http, https, ftp or mailto (javascript:, data:) are left out, counted (reading_list_unsafe_dropped).
Nothing is fetched.
A BookStack book export (its .zip, holding a data.json) imports too, -o a folder: one doc per page, <slug of its
name>.json, under a folder per chapter, in the book's order (meta.order, and index.json listing them); Markdown pages as
Markdown, others as HTML, tags and dates as meta.tags, meta.date and meta.updated; links between pages become the target
doc's path, and images in the zip are copied to <doc>-images/ beside it. Addresses stay as written; nothing is fetched.
An Outline wiki export (a .zip of collection folders of .md documents) imports too, -o a folder: a folder per collection,
a doc per document at its place in the wiki (one with children as <it>/index.json), metadata.json's titles and dates as
title, meta.date and meta.updated; /doc/<slug>-<id> and relative .md links become the target doc's path, and files of the
zip a doc points at are copied to <doc>-files/. Archived and deleted documents are skipped, counted, unless --archived.
A Google Keep folder from Takeout (note .json files with Keep's keys) imports too, -o a folder: one doc per note,
<slug of its title or first words>.json; text as paragraphs with bare addresses as links, lists as checklists, labels
as meta.tags, stamps as meta.date and meta.updated, attachments copied to <doc>-files/. Trashed notes are skipped.
A GitHub or GitLab wiki clone (Home.md and _Sidebar.md at its top; --from github-wiki for any folder) imports too, -o a
folder: each page a doc at its path (Install-Guide.md as Install-Guide.json), titled by its name; [[Page Name]] and
[[words|Page Name]] links to its doc (./Install-Guide.json; any case, spaces as hyphens, any subfolder); _Sidebar.md's
links in order as each page's meta.order and as index.json; _Sidebar and _Footer are no docs (wiki_page_left_out).
A Zettelkasten folder from The Archive, zk or Zettlr (notes named by a 12- or 14-digit timestamp ID, 202312031200
Title.md or 202312031200.md; --from zettel for any folder) imports too, -o a folder: one doc per note, named by its title
(a slug, -2 for a clash; --keep-ids: by its ID), the ID as meta.id and its time as meta.date, the title the name after
the ID, else the first heading; [[ID]], [[ID Title]] and §ID links to the doc of the note with that ID (--keep-wikilinks:
a wikilink to its title); an ID no note has is kept as written (zettel_link_kept); #tags as Markdown reads them.
A Docsify site (index.html setting window.$docsify, and _sidebar.md) or a VuePress site (.vuepress/config.js or .ts at
its top or under docs/) imports too, -o a folder: each page a doc at its path, README.md its folder's home; links between
pages (/guide/a, a.md, #/guide/a, a.html) to their docs; the sidebar, _sidebar.md's links or VuePress's when it is a
plain literal, as each page's meta.order and index.json. The config is read as text, never run: a sidebar it builds
gives the folder order (site_sidebar_unread). _sidebar, _navbar and _coverpage are no docs (site_page_left_out).
A Joplin RAW export folder (<id>.md items ending in id: and type_: lines) imports too, -o a folder: one doc per note
under its notebook's folder, its first line the title, tags and dates as meta, :/<id> resources copied to <doc>-files/.
A Joplin .jex archive (its default export, a tar of that folder) imports the same way, read in memory: only its regular
files, an entry named from the root or with a .. step refused and links left out, each noticed.
A .tar, .tar.gz or .tgz of notes imports as the folder it holds would, -o a folder, read in memory with the same
limits and notices as a .jex; a file a doc points at that is no note (an image, an attachment) is copied beside it.
A Medium export folder (posts/*.html with Medium's graf-- classes) imports too, -o a folder: one doc per post, <slug
of its file name>.json; graf--title and graf--subtitle as title and meta.description, the published time as meta.date,
the canonical link as meta.source (never fetched); h3 and h4 as h2 and h3, pullquotes as quotes, pre as code, figures
with captions; the footer left out. draft_ posts are skipped with a notice unless --drafts.
An Emacs Org file (.org) imports too: #+TITLE and keywords as title and meta, headings, lists with checkboxes,
#+BEGIN_SRC blocks, tables, marks, links and footnotes; drawers and #+INCLUDE noticed. A folder imports .org too.
A LaTeX article (.tex) imports too: \\title, \\author and \\date, sections, lists, equations, tabular, code, links,
figures and footnotes; other commands keep their words and \\input is not followed, each noticed.
A Confluence page in storage format (.xml or .confluence holding ac: or ri: elements) imports too: panels as
callouts, code, expand, toc, task lists, tables, images and page links; other macros keep their words, noticed.
A DocBook 5 file (.dbk, or .xml whose root is article, book, chapter or section) imports too: sections as headings with
their xml:id, lists, tables, code, admonitions as callouts, links, figures and footnotes; no entity or DOCTYPE is read.
A MediaWiki page (.wiki or .mediawiki) imports too: headings, marks, [[wikilinks]], files, tables, lists, <ref> notes
and code; categories as meta.tags; each template keeps its name and plain arguments as text, noticed.
An OPML outline (.opml, from Workflowy, Dynalist or OmniOutliner) imports too: its title and dateCreated, outlines
with children at the first two levels as h2 and h3, the rest as nested lists, notes, links and checked items.
A plain text note (.txt) imports too: a line underlined with = or - as an h1 or h2, - * 1. and 1) lines as lists
(one level nested by indent), lines indented four spaces or a tab as code, the rest paragraphs; addresses stay text.
A .txt file under a data/pages/ folder imports as a DokuWiki page: ====== headings, marks, [[ns:page]] links to
./ns/page.json, {{images}} with their width (never read), <code> and <file>, nested lists, ^ and | tables; a folder
import keeps the namespace folders, and ~~macros~~ are dropped with a notice.
An RTF file (.rtf, from WordPad, TextEdit or Word) imports too: paragraphs, bold, italic, strikethrough and underline,
heading styles as headings, list paragraphs as lists, tables and HYPERLINK fields as links; pictures and objects noticed.
A BibTeX or BibLaTeX file (.bib) imports as a References doc: one paragraph per entry, its id the citation key, so
check resolves [@key] against it (portable-doc.json's references); doi and url kept as links, never fetched.
A BBCode forum post (.bbcode, .bb; phpBB, vBulletin, Steam) imports too: [h1] and bold [size] lines as headings, marks,
[url] links, [list] and [olist], [quote="name"] with the name as cite, [code=lang], [table], [img] (never fetched),
[spoiler] as an expandable and [hr]; [color], [font] and other tags dropped keeping their words, with a notice.
A Typst file (.typ) imports without running any of its code: headings with their <label> ids, marks, links, lists and
checklists, term lists and #table as tables, raw blocks, maths as its source, figures, footnotes and #set document.
Jira wiki markup (.jira, an issue's or comment's text; convert --from jira) imports too: h1. headings, marks, [links],
nested * and # lists, || tables, {code}, {quote}, panels as callouts and !images! (never fetched); other macros noticed.
A Gemini gemtext page (.gmi, .gemini; convert --from gemtext) imports too: # headings (a first-line # the title), * lists,
quotes, \`\`\` blocks as code, and => links on the paragraph above when it holds their words, else a list; an image
address an image; nothing is fetched.
A DITA topic, concept, task or reference (.dita, from DITA-OT) imports too: sections as headings, steps as a numbered
list, notes as callouts, codeblocks, simple and CALS tables, xrefs as links, images (never read); conrefs noticed.
An Obsidian JSON Canvas (.canvas) imports as its board: groups as headings over the cards inside them, top to
bottom, text cards as Markdown, file and link cards as links (never read or fetched), arrows a Connections list.
A Zim wiki page (a .txt that opens with Content-Type: text/x-zim-wiki; convert --from zim; any other .txt stays plain
text) imports too: ====== headings (the first the title), marks, [[Page:Sub]] and [[+Child]] links to the .json beside
it, {{./image.png?width=200}} images (never read), tab-nested lists and checklists, ''' and {{{code: blocks, @tags.
${FORMAT_HELP}A Logseq or Roam page (Markdown led by key:: value lines, or bullets with key:: lines, ((refs)), # heading bullets
or TODO/DONE; --outliner for any) imports as its outline: key:: lines as title, meta.tags and meta.aliases, # bullets
as headings, top-level bullets as paragraphs with their children as lists, TODO and DONE as checklists, id:: as a
block's id and ((uuid)) as a #link to it, [[Page]] and #[[Page]] as wikilinks; collapsed:: dropped.
A CSV or TSV file (.csv, .tsv; RFC 4180 quotes) imports as one table titled with the file's name, its first row the head;
a column of plain numbers is typed num; short rows are padded (one csv_rows_padded notice) and rows past
10000 rows or 100000 cells left out (one csv_rows_left_out notice).
An Excel workbook (.xlsx) imports its first sheet (--sheet, --all-sheets) as such a table of its cached values:
numbers as their format writes them, booleans TRUE or FALSE, a formula never evaluated; merged cells are spread
(one xlsx_merged_spread notice).
An MDX file (.mdx) imports as Markdown: import and export lines left out, <Tabs> as tabs, <Admonition> as callouts,
other components as their words and {expressions} as inline code, each noticed; a code fence stays as written.
Front matter at the top (between --- lines) is left out of the blocks: its title: is the doc's title
and its other keys go under meta, when each is key: plain text; else it imports as today, with a notice.
  -o, --output <file>   write there instead of stdout ("-" is stdout); never the input file
  --json                print { ok, file, doc, notices } (with -o, { ok, file, output, notices }), or { ok, file, error }
                        where error is { kind, message } and kind is "read" or "write"
  --ids                 give every block an id as ids does, listing each on stderr (with --json, an id_added notice)
  --check               with a folder: write nothing; name each note whose doc is missing or differs from what
                        import would write, with the first differing line (--json: each file's state)
  --dry-run             with -o: write nothing; import into a temporary folder, then print one line per input, its format,
                        its doc, new, would change or same, and its notice counts by code, each image or attachment it would
                        write under it, and a total (--json: { ok, files: [{ input, format, output, state, notices }],
                        attachments: [{ output, state }] }, state missing, differs or same, notices { code: count })
  --keep-links          with a folder: leave links to other notes as written, not renamed to their .json docs
  --notion              with a folder: read it as a Notion export, though no name ends in a Notion id
  --no-notion           with a folder: never read it as a Notion export
  --drafts              with a Medium export folder: import its draft_ posts too
  --from <format>       with a file or stdin: read it as that format whatever its ending, by that format's reader, so a
                        file that is not that format fails as the reader says (exit 2); the formats:
${wrappedIds(FILE_IDS)}
  --from <folder-format>  read a folder as the given format, skipping detection:
${wrappedIds(FOLDER_IDS)}
  --from github-wiki    with a folder: read it as a GitHub or GitLab wiki clone, though it has no Home.md and _Sidebar.md
  --from zettel         with a folder: read it as a Zettelkasten folder, though few of its notes are ID-named
  --keep-ids            with a Zettelkasten folder: name each doc by its note's ID, not its title
  --keep-wikilinks      with a Zettelkasten folder: an ID link becomes a wikilink to the note's title, not a link to its doc
  --published-only      with a WordPress or Ghost export: leave out drafts and every item not published
  --base-url <url>      with a Ghost export: the site's address, written where the export says __GHOST_URL__
  --archived            with an Outline wiki export: import its archived and deleted documents too
  --research            with a Scrivener .scriv project: import its Research folder too
  --watch               with a folder: after importing, watch it and re-import each note as it is saved (a burst
                        within 150 ms once), one line each, file -> doc: n notices, written or unchanged; a doc
                        whose output is byte-identical is not written. A renamed note moves its doc and the links
                        to it in the other docs; a new note gets the links the other docs already hold to it, one line
                        each, doc: n links rewritten (not with --keep-links); a doc where a rewrite would change a
                        value is left as it is, named on stderr. A deleted note leaves its doc, named orphaned.
                        Ctrl-C stops, exit 0
  --prune               with --watch: a deleted note's doc is removed too
  --report              after importing, write each Markdown note's doc back as readable Markdown (front matter kept)
                        and print, by source line, each part it changes or drops, under the notice that explains
                        it, else other; Markdown spellings of the same thing (* or - bullets, setext or # headings,
                        _ or * emphasis, wraps, list numbers, trailing spaces) count as the same. Prints no doc.
                        A folder: one row per note, file: same or file: n changes. --json: { file, same, hunks:
                        [{ line, before, after, notice }] } (a folder's as { ok, files: [...] })
  --strict              with --report: exit 1 when any note is not the same
  --verbose             with --report and a folder: each note's changes under its row
  --allow-svg           write data: svg images out as files too (an svg can carry script, so they stay in the doc)
  --keep-data-images    leave data: images in the doc, with one data_images_inline notice of their bytes
  --whole-page          with an HTML page: read all of it, its navigation, header, footer and sidebars too
  --all-cells           with a notebook: read every cell as written, its remove-* and hide-* tags ignored
  --outliner            read Markdown as a Logseq or Roam page's outline, though it does not look like one
  --thread <ts>         with a Slack channel export: only the message with that ts and its replies
  --conversation <id>   with a ChatGPT or Claude export: only the conversation with that id, or that title
  --sheet <name>        with an Excel .xlsx workbook: import the sheet of that name, not the first
  --all-sheets          with an Excel .xlsx workbook: one table per sheet, each under an h2 of its name
  --no-head             with an Excel .xlsx workbook: no head row, the first row a row like the rest
  --hidden              with a PowerPoint .pptx deck: import its hidden slides too
  --split               with an EPUB: -o names a folder, given one doc per chapter, NN-<slug of its title>.json as split
                        names parts, with its images as NN-<slug>-images/; a link to another chapter is ./NN-<slug>.json#anchor
                        With a reading list: -o names a folder, given one doc per folder
  --split <level>       with any other one-file format: -o names a folder; the doc is cut as split cuts it, one doc per
                        heading of that level (1 to 3), NN-<slug>.json titled by its heading, with the doc's meta; blocks
                        before the first one and a list linking each part go to index.json, a #link into another part
                        becomes ./NN-<slug>.json#anchor, and images are written once, shared by the parts
  --force               with --split <level>: write into an -o folder that is already there
A lone image whose address is a base64 data: png, jpeg, gif or webp (a pasted screenshot, or Google Docs'
![][image1] with [image1]: <data:…> at the end) is written with -o to <doc>-images/<hash>.<ext> beside
the doc, once, and its block points there with its width and height; without -o it stays, with one
data_images_inline notice. One that does not decode, or over 10 MB, stays with a data_image_kept notice.
Each notice (text cut by the work budget or a line limit, the cut runs past the cap counted as one,
a list item split after its nested list, a fence's old name dropped, a fence kept as code or text,
nesting kept as text, or the whole text kept as one code block when the import fell back) goes to
stderr as file:line: code at path: fix. They do not change the exit.
A folder imports each .md, .markdown, .ipynb, .html and .htm file under it (sorted; dot folders and node_modules skipped)
to a .json doc at the same relative path under the -o folder, which is created if missing and may
not be inside the input. One line per file, file -> doc, on stdout; --json prints { ok, files: [...] }.
The files it does not read are counted on stderr, whatever kind of folder it is, the first three by name; links, which are not
followed out of it, too; pictures and other media, and hidden folders, by their number alone. What a system or a tool keeps
beside them (.DS_Store, .git, .obsidian, node_modules) is not counted.
A relative link to another note of the import (./b.md#use) is renamed to its doc (./b.json#use), one
link_to_doc notice each; URLs and links to other files stay as written.
A Notion export (a page's or folder's name ending in a 32-digit hex id; --notion for any) imports with each name
without the id, a slug, -2 for a clash (Setup <id>.md as setup.json, Guide <id>/ as guide/), one notion_renamed
notice each; links between its pages (percent-encoded) point at those docs, ./setup.json; titles lose the id; a
database's .csv imports as a table, as a .csv file does; an empty property table under the title is dropped
(notion_properties_dropped). Its HTML export imports as cleanly: callouts with their emoji's tone, toggles as
expandables, to-dos as checklists, databases as tables with their head row, a page's properties as meta.
An <aside> callout is a callout, its first emoji its tone (else info), in any import.
Exit: 0 imported (with --check: every doc matches), 1 with --check: some doc is missing or differs
(with --report --strict: some note is not the same), 2 usage error (a folder with no Markdown too), unreadable file or a file that cannot be written.`;

export const flags = { '--output': 'output=', '-o': 'output=', '--json': 'json', '--ids': 'ids', '--check': 'check', '--keep-links': 'keepLinks', '--report': 'report', '--strict': 'strict', '--verbose': 'verbose', '--allow-svg': 'allowSvg', '--keep-data-images': 'keepDataImages', '--whole-page': 'wholePage', '--all-cells': 'allCells', '--outliner': 'outliner', '--split': 'split', '--force': 'force', '--watch': 'watch', '--prune': 'prune', '--notion': 'notion', '--no-notion': 'noNotion', '--drafts': 'drafts', '--from': 'from=', '--published-only': 'publishedOnly', '--base-url': 'baseUrl=', '--research': 'research', '--sheet': 'sheet=', '--all-sheets': 'allSheets', '--no-head': 'noHead', '--hidden': 'hidden', '--dry-run': 'dryRun', '--archived': 'archived', '--keep-ids': 'keepIds', '--keep-wikilinks': 'keepWikilinks', '--thread': 'thread=', '--conversation': 'conversation=' };
const isMarkdown = (file) => !isNotebook(file) && !isHtml(file) && !isCsv(file) && !isOrg(file) && !isTex(file);
// The doc's data: images moved to files named for the -o doc `output` (dataImages); the files to write.
const outImages = (doc, notices, output, opts) =>
  dataImages(doc, notices, { stem: output === undefined ? undefined : path.basename(output, path.extname(output)), allowSvg: opts.allowSvg, keep: opts.keepDataImages });

/**
 * A note's text as { doc, notices }: readMarkdown (readMdx with `mdx`), its front matter's title and meta on the doc; with `ids`, withIds.
 * A Logseq or Roam page (isOutliner, or any with `outliner`) reads as fromOutliner reads it. `limits`: the import's limits or work meter.
 */
export function convert(text, ids = false, mdx = false, outliner = false, limits = undefined) {
  return convertOrg(text, ids, (t) => markdownDoc(t, { mdx, outliner, limits }));
}

export const isHtml = (file) => typeof file === 'string' && /\.html?$/i.test(file);
export const isOrg = (file) => typeof file === 'string' && /\.org$/i.test(file);
export const isTex = (file) => typeof file === 'string' && /\.tex$/i.test(file);
export const isMdx = (file) => typeof file === 'string' && /\.mdx$/i.test(file);

/** An Org file's text as { doc, notices }: fromOrg (or `read`, such as fromLatex); with `ids`, withIds. */
export function convertOrg(text, ids = false, read = fromOrg) {
  const out = read(text);
  return ids && out.doc ? withIds(out.doc, out.notices) : out;
}

/** An HTML page's text as { doc, notices }: readHtml, its <title> the doc's title and its head's lang, author, date and keywords its meta (htmlMeta); with `ids`, withIds; with `wholePage`, all of the page; `limits` readHtml's (or a meter). */
export function convertHtml(text, ids = false, wholePage = false, limits = undefined) {
  return convertOrg(text, ids, (t) => htmlDoc(t, { wholePage, limits }));
}

/** The formats import reads from a file (import-formats.js, less the folder ones); the docs site's Formats page lists every row. */
export const IMPORT_FORMATS = INPUT_FORMATS.filter((row) => !row.folder);
/** The endings of the text formats importText tells by a file's name (any other file imports as Markdown). */
export const TEXT_ENDINGS = IMPORT_FORMATS.filter((row) => row.text).flatMap((row) => row.ends.map((end) => `.${end}`));
/** True for a file of one of those formats. */
export const importsText = (file) => typeof file === 'string' && TEXT_ENDINGS.some((end) => file.toLowerCase().endsWith(end));
const MARKDOWN = TEXT_READS.find((row) => row.id === 'markdown');

/**
 * For a file read from disk, whether a plain file `name` (no folder part, not a link) sits in its folder;
 * nothing is opened. A man page's SEE ALSO links to a page beside it by this. Undefined for stdin.
 */
const besideOf = (file) =>
  typeof file !== 'string' || file === '' || file === '-'
    ? undefined
    : (name) => {
        try {
          return /^[\w+-][\w.+-]*$/.test(name) && fs.lstatSync(path.join(path.dirname(file), name)).isFile();
        } catch {
          return false;
        }
      };

/**
 * One file's text as import reads it, its format told by its name and, for a shared ending such as .xml,
 * its root (formatOf; `file` undefined for stdin, or a name no row takes: Markdown): { doc, notices } (a
 * notebook's with `images` to write beside the doc), or { failure } for a file it cannot read.
 * `opts`: ids, wholePage, allCells, outliner, thread (a Slack ts), `images`, the file name start for a notebook's images, and `row`, the
 * table row to read it by whatever its name (import --from); `rows`, the table's rows it reads by.
 */
export function importText(file, text, { ids = false, wholePage = false, allCells = false, outliner = false, images, thread, row: given } = {}, rows = TEXT_READS) {
  const row = given ?? formatOf(file, text, rows) ?? MARKDOWN;
  const out = row.read(text, { name: file, wholePage, allCells, outliner, images, thread, beside: besideOf(file) });
  if (out.failure) return out;
  const done = ids ? withIds(out.doc, out.notices) : { doc: out.doc, notices: out.notices };
  return out.images ? { ...done, images: out.images.map(({ name, base64 }) => ({ name, data: Buffer.from(base64, 'base64') })) } : done;
}

export const noticeLine = (name, n) => n.code === 'id_added' ? idLine(name, n) : n.code === 'link_to_doc' ? `${name}: link_to_doc at ${n.path}: ${n.href} -> ${n.to}\n` : n.code === 'notion_renamed' ? `${name}: notion_renamed: ${n.from} -> ${n.to}\n` : `${name}${[n.cell && `cell ${n.cell}`, n.line].filter(Boolean).map((x) => `:${x}`).join('')}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`;

/** A file's first 4 kB as text, '' when it cannot be read: enough for a row's root rule. */
function head(file) {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const bytes = Buffer.alloc(4096);
      return bytes.subarray(0, fs.readSync(fd, bytes, 0, bytes.length, 0)).toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
}

/** Write `doc` to `file`, making its folder when `mkdir`; a failure as { kind: 'write', message }. */
function write(file, doc, mkdir) {
  try {
    if (mkdir) fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, jsonText(doc));
  } catch (error) {
    return { kind: 'write', message: `cannot write: ${writeWords(error)}` };
  }
}

/** The error of a file that is not read (whyNotRead), with what to do; `alone`: how one file of a folder is imported, as only then its format can be named. */
const notRead = ({ why, todo, from }, alone = '') => ({
  kind: 'usage',
  message: `not read: ${why}; ${todo ?? (from ? (alone ? `${alone} with --from ${from}` : `--from ${from} reads it`) : alone ? `if it is ordinary text, ${alone} with --from markdown` : '--from names its format, and --from markdown takes ordinary text as it is')}`,
});

/**
 * The line that says which files of `folder`, holding `all` (everythingIn), are none of those `read` from it by their paths in it,
 * '' for none: left-out.js. `reader` says why; `alone`: what to do with one, when that may read it.
 */
export function leftOutLine(folder, all, read, reader, alone = '') {
  const own = new Set([...read].map((file) => path.normalize(file)));
  const [files, links] = [all.files, all.links].map((paths) => paths.filter((file) => !own.has(file)));
  const { said, named } = leftOut(files, reader, { links, hidden: all.hidden });
  return said && `${shown(folder)}: not read: ${said}${named && alone ? `; ${alone} to read it, or to see why it is not read` : ''}\n`;
}

/** Where no file to read was found, when there are hidden folders that nobody looked in. */
export const besideHidden = ({ hidden }) => (hidden ? ` outside its hidden folder${hidden === 1 ? '' : 's'}` : '');

/** The file name in a web address, '' for none: its path decoded, where it can be, and nothing for a folder (/docs/). */
function nameOfAddress(href) {
  const { pathname } = new URL(href);
  try {
    return pathname.endsWith('/') ? '' : decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

/** A web page's Markdown, fetched with io.fetch (else pinnedFetch, public addresses only), to the -o doc: its relative addresses full, meta.source the address. */
async function runUrl(href, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a web address needs -o naming the doc to write');
  if (opts.report || opts.check) throw new UsageError(`${opts.report ? '--report' : '--check'} reads files, not a web address`);
  const fail = (said, error, extra = {}) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: href, ...extra, error }));
    else io.stderr(`${said}: ${error.message}\n`);
    return 2;
  };
  const got = await fetchText(href, { fetch: io.fetch });
  if (got.error) return fail(href, { kind: 'read', message: got.error });
  const not = whyNotRead(nameOfAddress(href), got.text, [MARKDOWN]);
  if (not) return fail(href, { kind: 'usage', message: `not read: ${not.why}; ${not.todo ?? (not.from ? `save it, and --from ${not.from} reads the file` : 'if it is ordinary text, save it and import the file with --from markdown')}` });
  const { doc, notices } = convert(dotRelative(got.text), opts.ids);
  fullAddresses(doc, href);
  const pictures = outImages(doc, notices, output, opts);
  const { title, meta, ...rest } = doc;
  const out = { ...(title === undefined ? {} : { title }), meta: { ...meta, source: href }, ...rest };
  const error = write(output, out, false) ?? writeDataImages(pictures, path.dirname(output));
  if (error) return fail(shown(output), error, { output: shown(output) });
  if (opts.json) io.stdout(jsonText({ ok: true, file: href, output: shown(output), notices }));
  else if (notices.length) io.stderr(notices.map((n) => noticeLine(href, n)).join(''));
  return 0;
}

/**
 * Every Markdown note under `folder` to a doc at the same relative path under `outFolder`; with opts.watch, then
 * kept in step until Ctrl-C (or `hooks.stopped`; `hooks.watch` and `hooks.clock` replace fs.watch and the timers in tests).
 * `hooks.source` stands for a folder held in memory (tar-import.js): list(endings) its notes, read(note) as read gives
 * one, saved(note, doc) after each doc is written (a failure as { kind, message }), and the notices --json adds.
 */
export async function runFolder(folder, outFolder, opts, io, hooks = {}) {
  if (outFolder === undefined) throw new UsageError('importing a folder needs -o naming a folder');
  const inside = path.relative(path.resolve(folder), path.resolve(outFolder));
  if (!inside || (inside !== '..' && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside))) throw new UsageError('-o cannot be inside the input folder');
  if (fs.existsSync(outFolder) && !isFolder(outFolder)) throw new UsageError('-o must name a folder when importing a folder');
  // A Notion export (import-notion.js) imports its databases' .csv files too, and names each doc without Notion's id.
  // A .txt note is a DokuWiki page under data/pages/ (dokuPage), its links already to the docs of the pages beside it; other .txt files are left out.
  // Only a data/pages/ at or below the root counts (the root may be the wiki, its data/ or its pages/): notes under an outside one stay plain.
  const root = path.resolve(folder);
  const doku = (note) => dokuPage(path.join(path.basename(path.dirname(root)), path.basename(root), path.relative(root, path.resolve(note))));
  const kinds = ['.md', '.markdown', '.ipynb', '.html', '.htm', '.org', '.csv', '.txt'];
  const { source } = hooks;
  const listed = (source ? source.list(kinds) : filesUnder(folder, kinds, 'Markdown (.md or .markdown)', undefined, [], { allowEmpty: true })).filter((n) => !n.endsWith('.txt') || doku(n));
  const notion = !opts.noNotion && (opts.notion || opts.from === 'notion' || isNotion(folder, listed));
  const endings = notion ? /\.(?:md|markdown|ipynb|html?|org|csv)$/i : /\.(?:md|markdown|ipynb|html?|org)$/i;
  const notes = listed.filter((n) => endings.test(n) || doku(n));
  // Looked for before anything is written, and said last, where it is seen.
  const all = source ? { files: [], links: [], hidden: 0 } : everythingIn(folder);
  const left = leftOutLine(folder, all, notes.map((note) => path.relative(folder, note)), 'with a name or an ending that import does not read from a folder', 'import one alone');
  if (!notes.length) {
    if (left) io.stderr(left);
    throw new UsageError(`no Markdown (.md or .markdown) file in ${shown(folder)}${besideHidden(all)}`);
  }
  const renamed = notion ? notionTargets(folder, notes, outFolder) : new Map();
  const plain = (note) => path.join(outFolder, path.relative(folder, note).replace(doku(note) ? /\.txt$/i : endings, '.json'));
  const target = (note) => renamed.get(note) ?? plain(note);
  const twice = notes.find((n, i) => notes.findIndex((m) => target(m) === target(n)) !== i);
  if (twice) throw new UsageError(`${shown(twice)} and another note would both write ${shown(target(twice))}`);
  // convert, then each link to another note renamed to its doc (unless --keep-links).
  // A notebook's images are named for it (a.ipynb's as a-cell-3.png), so two notebooks in one folder do not share one.
  const relinked = (text, ids, note) => {
    // Notion writes links between pages bare (Setup%20<id>.md); led by ./ they stay links to relink.
    if (notion && !isNotebook(note) && !isCsv(note) && !isHtml(note) && !isOrg(note) && !opts.keepLinks) text = notionLinks(text, note, notes);
    // A DokuWiki page is a document, though its name ends in .txt: it is read as ever.
    const not = doku(note) ? undefined : whyNotRead(path.resolve(note), text);
    if (not) return { doc: null, notices: [], failure: notRead(not, source ? 'unpack it and import it alone' : 'import it alone'), unread: true };
    // A page of Notion's HTML export is rewritten first (notionHtml), its properties as meta, read on the same meter.
    const page = notion && isHtml(note) && isNotionHtml(text) ? notionHtml(text, { note, notes: opts.keepLinks ? [] : notes }) : null;
    const read = doku(note) ? convertOrg(text, ids, (t) => fromDokuWiki(t, undefined, { page: doku(note) })) : isNotebook(note) ? readNotebook(text, { ids, images: path.basename(note, path.extname(note)), allCells: opts.allCells }) : isCsv(note) ? readCsv(text, note, ids) : isHtml(note) ? convertHtml(page?.html ?? text, ids, opts.wholePage, page?.meter) : isOrg(note) ? convertOrg(text, ids) : convert(text, ids, false, opts.outliner);
    if (read.failure) return { doc: null, ...read };
    const out = notion ? notionDoc(read, note, page?.meta) : read;
    if (renamed.has(note) && target(note) !== plain(note)) out.notices.unshift({ code: 'notion_renamed', path: '', from: path.relative(folder, note), to: path.relative(outFolder, target(note)) });
    if (!opts.keepLinks) relinkDoc(out.doc, out.notices, note, notes, notion ? target : undefined);
    return { ...out, pictures: outImages(out.doc, out.notices, target(note), opts) };
  };
  // A note's doc and its images written beside it, each through one entryWriter (inside-folder.js): only inside -o,
  // never through a symlink out of it, never one file over another's; a failure as { kind, message }. With `relinked`
  // the doc is what its file holds, new addresses in it (watch): then the name may still be the one the note had before
  // (x.md, now x.markdown), or its other name for the same file (a change of case), but never another note's.
  const put = entryWriter(outFolder);
  const rel = (file) => path.relative(outFolder, file).split(path.sep).join('/');
  const save = (note, { doc, images, pictures }, relinked = false) => {
    const owner = `note:${note}`;
    const yields = (had) => relinked && had.startsWith('note:') && (!notes.includes(had.slice(5)) || sameFile(had.slice(5), note));
    try {
      // A note's own name may start with a dot (.draft.md); hidden folders are never listed as notes.
      const own = { hidden: true };
      put(rel(target(note)), jsonText(doc), owner, { ...own, yields });
      for (const { name, data } of images ?? []) put(rel(path.join(path.dirname(target(note)), name)), data, owner, own);
      // Named by their bytes, so two notes may write the same one: the same bytes pass.
      for (const { name, data } of pictures ?? []) put(rel(path.join(path.dirname(target(note)), name)), data, 'data-image', own);
    } catch (error) {
      return { kind: 'write', message: `cannot write: ${writeWords(error)}` };
    }
    return source?.saved(note, doc, put);
  };
  if (opts.check) {
    const code = reportCheck(await checkFolder(notes, target, relinked, opts.ids, io), opts.json, io);
    if (left) io.stderr(left);
    return code;
  }
  const files = [];
  const reports = [];
  for (const note of notes) {
    const input = source ? source.read(note) : await read(note, io);
    const output = shown(target(note));
    let entry;
    if (input.failure) entry = { ok: false, file: input.name, error: input.failure };
    else {
      const out = relinked(input.text, opts.ids, note);
      const { doc, notices, failure } = out;
      const error = failure ?? save(note, out);
      entry = error ? { ok: false, file: input.name, ...(failure ? {} : { output }), error } : { ok: true, file: input.name, output, notices };
      if (!error && opts.report && isMarkdown(note) && !doku(note)) reports.push({ file: input.name, ...noteReport(input.text, doc, notices) });
    }
    files.push(entry);
    if (opts.report && !entry.ok) reports.push(entry);
    if (opts.json || (opts.report && entry.ok)) continue;
    if (!entry.ok) io.stderr(`${entry.output ?? entry.file}: ${entry.error.message}\n`);
    else {
      io.stdout(`${entry.file} -> ${output}\n`);
      if (entry.notices.length) io.stderr(entry.notices.map((n) => noticeLine(entry.file, n)).join(''));
    }
  }
  if (left) io.stderr(left);
  if (opts.report) return printReport(reports, opts, io);
  const ok = files.every((f) => f.ok);
  if (opts.watch) return watchFolder({ folder, notes, endings, target, importNote: (text, note) => relinked(text, opts.ids, note), save, prune: opts.prune, io, ...hooks });
  if (opts.json) io.stdout(jsonText({ ok, files, ...(source ? { notices: source.notices } : {}) }));
  return ok ? 0 : 2;
}

/** watchNotes until `stopped`, else until Ctrl-C (SIGINT) or SIGTERM. */
async function watchFolder({ stopped, ...rest }) {
  if (stopped) return watchNotes({ ...rest, stopped });
  let stop;
  const signal = new Promise((resolve) => (stop = resolve));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    return await watchNotes({ ...rest, stopped: signal });
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

export async function run(args, io) {
  const { args: rest, level } = splitLevel(args);
  const { files, opts } = parseArgs(flags, rest);
  if (level !== undefined) return importSplit(files, opts, level, io, runParsed);
  if (opts.force) throw new UsageError('--force goes with --split <level>');
  if (opts.dryRun) return dryRunImport(files, opts, io, runParsed);
  return runParsed(files, opts, io);
}

/** import with its flags read; `io.onFormat`, when there, hears the format id it reads the file as (--dry-run). */
async function runParsed(files, opts, io) {
  const picked = (id) => io.onFormat?.(id);
  if (files.length > 1) throw new UsageError('import takes one file or folder');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe Markdown to stdin');
  const output = opts.output === '-' ? undefined : opts.output;
  if (!opts.report && (opts.strict || opts.verbose)) throw new UsageError(`${opts.strict ? '--strict' : '--verbose'} goes with --report`);
  if (opts.report && opts.check) throw new UsageError('--report and --check do not go together');
  if (opts.prune && !opts.watch) throw new UsageError('--prune goes with --watch');
  if (opts.notion && opts.noNotion) throw new UsageError('--notion and --no-notion do not go together');
  if ((opts.notion || opts.noNotion) && (files[0] === undefined || files[0] === '-' || isWeb(files[0]) || !isFolder(files[0]))) throw new UsageError(`${opts.notion ? '--notion' : '--no-notion'} goes with a folder`);
  const fromRow = opts.from === undefined ? undefined : fileRow(opts.from) ?? FOLDER_ROWS.find((row) => row.id === opts.from);
  if (opts.from !== undefined) {
    const given = files[0] !== undefined && files[0] !== '-';
    const folder = given && !isWeb(files[0]) && isFolder(files[0]);
    if (!fromRow) throw new UsageError(`--from takes one of ${FILE_IDS.join(', ')} with a file, or ${FOLDER_IDS.join(', ')} with a folder; not "${shown(opts.from)}"`);
    if (given && isWeb(files[0])) throw new UsageError('--from goes with a file, stdin or a folder, not an address');
    if (folder !== Boolean(fromRow.folder)) throw new UsageError(folder ? `--from ${opts.from} reads one file; with a folder --from takes ${FOLDER_IDS.join(', ')}` : `--from ${opts.from} goes with a folder, not a file or stdin`);
    if (opts.notion && fromRow.id !== 'notion') throw new UsageError(`--notion and --from ${opts.from} do not go together`);
    if (fromRow.id === 'notion' && opts.noNotion) throw new UsageError('--no-notion and --from notion do not go together');
    if (fromRow.module && !given) throw new UsageError(`--from ${opts.from} reads a file, not stdin`);
  }
  if (opts.watch) {
    if (files[0] === undefined || files[0] === '-' || isWeb(files[0]) || !isFolder(files[0])) throw new UsageError('--watch watches a folder of notes; give a folder, not a file or stdin');
    if (output === undefined) throw new UsageError('--watch writes docs, so it needs -o naming a folder, not stdout');
    const other = ['check', 'report', 'json'].find((k) => opts[k]);
    if (other) throw new UsageError(`--watch and --${other} do not go together`);
  }
  if (isWeb(files[0] ?? '')) return runUrl(files[0], output, opts, io);
  // Exact-named files (such as .eslintrc.json) resolve before content sniffing; --from also skips sniffers.
  const exactRow = fromRow ?? (files[0] !== undefined && files[0] !== '-' && !isFolder(files[0]) ? namedRow(files[0], INPUT_FORMATS) : undefined);
  const sniffed = exactRow ? '' : files[0] ?? '';
  // A Slack export's day is an array of messages, which the TiddlyWiki and Roam checks below would take.
  const slack = fromRow ? fromRow.id === 'slack' : /\.(?:json|slack)$/i.test(sniffed) && !isFolder(files[0]) && formatOf(files[0], head(files[0]), TEXT_READS)?.id === 'slack';
  if (opts.thread !== undefined && !slack) throw new UsageError('--thread goes with a Slack channel export (.json)');
  // A .json row Node runs, told by its root (a chat export), is asked before TiddlyWiki and Roam, which take an array of objects with a title.
  const early = !slack && /\.json$/i.test(sniffed) && !isFolder(files[0]) ? INPUT_FORMATS.find((row) => row.module && row.root && row.ends.includes('json') && row.root(head(files[0]), 'json')) : undefined;
  if (early) {
    picked(early.id);
    return (await import(`../${early.module}`))[early.run](files[0], output, opts, io);
  }
  if (!slack && /\.(?:json|html?)$/i.test(sniffed) && !isFolder(files[0])) {
    const tiddlywiki = await import('../tiddlywiki-import.js');
    if (tiddlywiki.isTiddlyWiki(files[0])) {
      picked('tiddlywiki');
      return tiddlywiki.importTiddlyWikiFile(files[0], output, opts, io);
    }
  }
  if (/\.(?:html?|csv)$/i.test(sniffed) && !isFolder(files[0])) {
    const reading = await import('../reading-list-import.js');
    if (reading.isReadingList(files[0])) {
      picked('reading-list');
      return reading.importReadingListExport(files[0], output, opts, io);
    }
  }
  if (!slack && /\.json$/i.test(sniffed) && !isFolder(files[0])) {
    const roam = await import('../roam-import.js');
    const ghost = await import('../ghost-import.js');
    if (ghost.isGhost(files[0])) {
      picked('ghost');
      return ghost.importGhostExport(files[0], output, opts, io);
    }
    if (roam.isRoam(files[0])) {
      picked('roam');
      return roam.importRoamExport(files[0], output, opts, io);
    }
    const notes = await import('../notes-json-import.js');
    if (notes.isNotesJson(files[0])) {
      picked('notes-json');
      return notes.importNotesJsonExport(files[0], output, opts, io);
    }
  }
  // A .pdoc.zip is a bundle (its row, import-formats/bundle.js), whatever files it holds.
  if (/\.zip$/i.test(sniffed) && !/\.pdoc\.zip$/i.test(sniffed) && !isFolder(files[0])) {
    // Asked before BookStack, whose check takes any zip naming data.json, metadata.json too.
    const outline = await import('../outline-wiki-import.js');
    if (outline.isOutline(files[0])) {
      picked('outline');
      return outline.importOutlineExport(files[0], output, opts, io);
    }
    const bookstack = await import('../bookstack-import.js');
    if (bookstack.isBookStack(files[0])) {
      picked('bookstack');
      return bookstack.importBookStackExport(files[0], output, opts, io);
    }
  }
  if (/\.xml$/i.test(sniffed)) {
    const wxr = await import('../wxr-import.js');
    if (wxr.isWxr(files[0])) {
      picked('wordpress');
      return wxr.importWxrExport(files[0], output, opts, io);
    }
  }
  if (/\.jex$/i.test(sniffed) && !isFolder(files[0])) {
    const joplin = await import('../joplin-import.js');
    picked('joplin');
    return joplin.importJexExport(files[0], output, opts, io);
  }
  if (/\.(?:tar|tgz|tar\.gz)$/i.test(sniffed) && !isFolder(files[0])) return (await import('../tar-import.js')).importTarArchive(files[0], output, opts, io);
  if (opts.publishedOnly) throw new UsageError('--published-only goes with a WordPress export (.xml holding a <wp:wxr_version>) or a Ghost export');
  if (opts.archived) throw new UsageError('--archived goes with an Outline wiki export (a .zip of collection folders of .md documents)');
  if (opts.baseUrl !== undefined) throw new UsageError('--base-url goes with a Ghost export (.json holding db[0].data.posts)');
  // Each row Node reads (import-formats.js), its module loaded only now: the first whose `is` takes the file runs; a folder row only for a folder, not with --notion.
  const folderGiven = files[0] !== undefined && files[0] !== '-' && isFolder(files[0]);
  for (const row of INPUT_FORMATS) {
    if (!row.module || (row.folder && (opts.notion || !folderGiven)) || (exactRow && row !== exactRow)) continue;
    const loaded = await import(`../${row.module}`);
    if (opts.from === row.id || loaded[row.is](files[0])) {
      picked(row.id);
      if (!folderGiven) return loaded[row.run](files[0], output, opts, io);
      // Every kind of folder says here what it did not read: its run names each file it reads, copies or gives a notice of to io.onRead, by its path in the folder.
      const [all, own] = [everythingIn(files[0]), []];
      const code = await loaded[row.run](files[0], output, opts, { ...io, onRead: (file) => own.push(file) });
      const left = leftOutLine(files[0], all, own, `that import does not read from a ${row.name.replace(/ \(.*\)$| folder$/, '')}`, 'import one alone');
      // An import that stopped has said why; what it didn't come to is no news.
      if (left && code === 0) io.stderr(left);
      return code;
    }
  }
  const owner = INPUT_FORMATS.find((row) => row.owns?.flags.some((flag) => opts[flag] !== undefined && opts[flag] !== false));
  if (owner) throw new UsageError(owner.owns.said);
  if (files[0] !== undefined && files[0] !== '-' && isFolder(files[0])) return runFolder(files[0], output, opts, io);
  if (opts.check) throw new UsageError('--check compares a folder of notes with its -o folder');
  if (opts.report && (fromRow ? fromRow.id !== 'markdown' : !isMarkdown(files[0]))) throw new UsageError('--report compares a Markdown note with the Markdown its doc writes back');
  if (output !== undefined && sameFile(files[0] ?? '-', output)) throw new UsageError('-o would overwrite the input file');
  const input = await read(files[0] ?? '-', io);
  const fail = (said, error, extra = {}) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: input.name, ...extra, error }));
    else io.stderr(`${said}: ${error.message}\n`);
    return 2;
  };
  if (input.failure) return fail(input.name, input.failure);
  // convert says with io.named that its own --from named the format, and with io.alone how it takes one file of a folder.
  const not = fromRow || io.named || files[0] === undefined || files[0] === '-' ? undefined : whyNotRead(path.resolve(files[0]), input.text, TEXT_READS);
  if (not) return fail(input.name, notRead(not, io.alone));
  const row = fromRow ?? formatOf(files[0], input.text, TEXT_READS) ?? MARKDOWN;
  picked(row.id);
  const imported = importText(files[0], input.text, { ...opts, row, images: output === undefined ? undefined : path.basename(output, path.extname(output)) });
  if (imported.failure) return fail(input.name, imported.failure);
  const { doc, notices } = imported;
  const pictures = outImages(doc, notices, output, opts);
  if (output !== undefined) {
    const error = write(output, doc, false) ?? writeImages(imported.images, path.dirname(output)) ?? writeDataImages(pictures, path.dirname(output));
    if (error) return fail(shown(output), error, { output: shown(output) });
  }
  // convert --report hears each written doc's notices here, whatever import prints.
  io.onNotices?.(notices);
  if (opts.report) return printReport([{ file: input.name, ...noteReport(input.text, doc, notices) }], { ...opts, verbose: true }, io, true);
  if (opts.json) io.stdout(jsonText({ ok: true, file: input.name, ...(output === undefined ? { doc } : { output: shown(output) }), notices }));
  else {
    if (notices.length) io.stderr(notices.map((n) => noticeLine(input.name, n)).join(''));
    if (output === undefined) io.stdout(jsonText(doc));
  }
  return 0;
}

export const readme = `## Import

\`\`\`console
$ npx portable-doc import notes.md -o notes.json
$ cat notes.md | npx portable-doc import > notes.json
$ npx portable-doc import notes/ -o docs/
$ npx portable-doc import https://github.com/owner/repo/blob/main/README.md -o readme.json
$ npx portable-doc import words.txt --from asciidoc -o words.json
\`\`\`

\`--from <format>\` reads one file, or stdin, as that format whatever its
ending, so an AsciiDoc page saved as \`words.txt\` imports as a \`.adoc\` file
does. It takes the id of any format import reads from a file (\`import --help\`
lists them); the file is read by that format's reader alone, so a file that is
not that format fails as that reader says, exit 2. With a folder, \`--from\`
takes any folder format listed by \`import --help\`, such as \`confluence-html\`.

An \`http\` or \`https\` address is fetched and imported as a \`.md\` file is,
with the timeout (10 s), redirect limit (5) and user-agent of \`links --check
--external\` and a 5 MB cap; a github.com \`blob\` page is fetched through its
raw form. \`-o\` is required. Each relative link and image (\`./docs/setup.md\`,
\`images/logo.png\`) becomes a full address under the page, and \`meta.source\`
is the address. A body that is not text (\`text/plain\` and \`text/markdown\`
are; an image or an HTML page is not) is refused, and a failed fetch exits 2
naming the status or error.

Only public addresses are fetched, the first one and each one a redirect
names, so a doc or a README cannot point import at the machine's own network:
\`localhost\` and \`*.localhost\`, and an address in a range that is not the
public internet (loopback \`127.0.0.0/8\` and \`::1\`, private \`10/8\`,
\`172.16/12\`, \`192.168/16\` and \`fc00::/7\`, link-local \`169.254/16\`,
cloud metadata \`169.254.169.254\` among them, and \`fe80::/10\`, \`0/8\`, shared
\`100.64/10\`, \`192.0.0/24\`, documentation and benchmarking ranges, multicast
and reserved \`224/4\` and \`240/4\`, and IPv6 outside \`2000::/3\`), however it is
written (\`127.1\`, \`2130706433\`, \`0x7f.1\`, \`[::ffff:127.0.0.1]\`), are
refused, exit 2. A host name is looked up once and refused when any address
it has is one of those; the connection then goes only to the addresses that
were checked, so a name cannot pass the check with one address and connect to
another. Only \`http\` and \`https\` are fetched. The check is by address
range, so the machine's own public address, or its router's, still passes.

Reads GFM Markdown and writes a doc, \`{ "blocks": [...] }\`, as pretty JSON
that \`validate\` accepts. An HTML page, \`import page.html -o page.json\` (\`.html\`
or \`.htm\`), reads as [\`fromHtml\`](../text/README.md#from-html) reads it:
headings, paragraphs, lists and checklists, quotes, code, dividers, images,
figures, tables, \`<details>\` as expandables and GitHub, Docusaurus and MkDocs
alert boxes as callouts, with bold, italic, strikethrough, code and links; its
\`<title>\` is the doc's \`title\`. Only the page's article is read: its
navigation, header, footer, sidebars, cookie banners, share buttons and hidden
parts are left out, counted by kind in one \`page_parts_left_out\` notice, and
\`--whole-page\` reads all of it. A note's front matter (\`---\` lines at the top) is
left out of the blocks: its \`title:\` becomes the doc's \`title\`, \`{ "title":
"...", "blocks": [...] }\`, and its other keys go under \`meta\`, when each is
\`key: plain text\` (or a list of it, \`true\`, \`false\` or a plain number such
as \`weight: 10\`); else it imports as before, with a \`front_matter_kept\`
notice. Notice lines still count from the note's first line. The rules, and what each Markdown form becomes, are
\`fromMarkdown\`'s in [\`@portable-doc/text\`](../text/README.md#from-markdown).
Any Markdown imports; the exit is 2 only for a usage error, a file that cannot
be read, or an output that cannot be written. \`-o\` works as in render.
What the import keeps or changes is one notice each on stderr,
\`file:line: code at path: fix\`, and the exit stays 0: lines cut by the work
budget or a line limit (\`import_work_spent\`), the cut runs past the cap as one
(\`import_line_notices_capped\`), text after a nested list split into a new item
(\`list_item_split\`), a fence's old name dropped (\`old_name_dropped\`), a
\`portabledoc\` fence that is not blocks kept as code or text, levels nested past
the limits kept as text (\`nesting_kept_as_text\`), and the whole text kept as
one code block when the import fell back (\`import_fell_back\`).
\`--json\` prints \`{ ok, file, doc, notices }\`, or \`{ ok, file, output, notices }\`
with \`-o\`, and \`{ ok: false, file, error }\` when a file cannot be read or written
(with \`output\` too when the \`-o\` file cannot be written; \`file\` is always the input).
\`error\` is \`{ kind, message }\`: \`kind\` is \`"read"\` for an input that cannot be
read or \`"write"\` for an output that cannot be written.

Given a folder, import converts each \`.md\`, \`.markdown\`, \`.html\` and \`.htm\` file under it,
sorted, skipping dot folders and \`node_modules\` as \`validate\` does, into a
\`.json\` doc at the same relative path under the \`-o\` folder (\`notes/a/b.md\`
becomes \`docs/a/b.json\`), front matter included. \`-o\` is then required; its
folder is made when missing and cannot be inside the input. Each file gets one
line, \`file -> doc\`, and its notices on stderr start with its own name.
\`--json\` prints \`{ ok, files: [...] }\`, one entry per note as above. A folder
with no Markdown file is a usage error, exit 2. A relative link from one note to
another note of the same import, \`./setup.md\` or \`../guide/intro.markdown#start\`,
is renamed to the doc import writes for it, \`./setup.json\` or
\`../guide/intro.json#start\` (the \`#fragment\` and any \`?query\` kept), so
\`links --check\` on the docs still finds it; each rename is a \`link_to_doc\`
notice, \`{ code, path, href, to }\`. URLs and links to files that are not among
the notes stay as written, and \`--keep-links\` leaves every address as written.

A Notion export folder imports cleanly: when a name under it ends in Notion's
32-digit hex id (\`--notion\` for any folder, \`--no-notion\` for none), each doc
is a slug of its page's name without the id, \`-2\` for a clash (\`Guide <id>/Child
<id>.md\` as \`guide/child.json\`, one \`notion_renamed\` notice each), links between
pages point at those docs, titles lose the id, a database's \`.csv\` is a table and
an empty property table under the title is dropped (\`notion_properties_dropped\`).
Notion's HTML export imports as cleanly: a \`figure.callout\` is a callout, its
emoji the tone, a toggle an expandable, a to-do list a checklist, a database a
table with its head row and a page's properties its \`meta\`.
An \`<aside>\` is a callout in any Markdown import, its first emoji the tone (else info).

A Logseq or Roam page imports as its outline, not as one deep list: a note led
by \`key:: value\` lines, or one of bullets with \`key::\` lines, \`((refs))\`,
\`#\` heading bullets or \`TODO\`/\`DONE\` (\`--outliner\` for any note), reads
as [\`fromOutliner\`](../text/README.md#from-logseq-or-roam) reads it: \`title::\`,
\`tags::\` and \`alias::\` as the \`title\`, \`meta.tags\` and \`meta.aliases\`,
\`#\` bullets as headings, top-level bullets as paragraphs with their children as
nested lists, fenced bullets as code, \`TODO\` and \`DONE\` as checklists, \`id::\` as
a block's id and \`((uuid))\` as a \`#link\` to it, and \`[[Page]]\`, \`#Page\` and
\`#[[Long page]]\` as wikilinks and tags. A folder of Logseq \`pages/\` keeps its
links between pages as wikilinks, as \`.md\` notes do.

\`--ids\` gives every block of the new doc an id, nested ones too, as
[\`ids\`](#ids) does (a heading a slug of its text, \`setup\`, \`setup-2\`; any
other block its type and a number, \`paragraph-1\`), and lists each on stderr
as \`file: path: id setup\`; with \`--json\` each is an \`id_added\` notice,
\`{ code, path, id }\`. It works with \`-o\` and a folder too.

\`import notes/ -o docs/ --check\` writes nothing: it names each note whose doc is
missing or is not what import would write now, \`notes/a.md: docs/a.json differs\`
and the first differing line, and exits 1 when any does, 0 when all match, so
CI can keep Markdown notes the source of the docs beside them. \`--json\` prints
\`{ ok, files: [{ file, output, state }] }\`, \`state\` \`"same"\`, \`"missing"\` or
\`"differs"\`; with \`--ids\` (or \`--keep-links\`) it compares the docs that import would write.

\`import notes/ -o docs/ --dry-run\` checks a big migration first and writes
nothing, not even images or attachments: it imports into a temporary folder
through the same code, then prints one line per input with the format it was
read as, its doc, \`new\`, \`would change\` or \`same\` against what is there
now, and its notice counts by code, \`notes/a.md (markdown) -> docs/a.json:
new, 1 notice (link_to_doc x1)\`; then each image or attachment it would write,
indented, and a total. It works for a file, a folder and every export, and
needs \`-o\`. \`--json\` prints \`{ ok, files: [{ input, format, output, state,
notices }], attachments: [{ output, state }] }\`, \`state\` \`"missing"\`,
\`"differs"\` or \`"same"\` and \`notices\` a code's count (\`id_added\` left out).
With \`--watch\`, \`--check\` or \`--report\` it is a usage error.

\`import notes/ -o docs/ --watch\` imports the folder, then watches it as
[\`watch\`](#watch) does (saves within 150 ms count as one, so an editor that
saves by rename reads as one change) and imports each saved note again, one
line each, \`notes/a.md -> docs/a.json: 2 notices, written\`, or \`unchanged\`
when the doc would be byte-identical: then it is not written, so its mtime and
git stay quiet. A renamed note moves its doc and rewrites the links to it in
the other docs; a deleted note leaves its doc, named orphaned, and \`--prune\`
removes it. A new note gets the links other notes already had to it: in each
doc that holds one, \`./plan.md#start\` becomes \`./plan.json#start\`, one line a
doc, \`docs/a.json: 1 link rewritten\`; \`--keep-links\` leaves them. For a renamed
or a new note only the addresses in the other docs change, so an edit made to
one by hand stays, though the file is laid out anew (\`1.0\` as \`1\`, \`-0\` as \`0\`,
no byte order mark). A doc is left as it is, with a line on stderr saying why,
when a rewrite would change a value in it (a number too long to keep exactly, a
key twice in one object), when it is not valid JSON or UTF-8 just then, or when
it keeps changing. In a Notion export, a link written without \`./\` to a page
that was not there becomes a link only when its own note is saved again. Saving
a note writes its own doc anew, over edits made to that doc by hand.
Ctrl-C stops it with exit 0. \`--watch\` with stdout, a single file,
\`--check\`, \`--report\` or \`--json\` is a usage error.

\`import notes.md --report\` says what a note would not survive: it imports as
usual, writes the doc back as readable Markdown (front matter kept) and compares
the two by lines, counting Markdown spellings of the same thing as the same:
\`*\`, \`+\` or \`-\` bullets, list numbers, setext or \`#\` headings, \`_\` or \`*\`
emphasis, escapes, line wraps inside a paragraph, indents and trailing spaces.
Each change left is printed by its source line, \`-\` as written and \`+\` as
written back, under the notice that explains it (\`html_table_kept_as_text\`)
or under \`other\`. A folder (\`import notes/ -o docs/ --report\`) prints one
row per Markdown note, \`notes/a.md: same\` or \`notes/b.md: 3 changes\`, and
the changes too with \`--verbose\`. \`--json\` prints \`{ file, same, hunks:
[{ line, before, after, notice }] }\` (\`notice\` null for other), a folder's as
\`{ ok, files: [...] }\`. The exit is 0, or 1 with \`--strict\` when a note is not the same.

A picture pasted into a note, or Google Docs' *Download as Markdown*, which
writes each image as \`![][image1]\` with \`[image1]: <data:image/png;base64,…>\`
at the end, puts the image's bytes in its address. With \`-o\`, import writes
each lone base64 \`data:\` png, jpeg, gif or webp to a file beside the doc,
\`notes.json\` giving \`notes-images/<hash>.png\`, named by its bytes so a
second import writes nothing new, and points the image block there with its
\`width\` and \`height\`; a folder import does the same per note. An svg stays
in the doc (it can carry script) unless \`--allow-svg\` is given, and one that
does not decode or is over 10 MB stays as written, each with a
\`data_image_kept\` notice. Without \`-o\`, or with \`--keep-data-images\`, they
all stay in the doc, with one \`data_images_inline\` notice of their bytes.

An EPUB book imports too, \`import book.epub -o book.json\`: the chapters its
spine lists, in order, each read as an HTML page is (the nav document and a
cover-only page left out), into one doc whose \`title\` is the book's
\`dc:title\` and whose \`meta\` holds its \`dc:language\`, \`dc:creator\` and
\`dc:date\` as \`lang\`, \`author\` and \`date\`. The book's images are written
beside the doc as \`book-images/<file>\`, and a link to another chapter becomes
its \`#anchor\`. \`--split -o chapters/\` writes one doc per chapter instead,
\`01-<slug of its title>.json\` as \`split\` names parts, with a link to another
chapter as \`./02-tides.json#anchor\`. The zip is read with the same limits as
any other (64 MB an entry, 256 MB in all), and a DRM-protected book (one with
\`META-INF/encryption.xml\`) is refused, exit 2.

A CSV or TSV file imports as one table, \`import data.csv -o data.json\`: RFC 4180
as a spreadsheet writes it (quoted fields holding commas, \`""\` quotes and line
breaks, a BOM, CRLF), tabs for a \`.tsv\`. The first row is the table's head and
the file's name its \`title\`. A column whose every filled cell is a plain number is
typed \`num\` in \`cols\`, so it right-aligns, and its cells keep their text as
written. Rows shorter than the widest are padded with empty cells, with one
\`csv_rows_padded\` notice; past 10000 rows or 100000 cells the import stops there,
keeping what it read, with one \`csv_rows_left_out\` notice. \`get <doc> <table>
--format csv\` writes the table back out.

A Word file imports too, \`import report.docx -o report.json\`: its Title
style is the doc's \`title\`, \`Heading 1\` to \`Heading 6\` (by name, else
outline level) its headings, numbered and bulleted paragraphs nested lists with
their start number, tables lists of rows (a row marked to repeat as a header
row is the head), hyperlinks and \`HYPERLINK\` fields links, and bold, italic,
strikethrough, raised (\`sup\`), lowered (\`sub\`) and monospace-font runs marks. A
numbered list that goes on after a paragraph or a table goes on with its next
number; a new list, or one set to start again, starts again. The Quote and
Intense Quote styles are quotes, and lines that start with a checkbox (Word's
control, or ☐, ☑ or ☒) a checklist. An equation alone in its paragraph is an
\`equation\` block in TeX; among other words, in a list, a heading or a table cell,
or with a footnote or endnote reference in it, it is words, such as 1/2 and c².
A tab or a line break in an equation is a space. Footnotes and endnotes are [n]
markers where their references stood (after the equation, for one inside it), the
notes, footnotes first, in one footnote block at the end with their marks and
links. Embedded png, jpeg, gif and webp images are written
beside the doc as \`report-images/<file>\`, each an image block with its size
and its description as alt. Other content keeps its words; what is left out (a
link within the document, a comment, a linked image, a list number in a table
cell, a part of an equation it cannot read, a sign from a symbol font it cannot
name) is one \`docx_left_out\` notice per kind with its count. The zip is read
with the same limits as an EPUB's.

An Excel workbook imports as one table, \`import book.xlsx -o book.json\`: its
first sheet, or the one \`--sheet <name>\` names (an unknown name is a usage
error listing the sheets), titled \`book: <sheet>\`, in the shape a CSV import
writes, the first row the head unless \`--no-head\`, a column of plain numbers
typed \`num\`. Each cell is its cached value: shared and inline strings as text,
a number as its format writes it when that is a plain number (\`0.00\`), a
percent, a date (ISO) or a time, else as stored, booleans as \`TRUE\` and \`FALSE\`, and
a formula as its cached value only, never evaluated. A currency or common unit
beside a plain number in its format (\`0.00" kg"\`, \`[$kr-414] 0\`) goes in the
column's name, \`Weight (kg)\`, when all the column's cells share it (one
\`xlsx_units_in_head\` notice), else beside each number; any other unit or word in a
format is left out. A merged range's value fills each of its cells, with one
\`xlsx_merged_spread\` notice. \`--all-sheets\` writes one table per sheet under an h2
of its name. The zip is read with the same limits as an EPUB's, and its reading
draws from the import's work budget
(\`import_work_spent\` where a sheet passes it, the rest left out).`;
