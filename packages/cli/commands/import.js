// SPDX-License-Identifier: Apache-2.0
// `portable-doc import`: turn a Markdown, notebook, HTML or Word file into a doc.

import fs from 'node:fs';
import path from 'node:path';
import { readHtml, readMarkdown } from '@portable-doc/text';
import { filesUnder, isFolder } from '../check.js';
import { checkFolder, reportCheck } from '../import-check.js';
import { isDocx, readDocx, readInput } from '../docx-import.js';
import { idLine, withIds } from '../import-ids.js';
import { isNotebook, readNotebook, writeImages } from '../notebook-import.js';
import { relinkDoc } from '../import-links.js';
import { UsageError, jsonText, parseArgs, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 6;
export const synopsis = '[file]';
export const summary = 'turn a Markdown, notebook, HTML or Word file into a doc';
export const usage = `Usage: portable-doc import [file] [-o out] [--json] [--ids]
       portable-doc import <folder> -o <folder> [--json] [--ids] [--check] [--keep-links]

Reads GFM Markdown and prints it as a doc, { "blocks": [...] }, that passes validate.
A Jupyter notebook (.ipynb, nbformat 4) imports too: Markdown cells as their blocks, code cells as code in
the kernel's language, stream, text and error outputs as terminal blocks without colour codes, and png or jpeg
outputs written beside the -o doc as image blocks named for it (-o out/a.json gives a-cell-N.png; left out
on stdout, one notice); HTML outputs are left out with a notice. Its title is the notebook's metadata title,
else the first # heading.
An HTML page (.html or .htm) imports too: headings, paragraphs, lists, quotes, code, dividers, images and
figures with their marks and links, as fromHtml reads them; its <title> is the doc's title.
A Word file (.docx) imports too: its Title and Heading1 to Heading6 styles (or outline levels) as the title and
headings, numbered and bulleted paragraphs as nested lists, tables (a header row as head), hyperlinks, bold,
italic, strike and monospace runs, and pictures written beside the -o doc as image blocks (a-image-N.png, alt
from the picture's description; left out on stdout, one notice). Other content keeps its text, one notice each.
Front matter at the top (between --- lines) is left out of the blocks: its title: is the doc's title
and its other keys go under meta, when each is key: plain text; else it imports as today, with a notice.
  -o, --output <file>   write there instead of stdout ("-" is stdout); never the input file
  --json                print { ok, file, doc, notices } (with -o, { ok, file, output, notices }), or { ok, file, error }
                        where error is { kind, message } and kind is "read" or "write"
  --ids                 give every block an id as ids does, listing each on stderr (with --json, an id_added notice)
  --check               with a folder: write nothing; name each note whose doc is missing or differs from what
                        import would write, with the first differing line (--json: each file's state)
  --keep-links          with a folder: leave links to other notes as written, not renamed to their .json docs
Each notice (text cut by the work budget or a line limit, the cut runs past the cap counted as one,
a list item split after its nested list, a fence's old name dropped, a fence kept as code or text,
nesting kept as text, or the whole text kept as one code block when the import fell back) goes to
stderr as file:line: code at path: fix. They do not change the exit.
A folder imports each .md, .markdown, .ipynb, .html, .htm and .docx file under it (sorted; dot folders and node_modules skipped)
to a .json doc at the same relative path under the -o folder, which is created if missing and may
not be inside the input. One line per file, file -> doc, on stdout; --json prints { ok, files: [...] }.
A relative link to another note of the import (./b.md#use) is renamed to its doc (./b.json#use), one
link_to_doc notice each; URLs and links to other files stay as written.
Exit: 0 imported (with --check: every doc matches), 1 with --check: some doc is missing or differs,
2 usage error (a folder with no Markdown too), unreadable file or a file that cannot be written.`;

const flags = { '--output': 'output=', '-o': 'output=', '--json': 'json', '--ids': 'ids', '--check': 'check', '--keep-links': 'keepLinks' };

/** A note's text as { doc, notices }: readMarkdown, its front matter's title and meta on the doc; with `ids`, withIds. */
export function convert(text, ids = false) {
  const { blocks, notices, front } = readMarkdown(text);
  if (front && !front.keys) notices.unshift({ code: 'front_matter_kept', path: '/blocks/0', line: 1, lines: front.lines, fix: 'write each key as key: plain text' });
  const { title, ...meta } = front?.keys ?? {};
  const doc = { ...(title === undefined ? {} : { title }), ...(Object.keys(meta).length ? { meta } : {}), blocks };
  return ids ? withIds(doc, notices) : { doc, notices };
}

export const isHtml = (file) => typeof file === 'string' && /\.html?$/i.test(file);

/** An HTML page's text as { doc, notices }: readHtml, its <title> the doc's title; with `ids`, withIds. */
export function convertHtml(text, ids = false) {
  const { blocks, notices, title } = readHtml(text);
  const doc = { ...(title ? { title } : {}), blocks };
  return ids ? withIds(doc, notices) : { doc, notices };
}

export const noticeLine = (name, n) => n.code === 'id_added' ? idLine(name, n) : n.code === 'link_to_doc' ? `${name}: link_to_doc at ${n.path}: ${n.href} -> ${n.to}\n` : `${name}${[n.cell && `cell ${n.cell}`, n.line].filter(Boolean).map((x) => `:${x}`).join('')}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`;

/** Write `doc` to `file`, making its folder when `mkdir`; a failure as { kind: 'write', message }. */
function write(file, doc, mkdir) {
  try {
    if (mkdir) fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, jsonText(doc));
  } catch (error) {
    return { kind: 'write', message: `cannot write: ${writeWords(error)}` };
  }
}

/** Every Markdown note under `folder` to a doc at the same relative path under `outFolder`. */
async function runFolder(folder, outFolder, opts, io) {
  if (outFolder === undefined) throw new UsageError('importing a folder needs -o naming a folder');
  const inside = path.relative(path.resolve(folder), path.resolve(outFolder));
  if (!inside || (inside !== '..' && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside))) throw new UsageError('-o cannot be inside the input folder');
  if (fs.existsSync(outFolder) && !isFolder(outFolder)) throw new UsageError('-o must name a folder when importing a folder');
  const notes = filesUnder(folder, ['.md', '.markdown', '.ipynb', '.html', '.htm', '.docx'], 'Markdown (.md or .markdown)');
  const target = (note) => path.join(outFolder, path.relative(folder, note).replace(/\.(?:md|markdown|ipynb|html?|docx)$/i, '.json'));
  const twice = notes.find((n, i) => notes.findIndex((m) => target(m) === target(n)) !== i);
  if (twice) throw new UsageError(`${shown(twice)} and another note would both write ${shown(target(twice))}`);
  // convert, then each link to another note renamed to its doc (unless --keep-links).
  // A notebook's images are named for it (a.ipynb's as a-cell-3.png), so two notebooks in one folder do not share one.
  const relinked = (text, ids, note) => {
    const stem = path.basename(note, path.extname(note));
    const out = isNotebook(note) ? readNotebook(text, { ids, images: stem }) : isDocx(note) ? readDocx(text, { ids, images: stem }) : (isHtml(note) ? convertHtml : convert)(text, ids);
    if (out.failure) return { doc: null, ...out };
    if (!opts.keepLinks) relinkDoc(out.doc, out.notices, note, notes);
    return out;
  };
  if (opts.check) return reportCheck(await checkFolder(notes, target, relinked, opts.ids, io, readInput), opts.json, io);
  const files = [];
  for (const note of notes) {
    const input = await readInput(note, io);
    const output = shown(target(note));
    let entry;
    if (input.failure) entry = { ok: false, file: input.name, error: input.failure };
    else {
      const { doc, notices, images, failure } = relinked(input.text, opts.ids, note);
      const error = failure ?? write(target(note), doc, true) ?? writeImages(images, path.dirname(target(note)));
      entry = error ? { ok: false, file: input.name, ...(failure ? {} : { output }), error } : { ok: true, file: input.name, output, notices };
    }
    files.push(entry);
    if (opts.json) continue;
    if (!entry.ok) io.stderr(`${entry.output ?? entry.file}: ${entry.error.message}\n`);
    else {
      io.stdout(`${entry.file} -> ${output}\n`);
      if (entry.notices.length) io.stderr(entry.notices.map((n) => noticeLine(entry.file, n)).join(''));
    }
  }
  const ok = files.every((f) => f.ok);
  if (opts.json) io.stdout(jsonText({ ok, files }));
  return ok ? 0 : 2;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('import takes one file or folder');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe Markdown to stdin');
  const output = opts.output === '-' ? undefined : opts.output;
  if (files[0] !== undefined && files[0] !== '-' && isFolder(files[0])) return runFolder(files[0], output, opts, io);
  if (opts.check) throw new UsageError('--check compares a folder of notes with its -o folder');
  if (output !== undefined && sameFile(files[0] ?? '-', output)) throw new UsageError('-o would overwrite the input file');
  const input = await readInput(files[0] ?? '-', io);
  const fail = (said, error, extra = {}) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: input.name, ...extra, error }));
    else io.stderr(`${said}: ${error.message}\n`);
    return 2;
  };
  if (input.failure) return fail(input.name, input.failure);
  const stem = output === undefined ? undefined : path.basename(output, path.extname(output));
  const notebook = isNotebook(files[0]) ? readNotebook(input.text, { ids: opts.ids, images: stem }) : isDocx(files[0]) ? readDocx(input.text, { ids: opts.ids, images: stem }) : undefined;
  if (notebook?.failure) return fail(input.name, notebook.failure);
  const { doc, notices } = notebook ?? (isHtml(files[0]) ? convertHtml : convert)(input.text, opts.ids);
  if (output !== undefined) {
    const error = write(output, doc, false) ?? writeImages(notebook?.images, path.dirname(output));
    if (error) return fail(shown(output), error, { output: shown(output) });
  }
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
\`\`\`

Reads GFM Markdown and writes a doc, \`{ "blocks": [...] }\`, as pretty JSON
that \`validate\` accepts. An HTML page, \`import page.html -o page.json\` (\`.html\`
or \`.htm\`), reads as [\`fromHtml\`](../text/README.md#from-html) reads it:
headings, paragraphs, lists and checklists, quotes, code, dividers, images and
figures, with bold, italic, strikethrough, code and links; its \`<title>\` is
the doc's \`title\`. A Word file, \`import report.docx -o report.json\`, reads
\`word/document.xml\` with its styles and numbering: the \`Title\` style (or the
first one) is the doc's \`title\`, \`Heading1\` to \`Heading6\` and outline levels
are headings, numbered and bulleted paragraphs are lists nested by their level
with their start kept, a table is a table whose first row is its \`head\` when
Word marks it a header row, hyperlinks are links, and bold, italic, strike and
monospace runs keep their marks. Each picture is written beside the \`-o\` doc
as \`report-image-1.png\` and so on, an image block whose \`alt\` is the
picture's description; on stdout pictures are left out with one
\`docx_images_left_out\` notice. Anything else keeps its text, and each thing
dropped or kept only as text is one notice (\`docx_kept_as_text\`,
\`docx_image_dropped\`, \`docx_note_dropped\`). A note's front matter (\`---\` lines at the top) is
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

Given a folder, import converts each \`.md\`, \`.markdown\`, \`.html\`, \`.htm\` and \`.docx\` file under it,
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
\`"differs"\`; with \`--ids\` (or \`--keep-links\`) it compares the docs that import would write.`;
