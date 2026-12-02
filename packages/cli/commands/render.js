// SPDX-License-Identifier: Apache-2.0
// `portable-doc render`: print a doc as html, markdown, text or email, or write it as a Word document.

import fs from 'node:fs';
import path from 'node:path';
import { toEmailHtml, toMarkdown, toPlainText } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { UsageError, closest, errorLine, isRenderable, load, moreLine, parseArgs, readWords, renderHtml, sameFile, standalonePage, stylesheet, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { slug } from './ids.js';
import { isHeading, levelOf, outline } from './outline.js';
import { anchors } from '../anchors.js';
import { textOptions } from '../render-options.js';
import { pageLang } from '../page-lang.js';
import { fillTemplate, templateNames, unknownNames } from '../render-template.js';
import { toDocx } from '../docx.js';
import { fileImageSize } from '../image-size.js';
import { isRelative, target } from './links.js';

export const order = 3;
export const synopsis = '[file]';
export const summary = 'print a doc as html, markdown, text or email, or write it as a Word document';
export const usage = `Usage: portable-doc render [file] [--format html|markdown|text|email|docx] [--standalone | --template page.html] [--heading-ids] [--width n] [--links inline|reference|notes] [--images inline|alt|none] [--front-matter] [--round-trip] [--section name] [-o out] [--force]

  --format <f>          html, markdown (the default), text, email (html styled inline for mail) or
                        docx (a Word document, written with -o)
  --standalone          with --format html: one whole page, title and stylesheet inline, that opens
                        offline in any browser, light or dark
  --template <file>     with --format html: fill your own page's {{title}}, {{body}}, {{contents}},
                        {{lang}}, {{dir}}, {{description}}, {{date}} and {{meta.key}}; values escaped
  --heading-ids         with --format html: each heading gets an id anchor, so #install links work
  --width <n>           with --format text: wrap lines at n cells, 20 to 1000
  --links <l>           inline (the default); reference for markdown, notes ([1] and a list) for text
  --images <i>          inline (the default), alt (its alt text alone) or none, for markdown or text
  --front-matter        with --format markdown: open with the title and meta as a --- block
  --round-trip          markdown that import reads back as the same blocks; lists any it cannot keep
                        and says how many it kept
  --section <name>      only the top-level heading with id, slug or anchor name (#anchor too, as
                        --heading-ids writes it), and the blocks after it up to the next as high
  -o, --output <file>   write there instead of stdout ("-" is stdout); never the input file
  --force               render a doc that fails validation
Exit: 0 rendered, 1 the doc is invalid (without --force), 2 usage error, unreadable file, bad JSON,
html asked for before @portable-doc/react is built, a --section the doc has not, an unreadable
--template or a {{name}} in it the doc has no value for, or an output that cannot be written,
3 rendered with --round-trip but some blocks not kept (listed on stderr).`;

const flags = { '--format': 'format=', '--standalone': 'standalone', '--template': 'template=', '--heading-ids': 'headingIds', '--width': 'width=', '--links': 'links=', '--images': 'images=', '--front-matter': 'frontMatter', '--round-trip': 'roundTrip', '--section': 'section=', '--output': 'output=', '-o': 'output=', '--force': 'force' };
const FORMATS = ['html', 'markdown', 'text', 'email', 'docx'];

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('render takes one file');
  const format = opts.format ?? 'markdown';
  if (!FORMATS.includes(format)) throw new UsageError(`--format must be html, markdown, text, email or docx, not "${shown(format)}"`);
  if (opts.standalone && format !== 'html') throw new UsageError('--standalone is for --format html');
  if (opts.template !== undefined && format !== 'html') throw new UsageError('--template is for --format html');
  if (opts.template !== undefined && opts.standalone) throw new UsageError('--template and --standalone each make the whole page; give one');
  if (opts.headingIds && format !== 'html') throw new UsageError('--heading-ids is for --format html');
  if (opts.width !== undefined && format !== 'text') throw new UsageError('--width is for --format text');
  const width = opts.width === undefined ? undefined : Number(opts.width);
  if (width !== undefined && (!/^\d+$/.test(opts.width) || width < 20 || width > 1000)) throw new UsageError(`--width must be a whole number from 20 to 1000, not "${shown(opts.width)}"`);
  if (opts.roundTrip && format !== 'markdown') throw new UsageError('--round-trip is for --format markdown');
  const { options, error } = textOptions(opts, format);
  if (error) throw new UsageError(error);
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const output = opts.output === '-' ? undefined : opts.output;
  if (format === 'docx' && output === undefined) throw new UsageError('--format docx writes a binary file; give it with -o <out.docx>');
  if (output !== undefined && sameFile(files[0] ?? '-', output)) throw new UsageError('-o would overwrite the input file');
  if (output !== undefined && opts.template !== undefined && sameFile(opts.template, output)) throw new UsageError('-o would overwrite the template');
  let template;
  if (opts.template !== undefined) {
    try {
      template = fs.readFileSync(opts.template, 'utf8');
    } catch (error) {
      return io.stderr(`${shown(opts.template)}: cannot read: ${readWords(error)}\n`), 2;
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
    const r = await renderHtml(isRenderable(doc) ? doc : [], { headingIds: Boolean(opts.headingIds) || template !== undefined });
    if (r.missing) return io.stderr(`portable-doc render: ${r.missing}\n`), 2;
    out = r.html;
    if (opts.standalone) {
      const css = stylesheet();
      if (css === null) return io.stderr('portable-doc render: html needs @portable-doc/react built; run "npm run react:build" in the repo\n'), 2;
      out = standalonePage({ title: titleOf(doc, files[0]), css, body: out, ...pageLang(doc) });
    } else if (template !== undefined) out = fillTemplate(template, { doc, title: titleOf(doc, files[0]), body: out });
  } else if (format === 'email') out = toEmailHtml(doc);
  else if (format === 'docx') out = toDocx(doc, { image: localImage(files[0], input.name, io) });
  else if (opts.roundTrip) ({ markdown: out, lost } = toMarkdown(doc, { mode: 'round-trip' }));
  else out = format === 'markdown' ? toMarkdown(doc, options) : toPlainText(doc, width === undefined ? options : { ...options, width });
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
function section(doc, wanted) {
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

// A local image for docx, from the doc's folder (the working folder for stdin): { data, type, width, height }, or null
// for a web address; a file not there, or not png, jpeg or gif, is named on stderr and written as its alt text.
const localImage = (file, name, io) => (src) => {
  if (!isRelative(src)) return null;
  const at = path.resolve(file && file !== '-' ? path.dirname(file) : '.', target(src));
  try {
    const size = fileImageSize(at);
    if (size && ['png', 'jpeg', 'gif'].includes(size.type)) return { data: fs.readFileSync(at), ...size };
    io.stderr(`${name}: image ${shown(src)} is not png, jpeg or gif; written as its alt text\n`);
  } catch {
    io.stderr(`${name}: image ${shown(src)} is not there; written as its alt text\n`);
  }
  return null;
};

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
- \`--format docx -o notes.docx\` writes a Word document: the title and headings
  in Word's Title and Heading 1 to 6 styles (so its navigation pane and
  contents list see them), lists numbered or bulleted at their own levels from
  their own start, tables with a header row repeated on each page, links (http,
  https and mailto only), bold, italic, struck and code words, code blocks in a
  monospace style, and local png, jpeg and gif images embedded at their width
  and height. Web images and any image not there are written as their alt text;
  a block with no Word form writes its plain text. \`-o\` is required, as the
  file is binary; \`--section\` works as for the other formats.
- \`--format html --standalone\` writes one whole page instead: a doctype, a
  \`<title>\` from the doc's \`title\` or else its file name, and
  \`paper-surface.css\` inline, light or dark as the reader's system asks. The
  page's \`lang\` and \`dir\` come from the doc's \`meta.lang\` (a language tag,
  else \`en\`) and \`meta.dir\` (\`ltr\`, \`rtl\` or \`auto\`). It
  opens offline in any browser:
  \`npx portable-doc render notes.json --format html --standalone -o notes.html\`.
  With any other format it is a usage error (exit 2).
- \`--format html --template page.html\` fills your own page instead of ours:
  \`{{title}}\`, \`{{body}}\` (the rendered doc, heading ids on),
  \`{{contents}}\` (a nested list linking each heading), \`{{lang}}\` and
  \`{{dir}}\` (as \`--standalone\` reads them), \`{{description}}\` (the
  doc's first 160 characters), \`{{date}}\` (\`meta.date\`) and
  \`{{meta.key}}\` for each string meta value. Every value but body and
  contents is HTML-escaped. A \`{{name}}\` the doc has no value for exits 2 and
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
  meta as a \`---\` block. Each is a usage error where it does not apply (exit 2).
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
- \`-o -\` writes to stdout. \`-o\` never replaces the input file, by any path,
  symlink or hard link to it.
- An invalid doc is not rendered: its errors go to stderr and the exit is 1.
  \`--force\` renders it anyway, after printing the errors.`;
