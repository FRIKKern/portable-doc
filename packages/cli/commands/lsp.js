// SPDX-License-Identifier: Apache-2.0
// `portable-doc lsp`: a language server over stdio, so any editor with an LSP client shows
// validate errors and lint warnings at their blocks as a doc is typed, fixes them, completes
// block types, fields and link addresses, outlines the headings, follows and renames #anchors, formats as format does,
// folds and selects by block and section, makes links clickable with dead ones warned, finds headings across the
// folder and shows each section's words and reading time above its heading (see ../lsp-core.js).

import fs from 'node:fs';
import { server } from '../lsp-core.js';
import { UsageError, parseArgs } from '../shared.js';

export const order = 8.9;
export const synopsis = '[--stdio]';
export const summary = 'a language server: validate and lint problems, quick fixes, completion, an outline and #anchor renames in any editor';
export const usage = `Usage: portable-doc lsp [--stdio]

A Language Server Protocol server on stdin and stdout, for an editor's LSP client.
Each open .json doc gets diagnostics as it is typed: bad JSON at its line and column,
every validate error as an Error and every lint problem as a Warning (with portable-doc.json's
lint choices, found from the doc's folder), each at the block it names, its code the reason
code or rule. A file that is not a doc gets none; closing a doc clears them. Hover on a
block's "type" value shows that type's fields, as portable-doc types <type> prints them.
Quick fixes repair what lint --fix can (heading-jump, empty-paragraph, terms) one block at a
time, laid out as format writes it, give a block with no type the type its fields suggest, and
fix all of a doc at once. Completion offers every block type and alias, with its tier, in a
"type" value, and at a block's key the fields its type has and it lacks, required ones first.
The outline lists the headings, each under the heading above it, as portable-doc outline does.
Go to definition on a #link (or ./other.json#anchor, or a [[page#heading]]) opens the block
whose id or heading anchor it names; references list every link in the doc to a block; rename
on a block's "id" value or a #link to it changes the id and each #link to it, as ids --rename
does, and refuses an id already used or not a valid one. Formatting lays the doc out as
portable-doc format writes it (--canonical when portable-doc.json's format.canonical is true),
or one whole selected block; JSON that does not parse gets no edit. With portable-doc.json's
lsp.onSave (any of "format", "toc" and "fix"), a save first applies lint --fix's fixes, a fresh
toc when the doc has a toc block and the format layout, as watch --fix does on disk. Folding gives a range per
block over more than one line and per heading's section; selection grows from a value to its
field, its block, the parent block and the heading's section. Each link mark, link node and
block href is a document link (a #anchor to its block's line, a relative .json path to that file,
http and https as they are); each #anchor naming no heading or block id and each relative .json path
not on disk gets a dead-link Warning, as links --check finds them, with nothing fetched. Inlay
hints, in the range asked, follow each #anchor link with the heading it names ("→ Set up") or
"→ nothing", and each block id with how many links in the doc point at it ("2 links"). A doc over
32 MiB gets no link work or hints; at most 5,000 links are checked per change, and at most 10,000
positions per request get a selection range (the rest an empty one). Renaming or moving a doc or
a folder in the editor rewrites, in every doc under the workspace folder, each relative link to it
(#anchor kept) and each [[wikilink]] naming it by file name, as rename does; at most 5,000 docs
are read, and a rename that would touch more than 1,000 files gets no edit, only a message.
Every doc under the workspace folder, open or not, gets the same checks from disk, with
portable-doc.json's budget warnings and its exclude globs: pulled with workspace/diagnostic
(unchanged docs reported unchanged by resultId), or, for a client that does not pull, pushed
after initialized and again for each file changed on disk. At most 5,000 docs, 50 at a time.
Workspace symbols list the headings of every doc under the workspace folder whose text holds the
query, case and accents folded, each with its file and line (at most 200); the folder is read once,
at most 5,000 docs of at most 32 MiB, then each doc again only when it is edited or changes on disk.
A code lens above each top-level heading reads "N words · M min", as stats --sections counts the section.
  --stdio    talk over stdin and stdout, the only way; accepted because LSP clients pass it
Exit: 0 after shutdown then exit, 1 on exit without shutdown or when stdin ends first, 2 usage error.`;

export const flags = { '--stdio': 'stdio' };
const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

export async function run(args, io) {
  const { files } = parseArgs(flags, args);
  if (files.length) throw new UsageError('lsp takes no file; the editor sends the docs');
  const input = io.stdinStream ?? process.stdin;
  const lsp = server((text) => io.stdout(text), VERSION);
  const onData = (chunk) => lsp.receive(chunk);
  input.on('data', onData);
  input.once('end', lsp.end);
  const code = await lsp.done;
  input.off('data', onData);
  input.off('end', lsp.end);
  input.pause();
  input.destroy?.();
  return code;
}

export const readme = `## Lsp

\`\`\`lua
vim.lsp.start({ name = 'portable-doc', cmd = { 'npx', 'portable-doc', 'lsp', '--stdio' } })
\`\`\`

A language server for any editor with an LSP client (Neovim, Helix, Zed, Sublime
Text, VS Code with a generic client): start \`portable-doc lsp\` and it talks
Language Server Protocol on stdin and stdout. Each open \`.json\` doc gets
diagnostics as it is typed, without a save: bad JSON at its line and column,
every \`validate\` error as an Error and every \`lint\` problem as a Warning, each
at the line of the block it names, its code the reason code or the rule.
\`portable-doc.json\` above the doc sets the lint rules as it does for \`lint\`.
A \`.json\` file that is not a doc (no blocks, such as \`package.json\`) gets
none, and closing a doc clears them. Hover on a block's \`"type"\` value shows
that type's fields, as \`portable-doc types <type>\` prints them.

Code actions fix what \`lint --fix\` fixes: a heading that jumps a level, an
empty paragraph and a word the terms list replaces each get a quick fix that
rewrites that block as \`format\` lays it out (or removes the paragraph), and
one fix-all action fixes the whole doc. A block with no \`"type"\` gets the type
its fields suggest, as \`validate\`'s explanation guesses it. Completion offers
every block type and alias with its tier inside a \`"type"\` value, and at a
block's key the fields its type has and the block lacks, required ones first,
as \`portable-doc types <type>\` lists them. In an \`href\` value it offers,
after \`#\`, the doc's heading anchors with their text and its block ids; after
\`./\`, \`../\` or a name, the relative path of each \`.json\` doc under the workspace
folder (at most 5,000 listed); after \`other.json#\`, that doc's anchors, read from
disk. The document outline is the doc's
headings, each nested under the heading above it, as \`portable-doc outline\`
lists them, each with its block's range. Go to definition on a \`#link\` (a
link mark or node, an action, card or toc \`href\`, a \`./other.json#anchor\`
or a \`[[page#heading]]\` wikilink) opens the block whose id or heading anchor
it names, in the other file when it is open or on disk. References list every
link in the doc to that block. Rename on a block's \`"id"\` value or on a
\`#link\` to it changes the id and every \`#link\` to it in the doc, as
\`ids --rename\` does, and refuses an id that is already used or not a valid
one. Formatting replaces the doc with what \`portable-doc format\` writes
(\`--canonical\` when \`portable-doc.json\` has \`"format": { "canonical": true }\`),
indented as the request's \`tabSize\` and \`insertSpaces\` ask (a tab, or that many
spaces; two when it names none), and range formatting lays out a selection that is one whole block; JSON that
does not parse, or a doc a rewrite would change a value of, gets no edit.
With \`"lsp": { "onSave": ["format", "toc", "fix"] }\` (any of them) in
\`portable-doc.json\`, a save tidies the doc as \`watch --fix\` does on disk:
the fixes \`lint --fix\` makes, a fresh toc when the doc has a toc block, and
the \`format\` layout, as one edit before it is written (willSaveWaitUntil,
offered only while a workspace folder's file asks). A doc that does not parse,
is over 32 MiB or would lose a value in a rewrite gets none.
Folding gives a range per block over more than one line, nested ones too, and
per top-level heading's section, from the heading to the block before the next
heading of its level or higher. Selection ranges grow from a value to its field,
its block, the parent block and the heading's section, for at most 10,000
positions per request (any past that get an empty range). Each link mark, link node
and block \`href\` is a clickable document link: a \`#anchor\` to the line of the
heading or block it names, a relative \`.json\` path to that file from the doc's
folder, \`http\` and \`https\` as they are. Each \`#anchor\` that names no heading
or block id, and each relative \`.json\` path that is not there, gets a Warning
with code \`dead-link\`, looked up as \`links --check\` does; web addresses are
never fetched. Inlay hints, for the range the editor asks, follow each \`#anchor\`
link with the text of the heading or block it names (\`→ Set up the database\`),
or \`→ nothing\`, and each block \`"id"\` with how many links in the doc point at
that block (\`2 links\`; none when no link does), resolved as the dead-link
check reads anchors. A doc over 32 MiB gets no link work and no hints, and at most 5,000 links are
checked per change. Renaming or moving a doc, or a folder of them, in the editor's
explorer rewrites the links to it first, as \`portable-doc rename\` does: in every doc
under the workspace folder, each relative link to it (its \`#anchor\` kept, the path
relative to the linking doc) and each \`[[wikilink]]\` that names it by file name. It
reads at most 5,000 docs, each at most 32 MiB; a rename whose edits would touch more
than 1,000 files gets no edit, and the editor shows a message. Workspace symbols
find a heading in any doc under the workspace folder: each heading whose text holds the
query, case and accents folded as \`find\` folds them, with its file and line, at most
200. The folder is read once, at most 5,000 docs of at most 32 MiB each, and after that
a doc is read again only when it is edited or changes on disk. A code lens above each
top-level heading reads \`N words · M min\`, the section's counts as \`stats --sections\`
gives them, updated with the diagnostics as you type. \`--stdio\` is accepted, as clients pass it. Exit 0 after \`shutdown\` then \`exit\`; 1 on an
\`exit\` without \`shutdown\`, or when stdin ends first.`;
