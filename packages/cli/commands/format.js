// SPDX-License-Identifier: Apache-2.0
// `portable-doc format`: lay a doc's JSON out one way, two-space indent and a final newline, keys in their order
// (with --canonical: each block's type and id first, the envelope's title, meta and blocks first).

import fs from 'node:fs';
import { canonical } from '../canonical.js';
import { pickedFiles } from '../changed-docs.js';
import { isFolder, jsonFiles } from '../check.js';
import { firstDiff } from '../format-diff.js';
import { headingLines, shiftHeadings } from '../format-headings.js';
import { metaSortLevel, sectionLines, sortSections } from '../format-sections.js';
import { indentUnit, laidWith } from '../format-indent.js';
import { droppedLines, metaRenumberNotes, movedLines, renumberNotes } from '../footnote-renumber.js';
import { lossyAt } from '../json.js';
import { UsageError, inputName, number, parseArgs, parseDoc, readUtf8, readWords, stdinText, utf8Text, withStdinFilename, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 1.5;
export const synopsis = '[file...] [--write] [--check] [--staged] [--since <ref>] [--canonical] [--lines] [--indent <n>] [--headings <n>] [--sort-sections <n>] [--renumber-notes]';
export const summary = "lay a doc's JSON out one way, or list the files that are not";
export const usage = `Usage: portable-doc format [file] [--stdin-filename <path>]
       portable-doc format <file...> --write
       portable-doc format [file...] --check
       portable-doc format --check | --write --staged [-- pathspec...]
       portable-doc format --check | --write --since <ref> [-- pathspec...]

Lays the JSON out as two-space indented JSON with a final newline, keys in their order.
With no flag it prints the one doc to stdout. A folder stands for every .json file under it,
as validate reads it.
  --write       rewrite each file that is not laid out that way, and name it
  --check       name each file that is not laid out that way, and change nothing
  --staged      only the staged .json files, as validate --staged picks them; --check reads each
                from the git index, --write rewrites it in the working tree, to be added again
  --since <ref>  only the .json files changed since the merge base of <ref> and HEAD, as validate
                --since picks them. Both take git pathspecs, not files; nothing changed is exit 0
  --canonical   also order keys: each block's type, id, then the rest in their order (nested
                blocks too, inline nodes untouched), and the envelope's title, meta, blocks, then
                the rest. Values never change, only key order.
  --lines       lay each top-level block out as one line of compact JSON, and each envelope key too
  --indent <n>  indent by 2 spaces (the default), 4 spaces, or tab; --lines indents only its wrapper
  --headings <n>  also shift each doc's headings so its highest one is at level n (1 to 6), then
                close any jump as lint --fix closes heading-jump; ids and order are kept. --check
                names each doc whose levels would change, --write lists each heading it moved
  --sort-sections <n>  also put each doc's top-level sections at heading level n (1 to 6) in order by
                their heading's words, in the doc's meta.lang, within each parent section; each moves
                with every block under it, ids kept. A doc's meta.sortSections set to a level does
                the same with no flag. --check names each doc whose sections would move
  --renumber-notes  also number each doc's footnotes by the order of their first [n] marker in reading
                order, rewriting every marker and the notes to match, and remove each note no marker
                cites (named on stderr); a note's content and id are kept. A doc's meta.renumberNotes
                true does the same with no flag. --check names each doc whose notes would change
  --stdin-filename <path>  read the doc from stdin and name it by path; the file there is never read or
                written: the doc goes to stdout, and --write is a usage error
Exit: 0 done (with --check: every file is laid out), 1 with --check: some file is not (or its
headings would change, its sections would move, or its notes would be renumbered), 2 usage error, a meta.sortSections that is not 1 to 6,
--staged or --since outside a git checkout, an unknown --since ref, unreadable file, bad JSON
(with its line and column), a file that cannot be written, or a file
whose repeated key or inexact number a rewrite would change (it is left as it is).`;

export const flags = { '--headings': 'headings=', '--sort-sections': 'sortSections=', '--renumber-notes': 'renumberNotes', '--write': 'write', '--check': 'check', '--canonical': 'canonical', '--lines': 'lines', '--indent': 'indent=', '--staged': 'staged', '--since': 'since=', '--stdin-filename': 'stdinFilename=' };

export { canonical };

/** One input's text and its laid-out form: { name, text, moved, sorted, notes, laid } or { name, failure }; `moved`, the headings --headings moved; `sorted`, the sections --sort-sections moved; `notes`, what --renumber-notes did (null without it); `staged`, the file as git gave it. */
async function lay(file, io, opts, staged) {
  const name = staged ? staged.name : inputName(file, io);
  if (staged?.failure) return { name, failure: staged.failure };
  let text;
  try {
    text = staged ? utf8Text(staged.bytes) : file === '-' ? await stdinText(io) : readUtf8(file);
  } catch (error) {
    return { name, failure: { message: readWords(error) } };
  }
  const body = text.replace(/^\uFEFF/, '');
  const parsed = parseDoc(name, body);
  if (parsed.failure) return parsed;
  // Layout only: a file whose keys or numbers JSON.parse would not keep as written is refused, never rewritten.
  const lossy = lossyAt(body);
  if (lossy) return { name, failure: { message: shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`) } };
  const moved = opts.top === undefined ? [] : shiftHeadings(parsed.doc, opts.top);
  let level;
  try {
    level = opts.sort ?? metaSortLevel(parsed.doc);
  } catch (error) {
    return { name, failure: { message: error.message } };
  }
  const sorted = level === undefined ? [] : sortSections(parsed.doc, level);
  const notes = opts.renumberNotes || metaRenumberNotes(parsed.doc) ? renumberNotes(parsed.doc) : null;
  // A file saved on Windows keeps its CRLF (as its first line ends) and its byte order mark, so format never flips a
  // whole file; a raw newline in laid-out JSON is only ever layout, as JSON escapes the ones inside strings.
  const laid = laidWith(opts.canonical ? canonical(parsed.doc) : parsed.doc, opts.unit, opts.lines);
  const eol = /^[^\n]*\r\n/.test(body) ? '\r\n' : '\n';
  return { name, file, text, moved, sorted, notes, laid: (text === body ? '' : '\uFEFF') + (eol === '\n' ? laid : laid.replace(/\n/g, eol)) };
}

export async function run(args, given) {
  const parsed = parseArgs(flags, args);
  const { opts } = parsed;
  const { files, io } = withStdinFilename(parsed.files, opts, given, { staged: '--staged', since: '--since' });
  opts.unit = indentUnit(opts.indent);
  opts.top = number('--headings', opts.headings, { max: 6 });
  opts.sort = number('--sort-sections', opts.sortSections, { max: 6 });
  if (opts.write && opts.check) throw new UsageError('give --write or --check, not both');
  const picking = opts.staged || opts.since !== undefined;
  if (picking && !opts.write && !opts.check) throw new UsageError('--staged and --since go with --check or --write');
  // --staged --check reads what git will commit, from the index; --write rewrites the working tree.
  let inputs;
  if (picking) {
    const picked = pickedFiles(opts, files);
    if (picked.error) return io.stderr(`portable-doc format: ${picked.error}\n`), 2;
    inputs = picked.files.map((f) => (opts.staged && opts.check ? { file: f.file, staged: f } : { file: f.file }));
  } else {
    if (opts.write && (!files.length || files.includes('-'))) throw new UsageError('--write rewrites files, so it needs files, not stdin');
    if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
    inputs = (files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-']).map((file) => ({ file }));
    if (inputs.filter((i) => i.file === '-').length > 1) throw new UsageError('stdin can be read only once');
    if (!opts.write && !opts.check && (inputs.length !== 1 || files.some((f) => f !== '-' && isFolder(f)))) throw new UsageError('format prints one file; give --write or --check for more');
  }
  let code = 0;
  for (const { file, staged } of inputs) {
    const input = await lay(file, io, opts, staged);
    if (input.failure) {
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      code = 2;
      continue;
    }
    const renumbered = input.notes && (input.notes.moved.length || input.notes.dropped.length);
    // Each note --renumber-notes removed, named on stderr once the doc is printed or written.
    const dropped = () => input.notes && io.stderr(droppedLines(input.notes).replace(/^ {2}/gm, `${input.name}: `));
    if (!opts.write && !opts.check) io.stdout(input.laid), dropped();
    else if (input.text === input.laid) continue;
    else if (opts.check && (input.moved.length || input.sorted.length || renumbered)) {
      if (input.moved.length) io.stdout(`${input.name}: headings would change\n${headingLines(input.moved)}`);
      if (input.sorted.length) io.stdout(`${input.name}: sections would move\n${sectionLines(input.sorted)}`);
      if (renumbered) io.stdout(`${input.name}: notes would be renumbered\n${movedLines(input.notes)}${droppedLines(input.notes)}`);
      code ||= 1;
    } else if (opts.check) {
      const d = firstDiff(input.text, input.laid);
      io.stdout(`${input.name}: not formatted\n  line ${d.line}: has ${d.have}, want ${d.want}\n`);
      code ||= 1;
    } else {
      try {
        fs.writeFileSync(input.file, input.laid);
        io.stdout(`${input.name}: formatted${opts.staged ? '; git add it to commit the change' : ''}\n${headingLines(input.moved)}${sectionLines(input.sorted)}${input.notes ? movedLines(input.notes) : ''}`);
        dropped();
      } catch (error) {
        io.stderr(`${input.name}: cannot write: ${writeWords(error)}\n`);
        code = 2;
      }
    }
  }
  return code;
}

export const readme = `## Format

\`\`\`console
$ npx portable-doc format --check content/
content/notes.json: not formatted
  line 1: has {"title":"Notes","blocks":[]} (no final newline), want {
$ npx portable-doc format content/ --write
content/notes.json: formatted
$ npx portable-doc format --check content/
\`\`\`

Lays a doc's JSON out one way: two-space indent, a final newline and keys in
the order the file has them. A file saved with Windows line endings (CRLF) or a
byte order mark keeps them, so format never flips a whole file. With no flag it
prints the one doc to stdout. \`--write\` rewrites each file that is not laid out that way and
names it; \`--check\` names each such file and changes nothing, so a CI step
fails on a doc someone saved by hand, and shows the first line that differs, as
the file has it and as format would write it (cut to 80 characters). A folder
stands for every \`.json\` file under it, as \`validate\` reads it. \`--write\` and
\`--check\` together are a usage error, and so is \`--write\` on stdin. Format
changes only the layout, never a value: a file with a key repeated in one
object, or a number JSON cannot keep exactly (such as an integer past 2^53), is
refused with its line and column and left as it is.

\`--canonical\` also orders keys, so a diff shows changes and not moves: each
block's \`type\` and \`id\` come first, then its other keys in their order, nested
blocks too (inline nodes are left as they are), and the envelope's \`title\`,
\`meta\` and \`blocks\` come first. Only key order changes, never a value. With
\`--check\` it names each file whose keys are not in that order.

\`--lines\` writes each top-level block as one line of compact JSON inside the
\`blocks\` array, and each other envelope key, such as \`title\` and \`meta\`, as
one line, so a git diff shows one changed line per edited block. The JSON
parses to the same value. \`--check --lines\` and \`--write --lines\` check or
write that layout, and \`--canonical\` still orders the keys first.

\`--indent 4\` or \`--indent tab\` lays the JSON out with four spaces or a tab per
level instead of two (\`--indent 2\`, the default), so a repo whose JSON style is
four spaces can run \`format --check --indent 4\` in CI; \`--write\` writes that
indentation. With \`--lines\` each block stays one line and only the wrapper is
indented. Any other value is a usage error.

\`--headings <n>\` evens out the outline of docs gathered from many sources:
in each doc it shifts every heading by the same amount, so the doc's highest
heading sits at level \`n\` (1 to 6; \`2\` when the doc's title is its h1), a
level past 6 staying 6, then closes any jump the way \`lint --fix\` closes
\`heading-jump\`. Ids, text and order are kept. \`--check --headings 2\` names
each doc whose levels would change, with each heading's path and its old and
new level, and exits 1; \`--write --headings 2\` rewrites those docs and lists
the same lines under each name.

\`\`\`console
$ npx portable-doc format --check --headings 2 content/
content/imported.json: headings would change
  /blocks/0: h3 -> h2
  /blocks/4: h4 -> h3
\`\`\`

\`--sort-sections <n>\` keeps glossaries, references and FAQ pages in
alphabetical order: within each parent section it puts the top-level sections
at heading level \`n\` (1 to 6) in order by their heading's words, compared in
the doc's \`meta.lang\` (\`en\` when it has none), numbers by value and case
ignored, so \`nb\` puts æ, ø and å after z. Each section moves with every block
and subsection under it; blocks before a parent's first such heading stay
first. Blocks are moved, never changed, so ids and anchors, and links to them,
keep working. A doc with \`meta.sortSections\` set to a level is sorted on every
\`format\` run without the flag, so \`format --check\` in CI fails when someone
adds an entry at the end. \`--check\` names each doc whose sections would move,
with each moved heading's old and new path (such as \`/blocks/7 -> /blocks/1: apple\`),
and exits 1; \`--write\` sorts the doc and lists the same lines under its name.

\`--renumber-notes\` tidies footnotes after edits moved or removed text: it
numbers each doc's notes by the order of their first \`[n]\` marker in reading
order, so the text reads \`[1]\`, \`[2]\`, \`[3]\` again, rewrites every marker
and puts the notes in that order (a note cited twice keeps one number), the
same renumbering the lsp's Add footnote here does. Each note no marker cites is
removed and named on stderr. A note's content, marks and id are kept, and a
marker with no note stays as written. A doc with \`meta.renumberNotes\` true is
renumbered on every \`format\` run without the flag. \`--check\` names each doc
whose notes would change, with each marker's old and new number, and exits 1.

\`\`\`console
$ npx portable-doc format --check --renumber-notes content/
content/essay.json: notes would be renumbered
  [3] -> [1]
  [1] -> [2]
  [5] -> [3]
  note 2 removed, as no marker cites it: An early draft.
  note 4 removed, as no marker cites it: See above.
\`\`\`

\`--staged\` and \`--since <ref>\` take only the docs that changed, picked as
\`validate --staged\` and \`validate --since\` pick them, with \`--check\` or
\`--write\`; the files given after \`--\` are git pathspecs, and nothing changed
prints nothing and exits 0. \`--check --staged\` reads each staged doc from the
git index, so it checks what the commit will hold; \`--write --staged\`
rewrites the file in the working tree and says to \`git add\` it again. \`hook
install --format\` puts \`format --check --staged\` in the pre-commit hook.

\`\`\`console
$ npx portable-doc format --check --staged
docs/notes.json: not formatted
  line 1: has {"title":"Notes","blocks":[]} (no final newline), want {
$ npx portable-doc format --write --staged
docs/notes.json: formatted; git add it to commit the change
\`\`\`

| Exit | When |
|---|---|
| 0 | done; with \`--check\`, every file is laid out |
| 1 | with \`--check\`, some file is not, or with \`--headings\` its headings would change, or with \`--sort-sections\` its sections would move, or with \`--renumber-notes\` its notes would change |
| 2 | a usage error, a \`meta.sortSections\` that is not 1 to 6, a file that cannot be read or written, bad JSON (with its line and column), a repeated key or inexact number, \`--staged\` or \`--since\` outside a git checkout, or an unknown \`--since\` ref |`;
