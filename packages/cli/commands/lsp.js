// SPDX-License-Identifier: Apache-2.0
// `portable-doc lsp`: a language server over stdio, so any editor with an LSP client shows
// validate errors and lint warnings at their blocks as a doc is typed, fixes them, completes
// block types, fields and link addresses, outlines the headings, follows and renames #anchors, formats as format does,
// folds and selects by block and section, and makes links clickable with dead ones warned (see ../lsp-core.js).

import fs from 'node:fs';
import path from 'node:path';
import { server } from '../lsp-core.js';
import { UsageError, parseArgs } from '../shared.js';

export const order = 8.9;
export const synopsis = '[--stdio]';
export const summary = 'a language server: validate and lint problems, quick fixes, completion, an outline and #anchor renames in any editor';
export const usage = `Usage: portable-doc lsp [--stdio] [--baseline <file>]

A Language Server Protocol server on stdin and stdout, for an editor's LSP client.
Each open .json doc gets diagnostics as it is typed: bad JSON at its line and column,
every validate error as an Error and every lint problem as a Warning (with portable-doc.json's
lint choices, found from the doc's folder), each at the block it names, its code the reason
code or rule. An open portable-doc.json gets the config reader's error at the key it names (an
unknown name with the closest one; none at 1 MiB or more), else a Hint at each key set to what its
extends already gives ("same as profile strict"); hover on a key shows its meaning, default and
value in effect with its source, as portable-doc config prints it, and completion offers the keys
of the object it is in and rule names in lint.severity, lint.ignore and lint.only. A file that
is not a doc gets none; closing a doc clears them. Hover on a
block's "type" value shows that type's fields, as portable-doc types <type> prints them;
hover inside a diagnostic shows what portable-doc codes <code> or lint --explain <rule>
prints for it, and each diagnostic links to its section on the docs site.
Hover on a link value (#anchor, ./other.json#anchor, [[page#heading]]) shows the heading it
names, its level and the first 30 words of its section, or "no such heading" and the closest
anchor; another doc is read only when it is open or on disk and at most 32 MiB. A [[page]]
wikilink, found by file name, then title, among its folder's docs as links --check finds it,
shows that doc's path, title and first 30 words, "ambiguous" with the docs it could be, or
"no such note" and the closest names; the folder is read once per change, at most 5,000 docs.
Insert contents (a doc with headings and no toc block) and Refresh contents (a toc block
toc --check calls out of date) rewrite the doc as toc --write does.
Refactors on the block under the cursor turn a paragraph into an info callout or, cut at its
hard breaks, a list; a list into a checklist and back; and a callout into its content and body
blocks. Each keeps the block id and is offered only when the doc it gives validates.
On a table with a head row, labels in its first column and numbers in the rest, Make a chart
makes it a chart block as table's chart option does; on a chart, Show as table turns it back.
A block that cannot convert (a cell that is not a number) gets the action disabled, with why.
On a relative .json link to a doc in its folder, Convert to wikilink puts [[Title#Heading]]
there (the file name when titles clash), the link's words as alias; on a [[page#heading]]
that resolves, Convert to relative link puts ./page.json#anchor there with the same words.
On a top-level heading, Move section to new doc (for a client that takes file creation) makes
<anchor>.json beside the doc (-2, -3 when taken) with the section, as move-section cuts it, leaves
a link to it in its place and rewrites each #link to it there and in every doc under the workspace
folder; at most 5,000 docs are read, and it is offered only when every doc it changes validates.
On a top-level heading, Promote section and Demote section move it and every heading in its
section one level up or down in one edit, ids kept; offered only when every level stays 1 to 6
and lint's heading-jump rule finds no jump the doc did not have.
On a heading, Copy link to this heading runs the command portable-doc.copyLink, which returns
./<path from the workspace folder>#<anchor> (the anchor render --heading-ids writes) to copy; on
a heading with no id, Give this heading an id sets the id ids writes, so its links outlive a reword.
A heading with no id reworded since the doc was opened or saved gets an Information diagnostic
naming the links still on its old anchor (#old in the doc, ./doc.json#old in the docs under the
workspace folder, at most 5,000 read); Update links rewrites them as relink does, and Keep the
old anchor sets it as the heading's id.
Each problem of a rule lint --fix repairs gets a quick fix, Fix: and the rule, that rewrites
its block as lint --fix would, laid out as format writes it; quick fixes also give a block
with no type the type its fields suggest, and fix all of a doc at once. Completion offers
every block type and alias, with its tier, in a "type" value, and at a block's key the
fields its type has and it lacks, required ones first.
At a new element of a blocks array (a callout body, a tab, a list item's children too) it
offers a snippet per common block type: its types --example block, tab stops on the text.
The outline lists the headings, each under the heading above it, as portable-doc outline does.
Go to definition on a #link (or ./other.json#anchor, or a [[page#heading]]) opens the block
whose id or heading anchor it names; references on a heading, a block's id or the title list
every link to it across the workspace folder (#links, ./doc.json#anchor, [[Title#Heading]]); rename
on a block's "id" value or a #link to it changes the id and each #link to it, as ids --rename
does, and refuses an id already used or not a valid one. Rename on a #tag node's name or a
meta.tags entry renames that tag (on ops in ops/oncall, ops) in every doc under the workspace
folder, as tags --rename does, nested tags too; a name already used merges, with a message.
On a #link, a block id, a heading, a [n] footnote marker or note, a [@key] or a #tag, the doc
highlights the target and every reference to it in the doc, resolved as check resolves them.
Completion after # in a text value, and in meta.tags, offers the folder's tags with their doc
counts, most used first, a nested tag after its parent; hover on a tag names its docs (ten
linked) and the tags tags --similar groups with it.
Formatting lays the doc out as
portable-doc format writes it (--canonical when portable-doc.json's format.canonical is true),
or one whole selected block; JSON that does not parse gets no edit. With portable-doc.json's
lsp.onSave (any of "format", "toc" and "fix"), a save first applies lint --fix's fixes, a fresh
toc when the doc has a toc block and the format layout, as watch --fix does on disk. Folding gives a range per
block over more than one line and per heading's section; selection grows from a value to its
field, its block, the parent block and the heading's section. Each link mark, link node and
block href is a document link (a #anchor to its block's line, a relative .json path to that file,
http and https as they are); each #anchor naming no heading or block id and each relative .json path
not on disk gets a dead-link Warning, as links --check finds them, with nothing fetched. The source
action Fix dead links in folder (portable-doc.fixLinksInFolder) sends one workspace edit with the fixes
links --check --fix would make in every doc under the workspace folder (at most 2,000) and lists the
dead links it left, with no single match. The source action Fix all in folder
(portable-doc.fixAllInFolder) sends one workspace edit with every fix lint --fix would make in those docs,
with each doc's portable-doc.json rules, and counts the fixes by rule; a doc that would not validate after
them is left out and named. Inlay
hints, in the range asked, follow each #anchor link with the heading it names ("→ Set up") or
"→ nothing", and each block id with how many links in the doc point at it ("2 links"). Semantic
tokens colour a doc by meaning: each "type" value (deprecated when its block holds an old field
name upgrade moves), block id, href, src or wikilink target (resolved for a #anchor found in the
doc) and value, text, title or alt. A doc over 32 MiB gets no link work, hints or tokens; at most
5,000 links are checked per change, and at most 10,000
positions per request get a selection range (the rest an empty one). Renaming or moving a doc or
a folder in the editor rewrites, in every doc under the workspace folder, each relative link to it
(#anchor kept) and each [[wikilink]] naming it by file name, as rename does; at most 5,000 docs
are read, and a rename that would touch more than 1,000 files gets no edit, only a message.
Every doc under the workspace folder, open or not, gets the same checks from disk, with
portable-doc.json's budget warnings and its exclude globs: pulled with workspace/diagnostic
(unchanged docs reported unchanged by resultId), or, for a client that does not pull, pushed
after initialized and again for each file changed on disk. At most 5,000 docs, 50 at a time.
A folder with check --cache's .portable-doc-cache.json gives each unchanged doc's problems from it
without checking that doc again, and keeps each doc it checks there, written at most once a minute
and on shutdown, so the next check --cache gains too; one from another version is ignored.
Workspace symbols find headings, doc titles, block ids (with their type) and tags (each once, with
its count of docs, at its first use) across the folder that match the query (case and accents
folded, as search folds them): the name itself, then its start, a word start, anywhere, then its
letters in order, headings and titles first on a tie, with file and line, at most 200. The
folder is read once, at most 5,000 docs each at most 32 MiB, then kept per file from edits and
file changes. A lens above each top-level heading shows its section's words and reading time
("120 words · 1 min"), counted as stats --sections counts them and refreshed as the doc is typed.
A lens on the first line of each doc shows its words, reading time and problems (Errors and
Warnings), "230 words · 1 min · 2 problems", then "· 115% of budget" when portable-doc.json sets
budget.docWords; it follows the diagnostics and runs Folder health under a workspace folder.
Under a workspace folder line 0 also shows "3 backlinks" and each heading another doc links to
"1 link here", links resolved as graph resolves them; a click runs portable-doc.showBacklinks,
which returns each linking place (doc, line, link words). At most 5,000 docs, each at most 32 MiB.
A lens above each checklist (a list with task: true, at any depth) shows "3 of 5 done", counted as
tasks counts items; on a checklist, Check all and Uncheck all set every item's checked field, and
Check this item checks the item under the cursor. At most 500 checklists a doc, none over 32 MiB.
On a code block followed by another in its list, Compare with next code block inserts after the
second the diff block diff --as-block gives for the two.
An unchecked item whose due: date, read as tasks reads it, is before today (in UTC) gets an
overdue Warning at its line, "Due 2026-12-01, 2 days ago", with the quick fix Check this item; one
due today gets an Information. "lsp": { "overdue": "off" } in portable-doc.json turns it off.
A toc block that toc --check calls out of date gets an Information, code stale-toc, and a lens
above it "Contents out of date — refresh" that runs portable-doc.refreshContents, sending Refresh
contents' edit as workspace/applyEdit; a toc that matches gets "Contents match the headings".
A doc over 32 MiB gets neither.
A typed doc is checked 300 ms after its last change, not at each one; requests meanwhile answer
at once from its text and its last diagnostics. A doc gets at most 500 diagnostics, the most severe,
after one Information at its top giving the total. "lsp": { "debounceMs": 300, "maxProblems": 500 }
in portable-doc.json sets both; a debounceMs of 0 checks at each change.
A lens "Folder health" at the top of each doc under a workspace folder runs portable-doc.showReport:
report's page for that folder (portable-doc.json's lint choices, exclude globs, budget and baseline,
or --baseline, as report applies them) is written to a file in a folder of its own under the OS
temp folder, never into the workspace, and its file: address is returned for the editor to open; a
second run rewrites that file. At most 10,000 docs; a doc over 32 MiB is a row that could not be read.
portable-doc.preview, given { uri, format } of an open doc, returns { format, output }: its
text, saved or not, as render writes it; html (the default) as render --format html --standalone,
any other text format as render --format <name>; a format that makes a file is refused, naming
the text ones. Images stay their addresses and nothing is fetched. A doc that does not validate
returns { format, problems } instead. When a previewed doc is checked again after typing,
portable-doc/previewChanged { uri } is sent, so the editor asks again.
A problem recorded in check's baseline (portable-doc.json's "baseline", or --baseline) is a Hint
ending "(baseline)", matched by check's fingerprint with the doc's path from portable-doc.json's
folder (from the folder the server starts in, with --baseline), so the editor warns only on what
check --baseline fails on; the file is read again when it changes, and not at all at 5 MiB or more.
With portable-doc.json's "references" doc, a [@key] citation completes after [@ from its block ids,
each with its entry's first words, filtered as typed; hover on a key shows its entry's full line; and a
key with no entry gets a Warning, code citation-missing, with a quick fix to the closest key. The doc
is read under 32 MiB, again only when it changes on disk; keys are read as check's links check reads them.
With portable-doc.json's "vars", each {{name}} it defines gets an inlay hint of its value ("= 2.3"),
typing {{ completes the var names with their values, and check's vars problems (an unknown name, with the
closest var) are Warnings; {{name}} in code gets nothing, as check reads vars. A changed config shows at once.
  --stdio    talk over stdin and stdout, the only way; accepted because LSP clients pass it
  --baseline <file>  hold every doc's problems against this baseline instead of portable-doc.json's
Exit: 0 after shutdown then exit, 1 on exit without shutdown or when stdin ends first, 2 usage error.`;

export const flags = { '--stdio': 'stdio', '--baseline': 'baseline=' };
const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length) throw new UsageError('lsp takes no file; the editor sends the docs');
  const input = io.stdinStream ?? process.stdin;
  const lsp = server((text) => io.stdout(text), VERSION, { baseline: opts.baseline === undefined ? undefined : path.resolve(opts.baseline), debounce: true });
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
none, and closing a doc clears them. An open \`portable-doc.json\` gets the
config reader's error as it is typed, at the key or list item it names, an
unknown key or rule with the closest one (\`did you mean lint?\`); a file of
1 MiB or more is not read. A key set to what its \`extends\` already gives gets
a Hint (\`same as profile strict\`); hover on a key shows its meaning, default
and value in effect with its source, as \`portable-doc config\` prints it, and
completion offers the keys of the object it is in, and rule names in
\`lint.severity\`, \`lint.ignore\` and \`lint.only\`. Hover on a block's \`"type"\` value shows
that type's fields, as \`portable-doc types <type>\` prints them. Hover inside a
diagnostic shows its full explanation, example and fix, as \`portable-doc codes
<code>\` or \`lint --explain <rule>\` prints it, and each diagnostic links to its
section on the docs site.

Code actions fix what \`lint --fix\` fixes: each problem of a rule \`lint --rules\`
marks \`--fix\` (a heading that jumps a level, an empty paragraph, a word the
terms list replaces, a word twice in a row and the rest) gets a quick fix, Fix:
and the rule, that rewrites its block as \`lint --fix\` would and \`format\` lays
it out (or removes the paragraph), and one fix-all action fixes the whole doc. A
block with no \`"type"\` gets the type its fields suggest, as \`validate\`'s
explanation guesses it. Refactors on the
block under the cursor make a paragraph an info callout (Make callout) or,
when its hard breaks cut it into two lines or more, a list (Split into list);
make a list a checklist and back (Make checklist, Make plain list); and put a
callout's content and body blocks in its place (Unwrap callout). Each keeps
the block id, is laid out as \`format\` writes it and is offered only when the
doc it gives validates. Convert to table makes a list whose items all hold one
separator (—, –, : or |) a table with a column per part, marks and links kept,
the first item its head when it reads as labels or when asked (Convert to table
with head); Convert to list makes a table of two to four columns a list of its
rows, the first cell in bold and the rest joined by " — ". Both keep the block
id and must validate; a list with nested items gets neither. Make a chart
makes a table of numbers a chart block, as \`table --to-chart\` does, and Show
as table turns a chart back; one that cannot convert, such as a column holding
"n/a", gets the action disabled with the reason. Promote section
and Demote section, on a top-level
heading, move it and every heading in its section one level up or down,
ids kept, offered only when every level stays 1 to 6 and lint's
heading-jump rule finds no new jump. On a link to a relative \`.json\` doc in its
folder, Convert to wikilink puts \`[[Title#Heading]]\` in its place (the file
name when titles clash), the link's words as its alias; on a wikilink that
resolves, Convert to relative link puts \`./page.json#anchor\` there with the
same words. Completion offers
every block type and alias with its tier inside a \`"type"\` value, and at a
block's key the fields its type has and the block lacks, required ones first,
as \`portable-doc types <type>\` lists them. In an \`href\` value it offers,
after \`#\`, the doc's heading anchors with their text and its block ids; after
\`./\`, \`../\` or a name, the relative path of each \`.json\` doc under the workspace
folder (at most 5,000 listed); after \`other.json#\`, that doc's anchors, read from
disk. At a new element of a blocks array (a doc's \`blocks\`, a callout's
\`slots.body\`, a tab's \`blocks\` or a list item's \`children\`), or in a \`{}\`
just typed there, it offers a snippet for each common block type (paragraph,
heading, list, checklist, callout, code, table, image, figure, toc, divider):
the block \`portable-doc types <type> --example\` builds, with tab stops on its
text and its tone or level, laid out as \`format\` writes it, and valid once
filled. The document outline is the doc's
headings, each nested under the heading above it, as \`portable-doc outline\`
lists them, each with its block's range. Go to definition on a \`#link\` (a
link mark or node, an action, card or toc \`href\`, a \`./other.json#anchor\`
or a \`[[page#heading]]\` wikilink) opens the block whose id or heading anchor
it names, in the other file when it is open or on disk. References list every
link in the doc to that block. Rename on a block's \`"id"\` value or on a
\`#link\` to it changes the id and every \`#link\` to it in the doc, as
\`ids --rename\` does, and refuses an id that is already used or not a valid
one. Rename on a \`#tag\` node's name or a string in \`meta.tags\` renames that
tag (the part up to the cursor: on \`ops\` in \`ops/oncall\`, \`ops\`) in every
doc under the workspace folder, as \`tags --rename\` does: in \`meta.tags\`, with
no tag repeated, and in each \`#tag\` node, nested ones too, so renaming \`ops\`
turns \`#ops/oncall\` into \`#operations/oncall\`. A new name some doc already
uses is allowed, and the editor says the two tags merge; at most 5,000 docs are
read, each at most 32 MiB. Completion after \`#\` in a text value, and inside
\`meta.tags\`, offers the tags the workspace folder uses, each with the number of
docs using it, most used first and a nested tag (\`ops/oncall\`) right after its
parent; hover on a \`#tag\` node or a \`meta.tags\` entry says how many docs use the
tag, links up to ten of them and names the tags \`tags --similar\` groups with it
(\`also used: Ops\`), from the same 5,000 docs read once per change. Formatting replaces the doc with what \`portable-doc format\` writes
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
check reads anchors. Semantic tokens colour the doc by meaning: each \`"type"\` value is a
\`type\` (with \`deprecated\` when its block holds a field under an old name \`upgrade\`
moves), each block \`"id"\` a \`variable\`, each \`href\`, \`src\` and wikilink
target a \`string\` with \`link\` (and \`resolved\` for a \`#anchor\` found in the
doc), and each \`value\`, \`text\`, \`title\` and \`alt\` a \`string\` with \`text\`;
the rest keeps the editor's JSON colours. A doc over 32 MiB gets no link work, no hints and no
tokens, and at most 5,000 links are checked per change. Renaming or moving a doc, or a folder of them, in the editor's
explorer rewrites the links to it first, as \`portable-doc rename\` does: in every doc
under the workspace folder, each relative link to it (its \`#anchor\` kept, the path
relative to the linking doc) and each \`[[wikilink]]\` that names it by file name. It
reads at most 5,000 docs, each at most 32 MiB; a rename whose edits would touch more
than 1,000 files gets no edit, and the editor shows a message. Workspace symbols
(Go to Symbol in Workspace) find headings, doc titles, block ids (with their
type) and tags (\`#api\`, each once with its count of docs, at its first use)
across the folder that match the query, case and accents folded as \`search\`
folds them (\`cafe\` finds Café): the name itself first, then its start, a word
start, anywhere in it, then its letters in order, and headings and titles before
ids and tags on a tie, each with its file and line, at most 200. The folder is
read once, at most 5,000 docs each at most 32 MiB, and then kept per file from the
editor's edits and file changes, so a query never reads it again. A code lens
above each top-level heading shows its section's words and reading time
(\`120 words · 1 min\`), counted as \`stats --sections\` counts them and
refreshed with the diagnostics as the doc is typed. A lens on the first line of
each doc shows its words, reading time and problems (Errors and Warnings),
\`230 words · 1 min · 2 problems\`, then \`· 115% of budget\` when
\`portable-doc.json\` sets \`budget.docWords\`; it follows the diagnostics too, and
under a workspace folder a click runs Folder health. Under a workspace folder
the first line also shows the doc's backlinks, \`3 backlinks\`, and each heading
another doc links to gets \`1 link here\`, links resolved as \`graph\` resolves
them (relative links, \`#anchors\` and \`[[wikilinks]]\`); a click runs
\`portable-doc.showBacklinks\`, which returns each linking place (doc, line and
link words) for the editor to list. The link index reads at most 5,000 docs,
each at most 32 MiB, once, then follows edits and file changes per file. A lens above each checklist
(a list with \`task: true\`, at any depth) shows \`3 of 5 done\`, counted as
\`tasks\` counts its items; on a checklist the actions Check all and Uncheck all
set every item's \`checked\` field, and Check this item checks the item under
the cursor, each laid out as \`format\` writes it. At most 500 checklists a doc
are counted, and a doc over 32 MiB gets none. On a code block followed by
another in its list, Compare with next code block inserts after the second the
\`diff\` block \`diff --as-block\` gives for the two. On a list of two or more items the actions
Sort items A to Z and Sort items Z to A reorder its items by their plain text, folded as
\`find\` folds it, numbers by value; each item moves with its nested lists, marks and
\`checked\` state, and an ordered list keeps its \`start\`. An unchecked item whose \`due:\` date, read
as \`tasks\` reads it, is before today (in UTC) gets an \`overdue\` Warning at its
line, \`Due 2026-12-01, 2 days ago\`, with the quick fix Check this item; one due
today gets an Information, and open docs are checked again as the day turns.
\`"lsp": { "overdue": "off" }\` in \`portable-doc.json\` turns it off. A toc
block that \`toc --check\` calls out of date gets an Information, code
\`stale-toc\`, and a lens above it, Contents out of date — refresh, that sends
Refresh contents' edit to the editor; a toc that matches gets the lens Contents
match the headings. A doc over 32 MiB gets neither. A typed doc is checked
300 ms after its last change, not at each one, and requests meanwhile answer at
once from its text and its last diagnostics; a doc gets at most 500
diagnostics, the most severe, after one Information at its top giving the
total. \`"lsp": { "debounceMs": 300, "maxProblems": 500 }\` in
\`portable-doc.json\` sets both; a \`debounceMs\` of 0 checks at each change.
The command \`portable-doc.preview\`, given \`{ uri, format }\` of an open doc,
returns \`{ format, output }\`: its text, saved or not, as \`render\` writes it,
for a preview pane beside the JSON. \`html\`, the default, is \`render --format
html --standalone\` (the React renderer, its stylesheet inline); any other text
format is \`render --format <name>\`, and one that makes a file (\`docx\`) is
refused with the text formats named. Images stay their addresses and nothing is
fetched. A doc that does not validate returns \`{ format, problems }\` instead.
When a previewed doc is checked again after typing, the server sends the
notification \`portable-doc/previewChanged\` with \`{ uri }\`, so the editor
asks again.
With \`"references": "refs.json"\` in \`portable-doc.json\`, typing \`[@\` in a
citation offers each key of that doc with its entry's first words (\`Lamport, L.
(1994). LaTeX…\`), filtered as typed; hover on a cited key shows its entry's full
line; and a key with no entry gets a Warning, code \`citation-missing\`, with a
quick fix to the closest key (\`lamprt1994\` to \`lamport1994\`). Keys are read as
\`check\`'s links check reads them; the doc is read only under 32 MiB, and again
only when it changes on disk. With \`"vars"\` in \`portable-doc.json\`, each
\`{{name}}\` it defines gets an inlay hint of its value (\`= 2.3\`), typing
\`{{\` completes the var names with their values, and \`check\`'s vars problems
(\`unknown-var\`, naming the closest var) are Warnings; a \`{{name}}\` in code
gets nothing, as \`check\` reads vars. \`--stdio\` is accepted, as clients pass it. Exit 0 after \`shutdown\` then \`exit\`; 1 on an
\`exit\` without \`shutdown\`, or when stdin ends first.`;
