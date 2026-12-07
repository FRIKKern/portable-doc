// SPDX-License-Identifier: Apache-2.0
// `portable-doc render`: print a doc as html, a slide deck, markdown, text, email, LaTeX, Confluence storage format, a man page, MediaWiki wikitext, reStructuredText, an Emacs Org file, AsciiDoc, a Jupyter notebook or Slack Block Kit JSON, or write it as a Word file, an OpenDocument Text file or a PowerPoint deck.

import fs from 'node:fs';
import path from 'node:path';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { UsageError, closest, errorLine, htmlMissing, isRenderable, load, moreLine, number, parseArgs, readWords, renderHtml, sameFile, standalonePage, stylesheet, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { slug } from './ids.js';
import { isHeading, levelOf, outline } from './outline.js';
import { anchors } from '../anchors.js';
import { textOptions } from '../render-options.js';
import { pageLang } from '../page-lang.js';
import { languageParts, versionsOf } from '../page-languages.js';
import { feedbackFor } from '../page-feedback.js';
import { footerFor } from '../page-footer.js';
import { markShortCode, printCover, printStyle, printTemplateError } from '../print-page.js';
import { fillTemplate, hasSocialSlot, intoHead, templateNames, unknownNames } from '../render-template.js';
import { baseUrl, pageUrl, socialTags } from '../social-meta.js';
import { rootOf, structuredData } from '../structured-data.js';
import { breadcrumbParts, wantsBreadcrumbs } from '../render-breadcrumbs.js';
import { FORMATS, formatNames, formatRow, orList } from '../formats.js';
import { canonicalInside, findFsPathCollision, insideFolder, isCaseInsensitiveDir, nativeRealPath, realPath, symlinkDirInside, under, writeInside } from '../inside-folder.js';
import { isFolder, jsonFiles } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { withBasedOn } from '../master-ref.js';
import { findConfigs, readConfigSources, varsFor } from '../config.js';
import { fillVars } from '../vars.js';
import { wikiPages } from '../wikilinks.js';
import { htmlWikilink, pathHref, unmatchedLines, wikiResolver } from '../wikilink-links.js';
import { citeError, citeFor, referencesFile } from '../render-cite.js';
import { changeLine, readBack, readBackList, readerOf } from '../read-back.js';
import { searchParts } from '../render-search.js';
import { metaProgress, progressParts } from '../render-progress.js';
import { backToTopParts, markSections, wantsBackToTop } from '../render-back-to-top.js';
import { resumeParts, wantsResume } from '../render-resume.js';
import { TABLE_SCRIPT, TABLE_STYLE, markTables, metaTableTools } from '../render-table-tools.js';
import { ZOOM_SCRIPT, ZOOM_STYLE, markImages, metaImageZoom } from '../render-image-zoom.js';
import { addSrcset } from '../render-srcset.js';
import { NOTE_SCRIPT, NOTE_STYLE, markNotes } from '../render-note-popovers.js';
import { SIDENOTE_STYLE, addSidenotes, notesMode } from '../render-sidenotes.js';
import { CITE_SCRIPT, CITE_STYLE, entryAttributes, linkEntries, markEntries } from '../render-cite-popovers.js';
import { STEP_SCRIPT, STEP_STYLE, stepBlocks, wantsStepChecks } from '../render-step-checks.js';
import { FOLD_SCRIPT, FOLD_STYLE, foldLevel, foldSections } from '../render-collapsible.js';
import { TABS_SCRIPT, TABS_STYLE, tabBlocks } from '../render-tabs.js';
import { PRINT_LINKS, printLinks, printLinksStyle } from '../render-print-links.js';
import { teamCss, themeCss, themeError } from '../page-theme.js';

export const order = 3;
export const synopsis = '[file or folder]';
export const summary = 'print a doc as html, markdown, text, email, LaTeX, Confluence, a man page, wikitext, rst, Org or AsciiDoc, or write a Word file';
// Lines of the --format help after its first, 24 cells in, at most 76 wide; a word starting with - stays
// on its line, so no line reads as a flag of its own.
function wrapped(text) {
  const words = [];
  for (const w of text.split(' ')) {
    if (w.startsWith('-') && words.length) words[words.length - 1] += ` ${w}`;
    else words.push(w);
  }
  const lines = [''];
  for (const w of words) {
    const last = lines[lines.length - 1];
    if (last && last.length + 1 + w.length > 76) lines.push(w);
    else lines[lines.length - 1] = last ? `${last} ${w}` : w;
  }
  return lines.join(`\n${' '.repeat(24)}`);
}
const formatHelp = () => wrapped(orList(FORMATS.map((row) => `${row.name} (${row.name === 'markdown' ? 'the default, ' : ''}${row.about}${row.binary ? '; needs -o' : ''})`)));

export const usage = `Usage: portable-doc render [file or folder] [--format ${formatNames().join('|')}] [--standalone [--print [--break-level n] [--print-header text] [--print-footer text]] [--print-links inline|endnotes|none] [--search] [--progress] [--table-tools] [--image-zoom] [--no-note-popovers] [--notes end|sidenotes] [--no-step-checks] [--no-print-button] [--breadcrumbs | --no-breadcrumbs] [--collapsible n [--open]] | --template page.html [--social]] [--theme light|dark|auto|print|contrast] [--css file] [--base-url url] [--no-footer] [--no-structured-data] [--heading-ids] [--width n] [--wrap n] [--links inline|reference|notes] [--images inline|alt|none] [--front-matter] [--callouts github|mkdocs|docusaurus] [--flavor hugo|obsidian|myst|jekyll|gitlab|notion] [--round-trip] [--read-back] [--section name] [--wikilinks folder] [--heading-level n] [--man-section n] [--name tool] [--language lang] [--max-words n] [--bbcode-flavor phpbb|steam] [--fragments] [--no-leaves] [--sentences] [--limit n] [--numbering suffix|none] [--cite numeric|author-year [--references doc] [--latex-bib] [--no-cite-popovers]] [-o out] [--force]

  --format <f>          ${formatHelp()}
  --standalone          with --format html: one whole page, title and stylesheet inline, that opens
                        offline in any browser, light or dark; with revealjs: a page loading reveal.js
  --print               with --standalone: also print-ready: a cover (title, author, date), a page
                        break before each h1 and h2, page numbers and link addresses after links
  --break-level <n>     with --print: break before each heading of level n or higher, 1 to 6; else 2
  --print-header <text> with --print: each page's header, from {title}, {section}, {page}, {pages}
                        and {date} (meta.date); else the title left and the current h2 right
  --print-footer <text> with --print: each page's footer, read as --print-header is; else
                        "page {page} of {pages}"
  --print-links <how>   with --standalone: where a printed page shows its web links' addresses: inline
                        (the default) after the words, endnotes as numbers and a Links list at the end,
                        or none; #links and links whose words are the address get nothing
  --search              with --standalone: a search box that ranks the page's sections as search does,
                        its index and script inline; hidden with scripts off and in print
  --progress            with --standalone: a reading-progress bar at the top and an "N min left" note
                        from each section's minutes; stores and sends nothing (meta.progress true too)
  --table-tools         with --standalone: tables with a head row sort by a click on a header, numbers
                        and dates as such, and over 10 rows get a filter box; else meta.tableTools
  --image-zoom          with --standalone: every image opens full size in a dialog on a click; without
                        it only images wider than the text column do, and meta.imageZoom false stops it
  --no-note-popovers    with --standalone: footnote markers stay plain text, with no popover showing
  --notes <where>       with --standalone: end (the default) or sidenotes, each note also beside its
                        paragraph in the margin on screens wider than 72em, by CSS alone; narrower
                        screens and print show the notes list at the end; meta.notes sidenotes too
                        their note in place; the notes list at the end is there either way
  --no-step-checks      with --standalone: steps get no checkboxes to tick them off as done, kept in
                        the reader's browser; meta.stepChecks false does the same
  --no-print-button     with --standalone: no "Print or save as PDF" button at the top of the page
  --breadcrumbs         with --standalone: a Home > Guides > Setup trail above the page from the doc's
                        folders under its portable-doc.json (else git) folder, each linking to that
                        folder's index.html when it has an index.json; meta.breadcrumbs true too
  --no-breadcrumbs      with --standalone: no breadcrumb trail, even with meta.breadcrumbs true
  --collapsible <n>     with --standalone: each section at heading level n, 1 to 6, folds into a
                        details that opens and closes, with Expand all and Collapse all buttons;
                        meta.collapsible n too; print opens them all
  --open                with --collapsible: the folded sections start open, not closed
  --template <file>     with --format html: fill your own page's {{title}}, {{body}}, {{contents}},
                        {{lang}}, {{dir}}, {{description}}, {{date}}, {{updated}}, {{editUrl}},
                        {{social}} and {{meta.key}}
  --social              with --template: write the og: and twitter: tags into <head> when the
                        template has no {{social}}
  --theme <t>           with --standalone or --template: the page's colours, fonts and spacing as CSS
                        properties: auto (the default) follows the reader's light or dark setting,
                        light or dark forces one, print uses the print rules on screen too, contrast is
                        black and white at 7:1 with underlined links (auto turns to it when the
                        reader asks for more contrast; both let forced system colours through)
  --css <file>          with --standalone or --template: a stylesheet inside the doc's folder or the
                        working folder, inlined after the built-in one, so it overrides any property
  --base-url <url>      with --standalone or --template: the http(s) address the page is published
                        under, for og:url and to make a relative first image a whole address
  --no-footer           with --standalone or --template: no "Last updated" date (meta.updated, else the
                        doc's last commit, else its file's time), no Edit this page link (editUrl in
                        portable-doc.json) and no Report a problem link (its issueUrl); a template's
                        {{updated}} and {{editUrl}} are then empty
  --no-structured-data  with --standalone: no JSON-LD TechArticle and BreadcrumbList in the <head>
  --heading-ids         with --format html: each heading gets an id anchor, so #install links work
  --width <n>           with --format text: wrap lines at n cells, 20 to 1000
  --wrap <n>            with --format markdown: wrap paragraphs, list items and quotes at n columns,
                        40 to 200, never inside a link, code span or table; 0 (the default) wraps none
  --links <l>           inline (the default); reference for markdown, notes ([1] and a list) for text
  --images <i>          inline (the default), alt (its alt text alone) or none, for markdown or text
  --front-matter        with --format markdown: open with the title and meta as a --- block
  --callouts <c>        with --format markdown: callouts and tabs as GitHub alerts (github), or
                        as MkDocs Material or Docusaurus admonitions and content tabs
  --flavor <f>          with --format markdown: a Hugo page, +++ TOML front matter, and figures,
                        videos, callouts and links to .json docs as Hugo shortcodes (hugo), or an
                        Obsidian note with callouts, [[wikilinks]], ![[embeds]], ^ids and $$ maths,
                        or MyST for Jupyter Book and Sphinx with directives and roles (myst),
                        or a Jekyll page: kramdown callouts and ids, Liquid highlight (jekyll),
                        or GitLab's [[_TOC_]], > [!note] alerts, maths and <details> (gitlab),
                        or Markdown that pastes into Notion as callouts, toggles and maths (notion)
  --round-trip          markdown that import reads back as the same blocks; lists any it cannot keep
                        and says how many it kept
  --read-back           read the output back as import reads that format and list each block that
                        came back another type, lost words or was not found (path: type -> type)
  --section <name>      only the top-level heading with id, slug or anchor name (#anchor too, as
                        --heading-ids writes it), and the blocks after it up to the next as high
  --wikilinks <folder>  with --format html or markdown: each [[Target]] naming a doc in the folder
                        (title, file name, Target#heading) links to its .html or .md there;
                        an unmatched one stays as written and is listed on stderr
  --heading-level <n>   with --format slides: headings of level n or higher start a slide, 1 to 6;
                        else the doc's top heading level
  --man-section <n>     with --format man: the page's section, 1 (the default) to 9, as 1 or 3p
  --name <tool>         with --format man: the name in the page's header, else the doc's title
  --language <lang>     with --format ipynb: the notebook's language, whose code blocks are code
                        cells; else the doc's most common code language, else python
  --max-words <n>       with --format chunks: split a section over n words between blocks into
                        parts, 1 to 100000; 400 unless given
  --bbcode-flavor <f>   with --format bbcode: phpbb (the default, for phpBB, vBulletin and most
                        forums) or steam, whose [h1] to [h3] headings and [table] it uses
  --fragments           with --format revealjs: each list item shows one at a time
  --no-leaves           with --format mindmap: headings only, no list items under them
  --sentences           with --format mindmap: each paragraph's first sentence under its heading,
                        cut to 60 characters
  --limit <n>           with --format thread: the most characters a post holds, 100 to 100000;
                        500 (Mastodon's) unless given, 300 for Bluesky
  --numbering <style>   with --format thread: suffix (" n/N" after each post, the default) or
                        none
  --cite <style>        each [@key] citation as numeric ([1], by first use) or author-year
                        ((Knuth 1984)), linked to its entry under a References heading added at
                        the end, in any format; an unknown key is kept as written, on stderr
  --references <doc>    with --cite: the references doc, inside the doc's folder; else the one
                        portable-doc.json's "references" names
  --latex-bib           with --cite and --format latex: \\cite{key} and a \\bibliography line
  --no-cite-popovers    with --cite and --standalone: markers only link to their entry, with no popover
                        showing the reference in place; the References section is there either way
  -o, --output <file>   write there instead of stdout ("-" is stdout); never the input file; with a
                        folder of docs as the input, the folder to write into (made if missing, never
                        inside the input): each .json doc under it as one file at the same relative
                        path with the format's ending (.html, .md, .txt, ...), a "wrote" line for each
  --force               render a doc that fails validation; in a folder an invalid doc is listed and
                        skipped without it
Exit: 0 rendered, 1 the doc (in a folder, any doc) is invalid (without --force), 2 usage error (a
folder without -o naming a folder outside it too), unreadable file, bad JSON,
html asked for before @portable-doc/react is built, a --section the doc has not, an unreadable
references doc, an unreadable --template or a {{name}} in it the doc has no value for, an unreadable
--css file or one holding </style>, a --search index over 2 MB, or an output that cannot be written,
3 rendered with --round-trip but some blocks not kept, or with --read-back but some blocks changed
(listed on stderr).`;

export const flags = { '--format': 'format=', '--standalone': 'standalone', '--print': 'print', '--break-level': 'breakLevel=', '--print-header': 'printHeader=', '--print-footer': 'printFooter=', '--print-links': 'printLinks=', '--search': 'search', '--progress': 'progress', '--table-tools': 'tableTools', '--image-zoom': 'imageZoom', '--no-note-popovers': 'noNotePopovers', '--notes': 'notes=', '--no-step-checks': 'noStepChecks', '--no-print-button': 'noPrintButton', '--breadcrumbs': 'breadcrumbs', '--no-breadcrumbs': 'noBreadcrumbs', '--collapsible': 'collapsible=', '--open': 'open', '--template': 'template=', '--social': 'social', '--theme': 'theme=', '--css': 'css=', '--base-url': 'baseUrl=', '--no-footer': 'noFooter', '--no-structured-data': 'noStructuredData', '--heading-ids': 'headingIds', '--width': 'width=', '--wrap': 'wrap=', '--links': 'links=', '--images': 'images=', '--front-matter': 'frontMatter', '--callouts': 'callouts=', '--flavor': 'flavor=', '--round-trip': 'roundTrip', '--read-back': 'readBack', '--section': 'section=', '--wikilinks': 'wikilinks=', '--man-section': 'manSection=', '--heading-level': 'headingLevel=', '--name': 'name=', '--language': 'language=', '--max-words': 'maxWords=', '--bbcode-flavor': 'bbcodeFlavor=', '--fragments': 'fragments', '--no-leaves': 'noLeaves', '--sentences': 'sentences', '--limit': 'limit=', '--numbering': 'numbering=', '--cite': 'cite=', '--references': 'references=', '--latex-bib': 'latexBib', '--no-cite-popovers': 'noCitePopovers', '--output': 'output=', '-o': 'output=', '--force': 'force' };

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length === 1 && files[0] !== '-' && isFolder(files[0])) return renderFolder(files[0], opts, io);
  return renderFile(files, opts, io);
}

// Exit precedence for a folder of docs: 2 (failed/usage) > 1 (invalid doc) > 3 (lossy) > 0 (ok).
const SEVERITY = [0, 3, 1, 2];

function statId(p, lstat = false) {
  try {
    const s = (lstat ? fs.lstatSync : fs.statSync)(p, { bigint: true });
    return `${s.dev}:${s.ino}`;
  } catch {
    return null;
  }
}

function lstatSafe(p) {
  try {
    return fs.lstatSync(p);
  } catch {
    return null;
  }
}

const asciiLower = (p) => p.replace(/[A-Z]/g, (c) => c.toLowerCase());
const unicodeFoldSegment = (s) => s.normalize('NFC').toUpperCase().toLowerCase().normalize('NFC');
const unicodeFoldPath = (p) => p.split(path.sep).map(unicodeFoldSegment).join(path.sep);

function recordFileIdentity(file, paths, ids) {
  const abs = path.resolve(file);
  paths.add(abs);
  const real = realPath(abs);
  if (real !== null) paths.add(real);
  const nat = nativeRealPath(abs);
  if (nat !== null) paths.add(nat);
  const realDir = realPath(path.dirname(abs));
  if (realDir !== null) paths.add(path.join(realDir, path.basename(abs)));
  const natDir = nativeRealPath(path.dirname(abs));
  if (natDir !== null) paths.add(path.join(natDir, path.basename(abs)));
  const id = statId(abs);
  if (id !== null) ids.add(id);
  const lid = statId(abs, true);
  if (lid !== null) ids.add(lid);
}

// Walk every file/entry under `rootDir` before exclude filtering, so no planned output can overwrite
// an excluded source file or any other file inside the input folder.
function collectFolderFiles(rootDir, paths, ids) {
  const seenDirs = new Set();
  const walk = (dir) => {
    const dirId = statId(dir);
    if (dirId !== null) {
      if (seenDirs.has(dirId)) return;
      seenDirs.add(dirId);
    }
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const at = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== '.git' && e.name !== 'node_modules') walk(at);
      } else {
        recordFileIdentity(at, paths, ids);
      }
    }
  };
  walk(rootDir);
}

// Whether `out` is `folder` or lies inside `folder` (resolving symlinks, native on-disk case, and ancestor dev:ino).
function outInsideFolder(folder, out) {
  if (insideFolder(folder, path.resolve(out), { self: true }) !== null) return true;
  const folderAbs = path.resolve(folder);
  const folderId = statId(folderAbs);
  const folderNat = nativeRealPath(folderAbs);
  for (let cur = path.resolve(out); ; ) {
    const curId = statId(cur);
    if (curId !== null && folderId !== null && curId === folderId) return true;
    const curNat = nativeRealPath(cur);
    if (curNat !== null && folderNat !== null && under(folderNat, curNat)) return true;
    const up = path.dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  return false;
}

/**
 * Pre-flight checks on planned outputs inside `-o`: rejects directory symlinks inside `-o`, existing files
 * blocking needed parent directories, existing non-plain-file destinations (directories, symlinks, FIFOs,
 * sockets, devices), targets outside `-o`, exact/ASCII-case/OS-Unicode duplicate destinations, and planned
 * file-vs-directory conflicts. Returns an error line for write-target rejections, throws UsageError for
 * destination/layout conflicts, or null.
 */
export function checkFolderPlans(out, plans, { caseInsensitive = null } = {}) {
  const realOut = realPath(path.resolve(out));
  const outRoot = canonicalInside(out, '.', { self: true });
  const seen = new Map();
  const seenAscii = new Map();
  const plannedDirs = new Map();
  const plannedAsciiDirs = new Map();
  const resolved = [];
  let foldsCase = caseInsensitive;
  let hasNonAscii = false;

  for (const plan of plans) {
    const { rel, target } = plan;
    const dirRel = path.dirname(rel);
    if (realOut !== null && dirRel !== '.') {
      let cur = realOut;
      for (const seg of dirRel.split(path.sep)) {
        cur = path.join(cur, seg);
        const st = lstatSafe(cur);
        if (st === null) break;
        if (st.isSymbolicLink()) return `${shown(target)}: cannot write: a folder on its path inside -o is a symlink`;
        if (!st.isDirectory()) throw new UsageError(`${shown(target)}: cannot write because ${shown(path.join(out, path.relative(realOut, cur)))} is not a folder`);
      }
    } else if (symlinkDirInside(out, rel)) {
      return `${shown(target)}: cannot write: a folder on its path inside -o is a symlink`;
    }
    const dest = canonicalInside(out, rel);
    if (dest === null) return `${shown(target)}: cannot write: not inside -o`;
    const prev = seen.get(dest);
    if (prev !== undefined) return `${shown(target)}: cannot write: shares output with ${shown(prev.target)}`;
    const lowered = asciiLower(dest);
    const prevAscii = seenAscii.get(lowered);
    if (prevAscii !== undefined) {
      if (foldsCase === null) foldsCase = isCaseInsensitiveDir(out);
      if (foldsCase) throw new UsageError(`-o would write two docs to the same file on a case-insensitive disk: ${shown(prevAscii.target)} and ${shown(target)}`);
    }
    const leafStat = lstatSafe(path.resolve(out, rel));
    if (leafStat !== null) {
      if (leafStat.isSymbolicLink()) return `${shown(target)}: cannot write: a symlink, not written through`;
      if (leafStat.isDirectory()) throw new UsageError(`${shown(target)}: cannot write because a folder already exists there`);
      if (!leafStat.isFile()) return `${shown(target)}: cannot write: not a plain file`;
    }

    seen.set(dest, plan);
    if (prevAscii === undefined) seenAscii.set(lowered, plan);
    if (outRoot !== null) {
      const relCanon = path.relative(outRoot, dest);
      if (/[^\x00-\x7f]/.test(relCanon)) hasNonAscii = true;
      const segs = relCanon.split(path.sep);
      resolved.push({ dest, segs, plan });
      let anc = outRoot;
      for (let i = 0; i < segs.length - 1; i++) {
        anc = path.join(anc, segs[i]);
        if (!plannedDirs.has(anc)) plannedDirs.set(anc, plan);
        const ancLower = asciiLower(anc);
        if (!plannedAsciiDirs.has(ancLower)) plannedAsciiDirs.set(ancLower, plan);
      }
    }
  }

  for (const [dest, filePlan] of seen) {
    const dirPlan = plannedDirs.get(dest);
    if (dirPlan !== undefined) throw new UsageError(`-o cannot write both ${shown(filePlan.target)} and ${shown(dirPlan.target)}`);
  }
  for (const [lowered, filePlan] of seenAscii) {
    const dirPlan = plannedAsciiDirs.get(lowered);
    if (dirPlan !== undefined) {
      if (foldsCase === null) foldsCase = isCaseInsensitiveDir(out);
      if (foldsCase) throw new UsageError(`-o cannot write both ${shown(filePlan.target)} and ${shown(dirPlan.target)} on a case-insensitive disk`);
    }
  }
  if (plans.length >= 2 && hasNonAscii && caseInsensitive !== false) {
    if (foldsCase === null) foldsCase = isCaseInsensitiveDir(out);
    if (foldsCase) {
      // Prefer real OS filesystem probing on a case-insensitive disk so distinct OS names (e.g. ı.md vs i.md)
      // succeed while true OS aliases (ſ/s, ς/σ, µ/μ, NFC/NFD) fail; fall back to JS Unicode folding only if
      // probing cannot run or when simulating caseInsensitive=true on a case-sensitive volume.
      const diskFolds = caseInsensitive === true ? isCaseInsensitiveDir(out) : true;
      const hit = diskFolds ? findFsPathCollision(out, resolved) : undefined;
      if (Array.isArray(hit)) throw new UsageError(`-o would write two docs to the same path on this disk: ${shown(hit[0].target)} and ${shown(hit[1].target)}`);
      if (hit === undefined) {
        const seenUnicode = new Map();
        const unicodeDirs = new Map();
        for (const { dest, segs, plan } of resolved) {
          const folded = unicodeFoldPath(dest);
          const prevUnicode = seenUnicode.get(folded);
          if (prevUnicode !== undefined) throw new UsageError(`-o would write two docs to the same file on a case-insensitive disk: ${shown(prevUnicode.target)} and ${shown(plan.target)}`);
          seenUnicode.set(folded, plan);
          let anc = outRoot;
          for (let i = 0; i < segs.length - 1; i++) {
            anc = path.join(anc, segs[i]);
            const ancFolded = unicodeFoldPath(anc);
            if (!unicodeDirs.has(ancFolded)) unicodeDirs.set(ancFolded, plan);
          }
        }
        for (const [folded, filePlan] of seenUnicode) {
          const dirPlan = unicodeDirs.get(folded);
          if (dirPlan !== undefined) throw new UsageError(`-o cannot write both ${shown(filePlan.target)} and ${shown(dirPlan.target)} on a case-insensitive disk`);
        }
      }
    }
  }
  return null;
}

function matchesRecorded(out, rel, target, paths, ids) {
  const dest = insideFolder(out, rel);
  const canon = canonicalInside(out, rel);
  const nat = nativeRealPath(target);
  const id = statId(target);
  const lid = statId(target, true);
  return paths.has(path.resolve(target)) || (dest !== null && paths.has(dest)) || (canon !== null && paths.has(canon)) || (nat !== null && paths.has(nat)) || (id !== null && ids.has(id)) || (lid !== null && ids.has(lid));
}

// A folder of docs: each .json doc under it rendered as one file renders, into -o's folder at the same relative
// path with the format's ending, a line each on stdout; an invalid doc is listed and skipped (without --force).
async function renderFolder(folder, opts, io) {
  const out = opts.output;
  if (out === undefined || out === '-') throw new UsageError(`render of a folder needs -o naming the folder to write into, as -o site/`);
  if (fs.existsSync(out) && !isFolder(out)) throw new UsageError(`-o must name a folder when rendering a folder, not the file "${shown(out)}"`);
  if (outInsideFolder(folder, out)) throw new UsageError('-o must be a folder outside the folder rendered');
  const parsed = parseOptions(opts);
  const { format, row } = parsed;
  const ending = format === 'man' ? (opts.manSection ?? '1') : (row.ending ?? row.file?.[0] ?? format);
  const inputPaths = new Set();
  const inputIds = new Set();
  collectFolderFiles(folder, inputPaths, inputIds);
  const plans = jsonFiles(folder).map((file) => {
    const rel = path.relative(folder, file).replace(/\.json$/i, `.${ending}`);
    return { file, rel, target: path.join(out, rel) };
  });
  if (opts.template !== undefined) {
    const tplPaths = new Set();
    const tplIds = new Set();
    recordFileIdentity(opts.template, tplPaths, tplIds);
    if (plans.some(({ rel, target }) => sameFile(opts.template, target) || matchesRecorded(out, rel, target, tplPaths, tplIds))) {
      throw new UsageError('-o would overwrite the template');
    }
  }
  if (opts.css !== undefined) recordFileIdentity(opts.css, inputPaths, inputIds);
  if (opts.references !== undefined) recordFileIdentity(opts.references, inputPaths, inputIds);
  let wikiFiles = null;
  if (opts.wikilinks !== undefined) {
    wikiFiles = jsonFiles(opts.wikilinks);
    for (const file of wikiFiles) recordFileIdentity(file, inputPaths, inputIds);
  }
  const checkedConfigDirs = new Set();
  const recordConfigsFrom = (dir) => {
    const abs = path.resolve(dir);
    if (checkedConfigDirs.has(abs)) return;
    checkedConfigDirs.add(abs);
    for (const cfgFile of findConfigs(abs)) recordFileIdentity(cfgFile, inputPaths, inputIds);
    const loaded = readConfigSources(abs);
    if (loaded) {
      for (const cfgFile of loaded.files) recordFileIdentity(cfgFile, inputPaths, inputIds);
      if (loaded.config?.file) recordFileIdentity(loaded.config.file, inputPaths, inputIds);
      if (loaded.config?.references) recordFileIdentity(loaded.config.references, inputPaths, inputIds);
    }
  };
  recordConfigsFrom(process.cwd());
  recordConfigsFrom(folder);
  for (const { file } of plans) {
    recordFileIdentity(file, inputPaths, inputIds);
    recordConfigsFrom(path.dirname(file));
  }
  for (const { rel, target } of plans) {
    if (matchesRecorded(out, rel, target, inputPaths, inputIds)) {
      throw new UsageError('-o would overwrite an input file');
    }
  }
  const problem = checkFolderPlans(out, plans);
  if (problem !== null) return io.stderr(`${problem}\n`), 2;
  let preloadedWikiPages = null;
  let plannedOutputOf = null;
  if (wikiFiles !== null) {
    const docs = [];
    for (const file of wikiFiles) {
      const d = await loadDoc(file, io);
      if (d.failure) return io.stderr(`${d.name}: not read for --wikilinks: ${d.failure.message}\n`), 2;
      docs.push({ file, doc: d.doc });
    }
    preloadedWikiPages = wikiPages(docs);
    const plannedOutputs = new Map();
    for (const { file, target } of plans) {
      plannedOutputs.set(path.resolve(file), path.resolve(target));
    }
    for (const { file, target } of plans) {
      const outPath = path.resolve(target);
      const abs = path.resolve(file);
      const real = realPath(abs);
      if (real !== null && !plannedOutputs.has(real)) plannedOutputs.set(real, outPath);
      const nat = nativeRealPath(abs);
      if (nat !== null && !plannedOutputs.has(nat)) plannedOutputs.set(nat, outPath);
    }
    plannedOutputOf = (pFile) => {
      if (pFile === '-') return null;
      const abs = path.resolve(pFile);
      if (plannedOutputs.has(abs)) return plannedOutputs.get(abs);
      const real = realPath(abs);
      if (real !== null && plannedOutputs.has(real)) return plannedOutputs.get(real);
      const nat = nativeRealPath(abs);
      if (nat !== null && plannedOutputs.has(nat)) return plannedOutputs.get(nat);
      return null;
    };
  }
  let referencesCache = null;
  if (opts.cite !== undefined) {
    referencesCache = new Map();
    for (const { file } of plans) {
      const target = referencesFile(opts, file, io);
      const key = path.resolve(target);
      if (referencesCache.has(key)) continue;
      const name = shown(path.relative(process.cwd(), target) || target);
      const loaded = await loadDoc(target, io);
      if (loaded.failure) return io.stderr(`${name}: not read as the references doc: ${loaded.failure.message}\n`), 2;
      referencesCache.set(key, { target, name, doc: loaded.doc });
    }
  }
  const outRoot = path.resolve(out);
  let worst = 0;
  for (const { file, rel, target } of plans) {
    const code = await renderFile([file], { ...opts, output: target }, io, parsed, { root: out, outRoot, rel, outPath: path.resolve(target), wikiPages: preloadedWikiPages, plannedOutputOf, referencesCache });
    if (code === 0 || code === 3) io.stdout(`wrote ${shown(target)}\n`);
    if (SEVERITY.indexOf(code) > SEVERITY.indexOf(worst)) worst = code;
  }
  return worst;
}

function parseOptions(opts) {
  const format = opts.format ?? 'markdown';
  const row = formatRow(format);
  if (row === undefined) throw new UsageError(`--format must be ${orList(formatNames())}, not "${shown(format)}"`);
  if (opts.standalone && format !== 'html' && format !== 'revealjs') throw new UsageError('--standalone is for --format html or revealjs');
  if (format === 'revealjs' && (opts.print || opts.baseUrl !== undefined)) throw new UsageError(`${opts.print ? '--print' : '--base-url'} is for --format html`);
  if (opts.fragments && format !== 'revealjs') throw new UsageError('--fragments is for --format revealjs');
  if (opts.print && !opts.standalone) throw new UsageError('--print is for --standalone');
  if (opts.breakLevel !== undefined && !opts.print) throw new UsageError('--break-level is for --print');
  for (const [flag, template] of [['--print-header', opts.printHeader], ['--print-footer', opts.printFooter]]) {
    if (template !== undefined && !opts.print) throw new UsageError(`${flag} is for --print`);
    const problem = printTemplateError(flag, template);
    if (problem) throw new UsageError(problem);
  }
  if (opts.printLinks !== undefined && (!opts.standalone || format !== 'html')) throw new UsageError('--print-links is for --format html --standalone');
  if (opts.printLinks !== undefined && !PRINT_LINKS.includes(opts.printLinks)) throw new UsageError(`--print-links must be inline, endnotes or none, not "${shown(opts.printLinks)}"`);
  if (opts.search && (!opts.standalone || format !== 'html')) throw new UsageError('--search is for --format html --standalone');
  if (opts.progress && (!opts.standalone || format !== 'html')) throw new UsageError('--progress is for --format html --standalone');
  if (opts.tableTools && (!opts.standalone || format !== 'html')) throw new UsageError('--table-tools is for --format html --standalone');
  if (opts.imageZoom && (!opts.standalone || format !== 'html')) throw new UsageError('--image-zoom is for --format html --standalone');
  if (opts.noNotePopovers && (!opts.standalone || format !== 'html')) throw new UsageError('--no-note-popovers is for --format html --standalone');
  if (opts.notes !== undefined && (!opts.standalone || format !== 'html')) throw new UsageError('--notes is for --format html --standalone');
  if (opts.notes !== undefined && opts.notes !== 'end' && opts.notes !== 'sidenotes') throw new UsageError(`--notes must be end or sidenotes, not "${shown(opts.notes)}"`);
  if (opts.noCitePopovers && (!opts.standalone || format !== 'html' || opts.cite === undefined)) throw new UsageError('--no-cite-popovers is for --cite with --format html --standalone');
  if (opts.noStepChecks && (!opts.standalone || format !== 'html')) throw new UsageError('--no-step-checks is for --format html --standalone');
  if (opts.noPrintButton && (!opts.standalone || format !== 'html')) throw new UsageError('--no-print-button is for --format html --standalone');
  for (const [flag, on] of [['--breadcrumbs', opts.breadcrumbs], ['--no-breadcrumbs', opts.noBreadcrumbs]]) {
    if (on && (!opts.standalone || format !== 'html')) throw new UsageError(`${flag} is for --format html --standalone`);
  }
  if (opts.breadcrumbs && opts.noBreadcrumbs) throw new UsageError('--breadcrumbs and --no-breadcrumbs cannot go together; give one');
  for (const [flag, on] of [['--collapsible', opts.collapsible !== undefined], ['--open', opts.open]]) {
    if (on && (!opts.standalone || format !== 'html')) throw new UsageError(`${flag} is for --format html --standalone`);
  }
  const foldAt = number('--collapsible', opts.collapsible, { max: 6 });
  const breakAt = number('--break-level', opts.breakLevel, { max: 6, fallback: 2 });
  if (opts.template !== undefined && format !== 'html') throw new UsageError('--template is for --format html');
  if (opts.template !== undefined && opts.standalone) throw new UsageError('--template and --standalone each make the whole page; give one');
  if (opts.social && opts.template === undefined) throw new UsageError('--social is for --template');
  const themeProblem = themeError(opts, format);
  if (themeProblem) throw new UsageError(themeProblem);
  if (opts.baseUrl !== undefined && !opts.standalone && opts.template === undefined) throw new UsageError('--base-url is for --standalone or --template');
  if (opts.noFooter && !opts.standalone && opts.template === undefined) throw new UsageError('--no-footer is for --standalone or --template');
  if (opts.noStructuredData && (!opts.standalone || format !== 'html')) throw new UsageError('--no-structured-data is for --format html --standalone');
  if (opts.baseUrl !== undefined && !baseUrl(opts.baseUrl)) throw new UsageError(`--base-url must be a whole http or https address, not "${shown(opts.baseUrl)}"`);
  if (opts.headingIds && format !== 'html') throw new UsageError('--heading-ids is for --format html');
  if (opts.width !== undefined && format !== 'text') throw new UsageError('--width is for --format text');
  const width = number('--width', opts.width, { min: 20, max: 1000 });
  if (opts.wrap !== undefined && (format !== 'markdown' || opts.roundTrip)) throw new UsageError('--wrap is for --format markdown, without --round-trip');
  // 0 is no wrapping; below 40 columns a link or a list's indent leaves too little room for words.
  const wrap = number('--wrap', opts.wrap, { min: 0, max: 200, fallback: 0 });
  if (wrap > 0 && wrap < 40) throw new UsageError(`--wrap takes 0 (no wrapping) or a whole number from 40 to 200, not "${shown(opts.wrap)}"`);
  if (opts.roundTrip && format !== 'markdown') throw new UsageError('--round-trip is for --format markdown');
  if (opts.readBack && readerOf(format) === undefined) throw new UsageError(`--read-back is for a format import reads back, ${readBackList()}; ${format} has no reader`);
  if (opts.wikilinks !== undefined && ((format !== 'html' && format !== 'markdown') || opts.roundTrip)) throw new UsageError('--wikilinks is for --format html or markdown, without --round-trip');
  if (opts.wikilinks !== undefined && !isFolder(opts.wikilinks)) throw new UsageError(`--wikilinks takes a folder of docs, not "${shown(opts.wikilinks)}"`);
  if ((opts.manSection !== undefined || opts.name !== undefined) && format !== 'man') throw new UsageError(`${opts.name === undefined ? '--man-section' : '--name'} is for --format man`);
  if (opts.headingLevel !== undefined && format !== 'slides') throw new UsageError('--heading-level is for --format slides');
  const headingLevel = number('--heading-level', opts.headingLevel, { max: 6 });
  if (opts.language !== undefined && format !== 'ipynb') throw new UsageError('--language is for --format ipynb');
  if (opts.language !== undefined && !/^[A-Za-z][\w+#.-]*$/.test(opts.language)) throw new UsageError(`--language must be a language name, as python or r, not "${shown(opts.language)}"`);
  if (opts.maxWords !== undefined && format !== 'chunks') throw new UsageError('--max-words is for --format chunks');
  const maxWords = number('--max-words', opts.maxWords, { max: 100000 });
  if (opts.bbcodeFlavor !== undefined && format !== 'bbcode') throw new UsageError('--bbcode-flavor is for --format bbcode');
  if (opts.bbcodeFlavor !== undefined && opts.bbcodeFlavor !== 'phpbb' && opts.bbcodeFlavor !== 'steam') throw new UsageError(`--bbcode-flavor must be phpbb or steam, not "${shown(opts.bbcodeFlavor)}"`);
  if ((opts.limit !== undefined || opts.numbering !== undefined) && format !== 'thread') throw new UsageError(`${opts.limit !== undefined ? '--limit' : '--numbering'} is for --format thread`);
  const limit = number('--limit', opts.limit, { min: 100, max: 100000 });
  if (opts.numbering !== undefined && opts.numbering !== 'suffix' && opts.numbering !== 'none') throw new UsageError(`--numbering must be suffix or none, not "${shown(opts.numbering)}"`);
  if ((opts.noLeaves || opts.sentences) && format !== 'mindmap') throw new UsageError(`${opts.noLeaves ? '--no-leaves' : '--sentences'} is for --format mindmap`);
  if (opts.manSection !== undefined && !/^[1-9][a-z]*$/.test(opts.manSection)) throw new UsageError(`--man-section must be 1 to 9, as 1 or 3p, not "${shown(opts.manSection)}"`);
  const { options, error } = textOptions(opts, format);
  if (error) throw new UsageError(error);
  const citeProblem = citeError(opts, format);
  if (citeProblem) throw new UsageError(citeProblem);
  return { format, row, foldAt, breakAt, width, wrap, headingLevel, maxWords, limit, options };
}

async function renderFile(files, opts, io, parsed, folderOut) {
  if (files.length > 1) throw new UsageError('render takes one file, or one folder with -o');
  const { format, row, foldAt, breakAt, width, wrap, headingLevel, maxWords, limit, options } = parsed ?? parseOptions(opts);
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const output = opts.output === '-' ? undefined : opts.output;
  if (row.binary && output === undefined) throw new UsageError(`--format ${format} writes a file, not stdout; give it with -o <out.${format}>`);
  if (output !== undefined && sameFile(files[0] ?? '-', output)) throw new UsageError('-o would overwrite the input file');
  if (output !== undefined && opts.template !== undefined && sameFile(opts.template, output)) throw new UsageError('-o would overwrite the template');
  if (output !== undefined && opts.css !== undefined && sameFile(opts.css, output)) throw new UsageError('-o would overwrite an input file');
  let template;
  if (opts.template !== undefined) {
    try {
      template = fs.readFileSync(opts.template, 'utf8');
    } catch (error) {
      return io.stderr(`${shown(opts.template)}: cannot read: ${readWords(error)}\n`), 2;
    }
    if (opts.social && !hasSocialSlot(template)) {
      template = intoHead(template, '{{social}}');
      if (template === null) return io.stderr(`${shown(opts.template)}: --social needs a </head> to write the tags before, or a {{social}}\n`), 2;
    }
  }
  let team = '';
  if (opts.css !== undefined) {
    const read = teamCss(opts.css, files[0] ?? '-');
    if (read.usage) throw new UsageError(read.usage);
    if (read.failure) return io.stderr(`${read.failure}\n`), 2;
    team = read.css;
  }
  const theme = themeCss(opts.theme ?? 'auto', breakAt);
  const input = await load(files[0] ?? '-', io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const result = validate(input.doc);
  if (!result.ok) {
    io.stderr(result.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, result.more));
    if (!opts.force) return io.stderr(`${input.name}: not rendered, the doc is invalid (--force renders it anyway)\n`), 1;
  }
  // portable-doc.json's vars filled in the output, never in the file; convert names the file it read (io.varsFrom).
  let doc = fillVars(input.doc, varsFor(io.varsFrom ?? files[0] ?? '-')).doc;
  // Each master-ref is a line "Based on <master title> v<version>" linking the master, in every format.
  doc = withBasedOn(doc, files[0] ?? '-');
  if (opts.section !== undefined) {
    const cut = section(doc, opts.section);
    if (cut.missing) return io.stderr(`${input.name}: ${cut.missing}\n`), 2;
    doc = cut.doc;
  }
  let bibliography;
  let entries = null;
  if (opts.cite !== undefined) {
    const cited = await citeFor(doc, opts, files[0] ?? '-', io, input.name, folderOut?.referencesCache);
    if (cited.failure) return io.stderr(`${cited.failure}\n`), 2;
    ({ doc, bibliography } = cited);
    // In HTML each References entry gets its id, so the markers' links land on it.
    if (format === 'html' && cited.entries > 0) ({ doc, ids: entries } = markEntries(doc, cited.entries));
  }
  let resolve = null;
  if (opts.wikilinks !== undefined) {
    let pages;
    if (folderOut?.wikiPages) {
      pages = folderOut.wikiPages.slice();
    } else {
      const docs = [];
      for (const file of jsonFiles(opts.wikilinks)) {
        const d = await loadDoc(file, io);
        if (d.failure) io.stderr(`${d.name}: not read for --wikilinks: ${d.failure.message}\n`);
        else docs.push({ file, doc: d.doc });
      }
      pages = wikiPages(docs);
    }
    const file = files[0] ?? '-';
    let here = pages.find((p) => sameFile(p.file, file));
    if (here === undefined) pages.push((here = wikiPages([{ file, doc: input.doc }])[0]));
    const ext = format === 'html' ? '.html' : '.md';
    const currentOut = folderOut?.outPath ?? null;
    const hrefOf = (p) => {
      if (p.file === '-') return null;
      if (currentOut !== null) {
        const targetOut = folderOut?.plannedOutputOf?.(p.file)
          ?? path.resolve(folderOut.outRoot, path.relative(opts.wikilinks, p.file).replace(/\.json$/i, ext));
        return pathHref(path.relative(path.dirname(currentOut), targetOut).split(path.sep));
      }
      return pathHref(path.relative(opts.wikilinks, p.file).replace(/\.json$/i, ext).split(path.sep));
    };
    resolve = wikiResolver(pages, here, hrefOf);
    for (const line of unmatchedLines(input.name, here.file, doc, pages)) io.stderr(line);
  }
  let out;
  let lost = null;
  if (format === 'html') {
    if (template !== undefined) {
      const unknown = unknownNames(template, doc);
      if (unknown.length) {
        const names = templateNames(doc);
        const near = closest(unknown[0], names);
        return io.stderr(`${shown(opts.template)}: no value for ${unknown.map((n) => `{{${shown(n)}}}`).join(', ')}${near === undefined ? '' : `, did you mean {{${shown(near)}}}?`}; names: ${names.map(shown).join(', ')}\n`), 2;
      }
    }
    // The index is built first, so one too big for the page is refused before the render.
    const search = opts.search ? searchParts(doc) : null;
    if (search?.refused) return io.stderr(`${input.name}: not rendered, ${search.refused}\n`), 2;
    const progress = opts.standalone && (opts.progress || metaProgress(doc)) ? progressParts(doc) : null;
    // A long page remembers where the reader stopped (meta.resume true or false decides); it needs the heading ids.
    const resume = opts.standalone && wantsResume(doc) ? resumeParts() : null;
    // A long page gets a fixed Back to top link and Back to contents links (meta.backToTop true or false decides).
    const backToTop = opts.standalone && wantsBackToTop(doc) ? backToTopParts() : null;
    // Sections at one heading level fold into details (--collapsible, else meta.collapsible); their headings need ids for #links.
    const fold = opts.standalone ? foldLevel(doc, foldAt) : null;
    const r = await renderHtml(isRenderable(doc) ? doc : [], { headingIds: Boolean(opts.headingIds) || template !== undefined || search !== null || progress !== null || resume !== null || fold !== null, wikilink: resolve && htmlWikilink(resolve), blockAttributes: entries && entryAttributes });
    if (r.missing) return io.stderr(`portable-doc render: ${r.missing}\n`), 2;
    // --table-tools, else the doc's meta.tableTools, marks tables for the page's one table script.
    out = opts.standalone && (opts.tableTools || metaTableTools(doc)) ? markTables(r.html) : r.html;
    const tables = opts.standalone && out.includes(' data-pd-table-tools>');
    // A local image with @2x or -800w variants beside the doc's file gets a srcset; from stdin there is no folder to look in.
    if (opts.standalone && files[0] && files[0] !== '-') out = addSrcset(out, path.dirname(path.resolve(files[0]))).html;
    // Images wider than the column (all with --image-zoom, none with meta.imageZoom false) open in the zoom dialog.
    const zoomed = opts.standalone ? markImages(out, opts.imageZoom ? 'all' : metaImageZoom(doc)) : { html: out, count: 0 };
    out = zoomed.html;
    // --notes sidenotes, else meta.notes, writes each note again beside its paragraph; CSS shows it there on wide screens.
    const side = opts.standalone && notesMode(doc, opts.notes) === 'sidenotes' ? addSidenotes(out) : { html: out, count: 0 };
    out = side.html;
    // Each [n] marker whose note is listed links to it and shows the note in a popover on hover, focus or a tap.
    const notes = opts.standalone && !opts.noNotePopovers ? markNotes(out) : { html: out, count: 0 };
    out = notes.html;
    // With --cite each marker links to its entry, and on a standalone page shows it in a popover on hover, focus or a tap.
    const cites = entries ? linkEntries(out, entries, { popovers: opts.standalone && !opts.noCitePopovers }) : { html: out, count: 0 };
    out = cites.html;
    // Each step of a steps block gets a checkbox the reader ticks off, kept in their browser (meta.stepChecks false stops it).
    const stepChecks = opts.standalone && !opts.noStepChecks && wantsStepChecks(doc) && stepBlocks(out) > 0;
    // Tabs with the same labels, or code tabs with the same syncKey, switch together; the choice is kept in the reader's browser.
    const tabbed = opts.standalone && tabBlocks(out) > 0;
    const footer = opts.noFooter || (!opts.standalone && template === undefined) ? { updated: '', editUrl: '', html: '' } : footerFor(doc, files[0] ?? '-', { title: titleOf(doc, files[0]), url: pageUrl(opts.baseUrl, output) ?? '' });
    if (opts.standalone) {
      const css = stylesheet();
      if (css === null) return io.stderr('portable-doc render: html needs @portable-doc/react built; run "npm run react:build" in the repo\n'), 2;
      const title = titleOf(doc, files[0]);
      const date = typeof doc?.meta?.date === 'string' ? doc.meta.date.trim() : '';
      const pageParts = { title, date, header: opts.printHeader, footer: opts.printFooter };
      const print = opts.print ? { style: printStyle(breakAt, pageParts), cover: printCover(doc, title) } : undefined;
      // With --print a short code block is kept on one page; a longer one breaks across pages.
      if (opts.print) out = markShortCode(out);
      const social = socialTags(doc, { title, base: opts.baseUrl, output });
      // A TechArticle and BreadcrumbList for search engines; data, not a script that runs, so the policy is unchanged.
      const head = opts.noStructuredData ? social : [social, structuredData(doc, files[0] ?? '-', { title, base: opts.baseUrl, output })].filter(Boolean).join('\n');
      if (backToTop) out = markSections(out);
      // After the back-to-contents links, which look for headings directly in the page.
      const folded = fold === null ? { html: out, count: 0 } : foldSections(out, fold, Boolean(opts.open));
      out = folded.html;
      // Printed copies show where web links go: their addresses after the words, or as numbered endnotes (--print-links).
      const linkMode = opts.printLinks ?? 'inline';
      const linked = printLinks(out, linkMode);
      out = linked.html;
      const linkStyle = linked.count > 0 || (opts.print && linkMode !== 'inline') ? `<style>\n${printLinksStyle(linkMode)}\n</style>` : null;
      // Home > each folder > this page, from the doc's place under its docs' root; a root doc, or stdin, has none.
      const file = files[0] ?? '-';
      const crumbs = wantsBreadcrumbs(doc, opts) && file !== '-' ? breadcrumbParts(rootOf(file), file, title) : null;
      // A doc paired with translations (as portable-doc translations pairs them) links each language version.
      const versions = versionsOf(files[0]);
      const languages = versions && languageParts(versions, opts.baseUrl && baseUrl(opts.baseUrl));
      // Search, progress and resume share the page's one extra script slot with the table script, joined, so the policy allows all by one hash.
      // Back to top has no script; it goes first so its anchor tops the page.
      const extras = [backToTop, languages, crumbs, search, progress, resume].filter(Boolean);
      const joined = (key) => extras.map((x) => x[key]).filter(Boolean).join('\n');
      const scripts = [joined('script'), tables && TABLE_SCRIPT, zoomed.count > 0 && ZOOM_SCRIPT, notes.count > 0 && NOTE_SCRIPT, cites.count > 0 && CITE_SCRIPT, stepChecks && STEP_SCRIPT, folded.count > 0 && FOLD_SCRIPT, tabbed && TABS_SCRIPT].filter(Boolean);
      const parts = { ...(extras.length ? { top: joined('top'), end: joined('end') } : {}), ...(scripts.length ? { script: scripts.join('\n') } : {}) };
      const styled = [head, languages?.head, ...extras.map((x) => x.style), tables && TABLE_STYLE, zoomed.count > 0 && ZOOM_STYLE, notes.count > 0 && NOTE_STYLE, side.count > 0 && SIDENOTE_STYLE, cites.count > 0 && CITE_STYLE, stepChecks && STEP_STYLE, folded.count > 0 && FOLD_STYLE, tabbed && TABS_STYLE, linkStyle].filter(Boolean).join('\n');
      out = standalonePage({ title, css, body: out, ...pageLang(doc), head: styled, print, ...parts, theme, team, footer: footer.html, feedback: feedbackFor(doc, file, { title, url: pageUrl(opts.baseUrl, output) ?? '' }), printButton: !opts.noPrintButton });
    } else if (template !== undefined) out = fillTemplate(template, { doc, title: titleOf(doc, files[0]), body: out, base: opts.baseUrl, output, themeCss: team ? `${theme}\n${team}` : theme, updated: footer.updated, editUrl: footer.editUrl });
  } else if (format === 'slides') {
    const missing = htmlMissing();
    if (missing) return io.stderr(`portable-doc render: ${missing.replace(/^html/, 'slides')}\n`), 2;
    const css = stylesheet();
    if (css === null) return io.stderr('portable-doc render: slides needs @portable-doc/react built; run "npm run react:build" in the repo\n'), 2;
    const [{ deck }, fields, embeds] = await Promise.all([import('../slides.js'), import('@portable-doc/react/field-blocks'), import('@portable-doc/react/embed')]);
    const made = deck(doc, { css, level: headingLevel, blocks: { ...fields.fieldBlocks, ...embeds.embedBlocks() } });
    // A slide is never cut: one that likely runs past the screen is named, so it can be split by hand.
    for (const l of made.long) io.stderr(`${input.name}: slide ${l.number}${l.text ? ` "${shown(l.text)}"` : ''} holds ${l.words} words, more than ${l.limit} fit on a screen; it is kept whole and scrolls\n`);
    out = made.html;
  } else if (format !== 'markdown' && format !== 'text') {
    // Every other format is its row's writer (formats.js), printed as the row says.
    const value = row.write(doc, { name: opts.name, manSection: opts.manSection, language: opts.language, maxWords, bbcodeFlavor: opts.bbcodeFlavor, standalone: opts.standalone, fragments: opts.fragments, leaves: !opts.noLeaves, sentences: opts.sentences === true, limit, numbering: opts.numbering, bibliography, base: files[0] && files[0] !== '-' ? path.dirname(files[0]) : '.' });
    // convert --report hears what a writer says it wrote as words only, and each block round-trip did not keep.
    if (row.binary) io.onLosses?.(value.notes.map((note) => ({ path: null, reason: note })));
    if (row.binary) for (const note of value.notes) io.stderr(`${input.name}: ${shown(note)}\n`);
    out = row.binary ? value.data : row.print ? row.print(value) : value;
  }
  else if (opts.roundTrip) ({ markdown: out, lost } = toMarkdown(doc, { mode: 'round-trip' }));
  else out = format === 'markdown' ? toMarkdown(doc, { ...options, ...(wrap ? { width: wrap } : {}), ...(resolve ? { resolveWikilink: resolve } : {}) }) : toPlainText(doc, width === undefined ? options : { ...options, width });
  // Round-trip mode always reports: each block it could not keep, then how many it kept; the exit says so too.
  if (lost) io.onLosses?.(lost.map((l) => ({ path: l.path, reason: REASONS[l.reason] ?? l.reason })));
  // --read-back lists each block a trip through the format changed, after the output is made; the exit says so too.
  const changed = opts.readBack ? readBack(doc, format, out) : [];
  const done = () => {
    if (lost !== null) io.stderr(`${lost.map((l) => `${lostLine(input.name, l)}\n`).join('')}${keptLine(input.name, doc, lost)}\n`);
    if (changed.length) io.stderr(changed.map((c) => `${input.name}: ${changeLine(c)}\n`).join(''));
    return lost?.length || changed.length ? 3 : 0;
  };
  if (output === undefined) return io.stdout(out), done();
  try {
    if (folderOut) writeInside(folderOut.root, folderOut.rel, out, { rejectSymlinkDirs: true });
    else fs.writeFileSync(output, out);
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  return done();
}

// The doc cut to the first top-level heading whose id, slug or --heading-ids anchor (whole doc, -2 on a repeat) is
// `name`, # dropped, and the blocks after it up to the next as high; title and meta kept. { missing } names the closest.
export function section(doc, wanted) {
  const name = wanted.replace(/^#/, '');
  const blocks = Array.isArray(doc) ? doc : doc !== null && typeof doc === 'object' && Array.isArray(doc.blocks) ? doc.blocks : [];
  const heading = (b) => b !== null && typeof b === 'object' && !Array.isArray(b) && typeof b.type === 'string' && isHeading(b);
  const heads = outline(blocks);
  const anchorAt = new Map(anchors(heads).map((a, i) => [heads[i].path, a]));
  const names = (b, i) => [typeof b.id === 'string' && b.id !== '' ? b.id : null, slug(toPlainText([b]).trim()) || null, anchorAt.get(`/blocks/${i}`) ?? null].filter(Boolean);
  const start = blocks.findIndex((b, i) => heading(b) && names(b, i).includes(name));
  if (start === -1) {
    const all = [...new Set(blocks.flatMap((b, i) => (heading(b) ? names(b, i) : [])))];
    const near = closest(name, all);
    const list = all.length ? `; sections: ${all.map((n) => `"${shown(n)}"`).join(', ')}` : '; the doc has no top-level headings';
    return { missing: `no section "${shown(name)}"${near === undefined ? '' : `, did you mean "${shown(near)}"?`}${list}` };
  }
  const level = levelOf(blocks[start]);
  let end = start + 1;
  while (end < blocks.length && !(heading(blocks[end]) && levelOf(blocks[end]) <= level)) end++;
  const cut = blocks.slice(start, end);
  return { doc: Array.isArray(doc) ? cut : { ...doc, blocks: cut } };
}

// The page's title: the doc's own title when it has one, else its file name, else a plain word for stdin.
export const titleOf = (doc, file) => {
  const title = doc !== null && typeof doc === 'object' && !Array.isArray(doc) && typeof doc.title === 'string' ? doc.title.trim() : '';
  return title || (file && file !== '-' ? path.basename(file) : 'Portable Doc');
};

const REASONS = {
  type: 'a portabledoc fence may not hold its type, or a block in it',
  address: 'it holds an address import does not allow',
  invalid: 'it does not validate',
  depth: 'it nests too deep',
  id: 'an earlier fence uses its id',
  count: 'a fence holds 1 to 50 blocks',
  changed: 'its fence reads back different',
  neighbours: 'the blocks around it change how it reads',
  'not-a-block': 'it is not a block',
  front_matter: 'front matter holds only a string with no line break, under a key import reads back',
  old_name_dropped: 'it holds a field under its old name and its current name, with different values',
};
const keptLine = (name, doc, lost) => {
  const total = (Array.isArray(doc) ? doc : doc !== null && typeof doc === 'object' && Array.isArray(doc.blocks) ? doc.blocks : []).length;
  // A block lost inside a kept callout's body is listed too, under the callout's path; it counts apart.
  // A title or meta value left out of the front matter is listed too, and counts as no block.
  const blocks = lost.filter((l) => l.path.startsWith('/blocks/'));
  const nested = blocks.filter((l) => !/^\/blocks\/\d+$/.test(l.path)).length;
  const of = `${total - (blocks.length - nested)} of ${total} block${total === 1 ? '' : 's'}`;
  const inside = nested ? `, ${nested} block${nested === 1 ? '' : 's'} inside them not kept` : '';
  return lost.length ? `${name}: kept ${of}${inside}` : `${name}: kept every block, ${of}`;
};
const lostLine = (name, l) =>
  `${name}: ${l.path}${l.type === null ? '' : ` ${shown(l.type)}`}${l.id === null ? '' : ` id ${shown(l.id)}`}: not kept, ${l.reason === 'front_matter' ? 'left out' : 'written readably'}: ${REASONS[l.reason] ?? l.reason}${l.fix ? `: ${shown(l.fix)}` : ''}`;

// Each writer file's own README paragraph (its format's `readme`), in the formats' order, after the
// formats written into this section by hand: a writer added by its file says what it writes here.
const FORMAT_README = FORMATS.filter((row) => row.readme).map((row) => `${row.readme.trim()}\n`).join('');

export const readme = `## Render

\`\`\`console
$ npx portable-doc render notes.json --format markdown -o notes.md
$ cat notes.json | npx portable-doc render --format text
\`\`\`

A folder renders whole: \`render content/ -o site/ --format html --standalone\`
writes one file per \`.json\` doc under \`content/\` to \`site/\`, at the same
relative path with the format's ending (\`.html\`, \`.md\`, \`.txt\`, ...), and
says \`wrote <file>\` for each. \`-o\` names a folder outside the input (made if
missing); an invalid doc is listed and skipped, with exit 1, unless \`--force\`.

- \`--format markdown\` (the default) and \`--format text\` use \`@portable-doc/text\`.
- \`--format html\` prints the React renderer's markup inside
  \`<div class="bp-paper-surface">\`, with field and embed blocks on. Style it
  with \`@portable-doc/react/paper-surface.css\`. It loads the built package, so
  run \`npm run react:build\` once first; without it, or without \`react\`
  installed, the command exits 2 and says what to run.
- \`--format email\` prints the doc as the body of an email: one 600px column,
  every element styled inline (no stylesheet or class for a mail app to drop),
  the style strings of \`goldens/email.html\`. A link keeps only an http, https
  or mailto address, an image only http or https. \`-o\` and \`--section\` work
  as for html.
- \`--format latex\` prints the doc as a LaTeX article (\`pdflatex\` builds it):
  headings as \`\\section\` to \`\\paragraph\`, lists as itemize and enumerate
  (a start kept, a checklist with boxes), tables as tabular with booktabs rules
  and each column's align, code as lstlisting in a language listings knows,
  else verbatim, equations as their TeX as written, links as \`\\href\`, images
  as \`\\includegraphics\` with the alt as a comment, a callout framed with its
  label in bold, and each \`[n]\` marker as its footnote. A block with no LaTeX
  form is its plain text. Every special character is escaped outside math and
  verbatim. An equation is written as math only when every command in it is a
  math command (amsmath and amssymb symbols, \`\\frac\`, \`\\left\`, \`\\text\`, ...)
  and it holds no \`$\`, \`%\`, \`#\` or \`^^\`; any other, such as \`\\input{/etc/passwd}\`
  or \`\\UseName{input}{x}\`, is written as escaped text with a notice. An image is
  included from a web address or a path inside the doc's folder only.
  **Building a doc you did not write:** run \`pdflatex -no-shell-escape\` (never
  lualatex, whose Lua reads any file) with \`openin_any=p\` and \`openout_any=p\`
  set in the environment (TeX Live's default is \`openin_any=a\`, any file; \`p\`
  only refuses absolute and parent paths), in an empty folder
  holding only the .tex and its images. \`-o\` and \`--section\` work as for html.
- \`--format confluence\` prints the doc as Confluence storage format, the
  XHTML a Confluence page body is saved as: headings h1 to h6, lists (a start
  kept), checklists as Confluence tasks, tables with a header row, code as the
  code macro in a language Confluence names (else none), equations as code in
  latex, callouts as the info, tip, note (a warning) or warning (danger) macro
  with their title, expandables as the expand macro, and images by address. A
  block with no storage form is its plain text. Paste it in the storage format
  editor or send it as a page body. \`-o\` and \`--section\` work as for html.
- \`--format slack-blocks\` prints the doc as Slack Block Kit messages, the JSON
  \`{ "messages": [{ "blocks": [...] }] }\` for a Slack app or bot to send:
  h1 and h2 as header blocks, paragraphs, lists, quotes, code and tables as
  mrkdwn sections, dividers, http and https images as image blocks with their
  alt, callouts as a context block of the tone's emoji and title over a
  section, footnotes as a context block at the end. Each message holds at most
  50 blocks and each section 3000 characters, split between lines and never
  inside a code fence. Nothing is sent. \`-o\` and \`--section\` work as for html.
- \`--format chunks\` prints the doc as JSON lines for a search or embedding
  index, one object a section: each heading and the blocks after it up to the
  next heading of the same or a higher level, as \`--section\` cuts it, and the
  text before the first heading with an empty path. Each holds \`path\` (the
  heading texts from the top), \`anchor\` (as \`--heading-ids\` writes it),
  \`level\`, \`text\` (its plain text as \`--format text\` writes it, code
  kept), \`words\` and \`links\` (its addresses). A section over
  \`--max-words\` (400 unless given) is split between blocks into parts, each
  with \`part\` and \`of\`. Every string is JSON-escaped, so a line is one
  chunk. Nothing is fetched. \`-o\` and \`--section\` work as for html.
- \`--format man\` prints the doc as a roff man page for \`man\`: a \`.TH\` header
  with \`--name\` (else the title) upper-cased, \`--man-section\` (1 unless
  given), meta.date and meta.version; NAME from the first h1 (else the title)
  with the first paragraph as its description; h1 and h2 as sections, h3 down
  as subsections; lists, nested; code as examples; tables through tbl. Text is
  escaped, a line opening with . or ' too. Install it as \`tool.1\` in a
  \`man1\` folder. \`-o\` and \`--section\` work as for html.
- \`--format wikitext\` prints the doc as MediaWiki markup to paste in a
  company wiki's editor: the title as a bold lead line (none when the first
  heading says it), \`= headings =\` by level, \`''italic''\` and
  \`'''bold'''\`, web links, \`[[#anchor|words]]\`, a relative .json link as
  \`[[Page|words]]\`, \`*\` and \`#\` lists, wikitable tables, code in
  \`<syntaxhighlight>\`, callouts as a div with a bold label, images as
  \`[[File:…|thumb]]\`, footnotes as \`<ref>\`, \`<math>\` and \`----\`. Text the
  wiki would read as markup is wrapped in \`<nowiki>\`. \`-o\` and \`--section\`
  work as for html.
- \`--format rst\` prints the doc as reStructuredText for Sphinx: the title
  over- and underlined (none when the first heading says it), headings
  underlined with = - ~ ^ " by level after a \`.. _id:\` label, bold, italic
  and code, anonymous links, \`:ref:\` for a heading's anchor, \`*\` and \`#.\`
  lists, \`.. code-block::\`, \`.. list-table::\`, \`.. note::\` and the other
  admonitions for callouts, \`.. image::\` and \`.. figure::\`, auto-numbered
  footnotes at the end, \`.. math::\` and \`:math:\`, and \`----\`. Text rst would
  read as markup gets a backslash. \`-o\` and \`--section\` work as for html.
- \`--format org\` prints the doc as an Emacs Org file: \`#+TITLE\`,
  \`#+LANGUAGE\`, \`#+AUTHOR\` and \`#+DATE\`, \`*\` headings with a
  \`:CUSTOM_ID:\` for an id, \`[[url][words]]\` links, \`-\` and \`1.\` lists with
  \`[ ]\` and \`[X]\` boxes, \`#+BEGIN_SRC\` code with Org's comma escapes,
  tables with a rule under the head, callouts as \`#+BEGIN_NOTE\`, \`TIP\` or
  \`WARNING\`, \`[[file:x.png]]\` images with a caption, \`[fn:n]\` notes and
  \`\\[…\\]\` equations. Text Org would read as markup gets a zero-width space.
  \`-o\` and \`--section\` work as for html.
- \`--format asciidoc\` prints the doc as AsciiDoc for Asciidoctor and Antora:
  the \`= Title\`, \`:lang:\`, \`:author:\` and \`:revdate:\`, \`==\` headings after an
  \`[[id]]\`, \`link:url[words]\` and \`<<id,words>>\` links, \`*\` and \`.\` lists by
  level with \`[start=N]\` and \`[x]\` boxes, \`[source,lang]\` code with a longer
  delimiter when the source holds \`----\`, \`|===\` tables with a header row,
  callouts as \`NOTE:\` or a titled \`[WARNING]\` block, \`image::\` with a caption,
  \`footnote:[…]\` notes, \`stem:[…]\` and \`[stem]\` equations, and \`'''\`. Text
  AsciiDoc would read as markup gets a backslash, or \`{empty}\` at a line start.
  \`-o\` and \`--section\` work as for html.
- \`--format docbook\` prints the doc as a DocBook 5 article for DocBook XSL,
  Oxygen and publishing pipelines: \`xml:lang\` and an \`<info>\` title,
  headings as nested \`<section>\`s with their id as \`xml:id\`, \`<link>\`s,
  \`<itemizedlist>\` and \`<orderedlist>\` (checklists with a role),
  \`<informaltable>\` with a \`<thead>\`, \`<programlisting>\`, callouts as
  \`<note>\`, \`<tip>\`, \`<warning>\` and the other admonitions with a
  \`<title>\`, \`<figure>\` and \`<mediaobject>\` images, \`<footnote>\`s at their
  markers and \`<equation>\`s of the TeX. Every piece of text is XML-escaped.
  \`-o\` and \`--section\` work as for html.
- \`--format opml\` prints the doc as an OPML 2.0 outline for Workflowy,
  Dynalist, OmniOutliner and other outliners: the title and \`meta.date\` in
  \`<head>\`, each heading an \`<outline>\` holding what is under it, list items
  as nested outlines, checklist items with \`_status="checked"\` or
  \`"unchecked"\`, a paragraph under a heading as its \`_note\`, one link's
  address in \`url\` with \`type="link"\`, and code, tables and other blocks as
  an outline of their plain words. Every attribute is XML-escaped. \`-o\` and
  \`--section\` work as for html.
- \`--format jira\` prints the doc as Jira wiki markup to paste into an issue or
  a comment: the title in bold, \`h1.\` to \`h6.\` headings, \`*bold*\`, \`_italic_\`,
  \`{{monospace}}\` and \`[words|url]\` links (a \`#anchor\` link is its words),
  \`*\` and \`#\` lists nested by repeating the marker with \`(/)\` and \`(x)\`
  checklist items, \`||head||\` tables, \`{code:lang}\` or \`{noformat}\`, callouts
  as \`{info}\`, \`{tip}\`, \`{note}\` or \`{warning}\` with their \`title=\`,
  \`!url|alt=…!\` images, \`----\` and the footnotes as a numbered list at the
  end. Text Jira would read as markup gets a backslash. \`-o\` and \`--section\`
  work as for html.
- \`--format typst\` prints the doc as Typst markup for papers and reports, to
  compile with \`typst compile\`: \`#set document\` with the title and author and
  \`#set text(lang:)\`, \`=\` to \`======\` headings with \`<id>\` labels, \`*strong*\`,
  \`_emph_\`, raw spans and blocks, \`#link\` (a \`#anchor\` link as
  \`#link(<id>)\`), \`-\` and \`+\` lists with ☐ and ☒ boxes, \`#table\` with a
  \`table.header\`, maths as \`$ … $\` from the TeX's common commands (the rest as
  the TeX in quotes), \`#figure(image(…))\` for an image file beside the doc,
  \`#footnote\` at each marker and callouts as a stroked \`#block\`. Text Typst
  would read as markup gets a backslash. \`-o\` and \`--section\` work as for html.
- \`--format dita\` prints the doc as a DITA topic for DITA-OT: an \`id\` from
  the title, \`<title>\` and a \`<shortdesc>\` of the first words, each heading a
  \`<section>\` (a deeper one inside it a bold \`<p>\`), \`<b>\`, \`<i>\`, \`<codeph>\`
  and \`<xref>\` links, \`<ul>\` and \`<ol>\` lists, steps as an \`<ol>\`, \`<table>\`
  with a \`<thead>\`, \`<codeblock>\`, callouts as \`<note type>\` led by their title
  in \`<b>\`, \`<fig>\` and \`<image>\` with \`<alt>\`, and footnotes as \`<fn>\`. Every
  piece of text is XML-escaped. \`-o\` and \`--section\` work as for html.
- \`--format textile\` prints the doc as Textile for Redmine's issues and wikis
  and other Textile wikis: the title in bold, \`h1.\` to \`h6.\` headings with
  \`(#id)\`, \`*bold*\`, \`_italic_\`, \`-struck-\`, \`@code@\` and \`"words":url\` links
  (\`"words":#id\` for a section of the doc), \`*\` and \`#\` lists nested by
  repeating the marker with \`☐\` and \`☒\` checklist items, \`|_. head|\` tables,
  \`bc.\` or \`<pre><code class="lang">\` code, \`bq.\` quotes, a callout as its
  label in bold over its body, \`!src(alt)!\` images, \`---\` and the footnotes as
  \`fn1.\` paragraphs at the end. Text Textile would read as markup is a
  character reference. \`-o\` and \`--section\` work as for html.
- \`--format bbcode\` prints the doc as BBCode to paste into phpBB, vBulletin,
  XenForo and game forums: the title and headings as \`[size=]\` and \`[b]\` by
  level, \`[b]\`, \`[i]\`, \`[u]\`, \`[s]\` and \`[code]\`, \`[url=address]words[/url]\`
  for http and https links only (any other link is its words and its address
  as text), \`[list]\` and \`[list=1]\` with \`[*]\` items, nested, \`[quote]\` for
  quotes and callouts (the label in \`[b]\`), \`[code]\` blocks, a table as aligned
  text in \`[code]\`, \`[img]\` for http and https images only, and the footnotes
  as a numbered list at the end. \`--bbcode-flavor steam\` writes Steam's
  \`[h1]\` to \`[h3]\`, \`[strike]\`, \`[olist]\`, \`[table]\` and \`[hr]\`. A \`[\` of the
  text that could open a tag has a zero-width space after it, so no forum reads
  it as a tag. \`-o\` and \`--section\` work as for html.
- \`--format rtf\` prints the doc as Rich Text Format, which WordPad, TextEdit and
  any word processor open: a stylesheet of Normal, heading 1 to 6 (with outline
  levels, so the word processor shows an outline), Quote and Code; the title,
  author and date in the file's info; bold, italic, underline, strike and code
  marks; HYPERLINK fields for safe addresses (a \`#\` link is its words); lists
  with bullets, numbers or checklist boxes, indented by depth; tables with a
  bold head row; code in a monospace font; a callout as a bordered paragraph
  led by its label in bold; footnotes as real footnotes; and an image as its alt
  text and address, no picture embedded. Every character of the text is
  escaped, so none opens a control word. \`-o\` and \`--section\` work as for html.
- \`--format ssml\` prints the doc as SSML for text-to-speech services (Azure,
  Google, Polly): one \`<speak>\` with \`xml:lang\` from \`meta.lang\`, headings in
  \`<emphasis level="strong">\` with a pause before and after, paragraphs as \`<p>\`,
  each list item an \`<s>\` read with its number, code and tables said as their
  size (a table's head row read), images as their alt text and links as their
  words. Every piece of text is XML-escaped. \`-o\` and \`--section\` work as for html.
- \`--format mjml\` prints the doc as MJML for a newsletter, which mjml or an
  email platform compiles to responsive email: the title as \`<mj-title>\` and
  the excerpt as \`<mj-preview>\`, one \`<mj-section>\` per top-level section,
  headings, paragraphs, lists and quotes as \`<mj-text>\`, code in a monospace
  font, a callout with a left border in its tone's colour and its label, card
  actions as \`<mj-button>\`, images as \`<mj-image>\` with alt and size,
  \`<mj-divider>\` and \`<mj-table>\`, and the footnotes as a numbered list at the
  end. Every piece of text is escaped; a link or button keeps only an http,
  https or mailto address, an image an http or https one, any other its words.
  \`-o\` and \`--section\` work as for html.
- \`--format revealjs\` prints the doc as reveal.js slides, cut as slides cuts
  them: a title slide, then a \`<section>\` per top-level section, each heading
  one level below a vertical slide nested in it. Blocks are HTML, code is
  \`<pre><code class="language-x" data-trim>\`, and a notes block or a callout
  titled Notes is \`<aside class="notes">\`, the speaker notes. \`--fragments\`
  shows list items one at a time; \`--standalone\` writes a whole page that loads
  reveal.js 5.1.0 from a CDN, else the \`<div class="slides">\` for your own page.
  Every piece of text is escaped. \`-o\` and \`--section\` work as for html.
- \`--format docx -o notes.docx\` writes a Word file: the doc's title in the
  Title style and headings in Heading 1 to 6, so Word's navigation pane and
  contents work; bullet and numbered lists (nested, each keeping its start);
  tables with the header row repeated on each page; links (http, https and
  mailto only); bold, italic, struck and code text; code blocks in a
  monospace style; and local png, jpeg and gif images packed in at their width
  and height. A web image is its alt text linked to it. A block with no Word
  form of its own is written as its plain text. \`-o\` is needed (exit 2
  without it), and \`--section\` works as for html.
- \`--format odt -o notes.odt\` writes an OpenDocument Text file for
  LibreOffice and other ODF readers: the doc's title in the Title style,
  headings in Heading 1 to 6 at their outline level, bullet, numbered and
  check lists (nested), tables with a header row, links (http, https and
  mailto only), footnotes at their [n] markers, bold, italic, struck and code
  text, quotes and callouts (led by their label in bold) in the Quotations
  style, code blocks in the Code style, and local or data: png, jpeg and gif
  images packed in. A web image is never fetched, and an image outside the
  doc's folder is never read: each is its alt text, named on stderr. Its
  meta.xml holds the doc's title, author and date and no clock, so the same
  doc writes the same bytes. \`-o\` is needed, and \`--section\` works as for html.
- \`--format ipynb\` prints the doc as a Jupyter notebook (nbformat 4.5) that
  opens and runs: each run of prose is a Markdown cell, a heading opening a
  new one; each top-level code block in the notebook's language is a code cell
  with no outputs; code in another language is a fenced Markdown cell and a
  terminal block is fenced in the prose. The language is \`--language\`, else
  the doc's most common code language, else python; it names the kernelspec
  and language_info, and the doc's title is metadata.title. Cell ids come
  from block ids, else the block's index, so a second export diffs cleanly.
  import reads the notebook back to the same blocks. \`-o\` and \`--section\`
  work as for html.
- \`--format slides -o talk.html\` writes the doc as one offline HTML slide deck:
  each top-level heading starts a slide holding it and the blocks after it up
  to the next; blocks before the first heading make a title slide under the
  doc's title. \`--heading-level 3\` starts a slide at each heading of level 3 or
  higher instead. \`paper-surface.css\` and a small script are inline, and a
  Content-Security-Policy runs only that script, by its hash. Arrow keys,
  space and Page Up and Down move, Home and End jump, and the slide number is
  the address's hash (\`talk.html#3\`), so a link opens that slide. Printing
  gives one slide per page. A slide of more than 150 words is kept whole and
  named on stderr with its word count, to split by hand. \`lang\` and \`dir\` come
  from \`meta\` as for \`--standalone\`. \`-o\` and \`--section\` work as for html.
- \`--format pptx -o talk.pptx\` writes the same slides as a PowerPoint deck for
  PowerPoint and Keynote: each slide's heading is its title, and its blocks fill
  the body: paragraphs, lists as bullets (a nested list one level in), bold,
  italic and code text, code blocks in a shaded monospace box, tables with a
  header row, callouts in a shaded box led by their label, and local or data:
  png, jpeg and gif images packed in, scaled to fit. A web image is never
  fetched, and an image outside the doc's folder is never read: each is its alt
  text, named on stderr. A section's notes blocks are its speaker notes. The
  file holds no clock, so the same doc writes the same bytes. \`-o\` is needed,
  and \`--section\` works as for html.
${FORMAT_README}- \`--format html --standalone\` writes one whole page instead: a doctype, a
  \`<title>\` from the doc's \`title\` or else its file name, and
  \`paper-surface.css\` inline, light or dark as the reader's system asks. The
  page's \`lang\` and \`dir\` come from the doc's \`meta.lang\` (a language tag,
  else \`en\`) and \`meta.dir\` (\`ltr\`, \`rtl\` or \`auto\`). It
  opens offline in any browser:
  \`npx portable-doc render notes.json --format html --standalone -o notes.html\`.
  With any other format it is a usage error (exit 2). The page's \`<head>\`
  carries Open Graph and Twitter card tags, so a shared link shows a card:
  \`og:title\`, \`og:description\` and \`twitter:description\` (the
  doc's first 160 characters), \`og:type\` article, \`og:image\` and
  \`twitter:image\` from \`meta.image\` or else the first image block,
  \`og:locale\` from \`meta.lang\`, and \`twitter:card\`
  \`summary_large_image\` with an image, else \`summary\`. \`--base-url
  https://example.org/docs/\` adds \`og:url\` (the base and the \`-o\` file
  name) and makes a relative image src whole; without it such an image is
  left out. A value the doc has not is not written.
  It also holds one \`<script type="application/ld+json">\` for search
  engines: a TechArticle with the \`headline\` (the title), \`description\`
  (\`meta.summary\`, else \`meta.description\`, else the excerpt),
  \`datePublished\` (\`meta.date\`, else the doc's first commit),
  \`dateModified\` (\`meta.updated\`, else \`meta.date\`, else the footer's
  date), \`author\` as a Person per \`meta.author\`, \`inLanguage\` from
  \`meta.lang\` and \`url\` with
  \`--base-url\`; and a BreadcrumbList from the doc's folder path under the
  portable-doc.json (else the git repo) above it, each folder named by its
  \`index.json\` doc's title, else its own name. Every value is JSON-escaped
  with \`<\` as \`\\u003c\`, so doc text cannot close the script; nothing is
  fetched. \`--no-structured-data\` leaves it out.
- \`--standalone --print\` makes the page print, or save as PDF, as a
  document; on screen it looks the same. Printed, it opens with a cover page:
  the doc's title, \`meta.author\` and \`meta.date\`. Each h1 and h2 starts a
  new page (\`--break-level 3\` breaks before h3 too, \`1\` only before h1),
  no table, code block or figure is cut across pages, each page after the
  cover carries the title and the current h2 at its head and "page n of m"
  at its foot, and each web link's address follows its words in brackets.
  \`--print-header\` and \`--print-footer\` set those lines from \`{title}\`,
  \`{section}\`, \`{page}\`, \`{pages}\` and \`{date}\` (the doc's
  \`meta.date\`, never today): \`--print-footer "{title} - {page}"\`. They
  use CSS paged media; a browser without it prints the pages without them.
  The print rules are inline CSS, so the page's Content-Security-Policy is
  unchanged:
  \`npx portable-doc render notes.json --format html --standalone --print -o notes.html\`.
- \`--standalone --search\` adds a search box at the top of the page, for a
  long manual or runbook: typing ranks the page's sections as \`portable-doc
  search\` does and lists up to ten, each with its heading and a snippet; the
  arrow keys move through them, and Enter or a click scrolls to the section
  and marks the words for a moment. The doc's search index, built as
  \`portable-doc index\` builds it, and the reader are inline, so the page
  needs no server and no network, and its Content-Security-Policy allows the
  one more script by its hash. With scripts off, and in print, the box is
  hidden. Headings get ids, as with \`--heading-ids\`. An index over 2 MB is
  refused (exit 2), naming its size:
  \`npx portable-doc render notes.json --format html --standalone --search -o notes.html\`.
- \`--standalone --progress\` adds a reading-progress bar, a thin line fixed
  at the top of the page (\`role="progressbar"\` with \`aria-valuenow\`) that
  fills as the reader scrolls, and an "N min left" note at the top right,
  recounted as the reader passes each section from each top-level section's
  minutes as \`stats --sections\` counts them. The page holds only those
  sections' heading ids and minutes as a small JSON list; the script stores
  nothing and sends nothing (no cookies, no storage, no network), and its
  Content-Security-Policy allows it by its hash. The bar moves without
  easing under \`prefers-reduced-motion\`; with scripts off, and in print,
  neither shows. Headings get ids, as with \`--heading-ids\`. \`meta.progress\`
  set to \`true\` in a doc turns it on for that doc:
  \`npx portable-doc render notes.json --format html --standalone --progress -o notes.html\`.
- \`--format html --standalone\` on a long doc, over 3,000 words, remembers
  where each reader stopped: as the reader scrolls, at most once a second,
  the id of the last heading passed is kept in that reader's browser storage
  under the page's path. A later visit without a \`#\` anchor shows a small
  bar, "Continue where you left off:" and that section's heading as a link,
  with a Dismiss button that forgets the place. Only a heading id is stored;
  nothing is sent anywhere, no cookie is set, the inline script holds no doc
  text (it reads the heading off the page) and its Content-Security-Policy
  allows it by its hash. With storage blocked the page works as before; in
  print the bar is hidden. Headings get ids, as with \`--heading-ids\`.
  \`meta.resume\` set to \`true\` turns it on for a shorter doc, \`false\` off.
- \`--format html --standalone\` on a doc over 2,000 words adds a "Back to
  top" link fixed at the bottom right and, when the doc has a contents list,
  a "Back to contents" link at the end of each top-level section. Both are
  plain links with no script; where the browser supports scroll-linked CSS
  the fixed link shows once the reader is a screen down, else always.
  Scrolling is smooth only when the reader has not asked for reduced
  motion, and print hides both. \`meta.backToTop\` set to \`false\` turns them
  off, \`true\` on for a shorter doc.
- \`--standalone --table-tools\` makes reference tables (endpoints, error
  codes, plans) easy to scan: each table with a head row gets header buttons
  that sort its rows by that column, ascending then descending, with
  \`aria-sort\` set. Numbers sort as numbers, with thousands separators and
  units (\`12 MB\`, \`1.5 s\`), ISO and month-name dates as dates, and the rest
  in \`meta.lang\`'s order; empty cells go last. A table over 10 rows also gets
  a filter box that hides rows without its text and announces how many are
  shown. \`meta.tableTools: true\` does the same without the flag. A table
  with merged cells is left as it is. One small fixed script, which holds no
  doc text, adds the buttons, so with scripts off the table is unchanged;
  print shows the current order, every row, and no controls:
  \`npx portable-doc render notes.json --format html --standalone --table-tools -o notes.html\`.
- \`--standalone\` lets readers enlarge an image the page scales down: one
  whose \`width\` is over the text column (768 px) becomes a button named
  "Enlarge: " and its alt text, and a click, Enter or Space opens a dialog
  with the image at its natural size (scrollable when larger than the
  screen), its caption and a Close button. Focus moves into the dialog and
  back to the image when it closes, Escape closes it, and the page behind is
  inert. \`--image-zoom\` does this for every image, sized or not;
  \`meta.imageZoom: false\` in a doc turns it off. One small fixed script,
  which holds no doc text, uses the image's own \`src\`, so nothing more is
  fetched; with scripts off and in print the images are plain:
  \`npx portable-doc render notes.json --format html --standalone --image-zoom -o notes.html\`.
- \`--standalone\` lets readers read a footnote in place: each \`[n]\` marker
  whose note is in the notes list becomes a link to that note, and hovering
  over it, focusing it or tapping it shows the note's text in a small
  popover beside the marker (\`role="tooltip"\`, named by the marker's
  \`aria-describedby\`), kept inside the window. Escape, moving away or a tap
  elsewhere closes it; a second tap, a click or Enter follows the link to
  the note. One small fixed script, which holds no doc text, copies the
  note from the list when the popover opens, so the list stays at the end
  for print, scripts off and screen readers, and print hides the popover.
  \`--no-note-popovers\` leaves the markers as plain text.
- \`--standalone --notes sidenotes\` (or \`meta.notes: "sidenotes"\` in a doc)
  writes each footnote again after the paragraph holding its marker, in an
  \`<aside role="note">\` numbered like the marker, for long-form pages that
  read better with notes beside the text. On screens wider than 72em CSS
  places each aside in the right margin beside its paragraph, one that would
  overlap an earlier note pushed below it, and hides the notes list when
  every note has an aside; on narrower screens and in print the asides hide
  and the notes list at the end shows. No script; markers keep linking to
  the list. \`--notes end\`, the default, writes the list only.
- \`--standalone\` pages let the reader tick off each step of a steps block
  as done, for long setup guides followed between the page and a terminal:
  each step gets a checkbox named "Mark step N as done", an "N of M done"
  line and a Reset button sit above the steps, and ticked steps are muted.
  The ticks are kept in the reader's own browser, for that page and block,
  and nothing is sent; where storage is blocked they last for the visit.
  One fixed script, which holds no doc text, adds the checkboxes, so with
  scripts off the steps render as before, and print leaves them out.
  \`--no-step-checks\`, or \`meta.stepChecks: false\` in a doc, turns it off.
- \`--standalone --breadcrumbs\` (or \`meta.breadcrumbs: true\` in a doc) puts
  a trail such as Home › Guides › Setup › Install above the page, so a reader
  landing from search knows where the page sits. It follows the doc's folders
  under its portable-doc.json's folder (else the git repo's): each is named by
  its \`index.json\` doc's title, else its name title-cased, and links to that
  doc's page (\`index.html\`, relative) when there is one. The page comes last
  with \`aria-current="page"\`; the trail is a nav labelled Breadcrumb holding an
  ordered list, and its separators are CSS, so screen readers skip them. A doc
  at the root gets none. \`--no-breadcrumbs\` turns it off.
- \`--standalone --collapsible 2\` (or \`meta.collapsible: 2\` in a doc) folds
  each section at that heading level, 1 to 6, from its heading to the next
  heading at the same level or above, into a \`<details>\` whose summary is
  the heading, id and all, so long reference pages and FAQs scan at a glance.
  Sections start closed; \`--open\` starts them open. Expand all and Collapse
  all buttons sit above the first section, and an \`#anchor\` in the address,
  or a click on a contents or other link to a heading inside a closed
  section, opens it first. One fixed script, which holds no doc text, adds
  the buttons and the opening; with scripts off the sections still open and
  close, and print opens them all.
- \`--standalone\` pages open with a "Print or save as PDF" button at the top
  right, for readers who do not know the browser prints to PDF: a click
  opens the browser's print dialog, so the page prints with its print rules
  (and \`--print\`'s cover and page breaks when given). The button's words
  are its name and its printer icon is hidden from screen readers. One fixed
  line of the page's script, which holds no doc text, shows it, so with
  scripts off there is no button; print hides it, and nothing is stored or
  sent. \`--no-print-button\` leaves it out.
- \`--standalone\` pages print where their web links go, so a paper or PDF
  copy still tells readers: by default each \`http\` or \`https\` link's address
  is printed after its words in small text, wrapping when long.
  \`--print-links endnotes\` numbers each link with a superscript instead and
  adds a Links list of the numbered addresses, in order, at the end of the
  page; both are print only, hidden on screen. \`#\` links, and links whose
  words already are the address, get nothing. \`--print-links none\` prints
  no addresses.
- \`--standalone --theme <t>\` picks the page's look. Its colours, fonts and
  spacing are CSS custom properties (\`--pd-bg\`, \`--pd-ink\`, \`--pd-accent\`,
  \`--pd-code-bg\`, \`--pd-info-bg\`, \`--pd-font\`, \`--pd-measure\`, ...), with a
  light and a dark set, and code blocks, callouts, tables and a contents list
  read only those, each text on its background at a contrast of 4.5:1 or
  more. \`auto\`, the default, follows the reader's light or dark setting;
  \`light\` and \`dark\` force one; \`print\` uses the print rules
  (as \`--print\` writes them) on screen too. \`contrast\`, for readers with
  low vision, is black and white with every text at 7:1 or more, links
  underlined, callouts and code bordered rather than tinted and thick focus
  outlines; \`auto\` turns to it when the reader's system asks for more
  contrast (\`prefers-contrast: more\`), and under \`forced-colors: active\`
  both use the system's own colours (\`Canvas\`, \`CanvasText\`, \`LinkText\`)
  with no background images. \`--css team.css\` inlines a
  stylesheet of your own after the built-in one, so it can set any property;
  it must be inside the doc's folder or the working folder (else exit 2), and
  one holding \`</style>\` is refused (exit 2), since a page cannot hold it.
  With \`--template\`, both go into \`{{themeCss}}\`.
- \`--standalone\` pages end with a footer, a \`contentinfo\` landmark kept
  whole in print: "Last updated" and the day the doc last changed
  (\`meta.updated\` when set, else its last git commit, else its file's time),
  written in \`meta.lang\`'s words in UTC, so a commit gives the same page
  anywhere. When \`portable-doc.json\` has \`editUrl\`, an http or https address
  holding \`{path}\` such as \`"https://forge.example.com/edit/main/{path}"\`,
  an Edit this page link follows, \`{path}\` the doc's path from the repo's root,
  URL-encoded. A doc from stdin gets a date only from \`meta.updated\`.
  With \`issueUrl\`, an http or https address such as
  \`"https://forge.example.com/issues/new?title={title}&body={url}"\`, a
  Report a problem with this page link follows, \`{title}\` the doc's title,
  \`{path}\` its path as above and \`{url}\` the page's address from
  \`--base-url\` (empty without), each URL-encoded; it is a plain link, so
  nothing is sent.
  \`--no-footer\` leaves the footer out.
  With \`site.feedback\` in \`portable-doc.json\`, an \`email\` such as
  \`"docs@example.com"\` or an \`issueUrl\` (http, https or mailto, \`{title}\`,
  \`{path}\`, \`{url}\` as above and \`{answer}\`, each URL-encoded),
  the page ends, before the footer, with "Was this page helpful?" and Yes and
  No links that open the reader's own mail client or forge, prefilled; the
  page sends nothing and runs no script, and print hides it. Its words follow
  \`meta.lang\` (en, nb, de, fr, es); \`meta.feedback: false\` leaves it off a doc.
- \`--format html --template page.html\` fills your own page instead of ours:
  \`{{title}}\`, \`{{body}}\` (the rendered doc, heading ids on),
  \`{{contents}}\` (a nested list linking each heading), \`{{lang}}\` and
  \`{{dir}}\` (as \`--standalone\` reads them), \`{{description}}\` (the
  doc's first 160 characters), \`{{date}}\` (\`meta.date\`), \`{{updated}}\`
  and \`{{editUrl}}\` (the footer's date and Edit address, empty with
  \`--no-footer\`),
  \`{{social}}\` (the tags \`--standalone\` writes; \`--social\` puts them
  before \`</head>\` in a template with no \`{{social}}\`), \`{{themeCss}}\`
  (the \`--theme\` sheet and \`--css\` file, for a \`<style>\`) and
  \`{{meta.key}}\` for each string meta value. Every value but body,
  contents, social and themeCss is HTML-escaped. A \`{{name}}\` the doc has no value for exits 2 and
  lists the names there are. It works with \`--section\` and \`-o\`, not with
  \`--standalone\`; [templates/page.html](templates/page.html) is a start.
- \`--format html --heading-ids\` (with or without \`--standalone\`) gives each
  heading an \`id\`: its own \`id\`, else a slug of its text, made unique with
  \`-2\`, \`-3\`, so a link to \`#install\` lands on the Install heading.
- \`--format text --width 72\` wraps the plain text at 72 cells; the width is a
  whole number from 20 to 1000. Either flag with another format is a usage
  error (exit 2), as is a width outside that range.
- \`--format markdown --wrap 80\` wraps paragraphs, list items and quotes at
  80 columns, so Markdown kept in git diffs line by line. It breaks only at
  spaces, never inside a link's text and address, a code span or an image, nor
  before a word that would open a block; continuation lines keep their list or
  quote indent; headings, tables and code stay whole. Wide CJK characters and
  emoji count as two columns, as \`--width\` counts them. \`import\` reads the
  wrapped Markdown back as the same blocks and words. The width is 0 (no
  wrapping, the default) or 40 to 200; it works with \`--flavor\`, not with
  \`--round-trip\`.
- \`--links reference\` (markdown) writes \`[the docs][1]\` with \`[1]: address\`
  under the text; \`--links notes\` (text) writes \`the docs [1]\` and a numbered
  note per address. \`--images alt\` writes each image as its alt text alone,
  \`none\` leaves it out. \`--front-matter\` (markdown) opens with the title and
  meta as a \`---\` block. \`--callouts github\` (markdown) writes each callout
  as a GitHub alert; \`mkdocs\` as \`!!! note "Title"\` with its body four spaces
  in, and tabs as \`=== "Label"\`; \`docusaurus\` as \`:::note[Title]\` ...
  \`:::\`, and tabs as \`<Tabs>\` MDX. \`--flavor hugo\` (markdown) writes a Hugo
  page: the title and meta as \`+++\` TOML, a figure as \`{{< figure >}}\`, a
  YouTube or Vimeo video as \`{{< youtube id >}}\`, a callout as
  \`{{< notice warning >}}\` ... \`{{< /notice >}}\` and a link to \`./x.json\`
  as \`{{< ref "x.md" >}}\`, which \`import\` reads back. \`--flavor obsidian\`
  writes an Obsidian note: callouts as \`> [!tip]- Title\`, links to \`./x.json\`
  as \`[[x]]\`, vault images as \`![[img.png|300]]\`, maths as \`$$\`, footnotes as
  \`[^1]\` and a linked paragraph's id as \`^id\`, so an imported vault is
  written back as one. \`--flavor gitlab\` writes GitLab's own forms: a toc as
  \`[[_TOC_]]\`, callouts as \`> [!warning] Title\`, maths as a \`$\`-wrapped code
  span or a \`math\` fence, and expandables as \`<details><summary>\`.
  \`--flavor notion\` writes Markdown that pastes into Notion as blocks: callouts
  as \`> 💡 **Title**\` quotes, expandables as \`- ▸ summary\` toggles with
  their body indented, maths as \`$$\`, and checklists and code as Markdown. Each
  is a usage error where it does not apply (exit 2).
- \`--round-trip\` writes Markdown that \`import\` reads back as the same blocks,
  for each block import accepts (the types are listed in the text package's
  README). Each block it cannot keep that way is written readably and listed on
  stderr with its path, type, id and reason, and the exit is then 3. stderr ends
  with \`kept N of M blocks\`, or \`kept every block, M of M blocks\`. Blocks
  lost inside a kept callout's body add \`, K blocks inside them not kept\`. No
  flag hides it.
  The doc's title and meta, when strings (meta also lists of strings, true,
  false or numbers), open the Markdown as front matter (\`---\` lines), so \`import\` gives them back; one that cannot be written so is
  left out and listed on stderr under its path (\`/title\`, \`/meta/<key>\`).
- \`--read-back\` shows what a trip through the format costs, for each format
  \`import\` reads back (\`--format rst\`, \`asciidoc\`, \`org\`, \`latex\` and the
  rest; another is a usage error naming them). The output is written as
  always, then read back in memory as \`import\` reads that format, its blocks
  matched as \`diff\` matches them, and each top-level block that came back
  another type, lost words or was not found is listed on stderr as
  \`/blocks/2: tabs -> paragraph, 0 words lost\`; the exit is then 3.
- \`--section install\` (or \`#install\`) renders only the top-level heading
  whose \`id\`, slug of its text or anchor (as \`--heading-ids\` writes it,
  \`setup-2\` for a second Setup) is \`install\`, and the blocks
  after it up to the next heading of its level or higher, in any format and
  with \`-o\` or \`--round-trip\`. A name no heading has exits 2 and names the
  closest section and every section there is.
- \`--wikilinks notes/\` (html or markdown) turns each \`[[Target]]\` that
  names a doc in \`notes/\`, as \`links --check\` matches it (its title or
  file name, \`[[Target#heading]]\` a heading or block id in it), into a link
  to that doc's output beside it, \`guide.html#install\` or
  \`guide.md#install\`, its words kept, so a folder rendered page by page reads
  as linked pages; \`[[#heading]]\` links in the page. One that names no doc
  stays as written and is listed on stderr with the nearest real one.
- \`--cite numeric\` turns each \`[@key]\` citation (as import keeps Pandoc's)
  into \`[1]\` by first use, \`[@b; @a]\` into \`[2, 1]\`; \`--cite author-year\`
  into \`(Knuth 1984; Lamport 1994)\`; \`[-@key]\` is the year alone and a
  locator such as \`, p. 4\` is kept. Each links to its entry under a References
  heading added at the end (cited entries by number, or sorted), in every
  format, each piece escaped as the format's own text. The entries come from
  the references doc (\`import refs.bib\` writes one): \`--references refs.json\`,
  a doc inside the doc's folder, else the one \`portable-doc.json\`'s
  \`references\` names; nothing else is read and nothing is fetched. A key it
  has not is kept as written and named on stderr. \`--latex-bib\` with
  \`--format latex\` writes \`\\cite{key}\` and a \`\\bibliography{refs}\` line instead.
- \`--cite\` on a \`--format html --standalone\` page shows each marker's
  reference in place: hovering over \`[1]\` or \`(Knuth 1984)\`, focusing it or
  tapping it shows its entry as the References section renders it, links
  kept, in a small popover beside the marker (\`role="tooltip"\`, named by
  the marker's \`aria-describedby\`). The entries are written into the page,
  hidden, when it is built, so one small fixed script with no doc text shows
  them and nothing is fetched. Escape, moving away or a tap elsewhere closes
  it; a second tap, a click or Enter follows the link to the entry. The
  References section stays for print, scripts off and screen readers, and
  print hides the popovers. \`--no-cite-popovers\` leaves the plain links.
- \`-o -\` writes to stdout. \`-o\` never replaces the input file, by any path,
  symlink or hard link to it.
- An invalid doc is not rendered: its errors go to stderr and the exit is 1.
  \`--force\` renders it anyway, after printing the errors.`;
