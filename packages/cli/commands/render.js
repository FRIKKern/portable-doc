// SPDX-License-Identifier: Apache-2.0
// `portable-doc render`: print a doc as html, markdown, text, email, LaTeX, Confluence storage format, a man page, MediaWiki wikitext, reStructuredText, an Emacs Org file, a Jupyter notebook, Slack Block Kit JSON or an HTML slide deck, or write it as a Word file.

import fs from 'node:fs';
import path from 'node:path';
import { toConfluence, toEmailHtml, toLatex, toMan, toMarkdown, toOrg, toPlainText, toRst, toSlackBlocks, toWikitext } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { UsageError, closest, errorLine, htmlRenderer, isRenderable, load, moreLine, parseArgs, readWords, renderHtml, sameFile, standalonePage, stylesheet, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { slug } from './ids.js';
import { isHeading, levelOf, outline } from './outline.js';
import { anchors } from '../anchors.js';
import { textOptions } from '../render-options.js';
import { pageLang } from '../page-lang.js';
import { fillTemplate, hasSocialSlot, intoHead, templateNames, unknownNames } from '../render-template.js';
import { baseUrl, socialTags } from '../social-meta.js';
import { toDocx } from '../docx.js';
import { toIpynb } from '../notebook-export.js';
import { SLIDE_WORDS, deck } from '../slides.js';
import { isFolder, jsonFiles } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { wikiPages } from '../wikilinks.js';
import { htmlWikilink, pathHref, unmatchedLines, wikiResolver } from '../wikilink-links.js';

export const order = 3;
export const synopsis = '[file]';
export const summary = 'print a doc as html, markdown, text, email, LaTeX, Confluence, a man page, wikitext, rst or Org, or write a Word file';
export const usage = `Usage: portable-doc render [file] [--format html|markdown|text|email|latex|confluence|man|wikitext|rst|org|docx|ipynb|slack-blocks|slides] [--standalone | --template page.html [--social]] [--base-url url] [--heading-ids] [--width n] [--links inline|reference|notes] [--images inline|alt|none] [--front-matter] [--callouts github|mkdocs|docusaurus] [--round-trip] [--section name] [--wikilinks folder] [--man-section n] [--name tool] [--language lang] [--heading-level n] [-o out] [--force]

  --format <f>          html, markdown (the default), text, email (html styled inline for mail),
                        latex (a LaTeX article; build a doc you did not write with
                        pdflatex -no-shell-escape, openin_any=p and openout_any=p,
                        in an empty folder, never lualatex), confluence (Confluence
                        storage format), man (a roff man page), wikitext (MediaWiki markup),
                        rst (reStructuredText for Sphinx), org (an Emacs Org file),
                        docx (a Word file; needs -o),
                        ipynb (a Jupyter notebook) or
                        slack-blocks (Slack Block Kit messages as JSON, for a bot to send;
                        nothing is sent) or
                        slides (one offline HTML deck, a slide per top-level section)
  --standalone          with --format html: one whole page, title and stylesheet inline, that opens
                        offline in any browser, light or dark
  --template <file>     with --format html: fill your own page's {{title}}, {{body}}, {{contents}},
                        {{lang}}, {{dir}}, {{description}}, {{date}}, {{social}} and {{meta.key}}
  --social              with --template: write the og: and twitter: tags into <head> when the
                        template has no {{social}}
  --base-url <url>      with --standalone or --template: the http(s) address the page is published
                        under, for og:url and to make a relative first image a whole address
  --heading-ids         with --format html: each heading gets an id anchor, so #install links work
  --width <n>           with --format text: wrap lines at n cells, 20 to 1000
  --links <l>           inline (the default); reference for markdown, notes ([1] and a list) for text
  --images <i>          inline (the default), alt (its alt text alone) or none, for markdown or text
  --front-matter        with --format markdown: open with the title and meta as a --- block
  --callouts <c>        with --format markdown: callouts and tabs as GitHub alerts (github), or
                        as MkDocs Material or Docusaurus admonitions and content tabs
  --round-trip          markdown that import reads back as the same blocks; lists any it cannot keep
                        and says how many it kept
  --section <name>      only the top-level heading with id, slug or anchor name (#anchor too, as
                        --heading-ids writes it), and the blocks after it up to the next as high
  --wikilinks <folder>  with --format html or markdown: each [[Target]] naming a doc in the folder
                        (title, file name, Target#heading) links to its .html or .md there;
                        an unmatched one stays as written and is listed on stderr
  --man-section <n>     with --format man: the page's section, 1 (the default) to 9, as 1 or 3p
  --name <tool>         with --format man: the name in the page's header, else the doc's title
  --language <lang>     with --format ipynb: the notebook's language, whose code blocks are code
                        cells; else the doc's most common code language, else python
  --heading-level <n>   with --format slides: a heading of level n (1 to 6) or higher starts a
                        slide; else the doc's highest heading level
  -o, --output <file>   write there instead of stdout ("-" is stdout); never the input file
  --force               render a doc that fails validation
Exit: 0 rendered, 1 the doc is invalid (without --force), 2 usage error, unreadable file, bad JSON,
html asked for before @portable-doc/react is built, a --section the doc has not, an unreadable
--template or a {{name}} in it the doc has no value for, or an output that cannot be written,
3 rendered with --round-trip but some blocks not kept (listed on stderr).`;

const flags = { '--format': 'format=', '--standalone': 'standalone', '--template': 'template=', '--social': 'social', '--base-url': 'baseUrl=', '--heading-ids': 'headingIds', '--width': 'width=', '--links': 'links=', '--images': 'images=', '--front-matter': 'frontMatter', '--callouts': 'callouts=', '--round-trip': 'roundTrip', '--section': 'section=', '--wikilinks': 'wikilinks=', '--man-section': 'manSection=', '--name': 'name=', '--language': 'language=', '--heading-level': 'headingLevel=', '--output': 'output=', '-o': 'output=', '--force': 'force' };
const FORMATS = ['html', 'markdown', 'text', 'email', 'latex', 'confluence', 'man', 'wikitext', 'rst', 'org', 'docx', 'ipynb', 'slack-blocks', 'slides'];

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('render takes one file');
  const format = opts.format ?? 'markdown';
  if (!FORMATS.includes(format)) throw new UsageError(`--format must be html, markdown, text, email, latex, confluence, man, wikitext, rst, org, docx, ipynb, slack-blocks or slides, not "${shown(format)}"`);
  if (opts.standalone && format !== 'html') throw new UsageError('--standalone is for --format html');
  if (opts.template !== undefined && format !== 'html') throw new UsageError('--template is for --format html');
  if (opts.template !== undefined && opts.standalone) throw new UsageError('--template and --standalone each make the whole page; give one');
  if (opts.social && opts.template === undefined) throw new UsageError('--social is for --template');
  if (opts.baseUrl !== undefined && !opts.standalone && opts.template === undefined) throw new UsageError('--base-url is for --standalone or --template');
  if (opts.baseUrl !== undefined && !baseUrl(opts.baseUrl)) throw new UsageError(`--base-url must be a whole http or https address, not "${shown(opts.baseUrl)}"`);
  if (opts.headingIds && format !== 'html') throw new UsageError('--heading-ids is for --format html');
  if (opts.width !== undefined && format !== 'text') throw new UsageError('--width is for --format text');
  const width = opts.width === undefined ? undefined : Number(opts.width);
  if (width !== undefined && (!/^\d+$/.test(opts.width) || width < 20 || width > 1000)) throw new UsageError(`--width must be a whole number from 20 to 1000, not "${shown(opts.width)}"`);
  if (opts.roundTrip && format !== 'markdown') throw new UsageError('--round-trip is for --format markdown');
  if (opts.wikilinks !== undefined && ((format !== 'html' && format !== 'markdown') || opts.roundTrip)) throw new UsageError('--wikilinks is for --format html or markdown, without --round-trip');
  if (opts.wikilinks !== undefined && !isFolder(opts.wikilinks)) throw new UsageError(`--wikilinks takes a folder of docs, not "${shown(opts.wikilinks)}"`);
  if ((opts.manSection !== undefined || opts.name !== undefined) && format !== 'man') throw new UsageError(`${opts.name === undefined ? '--man-section' : '--name'} is for --format man`);
  if (opts.language !== undefined && format !== 'ipynb') throw new UsageError('--language is for --format ipynb');
  if (opts.language !== undefined && !/^[A-Za-z][\w+#.-]*$/.test(opts.language)) throw new UsageError(`--language must be a language name, as python or r, not "${shown(opts.language)}"`);
  if (opts.headingLevel !== undefined && format !== 'slides') throw new UsageError('--heading-level is for --format slides');
  if (opts.headingLevel !== undefined && !/^[1-6]$/.test(opts.headingLevel)) throw new UsageError(`--heading-level must be 1 to 6, not "${shown(opts.headingLevel)}"`);
  if (opts.manSection !== undefined && !/^[1-9][a-z]*$/.test(opts.manSection)) throw new UsageError(`--man-section must be 1 to 9, as 1 or 3p, not "${shown(opts.manSection)}"`);
  const { options, error } = textOptions(opts, format);
  if (error) throw new UsageError(error);
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const output = opts.output === '-' ? undefined : opts.output;
  if (format === 'docx' && output === undefined) throw new UsageError('--format docx writes a file, not stdout; give it with -o <out.docx>');
  if (output !== undefined && sameFile(files[0] ?? '-', output)) throw new UsageError('-o would overwrite the input file');
  if (output !== undefined && opts.template !== undefined && sameFile(opts.template, output)) throw new UsageError('-o would overwrite the template');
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
  const input = await load(files[0] ?? '-', io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const result = validate(input.doc);
  if (!result.ok) {
    io.stderr(result.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, result.more));
    if (!opts.force) return io.stderr(`${input.name}: not rendered, the doc is invalid (--force renders it anyway)\n`), 1;
  }
  let doc = input.doc;
  if (opts.section !== undefined) {
    const cut = section(doc, opts.section);
    if (cut.missing) return io.stderr(`${input.name}: ${cut.missing}\n`), 2;
    doc = cut.doc;
  }
  let resolve = null;
  if (opts.wikilinks !== undefined) {
    const docs = [];
    for (const file of jsonFiles(opts.wikilinks)) {
      const d = await loadDoc(file, io);
      if (d.failure) io.stderr(`${d.name}: not read for --wikilinks: ${d.failure.message}\n`);
      else docs.push({ file, doc: d.doc });
    }
    const pages = wikiPages(docs);
    const file = files[0] ?? '-';
    let here = pages.find((p) => sameFile(p.file, file));
    if (here === undefined) pages.push((here = wikiPages([{ file, doc: input.doc }])[0]));
    const ext = format === 'html' ? '.html' : '.md';
    const hrefOf = (p) => (p.file === '-' ? null : pathHref(path.relative(opts.wikilinks, p.file).replace(/\.json$/i, ext).split(path.sep)));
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
    const r = await renderHtml(isRenderable(doc) ? doc : [], { headingIds: Boolean(opts.headingIds) || template !== undefined, wikilink: resolve && htmlWikilink(resolve) });
    if (r.missing) return io.stderr(`portable-doc render: ${r.missing}\n`), 2;
    out = r.html;
    if (opts.standalone) {
      const css = stylesheet();
      if (css === null) return io.stderr('portable-doc render: html needs @portable-doc/react built; run "npm run react:build" in the repo\n'), 2;
      const title = titleOf(doc, files[0]);
      out = standalonePage({ title, css, body: out, ...pageLang(doc), head: socialTags(doc, { title, base: opts.baseUrl, output }) });
    } else if (template !== undefined) out = fillTemplate(template, { doc, title: titleOf(doc, files[0]), body: out, base: opts.baseUrl, output });
  } else if (format === 'email') out = toEmailHtml(doc);
  else if (format === 'latex') out = toLatex(doc);
  else if (format === 'confluence') out = toConfluence(doc);
  else if (format === 'man') out = toMan(doc, { name: opts.name, section: opts.manSection });
  else if (format === 'wikitext') out = toWikitext(doc);
  else if (format === 'rst') out = toRst(doc);
  else if (format === 'org') out = toOrg(doc);
  else if (format === 'ipynb') out = toIpynb(doc, { language: opts.language });
  else if (format === 'slides') {
    const r = await htmlRenderer();
    const css = r.missing ? null : stylesheet();
    if (css === null) return io.stderr(`portable-doc render: ${r.missing ?? 'slides need @portable-doc/react built; run "npm run react:build" in the repo'}\n`), 2;
    const level = opts.headingLevel === undefined ? undefined : Number(opts.headingLevel);
    const { slides, html } = deck(isRenderable(doc) ? doc : [], { react: r.react, css, level, options: { blocks: r.blocks }, title: titleOf(doc, files[0]) });
    // A slide too long for its page is kept whole, never cut; its author hears which one.
    for (const [i, s] of slides.entries()) if (s.words > SLIDE_WORDS) io.stderr(`${input.name}: slide ${i + 1}${s.text ? ` "${shown(s.text)}"` : ''} holds ${s.words} words, more than ${SLIDE_WORDS} fit on one; it is kept whole, not cut\n`);
    out = html;
  } else if (format === 'slack-blocks') out = `${JSON.stringify(toSlackBlocks(doc), null, 2)}\n`;
  else if (format === 'docx') {
    const docx = toDocx(doc, { base: files[0] && files[0] !== '-' ? path.dirname(files[0]) : '.' });
    for (const note of docx.notes) io.stderr(`${input.name}: ${shown(note)}\n`);
    out = docx.data;
  }
  else if (opts.roundTrip) ({ markdown: out, lost } = toMarkdown(doc, { mode: 'round-trip' }));
  else out = format === 'markdown' ? toMarkdown(doc, resolve ? { ...options, resolveWikilink: resolve } : options) : toPlainText(doc, width === undefined ? options : { ...options, width });
  // Round-trip mode always reports: each block it could not keep, then how many it kept; the exit says so too.
  const done = () => (lost === null ? 0 : (io.stderr(`${lost.map((l) => `${lostLine(input.name, l)}\n`).join('')}${keptLine(input.name, doc, lost)}\n`), lost.length ? 3 : 0));
  if (output === undefined) return io.stdout(out), done();
  try {
    fs.writeFileSync(output, out);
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
const titleOf = (doc, file) => {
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

export const readme = `## Render

\`\`\`console
$ npx portable-doc render notes.json --format markdown -o notes.md
$ cat notes.json | npx portable-doc render --format text
\`\`\`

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
- \`--format slides -o talk.html\` writes the doc as one offline HTML deck to
  present: each top-level heading starts a slide holding it and the blocks
  under it, and blocks before the first heading make a title slide;
  \`--heading-level 3\` makes every heading of level 3 or higher start one.
  \`paper-surface.css\` and one small script are inline, and the page's
  Content-Security-Policy runs only that script, by its hash. Arrow keys,
  space and Page Up/Down move, Home and End jump, and the slide number is the
  URL hash (\`talk.html#3\`), so a link opens that slide. Printing gives one
  slide per page. \`lang\` and \`dir\` come from meta as for \`--standalone\`.
  A slide of more than 120 words is kept whole, not cut, and named on stderr.
  \`--section\` works as for html.
- \`--format docx -o notes.docx\` writes a Word file: the doc's title in the
  Title style and headings in Heading 1 to 6, so Word's navigation pane and
  contents work; bullet and numbered lists (nested, each keeping its start);
  tables with the header row repeated on each page; links (http, https and
  mailto only); bold, italic, struck and code text; code blocks in a
  monospace style; and local png, jpeg and gif images packed in at their width
  and height. A web image is its alt text linked to it. A block with no Word
  form of its own is written as its plain text. \`-o\` is needed (exit 2
  without it), and \`--section\` works as for html.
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
- \`--format html --standalone\` writes one whole page instead: a doctype, a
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
- \`--format html --template page.html\` fills your own page instead of ours:
  \`{{title}}\`, \`{{body}}\` (the rendered doc, heading ids on),
  \`{{contents}}\` (a nested list linking each heading), \`{{lang}}\` and
  \`{{dir}}\` (as \`--standalone\` reads them), \`{{description}}\` (the
  doc's first 160 characters), \`{{date}}\` (\`meta.date\`),
  \`{{social}}\` (the tags \`--standalone\` writes; \`--social\` puts them
  before \`</head>\` in a template with no \`{{social}}\`) and
  \`{{meta.key}}\` for each string meta value. Every value but body,
  contents and social is HTML-escaped. A \`{{name}}\` the doc has no value for exits 2 and
  lists the names there are. It works with \`--section\` and \`-o\`, not with
  \`--standalone\`; [templates/page.html](templates/page.html) is a start.
- \`--format html --heading-ids\` (with or without \`--standalone\`) gives each
  heading an \`id\`: its own \`id\`, else a slug of its text, made unique with
  \`-2\`, \`-3\`, so a link to \`#install\` lands on the Install heading.
- \`--format text --width 72\` wraps the plain text at 72 cells; the width is a
  whole number from 20 to 1000. Either flag with another format is a usage
  error (exit 2), as is a width outside that range.
- \`--links reference\` (markdown) writes \`[the docs][1]\` with \`[1]: address\`
  under the text; \`--links notes\` (text) writes \`the docs [1]\` and a numbered
  note per address. \`--images alt\` writes each image as its alt text alone,
  \`none\` leaves it out. \`--front-matter\` (markdown) opens with the title and
  meta as a \`---\` block. \`--callouts github\` (markdown) writes each callout
  as a GitHub alert; \`mkdocs\` as \`!!! note "Title"\` with its body four spaces
  in, and tabs as \`=== "Label"\`; \`docusaurus\` as \`:::note[Title]\` ...
  \`:::\`, and tabs as \`<Tabs>\` MDX. Each is a usage error where it does not
  apply (exit 2).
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
- \`-o -\` writes to stdout. \`-o\` never replaces the input file, by any path,
  symlink or hard link to it.
- An invalid doc is not rendered: its errors go to stderr and the exit is 1.
  \`--force\` renders it anyway, after printing the errors.`;
