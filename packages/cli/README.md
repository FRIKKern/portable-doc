# @portable-doc/cli

The `portable-doc` command, for PortableDoc files in a terminal, a git hook or
CI. Plain JavaScript; it uses
[`@portable-doc/validate`](../validate/CODES.md),
[`@portable-doc/text`](../text/README.md) and, for HTML,
[`@portable-doc/react`](../react/README.md).

Not yet on npm. Inside this repo, after `npm ci`, run it as `npx portable-doc`.
A first doc to try it on:

```console
$ npx portable-doc new my-doc.json --title "My doc"
$ npx portable-doc preview my-doc.json
```

A file can be a blocks array or `{ "blocks": [...] }`. These commands read
stdin for a file of `-`, or for no file where the file is optional: `validate`,
`format`, `explain`, `render`, `import`, `outline`, `toc`, `tree`, `stats`,
`find`, `words`, `excerpt`, `get`, `set`, `apply`, `links`, `images`, `relink`, `replace`,
`lint`, `tui-surface`, `email-audit`, `web-audit`, `upgrade`, `ids`, `split` and `merge`.
`diff` takes `-` for one side, and `preview` needs a real file.

`check`, `lint`, `validate` and `format` take `--stdin-filename <path>` for an
editor or a hook that pipes unsaved text: the doc comes from stdin, while
`portable-doc.json` is looked up from that path's folder, relative links
resolve from it and every line names it. The file there is never read or
written: `format` prints to stdout, and `--write` is a usage error. At most
32 MiB is read from stdin.

`portable-doc --help` (or `-h`) lists the commands and `--version` (or `-v`)
prints the version. `portable-doc help <command>` is `<command> --help`.
After a global install, `man portable-doc` and `man portable-doc-<command>`
show the same text as man pages, built from each usage when the package is packed.
`npm link` and `npm i -g ./packages/cli` do not pack it, so they skip that
step: run `npm run man` in `packages/cli` first to get the man pages.

The CLI depends on `@portable-doc/validate`, `@portable-doc/text` and
`@portable-doc/react` at their own versions in this repo, so those three are
published before `@portable-doc/cli`.

<!-- commands:start -->
<!-- Built from commands/*.js by `node packages/cli/readme.mjs`; `npm run check` fails when this part is stale. -->

| Command | What it does |
|---|---|
| [`validate [file...] [--staged]`](#validate) | check docs against the PortableDoc schema |
| [`init [folder] [--docs <folder>] [--profile <name>] [--template <name> [--set NAME=VALUE]...] [--force] [--no-hook] [--no-editor] [--yes]`](#init) | set a repo up: portable-doc.json, the pre-commit hook, the editor schema setting and a starter doc |
| [`doctor [folder] [--docs <folder>] [--fix [--dry-run] [--only <step>] [--yes]] [--json]`](#doctor) | check a repo's setup: Node, portable-doc.json, the hook, the editor schema, the React build and the docs |
| [`new [file] [--title T] [--template NAME] [--list] [--force]`](#new) | write a starter doc that validates, to try the other commands on |
| [`config [folder or doc] [--json] [--key <dotted.key>] [--check] [--validate]`](#config) | print every setting in effect for a folder, with the file, extends, profile or default it came from |
| [`format [file...] [--write] [--check] [--staged] [--since <ref>] [--canonical] [--lines] [--indent <n>] [--headings <n>] [--sort-sections <n>] [--renumber-notes]`](#format) | lay a doc's JSON out one way, or list the files that are not |
| [`explain [file...]`](#explain) | the same, with each error explained in full |
| [`codes [code]`](#codes) | list the reason codes validate gives, or explain one with an example and the fix |
| [`render [file or folder]`](#render) | print a doc as html, markdown, text, email, LaTeX, Confluence, a man page, wikitext, rst, Org or AsciiDoc, or write a Word file |
| [`book <file or folder> -o <out.epub>`](#book) | make an EPUB e-book from a doc or a folder of docs, with a contents list from the headings |
| [`publish <folder> --to <mkdocs, docusaurus, antora, github-wiki, hugo, docsify, obsidian, notion, starlight, gitbook, vitepress, azure-devops-wiki or mdbook> -o <folder>`](#publish) | write a folder of docs as a MkDocs, Docusaurus or Antora site source, a GitHub wiki, a Hugo content tree, a Docsify site, an Obsidian vault, a Notion import, an Astro Starlight content tree, a GitBook space, a VitePress site source, an Azure DevOps wiki or an mdBook source: pages, images and the nav from the folder's outline |
| [`post <file> --to <slack or discord>`](#post) | print a doc as Slack or Discord messages, or post them to a channel webhook |
| [`diff <a> <b>`](#diff) | compare two docs block by block |
| [`history <file>`](#history) | list the git commits that changed a doc, with words and blocks added and removed |
| [`changelog <folder> --since <ref>`](#changelog) | write what changed in a folder of docs since a git commit, as a doc for release notes |
| [`blame <file>`](#blame) | name the last git commit that changed each block of a doc |
| [`preview <file or folder>`](#preview) | serve a doc on 127.0.0.1 and reload it as the file changes |
| [`import [file]`](#import) | turn a Markdown, notebook or HTML file into a doc |
| [`convert <input> <output>`](#convert) | import a file and render it in another format, by the file endings |
| [`formats [--json] [--reads] [--writes]`](#formats) | list every format import reads and render writes, with its endings, and whether it round-trips |
| [`bundle <file> [-o out.pdoc.zip] [--with-linked]`](#bundle) | pack a doc and every local file it uses into one .pdoc.zip that import unpacks |
| [`outline [file or folder]`](#outline) | list a doc's headings with their block paths |
| [`anchors <file-or-folder>...`](#anchors) | list the #anchors a doc answers to, name the ones lost since a git commit, or the ones nothing links to |
| [`toc <file...> [--check] [--write] [--staged] [--since <ref>]`](#toc) | write or refresh a doc's toc block from its headings |
| [`cards <folder> [-o file] [--depth N] [--sort <by>] [--check]`](#cards) | write or refresh a landing cards block for a folder: one card per doc and subfolder, linking to it |
| [`faq --from <file.csv> [-o file] [--question-col name] [--answer-col name] [--group-col name]`](#faq) | build an FAQ doc from a question and answer CSV: each row a question heading, its answer read as Markdown |
| [`tree [file]`](#tree) | list every block, nested ones too, with its block path |
| [`stats [file...]`](#stats) | count a doc's blocks by type, words, headings, links and reading time |
| [`find <words> [file...]`](#find) | list the blocks whose text holds the words, with file and block path |
| [`search <words> <file or folder...>`](#search) | rank the heading sections of docs by how well they answer the words, with a snippet and #anchor |
| [`which <words> [file or folder...]`](#which) | find a doc by words of its title, an alias or a heading: its path and the best section's #anchor |
| [`related <folder or file...> [--top <n>] [--doc <file>] [--write] [--json]`](#related) | name the docs most like each doc by shared words, tags and links, or write a Related section |
| [`duplicates <folder or file...> [--min-words <n>] [--similarity <n>] [--json]`](#duplicates) | group the paragraphs, list items and callouts copied across docs, word for word or nearly |
| [`vars [file or folder...] [--json]`](#vars) | list the vars portable-doc.json defines, each with its value and how many times the docs use it |
| [`redact <file or folder> [-o <out>] [--check] [--keep <kinds>] [--json]`](#redact) | take out emails, phone numbers, keys and tokens, internal hosts and private blocks before a doc goes out |
| [`index <file or folder...>`](#index) | write the search index of a folder as one JSON file a static site loads, ranked as search ranks |
| [`tasks <file or folder...>`](#tasks) | list the open checklist items across docs, with file, the heading above and block path |
| [`words [file...]`](#words) | list every distinct word in docs with its count and first place, for spell checks |
| [`terms --suggest <file or folder...>`](#terms) | list spellings that disagree across docs, such as e-mail and email, and add the clear winners to lint.terms |
| [`cite <file or folder...>`](#cite) | list the citations across docs: each key with the docs citing it, keys with no reference and references nobody cites |
| [`tags <file or folder...> [--rename <old> <new>] [--remove <tag>]`](#tags) | list the tags across docs with their counts, group near-duplicates, or rename or remove one everywhere |
| [`strings <export or import> <doc> [file]`](#strings) | export a doc's words as XLIFF, PO or CSV for translators, and import the translation back |
| [`translations [folder] [--source <lang>] [--json] [--check]`](#translations) | check a docs folder kept in several languages for missing, incomplete and stale translations |
| [`excerpt [file...]`](#excerpt) | print a doc's first words on one line, for meta descriptions, feeds and search snippets |
| [`meta <file or folder...> --suggest-summary [--sentences <n>] [--write] [--force]`](#meta) | draft each doc's meta.summary from its own most representative sentences, or fill the empty ones |
| [`versions [folder] [--json] [--check]`](#versions) | check docs kept per product version: links that cross versions and pages the newest version lacks |
| [`feed <folder> --base-url <url>`](#feed) | write an Atom feed or a JSON Feed of the dated docs in a folder, newest first |
| [`digest <folder> --since <date> --base-url <url>`](#digest) | write one HTML and plain-text email of the docs published or changed since a date or a git commit |
| [`get <file> <path-or-id>`](#get) | print one block, by its block path or id, as JSON, Markdown, text, HTML or any text format render writes |
| [`section <file> <section>`](#section) | print one heading's section as Markdown, text, JSON or any text format render writes, or swap it for a Markdown file |
| [`append <doc> [--from <file>] [--under <heading>]`](#append) | add Markdown, HTML or text from stdin or a file to a doc, at its end or under a named heading |
| [`set <file> <path-or-id> <key=value>...`](#set) | change fields of one block, by its block path or id, if the doc still validates |
| [`table <file> <id-or-path> <action>`](#table) | sort, transpose, add or remove a column, or drop the empty rows of one table, if the doc still validates |
| [`apply <file> [--ops <ops.json>]`](#apply) | apply a list of edit ops to a doc, the ops MCP apply_ops takes, all or nothing |
| [`types [type]`](#types) | list the block types, or show one type's fields |
| [`schema [--config] [-o file]`](#schema) | print a JSON Schema for a whole doc, for editor autocompletion |
| [`links [file...]`](#links) | list every link in a doc with its words and block path |
| [`graph <folder or file...>`](#graph) | map which docs link to which, with backlinks and orphans |
| [`images [file...]`](#images) | list every image in docs; name missing files, read and fill in width and height |
| [`relink <old> <new> [file...] [--write]`](#relink) | rewrite one address to another across docs, for a moved page or image |
| [`rename <old.json> [<new.json>] [--title <title>] [--root <folder>] [--dry-run]`](#rename) | move or retitle a doc and rewrite every link to it across the folder |
| [`replace <old> <new> [file...] [--write] [--ignore-case] [--type <type>]`](#replace) | rewrite a word or phrase in the text of docs, leaving ids and addresses alone |
| [`lint [file...]`](#lint) | list what a valid doc does that readers suffer from |
| [`accessibility <file or folder...> [--min <score>] [--json]`](#accessibility) | score each doc from 0 to 100 for readers on screen readers and keyboards, with the fixes that help most |
| [`tui-surface [file] [--json]`](#tui-surface) | check reading order and terminal widths for the TUI surface |
| [`email-audit [file] [--json]`](#email-audit) | check a doc before adapting it to email |
| [`web-audit [file] [--json]`](#web-audit) | check reading order, media and responsive fit for the Web surface |
| [`preflight [folder] [--json] [--skip area[,area]]`](#preflight) | run the release checks a docs team needs before publishing and print pass or fail per area |
| [`check <file...>`](#check) | run validate, lint, links --check and size budgets over docs with one exit code |
| [`approve <file> --by <name> [--note <text>] [--date <date>] [--status]`](#approvals) | record who approved a doc's exact text, or list docs as approved, stale or unapproved |
| [`report <folder or file...>`](#report) | write one HTML page of a docs folder's problems, sizes, links and orphans |
| [`inventory <folder or file...> [-o <file>] [--format csv or json] [--columns <list>]`](#inventory) | write a spreadsheet of every doc: size, links, owner, tags, last change and problems, as CSV or JSON |
| [`badge <folder or file...> --metric <name> [-o <file>] [--label <text>] [--ok <n>] [--warn <n>]`](#badge) | write small SVG badges of a docs folder's docs, words, problems, dead links or accessibility for a README |
| [`watch [folder]`](#watch) | run check over a folder, then recheck each doc as it is saved |
| [`lock <file>#<anchor or /blocks/n> [--section] [--reason <text>] [--date <date>] [--list]`](#lock) | lock a block or a whole section so its approved text cannot change silently, or list the locked blocks |
| [`unlock <file>#<anchor or /blocks/n> [--section]`](#unlock) | clear the lock and its reason from a block or a whole section |
| [`lsp [--stdio]`](#lsp) | a language server: validate and lint problems, quick fixes, completion, an outline and #anchor renames in any editor |
| [`upgrade [file...] [--write] [--check] [--names]`](#upgrade) | move fields stored under old names to their current names |
| [`ids [file...] [-o out] [--check] [--write]`](#ids) | give every block without an id a stable one, or list those blocks |
| [`split [file] -o <folder> [--level n]`](#split) | write one doc per top-level heading into a folder |
| [`move-section <from.json> <section> <to.json>`](#move-section) | move one heading's section into another doc and rewrite every #link to it |
| [`merge <file> <file>... [-o file] [--by-tag tag] [--all-tags]`](#merge) | join docs into one, renaming block ids that would clash |
| [`merge-file <base> <ours> <theirs> [-o file]`](#merge-file) | merge two edits of one doc by block, as a git merge driver |
| [`hook <action> [--append] [--check] [--format] [--pre-push] [--new-only] [--merge-driver]`](#hook) | add, remove or report a git pre-commit or pre-push hook that refuses an invalid doc |
| [`completion <shell>`](#completion) | print a shell completion script for bash, zsh, fish or PowerShell |

## Validate

```console
$ npx portable-doc validate notes.json broken.json
notes.json: ok
broken.json: unknown_block_type at /blocks/1/type: "nope" is not a PortableDoc block type
broken.json: value_not_allowed at /blocks/2/level: 9 is above 6
```

A folder stands for every `.json` file under it, sorted, skipping dot
folders, `node_modules` and symlinked folders, so a CI step needs no glob:

```console
$ npx portable-doc validate content/
content/notes.json: ok
content/posts/draft.json: ok
```

A folder with no `.json` file in it is a usage error (exit 2).

One line per error: `file: code at /path: message`. The codes and their rules
are in [`CODES.md`](../validate/CODES.md). A doc lists at most
`MAX_ERRORS` (1,000) errors, then one line `file: N more errors, not listed`.
`--json` prints `{ ok, files: [{ file, ok, errors | error, more }] }` for
scripts, with `more` only when errors were left out. A file that cannot be
loaded has `error: { kind, message, line, column }`: `kind` is `"read"` for
a file that cannot be read or `"json"` for bad JSON, and `line` and `column`
are there only for bad JSON whose place is known.

`--github` prints each error as a GitHub Actions annotation, so a pull
request shows it on the file. A file that cannot be loaded gets one annotation,
with its line and column when known; a valid doc prints `file: ok`. In the
message `%`, CR and LF are escaped, and in `file` and `title` also `:`
and `,`, as GitHub's workflow commands ask. It cannot be given with `--json`.

```console
$ npx portable-doc validate --github content/
content/notes.json: ok
::error file=content/broken.json,title=unknown_block_type::/blocks/1/type: "nope" is not a PortableDoc block type
```

`--summary` ends a run with the size of the problem: how many docs were
checked and how they fared, then one line per error code, the code met most
often first, with how many errors and in how many docs. The codes count the
listed errors only. `--json` adds `summary: { docs, valid, invalid,
unreadable, codes: [{ code, errors, docs }] }`; `--github` prints it as one
`::notice` line, its parts joined by `; `. Exit codes do not change.

```console
$ npx portable-doc validate --summary content/
content/broken.json: unknown_block_type at /blocks/1/type: "nope" is not a PortableDoc block type
content/notes.json: ok
2 docs: 1 valid, 1 invalid, 0 unreadable
unknown_block_type 1 in 1 doc
```

`--quiet` leaves out the `file: ok` lines, and valid docs in `--json`'s
`files`, so a CI log over a big folder shows only the docs that fail.
`--max-errors N` (1 to 1000) lists at most N errors per doc, then the
`file: N more errors, not listed` line; in `--json` it cuts `errors` and sets
`more`. Both go with `--github` and `--summary`, and exit codes do not change.

```console
$ npx portable-doc validate --quiet content/
content/broken.json: unknown_block_type at /blocks/1/type: "nope" is not a PortableDoc block type
```

Exit codes, the same for `explain`:

| Exit | When |
|---|---|
| 0 | every doc is valid |
| 1 | some doc is invalid |
| 2 | a usage error, a file that cannot be read, or bad JSON (with its line and column) |

`--staged` checks what git will commit: each added, copied, modified or
renamed `.json` file in the index, read from the index, not the working tree,
named by its path from the current folder, as a plain `validate` names it.
Files given after `--` are git pathspecs. Nothing staged prints nothing and
exits 0; outside a git checkout it exits 2. As a pre-commit hook:

```console
$ npx portable-doc validate --staged -- 'docs/*.json'
docs/notes.json: ok
```

`--since <ref>` does the same for a pull request: each added, copied,
modified or renamed `.json` file between the merge base of `<ref>` and
`HEAD`, uncommitted edits included, read from the working tree and named
from the current folder. Files given after `--` are git pathspecs. Nothing
changed prints nothing and exits 0; an unknown ref, or a folder outside a
git checkout, exits 2. It cannot be given with `--staged`. In a CI step:

```console
$ npx portable-doc validate --github --since origin/main -- 'docs/*.json'
docs/notes.json: ok
```

## Init

```console
$ npx portable-doc init
config: wrote portable-doc.json
hook: wrote .git/hooks/pre-commit
schema: wrote portable-doc.schema.json
editor: wrote .vscode/settings.json
doc: wrote docs/index.json
```

Sets a repo up in one step: a `portable-doc.json` with the default lint,
exclude and format choices (see [A config file](#a-config-file)); the
pre-commit hook `hook install --check` writes (see [Hook](#hook)); the
schema `portable-doc schema` prints, as `portable-doc.schema.json`, and a
`json.schemas` entry in `.vscode/settings.json` mapping every `.json` file
under the docs folder to it; and a starter doc, `index.json`, as `new`
writes, when the docs folder is missing or empty. `--docs <folder>` names the
docs folder (default `docs`); a folder argument sets up that folder instead of
the working one.

Each step prints what it wrote, or why it skipped: a second run skips every
one. Nothing is overwritten without `--yes`, which rewrites
`portable-doc.json` and the schema file and adds our lines to the end of a
pre-commit hook that is not ours. An existing `.vscode/settings.json` keeps
its other keys; one that is not plain JSON (VS Code also reads comments) is
refused, saying so on stderr, and `init` exits 1. Outside git the hook step
skips. `--no-hook` and `--no-editor` leave those steps out; `--json`
prints `{ steps: [{ step, file, done, why }] }`.

`--profile <name>` starts the repo with a ready set of checks: the
profile's keys are merged under the ones a `portable-doc.json` there
already has, which are kept (`--force` lets the profile's win), the result
is checked by the config reader before it is written, and `init` then prints
each key the profile sets and what it does. `relaxed` is the defaults above,
every lint rule a warning. `strict` makes heading-jump, image-alt,
link-words and table-head errors, holds headings to sentence case
(heading-case, a warning) and long-sentence as a warning, sets a budget of 800
words a top-level section, and writes the pre-commit hook in its
`--new-only` form, refusing only the problems a commit adds; dead links fail
`check` as errors under both. A path names a team's own profile, a
`portable-doc.json` the config reader takes; an unknown key in it is a usage
error naming the key. `--json` then adds `profile: { name, keys: [{ key,
value, does }] }`.

`--template <name>` starts a docs repo from a working shape in place of the
starter doc: `docs-site` writes `guides/`, `reference/` and `faq/` under the
docs folder, an `index.json` whose cards link a guide with steps, a glossary
and an FAQ; `handbook` and `api-reference` do the same for a team handbook
and an API reference (with an `api-endpoint` doc). `portable-doc.json` gets
the strict profile and site settings (`index` and `root`), and
`package.json` `docs:check` and `docs:publish` scripts. `--set NAME=VALUE`
fills each `{{NAME}}` in the docs; `project` defaults to the folder's name.
No prompt is asked, an existing file is kept without `--yes`, and the result
passes `check`. An unknown name lists the templates.

## Doctor

```console
$ npx portable-doc doctor
node: ok, v22.12.0, portable-doc needs >=22
config: no portable-doc.json in the folder or above it; fix: npx portable-doc init
hook: not installed: .git/hooks/pre-commit; fix: npx portable-doc hook install
editor: ok, no .vscode folder, nothing to check
react: ok, @portable-doc/react is built
docs: ok, 12 docs in docs, none fails validate
```

Checks a repo's setup in one run, one line per check: `ok`, or the problem
and the command that fixes it; without `--fix` it writes nothing. The checks are listed in
`portable-doc doctor --help`. A bad `portable-doc.json` is shown with the
config reader's own message (see [A config file](#a-config-file)); the hook is
judged as `hook status` judges it (see [Hook](#hook)). Most fixes are
`portable-doc init` (see [Init](#init)), which writes only what is missing.
The docs count looks at no more than 10,000 files, so a huge repo stays fast.
`--docs <folder>` names the docs folder (default `docs`); `--json` prints
`{ checks: [{ name, ok, detail, fix }] }`. Exit 0 when every check passes, 1
when any fails.

`--fix` repairs what the checks find, each by the code of the command that
owns it, and prints one line a step: `wrote`, `skipped` (and why) or
`refused`. A missing `portable-doc.json` gets init's default one, a missing
hook what `hook install --check` writes, a missing editor setting init's
`json.schemas` entry and schema file, an empty docs folder init's starter
doc, a missing baseline `check --write-baseline` to the configured file, and
a missing templates or journal folder is made. An unknown key in
`portable-doc.json` is never removed: the step is refused, naming the closest
known key. A pre-commit hook not ours, or a baseline file that is not one, is
refused without `--yes`. `--dry-run` prints the steps and writes nothing;
`--only <step>` runs one of them. With `--json` the output also holds
`steps: [{ step, file, done, why }]`, and the checks are as they are after
the repairs. Exit 1 when a step was refused.

## New

```console
$ npx portable-doc new my-doc.json --title "My doc"
```

Writes a small doc to start from: `{ "title", "blocks" }` with a heading, a
paragraph, a list and a callout. It passes `validate`. With no file, or `-`,
it prints the doc. It refuses a file that exists, naming it and exiting 2, unless
`--force` is given.

```console
$ npx portable-doc new notes.json --template meeting --title "Weekly"
```

`--template` writes a starter shaped for the job instead: `guide` (intro,
contents, two sections with steps and a code block), `changelog` (a heading per
version with added and fixed lists) or `meeting` (date, attendees, agenda,
decisions and actions to check off). `--template list` prints the names. An
unknown name exits 2 with the closest one.

```console
$ npx portable-doc new notes.json --template templates/meeting.json --title "Weekly sync"
```

A `--template` value ending `.json` or holding a `/` is a template file a
team keeps itself: a doc whose strings may hold `{{title}}` and `{{date}}`
(today, `YYYY-MM-DD`), each filled. The filled doc must pass `validate`, or
the first error is printed, nothing is written and it exits 2; so does a file
that cannot be read.

```console
$ npx portable-doc new failover.json --template runbook --title "DB failover"
```

A team with page shapes of its own (a runbook, an RFC, a postmortem) keeps
them in one folder and names it in `portable-doc.json`, from that file's
folder: `{ "templates": "templates" }`. Then `--template runbook` uses
`templates/runbook.json`, filled and checked as a template file is; a team's
name wins over a built-in one. `--list` prints every name with where it
comes from, its file or `built-in`, and its `meta.description` or first
heading. An unknown name exits 2 with the closest one, a team's own too. A
folder that cannot be read or holds over 200 templates, or a template over 32
MiB, exits 2 naming it.

A team or file template may ask for any `{{name}}`, such as `{{service}}`
or `{{owner}}`; `--set name=value`, once per name, fills each:
`--template runbook --set service=billing --set owner=ada`. A value is
put in as text, never read as JSON or Markdown, and `--set` wins over
`--title` and today's date. A name no `--set` fills is a usage error naming
each one and the template, and nothing is written, unless
`--keep-placeholders` leaves them in. `--list` shows the names each team
template needs (`set: owner, service`). `--set` also fills a `--like`
doc's `{{name}}`s, such as one kept by `--keep-text`. The filled doc must
pass `validate`.

```console
$ npx portable-doc new release-2.json --from release-1.json --title "Release 2"
```

`--from` starts from an existing doc's shape instead: each of its headings,
nested ones too, in order, with its level and text but not its id, and under
each one paragraph, `Write this section.`. The title is the source's unless
`--title` is given; meta is not copied. The result passes `validate`. A
source with no headings exits 2 and says so; `--from` with `--template` is
a usage error.

```console
$ npx portable-doc new release-2.json --like release-1.json --title "Release 2"
```

`--like` starts from a page shape a team writes again and again (a runbook,
an RFC, a release note) with no template to keep: each of the source's
headings at its level with its text, each `toc` block, and each callout and
checklist with placeholder words (`Write this note.`, one open `Write this
step.` per item). Every other block is left out, and every block gets a new
id, headings a slug of their text as `ids` gives. The title is the source's
unless `--title` is given, which also replaces a heading reading the
source's title. `--keep-text` keeps paragraphs, and callout and checklist
words, as a starting point. The result passes `validate`, and its
placeholders are words, so `lint` finds no empty paragraph. A source with no
headings exits 2; `--like` with `--from` or `--template` is a usage error.

A team's best runbook or RFC becomes its next template with
`--save-template rfc --from docs/rfc-12.json`: it writes `rfc.json` into the
templates folder `portable-doc.json` names (a usage error when none is set),
for `--template rfc`. Each heading keeps its words; every other block keeps its
type, its words replaced by a hint (`[Write the problem here]` under a
Problem heading when `meta.lang` is `en`, else nothing) unless
`--keep-words`; links to other docs stay. Block ids, `meta.date`,
`meta.author` and checklist ticks go. `--placeholders title,owner` writes
`{{title}}` and `{{owner}}` where the doc's title and `meta.owner` appear in
the title, meta and headings, for `--set` to fill. It prints one line of what
was kept and removed, and refuses a template that exists unless `--force`.

A plan kept as an indented outline in a note or a ticket becomes a doc with
`--outline plan.txt` (`-` reads stdin): each line a heading whose level is its
indent, two spaces or one tab a level, the first level `--level` (default 2);
a `- ` or `* ` line an item of one list under the heading above it; and under
each heading with no items an empty paragraph to write in, or with `--hints` a
`[Write about <heading>]` hint. The first line is the title unless `--title` is
given. `--ids` gives each heading an id from its words, as `ids` does. An indent
that jumps a level is kept and noted on stderr as `heading-jump`, lint's rule.
The doc must pass `validate` and is written as `new` writes, refusing a file
that exists. An outline over 5,000 lines or 1 MB, an empty one, or a heading
indented past h6 exits 2.

```console
$ npx portable-doc new --daily --date 2026-12-03
journal/2026-12-03.json
```

`--daily` writes the day's note for a stand-up or a work log:
`YYYY-MM-DD.json` in the journal folder, the one `portable-doc.json`'s
`"journal"` names from its folder, or `--dir`, else `journal`, made when
missing. The day is `--date`, else today in local time. The note comes from
`daily.json` in the templates folder, filled as a team template is, else a
built-in one with Notes and Tasks headings; its title is `--title` with
`{{date}}` and `{{weekday}}` filled (`--title "{{weekday}} {{date}}"`), else
the date. It links the latest earlier note in the folder under its first
heading, and copies that note's open checklist items (as `tasks` reads them)
under its Tasks heading after a `Carried from` line; `--no-carry` copies none,
and a previous note that cannot be read exits 2. It prints the note's path. A
note for that day that exists is never overwritten: its path is printed and
it exits 0.

## Config

```console
$ npx portable-doc config
lint.severity.heading-jump = "error"  (profile:strict)
...
lint.headingCase = "title"  (shared/docs.json)
...
$ npx portable-doc config --key lint.severity.long-paragraph
lint.severity.long-paragraph = "error"  (portable-doc.json)
$ npx portable-doc config --check
portable-doc.json is valid
$ npx portable-doc config --validate
portable-doc.json:2:3: unknown key "lnit"; the keys: lint, exclude, ...; did you mean "lint"?
...
```

When a rule seems on or off for no reason, `config` says what set it: every
setting the nearest `portable-doc.json` gives the folder (or a doc's folder),
`extends` merged in, as `key = value  (source)`, the source being that file, a shared file it
extends, `profile:strict`, `profile:relaxed` or `default`. `--json` prints
`{ file, settings: [{ key, value, source }] }`; `--key` prints one setting and
exits 1 when it is unset. With no `portable-doc.json` it prints the defaults
after a note; a file its reader refuses exits 2. `--check` only reads the file
and its `extends` chain, and exits 1 with the reader's message, such as an
unknown key, when it refuses it. `--validate` lists every problem of the file and the files its
`extends` chain reaches, one `file:line:column: message` each with the closest known key, and exits 1
with any: unknown keys, wrong types and values, unknown rules, missing paths and globs that never match.
`--json` prints `{ file, valid, problems: [{ file, line, column, key, message, near }] }`. Other commands
still stop at the first problem.

## Format

```console
$ npx portable-doc format --check content/
content/notes.json: not formatted
  line 1: has {"title":"Notes","blocks":[]} (no final newline), want {
$ npx portable-doc format content/ --write
content/notes.json: formatted
$ npx portable-doc format --check content/
```

Lays a doc's JSON out one way: two-space indent, a final newline and keys in
the order the file has them. A file saved with Windows line endings (CRLF) or a
byte order mark keeps them, so format never flips a whole file. With no flag it
prints the one doc to stdout. `--write` rewrites each file that is not laid out that way and
names it; `--check` names each such file and changes nothing, so a CI step
fails on a doc someone saved by hand, and shows the first line that differs, as
the file has it and as format would write it (cut to 80 characters). A folder
stands for every `.json` file under it, as `validate` reads it. `--write` and
`--check` together are a usage error, and so is `--write` on stdin. Format
changes only the layout, never a value: a file with a key repeated in one
object, or a number JSON cannot keep exactly (such as an integer past 2^53), is
refused with its line and column and left as it is.

`--canonical` also orders keys, so a diff shows changes and not moves: each
block's `type` and `id` come first, then its other keys in their order, nested
blocks too (inline nodes are left as they are), and the envelope's `title`,
`meta` and `blocks` come first. Only key order changes, never a value. With
`--check` it names each file whose keys are not in that order.

`--lines` writes each top-level block as one line of compact JSON inside the
`blocks` array, and each other envelope key, such as `title` and `meta`, as
one line, so a git diff shows one changed line per edited block. The JSON
parses to the same value. `--check --lines` and `--write --lines` check or
write that layout, and `--canonical` still orders the keys first.

`--indent 4` or `--indent tab` lays the JSON out with four spaces or a tab per
level instead of two (`--indent 2`, the default), so a repo whose JSON style is
four spaces can run `format --check --indent 4` in CI; `--write` writes that
indentation. With `--lines` each block stays one line and only the wrapper is
indented. Any other value is a usage error.

`--headings <n>` evens out the outline of docs gathered from many sources:
in each doc it shifts every heading by the same amount, so the doc's highest
heading sits at level `n` (1 to 6; `2` when the doc's title is its h1), a
level past 6 staying 6, then closes any jump the way `lint --fix` closes
`heading-jump`. Ids, text and order are kept. `--check --headings 2` names
each doc whose levels would change, with each heading's path and its old and
new level, and exits 1; `--write --headings 2` rewrites those docs and lists
the same lines under each name.

```console
$ npx portable-doc format --check --headings 2 content/
content/imported.json: headings would change
  /blocks/0: h3 -> h2
  /blocks/4: h4 -> h3
```

`--sort-sections <n>` keeps glossaries, references and FAQ pages in
alphabetical order: within each parent section it puts the top-level sections
at heading level `n` (1 to 6) in order by their heading's words, compared in
the doc's `meta.lang` (`en` when it has none), numbers by value and case
ignored, so `nb` puts æ, ø and å after z. Each section moves with every block
and subsection under it; blocks before a parent's first such heading stay
first. Blocks are moved, never changed, so ids and anchors, and links to them,
keep working. A doc with `meta.sortSections` set to a level is sorted on every
`format` run without the flag, so `format --check` in CI fails when someone
adds an entry at the end. `--check` names each doc whose sections would move,
with each moved heading's old and new path (such as `/blocks/7 -> /blocks/1: apple`),
and exits 1; `--write` sorts the doc and lists the same lines under its name.

`--renumber-notes` tidies footnotes after edits moved or removed text: it
numbers each doc's notes by the order of their first `[n]` marker in reading
order, so the text reads `[1]`, `[2]`, `[3]` again, rewrites every marker
and puts the notes in that order (a note cited twice keeps one number), the
same renumbering the lsp's Add footnote here does. Each note no marker cites is
removed and named on stderr. A note's content, marks and id are kept, and a
marker with no note stays as written. A doc with `meta.renumberNotes` true is
renumbered on every `format` run without the flag. `--check` names each doc
whose notes would change, with each marker's old and new number, and exits 1.

```console
$ npx portable-doc format --check --renumber-notes content/
content/essay.json: notes would be renumbered
  [3] -> [1]
  [1] -> [2]
  [5] -> [3]
  note 2 removed, as no marker cites it: An early draft.
  note 4 removed, as no marker cites it: See above.
```

`--staged` and `--since <ref>` take only the docs that changed, picked as
`validate --staged` and `validate --since` pick them, with `--check` or
`--write`; the files given after `--` are git pathspecs, and nothing changed
prints nothing and exits 0. `--check --staged` reads each staged doc from the
git index, so it checks what the commit will hold; `--write --staged`
rewrites the file in the working tree and says to `git add` it again. `hook
install --format` puts `format --check --staged` in the pre-commit hook.

```console
$ npx portable-doc format --check --staged
docs/notes.json: not formatted
  line 1: has {"title":"Notes","blocks":[]} (no final newline), want {
$ npx portable-doc format --write --staged
docs/notes.json: formatted; git add it to commit the change
```

| Exit | When |
|---|---|
| 0 | done; with `--check`, every file is laid out |
| 1 | with `--check`, some file is not, or with `--headings` its headings would change, or with `--sort-sections` its sections would move, or with `--renumber-notes` its notes would change |
| 2 | a usage error, a `meta.sortSections` that is not 1 to 6, a file that cannot be read or written, bad JSON (with its line and column), a repeated key or inexact number, `--staged` or `--since` outside a git checkout, or an unknown `--since` ref |

## Explain

```console
$ npx portable-doc explain broken.json
broken.json: 2 errors

1. unknown_block_type at /blocks/1/type, in the nope block at /blocks/1
   "nope" is not a PortableDoc block type.
   Refused when a block's type is not in the schema's type enum.
...
```

Each error gets the block it sits in, the validator's message and the rule it
breaks, from the "Refused when" column of `CODES.md`. `--json` adds
`explanation` and `refusedWhen` to each error; the doc's text in them is
escaped once, by JSON itself. `--github` puts each explanation in a GitHub
Actions annotation, titled with its code, as `validate --github` does.
`--markdown` prints one report to post on a pull request: a `## file`
section per invalid doc with its errors as a numbered list, then a line counting
the valid and invalid docs; with no errors it prints "Every doc is valid."
`--summary` ends the run with the doc counts and the errors per code, as
`validate --summary` does; after `--markdown` they come as a bulleted list. `--quiet` and `--max-errors N` work as they do for `validate`.

## Codes

```console
$ npx portable-doc codes duplicate_block_id
duplicate_block_id
  Refused when two blocks in the tree share a non-empty id; a whitespace-only id such as " " counts.
  Example:  {"blocks":[{"id":"intro","type":"paragraph","content":[{"type":"text","value":"First."}]},{"id":"intro","type":"paragraph","content":[{"type":"text","value":"Second."}]}]}
  Gives:    duplicate_block_id at /blocks/1/id: id "intro" is already used at /blocks/0/id
  Fix:      Give the later block its own id, or remove its id and run portable-doc ids to give it a stable one.
```

With no code, every reason code `validate` and `explain` give, each with
what it means: the "Refused when" words `explain` prints, from `CODES.md`.
With a code, the same meaning, a small doc that gets the code, the error
`validate` gives that doc, and the fix. It works offline. `--json` prints
the same for scripts. `--example` with a code prints only its example doc,
so `portable-doc codes duplicate_block_id --example | portable-doc explain -`
shows the error live. `--markdown` prints the list as a Markdown table, each
code linked to its section on `codes.html`, to paste into a wiki or a PR
comment. `--find <words>` lists only the codes whose name or meaning holds
all the words, in any case, name matches first, so `codes --find "too deep"`
finds a code by the words of its message; none found exits 1. An unknown
code exits 2 and names the closest one.

## Render

```console
$ npx portable-doc render notes.json --format markdown -o notes.md
$ cat notes.json | npx portable-doc render --format text
```

A folder renders whole: `render content/ -o site/ --format html --standalone`
writes one file per `.json` doc under `content/` to `site/`, at the same
relative path with the format's ending (`.html`, `.md`, `.txt`, ...), and
says `wrote <file>` for each. `-o` names a folder outside the input (made if
missing); an invalid doc is listed and skipped, with exit 1, unless `--force`.

- `--format markdown` (the default) and `--format text` use `@portable-doc/text`.
- `--format html` prints the React renderer's markup inside
  `<div class="bp-paper-surface">`, with field and embed blocks on. Style it
  with `@portable-doc/react/paper-surface.css`. It loads the built package, so
  run `npm run react:build` once first; without it, or without `react`
  installed, the command exits 2 and says what to run.
- `--format email` prints the doc as the body of an email: one 600px column,
  every element styled inline (no stylesheet or class for a mail app to drop),
  the style strings of `goldens/email.html`. A link keeps only an http, https
  or mailto address, an image only http or https. `-o` and `--section` work
  as for html.
- `--format latex` prints the doc as a LaTeX article (`pdflatex` builds it):
  headings as `\section` to `\paragraph`, lists as itemize and enumerate
  (a start kept, a checklist with boxes), tables as tabular with booktabs rules
  and each column's align, code as lstlisting in a language listings knows,
  else verbatim, equations as their TeX as written, links as `\href`, images
  as `\includegraphics` with the alt as a comment, a callout framed with its
  label in bold, and each `[n]` marker as its footnote. A block with no LaTeX
  form is its plain text. Every special character is escaped outside math and
  verbatim. An equation is written as math only when every command in it is a
  math command (amsmath and amssymb symbols, `\frac`, `\left`, `\text`, ...)
  and it holds no `$`, `%`, `#` or `^^`; any other, such as `\input{/etc/passwd}`
  or `\UseName{input}{x}`, is written as escaped text with a notice. An image is
  included from a web address or a path inside the doc's folder only.
  **Building a doc you did not write:** run `pdflatex -no-shell-escape` (never
  lualatex, whose Lua reads any file) with `openin_any=p` and `openout_any=p`
  set in the environment (TeX Live's default is `openin_any=a`, any file; `p`
  only refuses absolute and parent paths), in an empty folder
  holding only the .tex and its images. `-o` and `--section` work as for html.
- `--format confluence` prints the doc as Confluence storage format, the
  XHTML a Confluence page body is saved as: headings h1 to h6, lists (a start
  kept), checklists as Confluence tasks, tables with a header row, code as the
  code macro in a language Confluence names (else none), equations as code in
  latex, callouts as the info, tip, note (a warning) or warning (danger) macro
  with their title, expandables as the expand macro, and images by address. A
  block with no storage form is its plain text. Paste it in the storage format
  editor or send it as a page body. `-o` and `--section` work as for html.
- `--format slack-blocks` prints the doc as Slack Block Kit messages, the JSON
  `{ "messages": [{ "blocks": [...] }] }` for a Slack app or bot to send:
  h1 and h2 as header blocks, paragraphs, lists, quotes, code and tables as
  mrkdwn sections, dividers, http and https images as image blocks with their
  alt, callouts as a context block of the tone's emoji and title over a
  section, footnotes as a context block at the end. Each message holds at most
  50 blocks and each section 3000 characters, split between lines and never
  inside a code fence. Nothing is sent. `-o` and `--section` work as for html.
- `--format chunks` prints the doc as JSON lines for a search or embedding
  index, one object a section: each heading and the blocks after it up to the
  next heading of the same or a higher level, as `--section` cuts it, and the
  text before the first heading with an empty path. Each holds `path` (the
  heading texts from the top), `anchor` (as `--heading-ids` writes it),
  `level`, `text` (its plain text as `--format text` writes it, code
  kept), `words` and `links` (its addresses). A section over
  `--max-words` (400 unless given) is split between blocks into parts, each
  with `part` and `of`. Every string is JSON-escaped, so a line is one
  chunk. Nothing is fetched. `-o` and `--section` work as for html.
- `--format man` prints the doc as a roff man page for `man`: a `.TH` header
  with `--name` (else the title) upper-cased, `--man-section` (1 unless
  given), meta.date and meta.version; NAME from the first h1 (else the title)
  with the first paragraph as its description; h1 and h2 as sections, h3 down
  as subsections; lists, nested; code as examples; tables through tbl. Text is
  escaped, a line opening with . or ' too. Install it as `tool.1` in a
  `man1` folder. `-o` and `--section` work as for html.
- `--format wikitext` prints the doc as MediaWiki markup to paste in a
  company wiki's editor: the title as a bold lead line (none when the first
  heading says it), `= headings =` by level, `''italic''` and
  `'''bold'''`, web links, `[[#anchor|words]]`, a relative .json link as
  `[[Page|words]]`, `*` and `#` lists, wikitable tables, code in
  `<syntaxhighlight>`, callouts as a div with a bold label, images as
  `[[File:…|thumb]]`, footnotes as `<ref>`, `<math>` and `----`. Text the
  wiki would read as markup is wrapped in `<nowiki>`. `-o` and `--section`
  work as for html.
- `--format rst` prints the doc as reStructuredText for Sphinx: the title
  over- and underlined (none when the first heading says it), headings
  underlined with = - ~ ^ " by level after a `.. _id:` label, bold, italic
  and code, anonymous links, `:ref:` for a heading's anchor, `*` and `#.`
  lists, `.. code-block::`, `.. list-table::`, `.. note::` and the other
  admonitions for callouts, `.. image::` and `.. figure::`, auto-numbered
  footnotes at the end, `.. math::` and `:math:`, and `----`. Text rst would
  read as markup gets a backslash. `-o` and `--section` work as for html.
- `--format org` prints the doc as an Emacs Org file: `#+TITLE`,
  `#+LANGUAGE`, `#+AUTHOR` and `#+DATE`, `*` headings with a
  `:CUSTOM_ID:` for an id, `[[url][words]]` links, `-` and `1.` lists with
  `[ ]` and `[X]` boxes, `#+BEGIN_SRC` code with Org's comma escapes,
  tables with a rule under the head, callouts as `#+BEGIN_NOTE`, `TIP` or
  `WARNING`, `[[file:x.png]]` images with a caption, `[fn:n]` notes and
  `\[…\]` equations. Text Org would read as markup gets a zero-width space.
  `-o` and `--section` work as for html.
- `--format asciidoc` prints the doc as AsciiDoc for Asciidoctor and Antora:
  the `= Title`, `:lang:`, `:author:` and `:revdate:`, `==` headings after an
  `[[id]]`, `link:url[words]` and `<<id,words>>` links, `*` and `.` lists by
  level with `[start=N]` and `[x]` boxes, `[source,lang]` code with a longer
  delimiter when the source holds `----`, `|===` tables with a header row,
  callouts as `NOTE:` or a titled `[WARNING]` block, `image::` with a caption,
  `footnote:[…]` notes, `stem:[…]` and `[stem]` equations, and `'''`. Text
  AsciiDoc would read as markup gets a backslash, or `{empty}` at a line start.
  `-o` and `--section` work as for html.
- `--format docbook` prints the doc as a DocBook 5 article for DocBook XSL,
  Oxygen and publishing pipelines: `xml:lang` and an `<info>` title,
  headings as nested `<section>`s with their id as `xml:id`, `<link>`s,
  `<itemizedlist>` and `<orderedlist>` (checklists with a role),
  `<informaltable>` with a `<thead>`, `<programlisting>`, callouts as
  `<note>`, `<tip>`, `<warning>` and the other admonitions with a
  `<title>`, `<figure>` and `<mediaobject>` images, `<footnote>`s at their
  markers and `<equation>`s of the TeX. Every piece of text is XML-escaped.
  `-o` and `--section` work as for html.
- `--format opml` prints the doc as an OPML 2.0 outline for Workflowy,
  Dynalist, OmniOutliner and other outliners: the title and `meta.date` in
  `<head>`, each heading an `<outline>` holding what is under it, list items
  as nested outlines, checklist items with `_status="checked"` or
  `"unchecked"`, a paragraph under a heading as its `_note`, one link's
  address in `url` with `type="link"`, and code, tables and other blocks as
  an outline of their plain words. Every attribute is XML-escaped. `-o` and
  `--section` work as for html.
- `--format jira` prints the doc as Jira wiki markup to paste into an issue or
  a comment: the title in bold, `h1.` to `h6.` headings, `*bold*`, `_italic_`,
  `{{monospace}}` and `[words|url]` links (a `#anchor` link is its words),
  `*` and `#` lists nested by repeating the marker with `(/)` and `(x)`
  checklist items, `||head||` tables, `{code:lang}` or `{noformat}`, callouts
  as `{info}`, `{tip}`, `{note}` or `{warning}` with their `title=`,
  `!url|alt=…!` images, `----` and the footnotes as a numbered list at the
  end. Text Jira would read as markup gets a backslash. `-o` and `--section`
  work as for html.
- `--format typst` prints the doc as Typst markup for papers and reports, to
  compile with `typst compile`: `#set document` with the title and author and
  `#set text(lang:)`, `=` to `======` headings with `<id>` labels, `*strong*`,
  `_emph_`, raw spans and blocks, `#link` (a `#anchor` link as
  `#link(<id>)`), `-` and `+` lists with ☐ and ☒ boxes, `#table` with a
  `table.header`, maths as `$ … $` from the TeX's common commands (the rest as
  the TeX in quotes), `#figure(image(…))` for an image file beside the doc,
  `#footnote` at each marker and callouts as a stroked `#block`. Text Typst
  would read as markup gets a backslash. `-o` and `--section` work as for html.
- `--format dita` prints the doc as a DITA topic for DITA-OT: an `id` from
  the title, `<title>` and a `<shortdesc>` of the first words, each heading a
  `<section>` (a deeper one inside it a bold `<p>`), `<b>`, `<i>`, `<codeph>`
  and `<xref>` links, `<ul>` and `<ol>` lists, steps as an `<ol>`, `<table>`
  with a `<thead>`, `<codeblock>`, callouts as `<note type>` led by their title
  in `<b>`, `<fig>` and `<image>` with `<alt>`, and footnotes as `<fn>`. Every
  piece of text is XML-escaped. `-o` and `--section` work as for html.
- `--format textile` prints the doc as Textile for Redmine's issues and wikis
  and other Textile wikis: the title in bold, `h1.` to `h6.` headings with
  `(#id)`, `*bold*`, `_italic_`, `-struck-`, `@code@` and `"words":url` links
  (`"words":#id` for a section of the doc), `*` and `#` lists nested by
  repeating the marker with `☐` and `☒` checklist items, `|_. head|` tables,
  `bc.` or `<pre><code class="lang">` code, `bq.` quotes, a callout as its
  label in bold over its body, `!src(alt)!` images, `---` and the footnotes as
  `fn1.` paragraphs at the end. Text Textile would read as markup is a
  character reference. `-o` and `--section` work as for html.
- `--format bbcode` prints the doc as BBCode to paste into phpBB, vBulletin,
  XenForo and game forums: the title and headings as `[size=]` and `[b]` by
  level, `[b]`, `[i]`, `[u]`, `[s]` and `[code]`, `[url=address]words[/url]`
  for http and https links only (any other link is its words and its address
  as text), `[list]` and `[list=1]` with `[*]` items, nested, `[quote]` for
  quotes and callouts (the label in `[b]`), `[code]` blocks, a table as aligned
  text in `[code]`, `[img]` for http and https images only, and the footnotes
  as a numbered list at the end. `--bbcode-flavor steam` writes Steam's
  `[h1]` to `[h3]`, `[strike]`, `[olist]`, `[table]` and `[hr]`. A `[` of the
  text that could open a tag has a zero-width space after it, so no forum reads
  it as a tag. `-o` and `--section` work as for html.
- `--format rtf` prints the doc as Rich Text Format, which WordPad, TextEdit and
  any word processor open: a stylesheet of Normal, heading 1 to 6 (with outline
  levels, so the word processor shows an outline), Quote and Code; the title,
  author and date in the file's info; bold, italic, underline, strike and code
  marks; HYPERLINK fields for safe addresses (a `#` link is its words); lists
  with bullets, numbers or checklist boxes, indented by depth; tables with a
  bold head row; code in a monospace font; a callout as a bordered paragraph
  led by its label in bold; footnotes as real footnotes; and an image as its alt
  text and address, no picture embedded. Every character of the text is
  escaped, so none opens a control word. `-o` and `--section` work as for html.
- `--format ssml` prints the doc as SSML for text-to-speech services (Azure,
  Google, Polly): one `<speak>` with `xml:lang` from `meta.lang`, headings in
  `<emphasis level="strong">` with a pause before and after, paragraphs as `<p>`,
  each list item an `<s>` read with its number, code and tables said as their
  size (a table's head row read), images as their alt text and links as their
  words. Every piece of text is XML-escaped. `-o` and `--section` work as for html.
- `--format mjml` prints the doc as MJML for a newsletter, which mjml or an
  email platform compiles to responsive email: the title as `<mj-title>` and
  the excerpt as `<mj-preview>`, one `<mj-section>` per top-level section,
  headings, paragraphs, lists and quotes as `<mj-text>`, code in a monospace
  font, a callout with a left border in its tone's colour and its label, card
  actions as `<mj-button>`, images as `<mj-image>` with alt and size,
  `<mj-divider>` and `<mj-table>`, and the footnotes as a numbered list at the
  end. Every piece of text is escaped; a link or button keeps only an http,
  https or mailto address, an image an http or https one, any other its words.
  `-o` and `--section` work as for html.
- `--format revealjs` prints the doc as reveal.js slides, cut as slides cuts
  them: a title slide, then a `<section>` per top-level section, each heading
  one level below a vertical slide nested in it. Blocks are HTML, code is
  `<pre><code class="language-x" data-trim>`, and a notes block or a callout
  titled Notes is `<aside class="notes">`, the speaker notes. `--fragments`
  shows list items one at a time; `--standalone` writes a whole page that loads
  reveal.js 5.1.0 from a CDN, else the `<div class="slides">` for your own page.
  Every piece of text is escaped. `-o` and `--section` work as for html.
- `--format docx -o notes.docx` writes a Word file: the doc's title in the
  Title style and headings in Heading 1 to 6, so Word's navigation pane and
  contents work; bullet and numbered lists (nested, each keeping its start);
  tables with the header row repeated on each page; links (http, https and
  mailto only); bold, italic, struck and code text; code blocks in a
  monospace style; and local png, jpeg and gif images packed in at their width
  and height. A web image is its alt text linked to it. A block with no Word
  form of its own is written as its plain text. `-o` is needed (exit 2
  without it), and `--section` works as for html.
- `--format odt -o notes.odt` writes an OpenDocument Text file for
  LibreOffice and other ODF readers: the doc's title in the Title style,
  headings in Heading 1 to 6 at their outline level, bullet, numbered and
  check lists (nested), tables with a header row, links (http, https and
  mailto only), footnotes at their [n] markers, bold, italic, struck and code
  text, quotes and callouts (led by their label in bold) in the Quotations
  style, code blocks in the Code style, and local or data: png, jpeg and gif
  images packed in. A web image is never fetched, and an image outside the
  doc's folder is never read: each is its alt text, named on stderr. Its
  meta.xml holds the doc's title, author and date and no clock, so the same
  doc writes the same bytes. `-o` is needed, and `--section` works as for html.
- `--format ipynb` prints the doc as a Jupyter notebook (nbformat 4.5) that
  opens and runs: each run of prose is a Markdown cell, a heading opening a
  new one; each top-level code block in the notebook's language is a code cell
  with no outputs; code in another language is a fenced Markdown cell and a
  terminal block is fenced in the prose. The language is `--language`, else
  the doc's most common code language, else python; it names the kernelspec
  and language_info, and the doc's title is metadata.title. Cell ids come
  from block ids, else the block's index, so a second export diffs cleanly.
  import reads the notebook back to the same blocks. `-o` and `--section`
  work as for html.
- `--format slides -o talk.html` writes the doc as one offline HTML slide deck:
  each top-level heading starts a slide holding it and the blocks after it up
  to the next; blocks before the first heading make a title slide under the
  doc's title. `--heading-level 3` starts a slide at each heading of level 3 or
  higher instead. `paper-surface.css` and a small script are inline, and a
  Content-Security-Policy runs only that script, by its hash. Previous and
  Next buttons under the slide, arrow keys, space and Page Up and Down move,
  Home and End jump, and the slide number is the address's hash
  (`talk.html#3`), so a link opens that slide; a heading's id
  (`talk.html#prices`) opens the slide holding it. With scripts off every
  slide shows, one after the other. Printing gives one slide per page. A
  slide of more than 150 words is kept whole and named on stderr with its word
  count, to split by hand. `lang` and `dir` come from `meta` as for
  `--standalone`. `-o` and `--section` work as for html.
- `--format pptx -o talk.pptx` writes the same slides as a PowerPoint deck for
  PowerPoint and Keynote: each slide's heading is its title, and its blocks fill
  the body: paragraphs, lists as bullets (a nested list one level in), bold,
  italic and code text, code blocks in a shaded monospace box, tables with a
  header row, callouts in a shaded box led by their label, and local or data:
  png, jpeg and gif images packed in, scaled to fit. A web image is never
  fetched, and an image outside the doc's folder is never read: each is its alt
  text, named on stderr. A section's notes blocks are its speaker notes. The
  file holds no clock, so the same doc writes the same bytes. `-o` is needed,
  and `--section` works as for html.
- `--format gemtext` prints the doc as Gemini gemtext (`.gmi`) for Gemini
  capsules: `#`, `##` and `###` headings (deeper levels as `###`), a paragraph
  one line, each link a `=> address words` line after its paragraph, an image
  `=> src alt`, list items as `*` lines (nested ones flattened, numbered ones
  keeping their number), `>` quotes, code, diagrams and tables in
  preformatted blocks, a callout a `>` line of its label then its body, and
  the footnotes as a list at the end. A line of text that would read as
  gemtext line syntax gets a zero-width space first; only safe addresses are
  written. `-o` and `--section` work as for html.
- `--format marp -o talk.md` writes the doc as a Marp slide deck in Markdown,
  for Marp in VS Code or on the command line: front matter with `marp: true`,
  the doc's title and `paginate: true`; a title slide of the title, author
  and date; then a `---` break before each heading that starts a slide, as
  for `--format slides`. Each slide is the Markdown writer's, so no text of
  the doc becomes a directive. An expandable titled Notes is the speaker
  notes, a slide past 12 list items or 120 words goes on under its heading
  marked (continued), and an image with a width gets `w:N` in its alt text.
- `--format markua -o chapter.md` writes the doc as Markua, the manuscript
  markup Leanpub publishes books from: `#` headings (a level 1 heading is a
  part, `{class: part}`, when `meta.kind` is `book`), `**` `*` `~~` marks and
  links, an image or table with its figure's caption in a `{caption: …}` line,
  code fences with its language and a `{title: …}` line for its file
  name, callouts as `A>` asides for notes and `W>` `T>` `E>` `I>` blurbs for
  warnings, tips, errors and info (`B>` for another tone), `>` quotes, lists
  and `[^n]` footnotes. Doc text Markua would read as markup is escaped.
- `--format html --standalone` writes one whole page instead: a doctype, a
  `<title>` from the doc's `title` or else its file name, and
  `paper-surface.css` inline, light or dark as the reader's system asks. The
  page's `lang` and `dir` come from the doc's `meta.lang` (a language tag,
  else `en`) and `meta.dir` (`ltr`, `rtl` or `auto`). It
  opens offline in any browser:
  `npx portable-doc render notes.json --format html --standalone -o notes.html`.
  With any other format it is a usage error (exit 2). The page's `<head>`
  carries Open Graph and Twitter card tags, so a shared link shows a card:
  `og:title`, `og:description` and `twitter:description` (the
  doc's first 160 characters), `og:type` article, `og:image` and
  `twitter:image` from `meta.image` or else the first image block,
  `og:locale` from `meta.lang`, and `twitter:card`
  `summary_large_image` with an image, else `summary`. `--base-url
  https://example.org/docs/` adds `og:url` (the base and the `-o` file
  name) and makes a relative image src whole; without it such an image is
  left out. A value the doc has not is not written.
  It also holds one `<script type="application/ld+json">` for search
  engines: a TechArticle with the `headline` (the title), `description`
  (`meta.summary`, else `meta.description`, else the excerpt),
  `datePublished` (`meta.date`, else the doc's first commit),
  `dateModified` (`meta.updated`, else `meta.date`, else the footer's
  date), `author` as a Person per `meta.author`, `inLanguage` from
  `meta.lang` and `url` with
  `--base-url`; and a BreadcrumbList from the doc's folder path under the
  portable-doc.json (else the git repo) above it, each folder named by its
  `index.json` doc's title, else its own name. Every value is JSON-escaped
  with `<` as `\u003c`, so doc text cannot close the script; nothing is
  fetched. `--no-structured-data` leaves it out.
- `--standalone --print` makes the page print, or save as PDF, as a
  document; on screen it looks the same. Printed, it opens with a cover page:
  the doc's title, `meta.author` and `meta.date`. Each h1 and h2 starts a
  new page (`--break-level 3` breaks before h3 too, `1` only before h1),
  no table, code block or figure is cut across pages, each page after the
  cover carries the title and the current h2 at its head and "page n of m"
  at its foot, and each web link's address follows its words in brackets.
  `--print-header` and `--print-footer` set those lines from `{title}`,
  `{section}`, `{page}`, `{pages}` and `{date}` (the doc's
  `meta.date`, never today): `--print-footer "{title} - {page}"`. They
  use CSS paged media; a browser without it prints the pages without them.
  The print rules are inline CSS, so the page's Content-Security-Policy is
  unchanged:
  `npx portable-doc render notes.json --format html --standalone --print -o notes.html`.
- `--standalone --search` adds a search box at the top of the page, for a
  long manual or runbook: typing ranks the page's sections as `portable-doc
  search` does and lists up to ten, each with its heading and a snippet; the
  arrow keys move through them, and Enter or a click scrolls to the section
  and marks the words for a moment. The doc's search index, built as
  `portable-doc index` builds it, and the reader are inline, so the page
  needs no server and no network, and its Content-Security-Policy allows the
  one more script by its hash. With scripts off, and in print, the box is
  hidden. Headings get ids, as with `--heading-ids`. An index over 2 MB is
  refused (exit 2), naming its size:
  `npx portable-doc render notes.json --format html --standalone --search -o notes.html`.
- `--standalone --progress` adds a reading-progress bar, a thin line fixed
  at the top of the page (`role="progressbar"` with `aria-valuenow`) that
  fills as the reader scrolls, and an "N min left" note at the top right,
  recounted as the reader passes each section from each top-level section's
  minutes as `stats --sections` counts them. The page holds only those
  sections' heading ids and minutes as a small JSON list; the script stores
  nothing and sends nothing (no cookies, no storage, no network), and its
  Content-Security-Policy allows it by its hash. The bar moves without
  easing under `prefers-reduced-motion`; with scripts off, and in print,
  neither shows. Headings get ids, as with `--heading-ids`. `meta.progress`
  set to `true` in a doc turns it on for that doc:
  `npx portable-doc render notes.json --format html --standalone --progress -o notes.html`.
- `--format html --standalone` on a long doc, over 3,000 words, remembers
  where each reader stopped: as the reader scrolls, at most once a second,
  the id of the last heading passed is kept in that reader's browser storage
  under the page's path. A later visit without a `#` anchor shows a small
  bar, "Continue where you left off:" and that section's heading as a link,
  with a Dismiss button that forgets the place. Only a heading id is stored;
  nothing is sent anywhere, no cookie is set, the inline script holds no doc
  text (it reads the heading off the page) and its Content-Security-Policy
  allows it by its hash. With storage blocked the page works as before; in
  print the bar is hidden. Headings get ids, as with `--heading-ids`.
  `meta.resume` set to `true` turns it on for a shorter doc, `false` off.
- `--format html --standalone` on a doc over 2,000 words adds a "Back to
  top" link fixed at the bottom right and, when the doc has a contents list,
  a "Back to contents" link at the end of each top-level section. Both are
  plain links with no script; where the browser supports scroll-linked CSS
  the fixed link shows once the reader is a screen down, else always.
  Scrolling is smooth only when the reader has not asked for reduced
  motion, and print hides both. `meta.backToTop` set to `false` turns them
  off, `true` on for a shorter doc.
- `--standalone --table-tools` makes reference tables (endpoints, error
  codes, plans) easy to scan: each table with a head row gets header buttons
  that sort its rows by that column, ascending then descending, with
  `aria-sort` set. Numbers sort as numbers, with thousands separators and
  units (`12 MB`, `1.5 s`), ISO and month-name dates as dates, and the rest
  in `meta.lang`'s order; empty cells go last. A table over 10 rows also gets
  a filter box that hides rows without its text and announces how many are
  shown. `meta.tableTools: true` does the same without the flag. A table
  with merged cells is left as it is. One small fixed script, which holds no
  doc text, adds the buttons, so with scripts off the table is unchanged;
  print shows the current order, every row, and no controls:
  `npx portable-doc render notes.json --format html --standalone --table-tools -o notes.html`.
- `--standalone` lets readers enlarge an image the page scales down: one
  whose `width` is over the text column (768 px) becomes a button named
  "Enlarge: " and its alt text, and a click, Enter or Space opens a dialog
  with the image at its natural size (scrollable when larger than the
  screen), its caption and a Close button. Focus moves into the dialog and
  back to the image when it closes, Escape closes it, and the page behind is
  inert. `--image-zoom` does this for every image, sized or not;
  `meta.imageZoom: false` in a doc turns it off. One small fixed script,
  which holds no doc text, uses the image's own `src`, so nothing more is
  fetched; with scripts off and in print the images are plain:
  `npx portable-doc render notes.json --format html --standalone --image-zoom -o notes.html`.
- `--standalone` lets readers read a footnote in place: each `[n]` marker
  whose note is in the notes list becomes a link to that note, and hovering
  over it, focusing it or tapping it shows the note's text in a small
  popover beside the marker (`role="tooltip"`, named by the marker's
  `aria-describedby`), kept inside the window. Escape, moving away or a tap
  elsewhere closes it; a second tap, a click or Enter follows the link to
  the note. One small fixed script, which holds no doc text, copies the
  note from the list when the popover opens, so the list stays at the end
  for print, scripts off and screen readers, and print hides the popover.
  `--no-note-popovers` leaves the markers as plain text.
- `--standalone --notes sidenotes` (or `meta.notes: "sidenotes"` in a doc)
  writes each footnote again after the paragraph holding its marker, in an
  `<aside role="note">` numbered like the marker, for long-form pages that
  read better with notes beside the text. On screens wider than 72em CSS
  places each aside in the right margin beside its paragraph, one that would
  overlap an earlier note pushed below it, and hides the notes list when
  every note has an aside; on narrower screens and in print the asides hide
  and the notes list at the end shows. No script; markers keep linking to
  the list. `--notes end`, the default, writes the list only.
- `--standalone` pages let the reader tick off each step of a steps block
  as done, for long setup guides followed between the page and a terminal:
  each step gets a checkbox named "Mark step N as done", an "N of M done"
  line and a Reset button sit above the steps, and ticked steps are muted.
  The ticks are kept in the reader's own browser, for that page and block,
  and nothing is sent; where storage is blocked they last for the visit.
  One fixed script, which holds no doc text, adds the checkboxes, so with
  scripts off the steps render as before, and print leaves them out.
  `--no-step-checks`, or `meta.stepChecks: false` in a doc, turns it off.
- `--standalone --breadcrumbs` (or `meta.breadcrumbs: true` in a doc) puts
  a trail such as Home › Guides › Setup › Install above the page, so a reader
  landing from search knows where the page sits. It follows the doc's folders
  under its portable-doc.json's folder (else the git repo's): each is named by
  its `index.json` doc's title, else its name title-cased, and links to that
  doc's page (`index.html`, relative) when there is one. The page comes last
  with `aria-current="page"`; the trail is a nav labelled Breadcrumb holding an
  ordered list, and its separators are CSS, so screen readers skip them. A doc
  at the root gets none. `--no-breadcrumbs` turns it off.
- `--standalone --collapsible 2` (or `meta.collapsible: 2` in a doc) folds
  each section at that heading level, 1 to 6, from its heading to the next
  heading at the same level or above, into a `<details>` whose summary is
  the heading, id and all, so long reference pages and FAQs scan at a glance.
  Sections start closed; `--open` starts them open. Expand all and Collapse
  all buttons sit above the first section, and an `#anchor` in the address,
  or a click on a contents or other link to a heading inside a closed
  section, opens it first. One fixed script, which holds no doc text, adds
  the buttons and the opening; with scripts off the sections still open and
  close, and print opens them all.
- `--standalone` pages open with a "Print or save as PDF" button at the top
  right, for readers who do not know the browser prints to PDF: a click
  opens the browser's print dialog, so the page prints with its print rules
  (and `--print`'s cover and page breaks when given). The button's words
  are its name and its printer icon is hidden from screen readers. One fixed
  line of the page's script, which holds no doc text, shows it, so with
  scripts off there is no button; print hides it, and nothing is stored or
  sent. `--no-print-button` leaves it out.
- `--standalone` pages print where their web links go, so a paper or PDF
  copy still tells readers: by default each `http` or `https` link's address
  is printed after its words in small text, wrapping when long.
  `--print-links endnotes` numbers each link with a superscript instead and
  adds a Links list of the numbered addresses, in order, at the end of the
  page; both are print only, hidden on screen. `#` links, and links whose
  words already are the address, get nothing. `--print-links none` prints
  no addresses.
- `--standalone --theme <t>` picks the page's look. Its colours, fonts and
  spacing are CSS custom properties (`--pd-bg`, `--pd-ink`, `--pd-accent`,
  `--pd-code-bg`, `--pd-info-bg`, `--pd-font`, `--pd-measure`, ...), with a
  light and a dark set, and code blocks, callouts, tables and a contents list
  read only those, each text on its background at a contrast of 4.5:1 or
  more. `auto`, the default, follows the reader's light or dark setting;
  `light` and `dark` force one; `print` uses the print rules
  (as `--print` writes them) on screen too. `contrast`, for readers with
  low vision, is black and white with every text at 7:1 or more, links
  underlined, callouts and code bordered rather than tinted and thick focus
  outlines; `auto` turns to it when the reader's system asks for more
  contrast (`prefers-contrast: more`), and under `forced-colors: active`
  both use the system's own colours (`Canvas`, `CanvasText`, `LinkText`)
  with no background images. `--css team.css` inlines a
  stylesheet of your own after the built-in one, so it can set any property;
  it must be inside the doc's folder or the working folder (else exit 2), and
  one holding `</style>` is refused (exit 2), since a page cannot hold it.
  With `--template`, both go into `{{themeCss}}`.
- `--standalone` pages end with a footer, a `contentinfo` landmark kept
  whole in print: "Last updated" and the day the doc last changed
  (`meta.updated` when set, else its last git commit, else its file's time),
  written in `meta.lang`'s words in UTC, so a commit gives the same page
  anywhere. When `portable-doc.json` has `editUrl`, an http or https address
  holding `{path}` such as `"https://forge.example.com/edit/main/{path}"`,
  an Edit this page link follows, `{path}` the doc's path from the repo's root,
  URL-encoded. A doc from stdin gets a date only from `meta.updated`.
  With `issueUrl`, an http or https address such as
  `"https://forge.example.com/issues/new?title={title}&body={url}"`, a
  Report a problem with this page link follows, `{title}` the doc's title,
  `{path}` its path as above and `{url}` the page's address from
  `--base-url` (empty without), each URL-encoded; it is a plain link, so
  nothing is sent.
  `--no-footer` leaves the footer out.
  With `site.feedback` in `portable-doc.json`, an `email` such as
  `"docs@example.com"` or an `issueUrl` (http, https or mailto, `{title}`,
  `{path}`, `{url}` as above and `{answer}`, each URL-encoded),
  the page ends, before the footer, with "Was this page helpful?" and Yes and
  No links that open the reader's own mail client or forge, prefilled; the
  page sends nothing and runs no script, and print hides it. Its words follow
  `meta.lang` (en, nb, de, fr, es); `meta.feedback: false` leaves it off a doc.
- `--format html --template page.html` fills your own page instead of ours:
  `{{title}}`, `{{body}}` (the rendered doc, heading ids on),
  `{{contents}}` (a nested list linking each heading), `{{lang}}` and
  `{{dir}}` (as `--standalone` reads them), `{{description}}` (the
  doc's first 160 characters), `{{date}}` (`meta.date`), `{{updated}}`
  and `{{editUrl}}` (the footer's date and Edit address, empty with
  `--no-footer`),
  `{{social}}` (the tags `--standalone` writes; `--social` puts them
  before `</head>` in a template with no `{{social}}`), `{{themeCss}}`
  (the `--theme` sheet and `--css` file, for a `<style>`) and
  `{{meta.key}}` for each string meta value. Every value but body,
  contents, social and themeCss is HTML-escaped. A `{{name}}` the doc has no value for exits 2 and
  lists the names there are. It works with `--section` and `-o`, not with
  `--standalone`; [templates/page.html](templates/page.html) is a start.
- `--format html --heading-ids` (with or without `--standalone`) gives each
  heading an `id`: its own `id`, else a slug of its text, made unique with
  `-2`, `-3`, so a link to `#install` lands on the Install heading.
- `--format text --width 72` wraps the plain text at 72 cells; the width is a
  whole number from 20 to 1000. Either flag with another format is a usage
  error (exit 2), as is a width outside that range.
- `--format markdown --wrap 80` wraps paragraphs, list items and quotes at
  80 columns, so Markdown kept in git diffs line by line. It breaks only at
  spaces, never inside a link's text and address, a code span or an image, nor
  before a word that would open a block; continuation lines keep their list or
  quote indent; headings, tables and code stay whole. Wide CJK characters and
  emoji count as two columns, as `--width` counts them. `import` reads the
  wrapped Markdown back as the same blocks and words. The width is 0 (no
  wrapping, the default) or 40 to 200; it works with `--flavor`, not with
  `--round-trip`.
- `--links reference` (markdown) writes `[the docs][1]` with `[1]: address`
  under the text; `--links notes` (text) writes `the docs [1]` and a numbered
  note per address. `--images alt` writes each image as its alt text alone,
  `none` leaves it out. `--front-matter` (markdown) opens with the title and
  meta as a `---` block. `--callouts github` (markdown) writes each callout
  as a GitHub alert; `mkdocs` as `!!! note "Title"` with its body four spaces
  in, and tabs as `=== "Label"`; `docusaurus` as `:::note[Title]` ...
  `:::`, and tabs as `<Tabs>` MDX. `--flavor hugo` (markdown) writes a Hugo
  page: the title and meta as `+++` TOML, a figure as `{{< figure >}}`, a
  YouTube or Vimeo video as `{{< youtube id >}}`, a callout as
  `{{< notice warning >}}` ... `{{< /notice >}}` and a link to `./x.json`
  as `{{< ref "x.md" >}}`, which `import` reads back. `--flavor obsidian`
  writes an Obsidian note: callouts as `> [!tip]- Title`, links to `./x.json`
  as `[[x]]`, vault images as `![[img.png|300]]`, maths as `$$`, footnotes as
  `[^1]` and a linked paragraph's id as `^id`, so an imported vault is
  written back as one. `--flavor gitlab` writes GitLab's own forms: a toc as
  `[[_TOC_]]`, callouts as `> [!warning] Title`, maths as a `$`-wrapped code
  span or a `math` fence, and expandables as `<details><summary>`.
  `--flavor notion` writes Markdown that pastes into Notion as blocks: callouts
  as `> 💡 **Title**` quotes, expandables as `- ▸ summary` toggles with
  their body indented, maths as `$$`, and checklists and code as Markdown. Each
  is a usage error where it does not apply (exit 2).
- `--round-trip` writes Markdown that `import` reads back as the same blocks,
  for each block import accepts (the types are listed in the text package's
  README). Each block it cannot keep that way is written readably and listed on
  stderr with its path, type, id and reason, and the exit is then 3. stderr ends
  with `kept N of M blocks`, or `kept every block, M of M blocks`. Blocks
  lost inside a kept callout's body add `, K blocks inside them not kept`. No
  flag hides it.
  The doc's title and meta, when strings (meta also lists of strings, true,
  false or numbers), open the Markdown as front matter (`---` lines), so `import` gives them back; one that cannot be written so is
  left out and listed on stderr under its path (`/title`, `/meta/<key>`).
- `--read-back` shows what a trip through the format costs, for each format
  `import` reads back (`--format rst`, `asciidoc`, `org`, `latex` and the
  rest; another is a usage error naming them). The output is written as
  always, then read back in memory as `import` reads that format, its blocks
  matched as `diff` matches them, and each top-level block that came back
  another type, lost words or was not found is listed on stderr as
  `/blocks/2: tabs -> paragraph, 0 words lost`; the exit is then 3.
- `--section install` (or `#install`) renders only the top-level heading
  whose `id`, slug of its text or anchor (as `--heading-ids` writes it,
  `setup-2` for a second Setup) is `install`, and the blocks
  after it up to the next heading of its level or higher, in any format and
  with `-o` or `--round-trip`. A name no heading has exits 2 and names the
  closest section and every section there is.
- `--wikilinks notes/` (html or markdown) turns each `[[Target]]` that
  names a doc in `notes/`, as `links --check` matches it (its title or
  file name, `[[Target#heading]]` a heading or block id in it), into a link
  to that doc's output beside it, `guide.html#install` or
  `guide.md#install`, its words kept, so a folder rendered page by page reads
  as linked pages; `[[#heading]]` links in the page. One that names no doc
  stays as written and is listed on stderr with the nearest real one.
- `--cite numeric` turns each `[@key]` citation (as import keeps Pandoc's)
  into `[1]` by first use, `[@b; @a]` into `[2, 1]`; `--cite author-year`
  into `(Knuth 1984; Lamport 1994)`; `[-@key]` is the year alone and a
  locator such as `, p. 4` is kept. Each links to its entry under a References
  heading added at the end (cited entries by number, or sorted), in every
  format, each piece escaped as the format's own text. The entries come from
  the references doc (`import refs.bib` writes one): `--references refs.json`,
  a doc inside the doc's folder, else the one `portable-doc.json`'s
  `references` names; nothing else is read and nothing is fetched. A key it
  has not is kept as written and named on stderr. `--latex-bib` with
  `--format latex` writes `\cite{key}` and a `\bibliography{refs}` line instead.
- `--cite` on a `--format html --standalone` page shows each marker's
  reference in place: hovering over `[1]` or `(Knuth 1984)`, focusing it or
  tapping it shows its entry as the References section renders it, links
  kept, in a small popover beside the marker (`role="tooltip"`, named by
  the marker's `aria-describedby`). The entries are written into the page,
  hidden, when it is built, so one small fixed script with no doc text shows
  them and nothing is fetched. Escape, moving away or a tap elsewhere closes
  it; a second tap, a click or Enter follows the link to the entry. The
  References section stays for print, scripts off and screen readers, and
  print hides the popovers. `--no-cite-popovers` leaves the plain links.
- `-o -` writes to stdout. `-o` never replaces the input file, by any path,
  symlink or hard link to it.
- An invalid doc is not rendered: its errors go to stderr and the exit is 1.
  `--force` renders it anyway, after printing the errors.

## Book

```console
$ npx portable-doc book guide.json -o guide.epub
$ npx portable-doc book docs/ -o handbook.epub --title "Handbook"
$ npx portable-doc book docs/ -o handbook.epub --cover cover.png --author "Ada" --author "Grace"
```

- Writes an EPUB 3 e-book that reads offline on a phone or an e-reader: one
  chapter per doc, made with the same renderer as `render --format html
  --heading-ids` and styled with `paper-surface.css`, and a contents list
  from the headings, each linked to its place in its chapter.
- A folder stands for every `.json` doc under it, in file-name order.
- The book's title is `--title`, else the doc's `title` (for a folder, the
  folder's name); each chapter's is its doc's `title`, else its file name. The
  language is `--lang`, else the first doc's `meta.lang`, else `en`; a
  chapter with no `meta.lang` takes the book's.
- `--author` (once per writer) gives each `dc:creator`, `--date` the
  `dc:date`; without them the first doc's `meta.authors` or
  `meta.author` and `meta.date` are used, so a folder of docs with front
  matter needs no flags. No author is fine.
- `--cover cover.png` (png or jpeg; else the first doc's `meta.cover`, a path
  from that doc's folder) is packed as the cover image, with a cover page first
  in the spine and a cover landmark. A cover that is not a readable png or jpeg
  is a usage error.
- A `[[Target]]` wikilink that names one of the book's docs, as `links
  --check` matches it (its title or file name, `[[Target#heading]]` a
  heading or block id in it), links to that doc's chapter, its words kept, so
  the notes read as linked pages. One that names none stays as written and is
  listed on stderr with the nearest real one.
- Local images (`./img/map.png`) and base64 `data:` images are packed into
  the book; web images stay links. A local image that is not there, or not
  png, jpeg, gif, svg or webp, is named on stderr and left as it was.
- An invalid doc writes no book: its errors go to stderr and the exit is 1;
  `--force` makes it anyway. It loads the built renderer, so run `npm run
  react:build` once first; without it the command exits 2 and says what to run.
- `book --check book.epub` checks an EPUB's structure: the mimetype first,
  stored and exact, every manifest file there, unique ids, the spine, one nav
  whose links and fragments are found, the metadata, and each XHTML page as
  XML. Each problem is named with its file inside the book and the exit is 1.
  `--verify` runs the same check on the book just written. It is a structural
  check, not epubcheck.

## Publish

```console
$ npx portable-doc publish content --to mkdocs -o site
$ npx portable-doc publish content --to docusaurus -o website --dry-run
$ npx portable-doc publish content --to antora -o component --name harbour
$ npx portable-doc publish content --to github-wiki -o wiki
$ npx portable-doc publish content --to hugo -o site --menu
$ npx portable-doc publish content --to docsify -o site --name Harbour
$ npx portable-doc publish content --to obsidian -o vault
$ npx portable-doc publish content --to notion -o notion.zip
$ npx portable-doc publish content --to starlight -o site
$ npx portable-doc publish content --to gitbook -o space
$ npx portable-doc publish content --to vitepress -o site
$ npx portable-doc publish content --to azure-devops-wiki -o wiki
$ npx portable-doc publish content --to mdbook -o book
```

- Writes a folder of docs as a site source: each `.json` doc becomes
  `docs/<name>.md` at the same path, written by `render --format markdown
  --front-matter` with the site's callouts (`--callouts mkdocs` or
  `--callouts docusaurus`).
- A link to a doc of the folder points at its page: `./page.md#anchor` for
  MkDocs, the doc id (`./page#anchor`) for Docusaurus. A link to a `.json`
  file that is no doc of the folder stays as written and is named on stderr.
- Each local image a doc shows is copied beside its page, so its `src` still
  holds; one outside the folder is named on stderr and not copied.
- The nav follows the folder's outline, file-name order, each page by its
  title: MkDocs gets `nav:` in `mkdocs.yml`, its other keys (`theme`,
  `plugins`) kept as written; Docusaurus gets `sidebars.js`, one category
  per folder.
- `--to antora` writes an Antora component: each doc as
  `modules/ROOT/pages/<name>.adoc` by `render --format asciidoc`, a link to
  a doc of the folder as `xref:<name>.adoc#anchor[words]` (each heading gets
  the anchor such a link names), each local image copied to
  `modules/ROOT/images/` with its `image::` target set to match,
  `modules/ROOT/nav.adoc` as nested `* xref:` lines, and `antora.yml` with
  `name` (`--name`, or the folder's name), `version` (`--version`, default
  `~`) and `nav`, its other keys kept as written.
- `--to github-wiki` writes a folder to commit to a GitHub wiki's repository
  (nothing is pushed): each doc as one page at the top, named as the wiki
  names pages (its title, spaces as hyphens, `-2` on a clash), the folder's
  `index` (else first) doc as `Home.md`, written by `render --format
  markdown --callouts github`; a link or `[[wikilink]]` to a doc of the
  folder as `[[Page Name]]`, `[[words|Page Name]]` or
  `[[Page Name#anchor]]`; each local image copied under `images/` with its
  `src` set to match; and `_Sidebar.md` of nested `[[links]]` by title in
  the outline's order.
- `--to hugo` writes a Hugo content tree: each doc as `content/<name>.md`
  (a folder's `index` doc as its `_index.md`) by `render --format markdown
  --flavor hugo`, with `+++` front matter holding its title, its meta
  (`date`, `draft`, `tags`) and a `weight` in the outline's order; a
  link to a doc of the folder as `{{< ref "/page.md#anchor" >}}`; each local
  image copied under `static/` with its `src` set to match. `--bundles`
  writes each page as a bundle, `content/<name>/index.md`, its images beside
  it; `--menu` puts each page at the top of `content/` in the main menu.
- `--to docsify` writes a Docsify site, served as it is with no build: each
  doc as `<name>.md` (a folder's `index` doc as its `README.md`) by
  `render --format markdown --callouts github --front-matter`; a link to a
  doc of the folder as `/page.md#anchor` from the site's top
  (`--docsify-ids`: `/page.md?id=anchor`, the form Docsify scrolls to);
  each local image copied beside its page; `_sidebar.md` of nested links by
  title in the outline's order; and `index.html` loading Docsify 4.13.1, its
  front matter and alerts plugins, named by `--name` (default the folder's
  name), written only when absent unless `--force`.
- `--to obsidian` writes an Obsidian vault: each doc as `<path>/<Title>.md`,
  its title made a safe file name (`<Title 2>.md` on a clash in its folder), by
  `render --format markdown --flavor obsidian` with YAML front matter (its
  title, and meta such as `aliases` and `tags`); a link or
  `[[wikilink]]` to a doc of the folder as `[[Title]]`,
  `[[Title#Heading]]` or `[[Title|words]]` (`[[folder/Title]]` when two
  notes share a title); each local image or linked file copied under
  `attachments/` with its address set to match; and
  `.obsidian/app.json` with wikilinks on and that attachment folder, written
  only when absent unless `--force`. `import <vault> -o <folder>` reads it back.
- `--to notion` writes the tree Notion's Markdown import takes (Notion is
  not called): each doc as `<Title>.md`, its title made a file name every
  platform takes (`/` and `:` as spaces, `<Title 2>.md` on a clash), led
  by its title as a `#` heading, by `render --format markdown --flavor
  notion` (callouts with emoji, toggles, checklists); a subfolder as the page
  of its `index` doc with its docs in a folder of the same name, as Notion
  nests subpages; each local image copied into a folder named for its page; a
  link to a doc of the folder as the relative path of its page
  (`../Title.md`). With `-o <name>.zip` it writes one zip, entries sorted
  at one fixed time, so the same docs give the same bytes; a file there that
  is not a zip is kept unless `--force`. `import <folder> --notion` reads
  the unzipped tree back.
- `--to starlight` writes an Astro Starlight content tree: each doc as
  `src/content/docs/<name>.mdx`, with front matter holding its title,
  `meta.description`, `sidebar.order` in the outline's order and
  `meta.draft`; callouts as `:::note`, `:::tip`, `:::caution` or
  `:::danger` asides (the title in brackets), tabs and code tabs as
  `<Tabs><TabItem label>`, cards as `<CardGrid><Card>` and steps as
  `<Steps>`, their import written once per page, the rest as `render
  --format markdown` writes it, and each `{ } < >` of the doc's words
  escaped so none of it runs as JSX; a link to a doc of the folder as its route,
  `/folder/page/#anchor`, lowercased, an index doc as its folder's; each
  local image copied beside its page; and `starlight-sidebar.json`, the
  `sidebar` to give `starlight()` in `astro.config.mjs` (the config is
  not written).
- `--to gitbook` writes a GitBook space to sync from git: each doc as
  `<name>.md` (a folder's index doc as its `README.md`, the top one the
  space's), led by its title as a `#` heading; callouts as
  `{% hint style="info" %}` (`warning`, `danger`, `success`), tabs and
  code tabs as `{% tabs %}{% tab title="…" %}`, expandables as
  `<details>`, the rest as `render --format markdown` writes it, each
  `{%` and `{{` of the doc's words escaped; a link to a doc of the folder
  as the relative path of its page; each local image under
  `.gitbook/assets/`; and `SUMMARY.md`, a link per page in the outline's
  order, a folder's pages nested under its index doc. `import` reads the
  pages' GitBook blocks back.
- `--to vitepress` writes a VitePress site source (no package is installed
  and nothing is built): each doc as `<name>.md` (an index doc as its
  folder's page, the top one the home page), with front matter holding its
  title and `meta.description`, led by its title as a `#` heading;
  callouts as `::: tip`, `info`, `warning` or `danger` containers with
  the title after, code tabs as `::: code-group` with `[label]` after each
  fence's language, tabs as sections, expandables as `::: details`, the rest
  as `render --format markdown` writes it; the body in a `::: v-pre`
  container so Vue reads no `{{ }}`, each `<` of the words as `&lt;` and
  code holding an `@include` as HTML, so VitePress imports no file; a link
  to a doc of the folder as its clean route, `/folder/page#anchor`; each
  local image under `public/`; and `.vitepress/sidebar.json`, the
  `sidebar` for `.vitepress/config` in the outline's order, a folder as a
  group (the config is not written).
- `--to azure-devops-wiki` writes the git tree of an Azure DevOps wiki:
  each doc as `<Page-Name>.md`, its title with spaces as hyphens and
  `-` `%` `#` encoded, a subfolder as its index doc's page with its
  docs in a folder of that name; contents blocks as `[[_TOC_]]`, diagrams
  as `::: mermaid`, the rest as `render --format markdown` writes it, each
  line-leading `:::` and `#<digits>` of the doc's words escaped; a link to
  a doc of the folder as its wiki path, `/Parent/Child-Page#anchor`; each
  local image under `.attachments/`; and a `.order` file per folder, its
  pages in the outline's order.
- `--to mdbook` writes an mdBook source, ready for `mdbook build` (mdbook
  is not run): each doc as `src/<name>.md` (a folder's index doc as its
  `README.md`), led by its title as a `#` heading, as `render --format
  markdown` writes it, callouts as quotes with a bold tone label (mdBook has
  no admonitions without plugins), each `{{#` of the doc's words escaped so
  mdBook includes no file; a link to a doc of the folder as the relative path
  of its chapter; each local image under `src/` beside its page;
  `src/SUMMARY.md`, the top index doc as the introduction, then a link per
  page in the outline's order, a folder's pages nested under its index doc;
  and `book.toml` with the top index doc's title (else the folder's name),
  `meta.author` as `authors` and `meta.lang` as `language`.
- It never overwrites a file it did not write, or one edited since: it names
  each and writes nothing, exit 1; `--force` overwrites them. It keeps what it
  wrote in `.portable-doc-publish` in the site folder, and writes a file only
  when its bytes differ. `--dry-run` lists the files it would write.
- `--clean` also deletes each file the last publish wrote, as that record
  lists it, that this one does not, such as a renamed or deleted doc's old
  page, and each folder that leaves empty. A file publish did not write is
  never touched, one changed since is kept unless `--force`, and no symlink
  is followed. With `--dry-run` it lists them; with no record it deletes
  nothing and says so.
- `--incremental` renders again only the pages whose doc changed since the
  last publish, or whose linked doc's title or headings did, and keeps the rest
  as written; a changed option, `portable-doc.json` or portable-doc version
  renders every page. The nav, sitemap, search index and tag pages are always
  written again, and it says how many pages it rendered and skipped. The site
  is the one a full publish writes, byte for byte.
- `--watch` keeps the site current while `mkdocs serve` or a site server runs:
  after the first publish it watches the folder as [`watch`](#watch) does
  (saves within 150 ms count as one) and publishes each saved doc again. Only
  files whose bytes differ are written, each named, so the page changes, and
  the nav file (`mkdocs.yml`, `sidebars.js`, `nav.adoc`, `_Sidebar.md`)
  only when a doc's title or the folder's order changes; a save that changes
  nothing writes nothing. A doc saved invalid keeps its last page. A deleted
  doc's page is left and named; `--prune` removes it. The site folder is
  never watched, even inside the docs folder. Ctrl-C stops it with exit 0.
- `--sitemap --base-url <url>` also writes `sitemap.xml`, each page's
  address under the URL (`--ext` as `index` takes it) with the day its doc
  last changed in git, and `robots.txt` naming it (one already there is
  kept unless `--force`), where the site serves its top: `docs/` for
  MkDocs, `static/` for Docusaurus and Hugo, the site folder for Docsify.
  Drafts and docs with `meta.noindex` are left out.
- `--search --base-url <url>` also writes `search-index.json`, as
  [`index`](#index) writes it, and `search.html` beside it, where
  `--sitemap` writes: a page with a labelled search box that ranks every
  section as `search` does, up to 20, each with its heading, page link and
  snippet, read from that file with the reader inline, no server. Each page
  opens with a Search link to `search.html?q=`. Drafts and docs with
  `meta.noindex` are left out; an index over 20 MB is refused (exit 2).
- `--latest` (MkDocs, Docusaurus, Hugo, Docsify) reads
  [`versions`](#versions) from `portable-doc.json`: it also writes the
  newest version's pages under the latest folder (default `latest/`), and
  opens each older version's page with a warning callout linking to the same
  page in the newest version, when that has one.
- An invalid doc writes nothing (exit 1). At most 10,000 docs; nothing outside
  the folder is read, and docs under the site folder are not published.

## Post

```console
$ npx portable-doc post notes.json --to discord
**Release 2.4**

Faster imports and a new tree command.
--- 2/2 ---
...
$ PORTABLE_DOC_WEBHOOK=https://... npx portable-doc post notes.json --to discord
notes.json: posted 2 messages to discord
```

Writes the doc as chat messages, as `toChatMessages` does: `--to slack`
gives Slack mrkdwn, `--to discord` Discord Markdown, split between blocks under
each platform's limit (4000 and 2000), never inside a code fence. With no
webhook it is a dry run: the messages are printed, a `--- n/total ---` line
between each two. `--webhook <url>`, or the `PORTABLE_DOC_WEBHOOK`
environment variable when the flag is not given, posts them one by one, in
order, as JSON (`{ text }` for Slack, `{ content }` for Discord); the
address must be https and is never printed, so a release job can keep it in a
secret. A 429 is waited out for its `Retry-After` (at most 60 seconds) and
the message sent once more; any other failure stops the run with exit 1,
naming the message that did not go and how many went before it.
`--section install` posts only that top-level section, found as `render
--section` finds it. An invalid doc posts nothing and exits 1.

## Diff

```console
$ npx portable-doc diff old.json new.json
old.json → new.json: 1 added, 0 removed, 1 moved, 2 changed
> paragraph m: moved [3] → [0]
~ heading h: level: 2 → 3
~ paragraph p1: text: The quick [-brown-]{+red+} fox jumps.
+ callout c at [4]
```

The first line counts the changes, and ends `, doc keys changed` when the
doc's own keys differ. Then one line per block that differs: `+`
added, `-` removed, `>` moved, `~` changed, with the block's type and id, or
its position (`paragraph at [2]`, 0-based, in the new doc; in the old one for
a removed block) when it has no id. Text gets a word diff, `[-old-]{+new+}`,
with long unchanged runs cut to a few words around each change. Inline
`content` is compared as Markdown at the block's own `content`, so marks and
links show (`**bold**`, a Markdown link). Other fields show
`path: old → new`, with `(none)` for a side that does not have the field; a
`null` is a value, not an absent field. A string prints bare unless it would
read as another JSON value: `"2"` prints quoted, `2` does not. Changes to the
doc's own keys (`title`, …) come first, as `~ doc:`. Every string from a doc, and every file name, has its
control characters escaped, as in `validate`. A value, field path, block type or id longer
than 60 characters is cut at 60 and ends `…`, never inside an emoji;
`--json` keeps them whole.

`--markdown` prints the same changes as a Markdown list to paste into a
review comment: the count line, a blank line, then one bullet per block,
`- **changed** paragraph p1: text: The quick ~~brown~~**red** fox jumps\.`,
with `added`, `removed`, `moved` or `changed` in bold. Every ASCII
punctuation mark from a doc or a file name is escaped with a backslash, so doc
text cannot open a link, a mark or a mention. It is never colored, exits as the
text does, and cannot go with `--json` or `--git` (exit 2).

`--text` compares what a reader sees: each doc's plain text, as
`render --format text` prints it, line by line, printed as a unified diff
(`--- a.json`, `+++ b.json`, then `@@` hunks with three lines of context
and `-` and `+` lines), with no block paths or field names. It prints
nothing and exits 0 when the text is the same, exits 1 when it differs, is
colored as `--color` says, and cannot go with `--json`, `--markdown`,
`--stat` or `--git` (exit 2). A side whose text is longer than 20,000
lines is refused (exit 2).

`--stat` prints only how much changed, as one line of the non-zero counts:
`2 added, 1 removed, 1 moved, 3 changed`, ending `doc keys changed` when the
doc's own keys differ, or `no changes` when the docs are the same. It exits as
the full listing does, and cannot go with `--json`, `--markdown` or `--git`
(exit 2).

`--outline` compares the sections only, for a doc that was reorganised: the
new doc's top-level headings as an indented outline, each marked `+` added,
`-` removed (shown where it stood), `>` moved (`moved from [8]`, the old
heading's block) or `~` retitled (`was "Setup"`), unchanged ones dim on a
terminal, each with its section's words before and after (`7 → 6 words`).
A section runs to the next heading of its level or above, as `section` cuts
it. Headings match by id, then as the blocks match, then by the closest text
(within 2 edits, and a quarter of the text). It exits 1 only when a section was
added, removed, moved or retitled. `--json` gives `[{ path, status, title:
{ before, after }, from, to, depth, words: { before, after } }]`, `from` and
`to` the heading's block in each doc or `null`; `--markdown` writes a
nested list for a pull request. On two folders it outlines each changed doc
whose sections differ, and lists each doc added, removed or moved. It cannot go
with `--text`, `--stat`, `--html` or `--git` (exit 2).

`--html` writes the same changes as one HTML page for a writer to read: the
`--stat` line, then one box per block in doc order, changed text marked word
by word with `<del>` and `<ins>`, added and removed blocks shown whole. The
page holds its own CSS, runs no script and follows the reader's light or dark
setting; every string from a doc is escaped. `-o report.html` writes it to a
file, never over an input. It works for two files, `--rev` and two folders,
exits as the listing does, and cannot go with `--json`, `--markdown`,
`--stat`, `--text` or `--git` (exit 2).

Color: `--color auto` (the default) colors only on a terminal, and not when
`NO_COLOR` is set; `always` and `never` force it. `--json` is never colored
and prints `{ equal, from, to, summary: { added, removed, moved, changed, doc },
changes }`, with `doc` true when the doc's own keys differ. Each change is `{ kind, type, id, from, to, fields }`: `kind` is
`doc`, `added`, `removed`, `moved` or `changed`; `from` and `to` are 0-based
positions or `null`; `id` is `null` without one. A field is `{ path, words }`
for text, with `words` a list of `{ op: "=" | "-" | "+", text }`, or
`{ path, from, to }`, with `from` or `to` left out for a side that lacks it.
A moved block that also changed is `moved` and carries its fields. The order
is stable: doc keys, then blocks by position. A side that cannot be read, is
bad JSON, is nested deeper than `MAX_VALUE_DEPTH` (1,000) levels or is not a
doc prints `{ equal: false, from, to, errors: [{ file,
message }] }` on stdout instead, with the same exit code.

Exit: 0 the docs are the same, 1 they differ, 2 a usage error, a file that
cannot be read, bad JSON, JSON nested deeper than `MAX_VALUE_DEPTH` (1,000)
levels of arrays and objects, counted as `validate` counts them, or JSON that
is not a doc. Docs that differ only in
key order or layout are the same.

`--ignore-ids` leaves every block's `id` out on both sides before the
compare, nested blocks too, so a doc whose ids were regenerated (re-imported
from Markdown, upgraded, saved by an editor) shows only its content changes.
Blocks then match by content (rule 2 below) and print by position,
`paragraph at [2]`. It goes with the plain listing, `--json`,
`--markdown` and `--stat`, not with `--git` (exit 2).

How blocks are matched, so that a move never shows as a remove plus an add:

1. By `id`: a non-empty string id pairs the first block with it on each side.
2. The blocks left without an id (or with an id already taken on their side),
   in order: first with the first equal block, then with the most similar
   block of the same type that shares at least half its words. Scoring stops
   after a fixed amount of work (20 million pairs looked at and words
   compared), and blocks not reached by then show as removed and added.
3. A block with an id never pairs with one without, so a block that gains or
   changes its id shows as removed and added. A block that repeats an id
   already taken on its side counts as one without (rule 2), so it can pair
   with a block without an id and show as changed.
4. Of the pairs, the longest run that keeps its order stays in place; the
   others are moved. Nested blocks (`blocks`, `children`, `items`) are
   compared by position inside their block, as field changes.

### Before and after as a diff block

```console
$ npx portable-doc diff --as-block old.yaml new.yaml --into guide.json --after intro
guide.json: diff block: +1 −1, after intro
```

`--as-block` turns two versions of a config or a command into a
`diff` block, so an upgrade guide shows the change as a rendered
diff instead of two code blocks to compare by eye. Each side is a file inside
the folder the command runs in, or a code block named `doc.json#block-id`.
The two texts are diffed line by line, as `--text` diffs them, into unified
lines (`---`, `+++`, `@@` hunks with three lines of context); the
block's `lang` is `--language`, else the first side's code block
language or file extension (`.yml` is `yaml`). The block prints as JSON
on stdout and its tally, `+N −M` as the renderer shows it, on stderr.
With `--into doc.json --after <block-id>` it is inserted after that block
(an id or a block path) and the doc is written as `format` writes it, only
when it still validates (else exit 1). Two sides that are the same give an
empty diff and say so. It exits 0, or 2 for a side that is not a file inside
the folder, not a code block, cannot be read, or is longer than 20,000 lines.
It cannot go with the other outputs, `--rev` or `--git` (exit 2). In the
editor, `portable-doc lsp` offers the same as the action Compare with next
code block on a code block followed by another, inserting the diff block after
the second.

### In git

Two ways, one per path. A textconv driver lets git's own line diff run on the
rendered text, and on the raw file when it does not parse:

```sh
echo '*.pd.json diff=portable-doc-text' >> .gitattributes
git config diff.portable-doc-text.textconv "sh -c 'npx portable-doc render --format text --force -- \"\$1\" 2>/dev/null || cat -- \"\$1\"' -"
```

An external diff driver prints this command's block diff instead:

```sh
echo '*.pd.json diff=portable-doc' >> .gitattributes
git config diff.portable-doc.command 'npx portable-doc diff --git --'
```

git runs a driver command with seven arguments (`path old-file old-hex
old-mode new-file new-hex new-mode`, `/dev/null` for a side that does not
exist), and two more for a rename (`new-path` and git's rename message).
`--git` takes both forms and names the sides `a/<path>` and `b/<new-path>`.
It exits 0 when the docs differ, and also when a side cannot be read, is bad
JSON, is nested deeper than `MAX_VALUE_DEPTH` (1,000) levels or is not a doc,
printing why in the diff, since git stops at a driver that exits
non-zero. `git diff` uses the driver; `git log -p` and `git show` need
`--ext-diff`.

### Two folders

```console
$ npx portable-doc diff old/ new/
~ a.json  2 added, 1 changed
> b.json → guides/b.json
- c.json
+ d/e.json
old/ → new/: 1 added, 1 removed, 1 moved, 1 changed
```

Given two folders, `diff` pairs the `.json` docs under each, and the
notes, pages and notebooks it imports (`.md`, `.html`, `.ipynb`, …), by their path
inside the folder (dot folders and `node_modules` skipped, as `validate`
walks a folder) and prints one line per doc that differs, in path order: `+`
only in the new folder, `-` only in the old one, `~` in both but different,
with the counts `--stat` prints. A doc only in the old folder and one only in
the new one pair as one move, `> old → new`, with the counts when it also
changed: first when their blocks compare equal, then when it is the only added
doc with the same block ids and no other removed doc has them. Docs that are the
same print nothing. A total line follows; `--stat` prints only that line,
`1 moved, 2 changed`. `--markdown` prints the total line, a blank line and one bullet
per doc, `- **changed** a\.json: 2 added, 1 changed`. `--json` prints
`{ added, removed, moved, changed }`: two lists of paths, a list of `{ from,
to, summary }` and a list of `{ path, summary }`, with `errors: [{ file, message }]` added when a doc cannot be
loaded. `--ignore-ids` applies to each pair and to the move pairing; `--git` and
`--text` cannot go with folders, and neither can a folder with a file (exit 2). `--html` writes one
page with a section per doc that differs, each changed doc's blocks as for two files. Folder
listings are never colored. A doc that cannot be read, is bad JSON or is not a
doc is named on stderr with why, the other docs are still compared, and the
exit is 2; else 0 when the folders hold the same docs and 1 when they differ.

### Against a commit

```console
$ npx portable-doc diff guide.json --rev HEAD~1
guide.json@HEAD~1 → guide.json: 0 added, 0 removed, 0 moved, 1 changed
~ paragraph p1: text: The quick [-brown-]{+red+} fox jumps.
```

`--rev <ref>` takes one file and compares its version at a git commit
(`HEAD`, `main`, `HEAD~1`, a tag or a hash) with the one on disk, block by
block as above, naming the old side `<file>@<ref>`. It goes with `--json`,
`--markdown`, `--stat`, `--text` and `--ignore-ids`, not with `--git`
or stdin (exit 2). git runs without a shell. A file that commit does not hold
counts as an empty doc, so every block shows as added. A ref that is not a
commit, or a file outside a git repository, exits 2, with `--json` as an
`errors` entry on stdout. A note, page or notebook (`guide.md --rev HEAD~1`)
is imported on both sides, as below.

### Notes, pages and notebooks

```console
$ npx portable-doc diff notes/a.md notes/b.md
notes/a.md → notes/b.md: 0 added, 0 removed, 0 moved, 1 changed
~ paragraph at [2]: content: The fox [-jumps-]{+leaps+} over the dog.
```

A side that is not `.json` but a Markdown note (`.md`, `.markdown`,
`.mdx`), an HTML page (`.html`, `.htm`), a Jupyter notebook (`.ipynb`), or an
`.org`, `.tex`, `.csv`, `.tsv`, `.adoc` or `.rst` file is first imported
exactly as [`import`](#import) reads it, then compared block by block. So a
re-wrapped paragraph, a renumbered list or `*` turned `-` is no change, and a
reworded sentence is one changed block with its words marked. A `.json` doc may
face a note: the note's imported doc is compared. It works for two files, two
folders, `--rev` (`diff guide.md --rev HEAD~1`) and `--git` (the format is
the repository path's), with every output: the listing, `--json`,
`--markdown`, `--stat`, `--text` and `--html`. Stdin is always JSON. A
notebook is compared by its Markdown and code cells: execution counts, cell ids and
outputs never show; `--outputs` compares its text, stream and error outputs too
(image outputs stay left out, as `import` leaves them without `-o`). A side's
import notices are counted on stderr, `notes/a.md: imported with 2 notices
(--verbose lists them)`; `--verbose` prints each as `import` does. A notebook
that is not one (bad JSON, nbformat before 4) is a side that cannot be read, exit 2.

## History

```console
$ npx portable-doc history guide.json --limit 3
4f2a9c1  2026-11-30  Cut the old install notes  words +12 -140  blocks +1 -4 >0 ~2
b81e077  2026-11-21  Rename to guide.json  words +0 -0  blocks +0 -0 >0 ~0
09d3e5a  2026-11-20  First draft  words +310 -0  blocks +9 -0 >0 ~0
```

`history` tells a doc's story from git: each commit that changed the file,
newest first, following renames (`git log --follow`), with its short hash,
date, subject, the words added and removed, and the top-level blocks added
(`+`), removed (`-`), moved (`>`) and changed (`~`) against the commit
before. Blocks are matched as `diff` matches them, by id, else by content,
and words are counted on the plain text, a matched block by a word diff. A
commit where the file is not valid JSON or not a doc is listed with a note
instead of counts. `--limit 10` keeps the ten newest, `--since 2026-11-01`
takes any date `git log --since` takes, `--json` prints the rows and
`--markdown` a table for a pull request. git runs without a shell. Exit 2
outside a git repository or when no commit holds the file.

```console
$ npx portable-doc history guide.json --section '#installation'
7c41d0e  2026-12-01  Writer  Rename Install, add the Windows steps  words +9 -2
5e2a118  2026-11-24  Editor  Pin the Node version  words +3 -1
09d3e5a  2026-11-20  Writer  First draft  words +18 -0
```

`--section #anchor` (or a heading's id) tells one section's story: only the
commits that changed the blocks under that top-level heading, cut as
`section` cuts it, with the words added and removed in it and the commit's
author. The heading is followed back through a rename by its id, else by the
block `diff` pairs with it, else by the closest heading text, and the list
stops at the commit where the section first appears. At most 500 commits
are read, each version at most 32 MiB.

## Changelog

```console
$ npx portable-doc changelog docs --since v1.0 --format markdown
# Changes since v1.0

1 added, 1 changed; words +14 -3 in the changed docs.

## Added

### faq.json

## Changed

### guide.json

- Words: +14 -3
- Section retitled: Install → Installation
```

`changelog` writes release notes for a folder of docs from git: a line of
totals, then each `.json` doc added, removed, renamed (by git's rename
detection) or changed between `--since` and `--until` (`HEAD` when not given),
a changed doc with its words added and removed and its top-level sections
added, removed and retitled, matched as `diff` matches blocks. A doc only
re-indented or with its keys reordered is unchanged. `--format` gives the doc
(the default), `markdown` or `json`; `-o` writes a file. At most 5000 docs, each
version at most 32 MiB; git runs without a shell. Exit 2 outside git or for an
unknown commit.

## Blame

```console
$ npx portable-doc blame guide.json
09d3e5a  Ada  2026-11-20  /blocks/0  heading  Getting started
4f2a9c1  Lin  2026-11-30  /blocks/1  paragraph  Install the CLI with npm and run
09d3e5a  Ada  2026-11-20  /blocks/2  code  npx portable-doc check docs/
```

`blame` names, for each top-level block of a doc as last committed, the
last commit that changed its content: short hash, author, date, block path,
type and the block's first words. `git blame` on the JSON names whoever last
re-indented a line; `blame` walks the file's history oldest to newest,
following renames (`git log --follow`), matches blocks between versions as
`diff` does (by id, else by content) and compares them as canonical JSON, so a
commit that only reformats or reorders keys changes no block. A commit where
the file is not a doc is skipped. `--deep` adds nested blocks, each after its
top-level block, `--section install` (or `#install`) keeps one top-level
heading and its blocks, and `--json` prints the rows. git runs without a
shell. Exit 2 outside a git repository, when no commit holds a doc there, or
for a `--section` the doc has not.

## Preview

```console
$ npx portable-doc preview notes.json --open
Previewing notes.json at http://127.0.0.1:4317/ (Ctrl-C stops)
```

- The page is the doc as `render --format html --heading-ids` makes it, styled with
  `@portable-doc/react/paper-surface.css`. That stylesheet is read from the
  built package, so run `npm run react:build` once first, as for html. Light
  and dark follow the system. Headings carry their anchors, so a `#install` link
  jumps to its heading, and in a folder `./guide.json#install` opens that doc there.
- Save the file and the page reloads by itself, also when the editor saves by
  renaming a new file over the old one.
- Render, Markdown and Text at the top of the page switch between the render
  and the doc as `render --format markdown` and `--format text` write it
  (`/?view=markdown`, `/?view=text`), so you see what email and prompts get.
  A reload keeps the view.
- A doc with bad JSON or validation errors shows its problems, in the words
  `explain` uses, above the last version that rendered.
- A valid doc that `portable-doc lint` finds problems in shows them in a
  For readers box above the page, one `rule at /path: fix` line each,
  refreshed on every save. A clean doc shows no box.
- A Markdown file (`portable-doc preview notes.md`, or `.markdown`) is
  imported as `import` does on every save and served as that doc. What the
  import kept or changed (a fence kept as code, nesting kept as text, front
  matter kept in the blocks) is listed above the page, one `file:line: code at path:
  fix` line per notice, in the box problems use. A folder lists only its
  `.json` docs.
- The server listens on 127.0.0.1 only, on port 4317, or on any free port
  when that one is taken. `--port 0` always picks a free one. It answers GET
  and HEAD for `/` (also with `?view=markdown` or `?view=text`),
  `/paper-surface.css` and `/events` (the reload stream, GET only), with `127.0.0.1` or `localhost` as the host. Anything else is a 404.
  No other site may frame the page.
- Give a folder (`portable-doc preview docs/`) and `/` lists every `.json`
  file directly in it, each with `ok` or its error count, linked to
  `/doc/<name>` (the name URL-encoded), which previews it as above, views
  included. A doc
  added to or deleted from the folder updates the list. Only those docs are
  served: no other file, and nothing outside the folder. Symlinks are skipped.
  A change to any doc reloads every open page.
- In a folder, the list gives each doc's title, its links out and in among the
  folder's docs (as `graph` finds them, wikilinks too) and an `orphan` badge
  on a doc no other doc links to. Each doc page ends with Linked from: every
  doc that links to it, at the heading that holds the link.
- In a folder, a search box above the list ranks every doc's sections as
  `search` does while you type, best first, with the matched words marked;
  a result opens its doc at its heading. The page asks `/search?q=<words>`,
  which answers JSON `{ words, results: [{ file, heading, anchor, snippet, score }] }`
  (at most 20, none for a blank query or only common words such as `the`).
  Its script is `/preview-search.js`, so the page's Content-Security-Policy
  stays as it is. A save re-reads only the doc that changed.
- In a folder, each doc in the list shows check's counts as small badges:
  `validate`, `lint` and `links` problems, and `budget` with the share of the
  budget used when `portable-doc.json` sets one (a clean doc says `clean`).
  A badge opens the doc at its first problem of that kind. Needs work
  (`/?only=needs-work`) hides the clean docs, and `/?sort=problems` lists the
  most problems first. The counts run in batches once the page is up, at most
  5000 docs, each up to 32 MiB; a save counts its doc again, and a doc added or
  gone counts them all again.
- If the file's folder cannot be watched at start, it says `cannot watch
  <folder> for changes` and exits 2.
- If the file can no longer be watched, the page says so above the last
  render, and the server keeps running.
- `--open` opens the page with `open` (macOS), `cmd /c start` (Windows) or
  `xdg-open` (elsewhere). Ctrl-C closes the watcher, ends each open tab's event
  stream cleanly (a tab that never reads is cut after a grace), and exits 0. The grace is `PORTABLE_DOC_CLOSE_GRACE_MS`
  milliseconds, 1000 when it is unset or empty; any value but a whole number
  from 0 to 2147483647 is refused with a message, and the exit is 2.
- A second Ctrl-C while it stops ends the server at once: open streams are cut,
  not ended, and the process dies of the signal (exit 130 in a shell).

## Import

```console
$ npx portable-doc import notes.md -o notes.json
$ cat notes.md | npx portable-doc import > notes.json
$ npx portable-doc import notes/ -o docs/
$ npx portable-doc import https://github.com/owner/repo/blob/main/README.md -o readme.json
$ npx portable-doc import words.txt --from asciidoc -o words.json
```

`--from <format>` reads one file, or stdin, as that format whatever its
ending, so an AsciiDoc page saved as `words.txt` imports as a `.adoc` file
does. It takes the id of any format import reads from a file (`import --help`
lists them); the file is read by that format's reader alone, so a file that is
not that format fails as that reader says, exit 2. With a folder, `--from`
takes any folder format listed by `import --help`, such as `confluence-html`.

An `http` or `https` address is fetched and imported as a `.md` file is,
with the timeout (10 s), redirect limit (5) and user-agent of `links --check
--external` and a 5 MB cap; a github.com `blob` page is fetched through its
raw form. `-o` is required. Each relative link and image (`./docs/setup.md`,
`images/logo.png`) becomes a full address under the page, and `meta.source`
is the address. A body that is not text (`text/plain` and `text/markdown`
are; an image or an HTML page is not) is refused, and a failed fetch exits 2
naming the status or error.

Only public addresses are fetched, the first one and each one a redirect
names, so a doc or a README cannot point import at the machine's own network:
`localhost` and `*.localhost`, and an address in a range that is not the
public internet (loopback `127.0.0.0/8` and `::1`, private `10/8`,
`172.16/12`, `192.168/16` and `fc00::/7`, link-local `169.254/16`,
cloud metadata `169.254.169.254` among them, and `fe80::/10`, `0/8`, shared
`100.64/10`, `192.0.0/24`, documentation and benchmarking ranges, multicast
and reserved `224/4` and `240/4`, and IPv6 outside `2000::/3`), however it is
written (`127.1`, `2130706433`, `0x7f.1`, `[::ffff:127.0.0.1]`), are
refused, exit 2. A host name is looked up once and refused when any address
it has is one of those; the connection then goes only to the addresses that
were checked, so a name cannot pass the check with one address and connect to
another. Only `http` and `https` are fetched. The check is by address
range, so the machine's own public address, or its router's, still passes.

Reads GFM Markdown and writes a doc, `{ "blocks": [...] }`, as pretty JSON
that `validate` accepts. An HTML page, `import page.html -o page.json` (`.html`
or `.htm`), reads as [`fromHtml`](../text/README.md#from-html) reads it:
headings, paragraphs, lists and checklists, quotes, code, dividers, images,
figures, tables, `<details>` as expandables and GitHub, Docusaurus and MkDocs
alert boxes as callouts, with bold, italic, strikethrough, code and links; its
`<title>` is the doc's `title`. Only the page's article is read: its
navigation, header, footer, sidebars, cookie banners, share buttons and hidden
parts are left out, counted by kind in one `page_parts_left_out` notice, and
`--whole-page` reads all of it. A note's front matter (`---` lines at the top) is
left out of the blocks: its `title:` becomes the doc's `title`, `{ "title":
"...", "blocks": [...] }`, and its other keys go under `meta`, when each is
`key: plain text` (or a list of it, `true`, `false` or a plain number such
as `weight: 10`); else it imports as before, with a `front_matter_kept`
notice. Notice lines still count from the note's first line. The rules, and what each Markdown form becomes, are
`fromMarkdown`'s in [`@portable-doc/text`](../text/README.md#from-markdown).
Any Markdown imports; the exit is 2 only for a usage error, a file that cannot
be read, or an output that cannot be written. `-o` works as in render.
What the import keeps or changes is one notice each on stderr,
`file:line: code at path: fix`, and the exit stays 0: lines cut by the work
budget or a line limit (`import_work_spent`), the cut runs past the cap as one
(`import_line_notices_capped`), text after a nested list split into a new item
(`list_item_split`), a fence's old name dropped (`old_name_dropped`), a
`portabledoc` fence that is not blocks kept as code or text, levels nested past
the limits kept as text (`nesting_kept_as_text`), and the whole text kept as
one code block when the import fell back (`import_fell_back`).
`--json` prints `{ ok, file, doc, notices }`, or `{ ok, file, output, notices }`
with `-o`, and `{ ok: false, file, error }` when a file cannot be read or written
(with `output` too when the `-o` file cannot be written; `file` is always the input).
`error` is `{ kind, message }`: `kind` is `"read"` for an input that cannot be
read or `"write"` for an output that cannot be written.

Given a folder, import converts each `.md`, `.markdown`, `.html` and `.htm` file under it,
sorted, skipping dot folders and `node_modules` as `validate` does, into a
`.json` doc at the same relative path under the `-o` folder (`notes/a/b.md`
becomes `docs/a/b.json`), front matter included. `-o` is then required; its
folder is made when missing and cannot be inside the input. Each file gets one
line, `file -> doc`, and its notices on stderr start with its own name.
`--json` prints `{ ok, files: [...] }`, one entry per note as above. A folder
with no Markdown file is a usage error, exit 2. A relative link from one note to
another note of the same import, `./setup.md` or `../guide/intro.markdown#start`,
is renamed to the doc import writes for it, `./setup.json` or
`../guide/intro.json#start` (the `#fragment` and any `?query` kept), so
`links --check` on the docs still finds it; each rename is a `link_to_doc`
notice, `{ code, path, href, to }`. URLs and links to files that are not among
the notes stay as written, and `--keep-links` leaves every address as written.

A Notion export folder imports cleanly: when a name under it ends in Notion's
32-digit hex id (`--notion` for any folder, `--no-notion` for none), each doc
is a slug of its page's name without the id, `-2` for a clash (`Guide <id>/Child
<id>.md` as `guide/child.json`, one `notion_renamed` notice each), links between
pages point at those docs, titles lose the id, a database's `.csv` is a table and
an empty property table under the title is dropped (`notion_properties_dropped`).
Notion's HTML export imports as cleanly: a `figure.callout` is a callout, its
emoji the tone, a toggle an expandable, a to-do list a checklist, a database a
table with its head row and a page's properties its `meta`.
An `<aside>` is a callout in any Markdown import, its first emoji the tone (else info).

A Logseq or Roam page imports as its outline, not as one deep list: a note led
by `key:: value` lines, or one of bullets with `key::` lines, `((refs))`,
`#` heading bullets or `TODO`/`DONE` (`--outliner` for any note), reads
as [`fromOutliner`](../text/README.md#from-logseq-or-roam) reads it: `title::`,
`tags::` and `alias::` as the `title`, `meta.tags` and `meta.aliases`,
`#` bullets as headings, top-level bullets as paragraphs with their children as
nested lists, fenced bullets as code, `TODO` and `DONE` as checklists, `id::` as
a block's id and `((uuid))` as a `#link` to it, and `[[Page]]`, `#Page` and
`#[[Long page]]` as wikilinks and tags. A folder of Logseq `pages/` keeps its
links between pages as wikilinks, as `.md` notes do.

`--ids` gives every block of the new doc an id, nested ones too, as
[`ids`](#ids) does (a heading a slug of its text, `setup`, `setup-2`; any
other block its type and a number, `paragraph-1`), and lists each on stderr
as `file: path: id setup`; with `--json` each is an `id_added` notice,
`{ code, path, id }`. It works with `-o` and a folder too.

`import notes/ -o docs/ --check` writes nothing: it names each note whose doc is
missing or is not what import would write now, `notes/a.md: docs/a.json differs`
and the first differing line, and exits 1 when any does, 0 when all match, so
CI can keep Markdown notes the source of the docs beside them. `--json` prints
`{ ok, files: [{ file, output, state }] }`, `state` `"same"`, `"missing"` or
`"differs"`; with `--ids` (or `--keep-links`) it compares the docs that import would write.

`import notes/ -o docs/ --dry-run` checks a big migration first and writes
nothing, not even images or attachments: it imports into a temporary folder
through the same code, then prints one line per input with the format it was
read as, its doc, `new`, `would change` or `same` against what is there
now, and its notice counts by code, `notes/a.md (markdown) -> docs/a.json:
new, 1 notice (link_to_doc x1)`; then each image or attachment it would write,
indented, and a total. It works for a file, a folder and every export, and
needs `-o`. `--json` prints `{ ok, files: [{ input, format, output, state,
notices }], attachments: [{ output, state }] }`, `state` `"missing"`,
`"differs"` or `"same"` and `notices` a code's count (`id_added` left out).
With `--watch`, `--check` or `--report` it is a usage error.

`import notes/ -o docs/ --watch` imports the folder, then watches it as
[`watch`](#watch) does (saves within 150 ms count as one, so an editor that
saves by rename reads as one change) and imports each saved note again, one
line each, `notes/a.md -> docs/a.json: 2 notices, written`, or `unchanged`
when the doc would be byte-identical: then it is not written, so its mtime and
git stay quiet. A renamed note moves its doc and rewrites the links to it in
the other docs; a deleted note leaves its doc, named orphaned, and `--prune`
removes it. A new note gets the links other notes already had to it: in each
doc that holds one, `./plan.md#start` becomes `./plan.json#start`, one line a
doc, `docs/a.json: 1 link rewritten`; `--keep-links` leaves them. For a renamed
or a new note only the addresses in the other docs change, so an edit made to
one by hand stays, though the file is laid out anew (`1.0` as `1`, `-0` as `0`,
no byte order mark). A doc is left as it is, with a line on stderr saying why,
when a rewrite would change a value in it (a number too long to keep exactly, a
key twice in one object), when it is not valid JSON or UTF-8 just then, or when
it keeps changing. In a Notion export, a link written without `./` to a page
that was not there becomes a link only when its own note is saved again. Saving
a note writes its own doc anew, over edits made to that doc by hand.
Ctrl-C stops it with exit 0. `--watch` with stdout, a single file,
`--check`, `--report` or `--json` is a usage error.

`import notes.md --report` says what a note would not survive: it imports as
usual, writes the doc back as readable Markdown (front matter kept) and compares
the two by lines, counting Markdown spellings of the same thing as the same:
`*`, `+` or `-` bullets, list numbers, setext or `#` headings, `_` or `*`
emphasis, escapes, line wraps inside a paragraph, indents and trailing spaces.
Each change left is printed by its source line, `-` as written and `+` as
written back, under the notice that explains it (`html_table_kept_as_text`)
or under `other`. A folder (`import notes/ -o docs/ --report`) prints one
row per Markdown note, `notes/a.md: same` or `notes/b.md: 3 changes`, and
the changes too with `--verbose`. `--json` prints `{ file, same, hunks:
[{ line, before, after, notice }] }` (`notice` null for other), a folder's as
`{ ok, files: [...] }`. The exit is 0, or 1 with `--strict` when a note is not the same.

A picture pasted into a note, or Google Docs' *Download as Markdown*, which
writes each image as `![][image1]` with `[image1]: <data:image/png;base64,…>`
at the end, puts the image's bytes in its address. With `-o`, import writes
each lone base64 `data:` png, jpeg, gif or webp to a file beside the doc,
`notes.json` giving `notes-images/<hash>.png`, named by its bytes so a
second import writes nothing new, and points the image block there with its
`width` and `height`; a folder import does the same per note. An svg stays
in the doc (it can carry script) unless `--allow-svg` is given, and one that
does not decode or is over 10 MB stays as written, each with a
`data_image_kept` notice. Without `-o`, or with `--keep-data-images`, they
all stay in the doc, with one `data_images_inline` notice of their bytes.

An EPUB book imports too, `import book.epub -o book.json`: the chapters its
spine lists, in order, each read as an HTML page is (the nav document and a
cover-only page left out), into one doc whose `title` is the book's
`dc:title` and whose `meta` holds its `dc:language`, `dc:creator` and
`dc:date` as `lang`, `author` and `date`. The book's images are written
beside the doc as `book-images/<file>`, and a link to another chapter becomes
its `#anchor`. `--split -o chapters/` writes one doc per chapter instead,
`01-<slug of its title>.json` as `split` names parts, with a link to another
chapter as `./02-tides.json#anchor`. The zip is read with the same limits as
any other (64 MB an entry, 256 MB in all), and a DRM-protected book (one with
`META-INF/encryption.xml`) is refused, exit 2.

A CSV or TSV file imports as one table, `import data.csv -o data.json`: RFC 4180
as a spreadsheet writes it (quoted fields holding commas, `""` quotes and line
breaks, a BOM, CRLF), tabs for a `.tsv`. The first row is the table's head and
the file's name its `title`. A column whose every filled cell is a plain number is
typed `num` in `cols`, so it right-aligns, and its cells keep their text as
written. Rows shorter than the widest are padded with empty cells, with one
`csv_rows_padded` notice; past 10000 rows or 100000 cells the import stops there,
keeping what it read, with one `csv_rows_left_out` notice. `get <doc> <table>
--format csv` writes the table back out.

A Word file imports too, `import report.docx -o report.json`: its Title
style is the doc's `title`, `Heading 1` to `Heading 6` (by name, else
outline level) its headings, numbered and bulleted paragraphs nested lists with
their start number, tables lists of rows (a row marked to repeat as a header
row is the head), hyperlinks and `HYPERLINK` fields links, and bold, italic,
strikethrough, raised (`sup`), lowered (`sub`) and monospace-font runs marks. A
numbered list that goes on after a paragraph or a table goes on with its next
number; a new list, or one set to start again, starts again. The Quote and
Intense Quote styles are quotes, and lines that start with a checkbox (Word's
control, or ☐, ☑ or ☒) a checklist. An equation alone in its paragraph is an
`equation` block in TeX; among other words, in a list, a heading or a table cell,
or with a footnote or endnote reference in it, it is words, such as 1/2 and c².
A tab or a line break in an equation is a space. Footnotes and endnotes are [n]
markers where their references stood (after the equation, for one inside it), the
notes, footnotes first, in one footnote block at the end with their marks and
links. Embedded png, jpeg, gif and webp images are written
beside the doc as `report-images/<file>`, each an image block with its size
and its description as alt. Other content keeps its words; what is left out (a
link within the document, a comment, a linked image, a list number in a table
cell, a part of an equation it cannot read, a sign from a symbol font it cannot
name) is one `docx_left_out` notice per kind with its count. The zip is read
with the same limits as an EPUB's.

An Excel workbook imports as one table, `import book.xlsx -o book.json`: its
first sheet, or the one `--sheet <name>` names (an unknown name is a usage
error listing the sheets), titled `book: <sheet>`, in the shape a CSV import
writes, the first row the head unless `--no-head`, a column of plain numbers
typed `num`. Each cell is its cached value: shared and inline strings as text,
a number as its format writes it when that is a plain number (`0.00`), a
percent, a date (ISO) or a time, else as stored, booleans as `TRUE` and `FALSE`, and
a formula as its cached value only, never evaluated. A currency or common unit
beside a plain number in its format (`0.00" kg"`, `[$kr-414] 0`) goes in the
column's name, `Weight (kg)`, when all the column's cells share it (one
`xlsx_units_in_head` notice), else beside each number; any other unit or word in a
format is left out. A merged range's value fills each of its cells, with one
`xlsx_merged_spread` notice. `--all-sheets` writes one table per sheet under an h2
of its name. The zip is read with the same limits as an EPUB's, and its reading
draws from the import's work budget
(`import_work_spent` where a sheet passes it, the rest left out).

## Convert

```console
$ npx portable-doc convert notes.md notes.tex
$ npx portable-doc convert page.html page.md --callouts github
$ npx portable-doc convert analysis.ipynb analysis.html --standalone
$ npx portable-doc convert notes/ site/ --to html
```

Goes from one format to another in one step: it imports the input as
[`import`](#import) does and renders the doc as [`render`](#render) does,
through the same code, so `convert a.md a.tex` writes what `import a.md -o
a.json` and then `render a.json --format latex -o a.tex` would. The formats
come from the endings: `.md` and `.markdown`, `.html` and `.htm`,
`.ipynb`, `.csv` and `.tsv`, `.epub`, `.org` (Emacs Org) and `.json`
(a doc, rendered as it is) on the way in; `.md`, `.txt`, `.html`, `.tex`, `.xml`
(Confluence storage format), `.1` to `.9` (a man page in that section),
`.docx`, `.ipynb` and `.json` (the doc, not rendered) on the way out.
`--from` and `--to` name a format instead; an ending neither knows is a
usage error that lists them all.

Import's options (`--ids`, `--allow-svg`, `--keep-data-images`,
`--whole-page`, `--all-cells`) and render's (`--standalone`,
`--heading-ids`, `--width`, `--links`, `--callouts`, `--section`,
`--man-section` and the rest) pass through; one the chosen format does not
take, such as `--width` with `--to latex`, is a usage error (exit 2).
Import's notices and render's losses go to stderr, naming the input. Images
import would write beside its doc (a notebook's plots, a pasted `data:`
image, a book's pictures) are written beside the output, or packed into a
`.docx`. The output is never the input, by any path or link.

Given a folder, convert writes each file under it with an ending it reads
(`.json` and `.epub` only with `--from`) to the same relative path under
the output folder with the `--to` format's ending, `notes/a/b.ipynb` as
`site/a/b.html`, one line each, `file -> output`. `--to` is then
required, and the output folder cannot be inside the input. The exit is the
worst of the files': 2 a usage error or a file that cannot be read or written,
else 1 an invalid doc (without `--force`), else 3 converted with
`--round-trip` but some blocks not kept, else 0.

`--report` then prints one table on stdout of what each file lost on the
way, lossiest first: its import notices (counted by code), its render losses
(each block `--round-trip` did not keep, each one a `.docx` wrote as its
words) and the worst of them, then a total line, so the few files of a folder
that lost something are not buried in stderr. `--json` prints `{ files: [{
input, output, notices, losses }] }` instead, `notices` a code's count and
each loss `{ path, reason }`; `--strict` exits 1 when any file has a notice
or a loss. The conversion itself is the same.

`--watch` keeps the output current while you write: after the first
conversion it watches the input file, or the input folder, as
[`watch`](#watch) does (saves within 150 ms count as one, so an editor
that saves by rename reads as one change), converts only the saved input
again and writes its output only when the bytes differ, so a viewer that
reloads on change does not flicker. Each change prints one line,
`notes/a.md -> out/a.tex: 2 notices, written` (or `unchanged`). An
input deleted leaves its output, named as orphaned; `--prune` removes it.
The output is never watched, even beside the input. Ctrl-C stops it with
exit 0; `--watch` with stdout or `--report` is a usage error.

`--dry-run` checks a big conversion first and writes nothing: it converts
into a temporary folder through the same code, then prints one line per
input, `notes/a.md (markdown) -> site/a.html: new, 2 notices (link_to_doc
x2)`, each image it would write beside the output (`new`, `would change`
or `same` against what is there now), and a total. `--json` prints `{ ok,
files: [{ input, format, output, state, notices }], attachments: [{ output,
state }] }`, `state` `"missing"`, `"differs"` or `"same"` and
`notices` a code's count. With stdout, `--watch` or `--report` it is a
usage error.

## Formats

```sh
npx portable-doc formats
npx portable-doc formats --reads --json
```

Every format `import` and `convert` read and `render` and `convert` write,
one row per id from the two tables the commands use, so a format added to
either is listed with no other edit: its name, file endings, whether it is
read, written, written as a binary file (`docx`, `odt`, `pptx`), open in
the playground, and whether it round-trips, read and written both. A read
format's id is the name `convert --from` takes, a written one's the
`render --format` value. `--reads` or `--writes` lists one side only.
`--json` prints `[{ id, name, ends, reads, writes, binary, browser }]`
for scripts; the MCP `formats` tool gives the same list.

## Bundle

```console
$ npx portable-doc bundle guide.json -o guide.pdoc.zip
guide.pdoc.zip: guide.json and no other file
```

Sending a doc means sending its images and attachments too. `bundle` packs
the doc at `doc.json` and every local file it references (an image, a file
link, an embed's file) at its path relative to the doc, into one `.pdoc.zip`
with a `manifest.json` listing each entry's sha256. `--with-linked` also
packs the docs it links to inside its folder, and the docs those link to, with
their files. An address that leaves the doc's folder, is absolute or names a
missing file is left out with a notice, never read. The zip is the same bytes
for the same files: fixed times, entries sorted. `import guide.pdoc.zip -o
guide` unpacks it, checking every entry against its sha256 and refusing any
named outside the folder.

## Outline

```console
$ npx portable-doc outline guide.json
h1 Guide  /blocks/0  id guide
  h2 Install  /blocks/3
    h3 On a Mac  /blocks/5/blocks/1
```

Every heading, nested ones too (in a section, a callout's body, a tab), in
document order, indented by its level, with the block path to edit it at and
its id when set. `h1` to `h6` count as headings, and the text reads old
field names as `render --format text` does. `--json` prints the same as a
list of `{ level, text, path, id }`.

`--numbered` puts a section number before each heading, counted from the top
level present: `1`, `1.1`, `1.2`, `1.2.1`, `2` (a skipped level counts
0), in the list, in the table of contents (`- [1.2 Install](#install)`) and
as `number` in each `--json` row. `--depth N` (1 to 6) lists headings down
to N levels, the top one present counting as 1; `--depth 1` lists only the
top level. Numbers and anchors stay those of the whole doc.

`--anchors` ends each heading with its anchor, `h2 Install  /blocks/3  #install`,
the `#name` that `links`, `get` and `render --heading-ids` use, so it can be
copied into a link; `--json` rows gain `anchor`. It does not go with `--markdown`.

`--markdown` prints a table of contents to paste into a page: a nested list
of links, `- [Install](#install)`, two spaces deeper per level below the top
level present. Each anchor is the id `render --format html --heading-ids`
gives the heading: its own `id`, else a slug of its text, `-2`, `-3` for
repeats. A doc without headings prints
`<file>: no headings` and exits 0; bad JSON or a file that is not a doc exits 2.

Give a folder and each .json doc under it is listed under its name;
`--json` gives `[{ file, headings }]`, and `--markdown` one contents list for
the site: each doc a link to its page by title, `guide.json` to
`guide.html`, its headings beneath linking `guide.html#install`.

## Anchors

```console
$ npx portable-doc anchors guide.json
guide.json:
  #guide  Guide
  #setup  Setup
  #install  Install
  #p1  (paragraph)
$ npx portable-doc anchors docs/ --since main --check
docs/guide.json: #install removed (was "Install"), likely now #installation
docs/guide.json: #intro removed
```

`anchors` lists the names a `#link` can reach in each doc: its heading
anchors, as `render --heading-ids` writes them, and its block ids. A folder
stands for every doc and Markdown note under it. Docs are linked from other
sites, chat and bookmarks by `#anchor`, and renaming a heading breaks those
links without a sound; `--since <ref>` reads each doc at that git commit and
names every anchor or id it had that is gone now, with the heading's text then
and the likely new anchor (a new heading in its place, else a close new name).
A doc deleted since then is named with all of its anchors, and a doc renamed
since then (`git mv`, or git's rename detection) is compared under its new
name. `--check` exits 1 when any anchor was removed, for a docs site's CI;
`--json` prints `{ file, removed: [{ anchor, was, closest }] }` for each doc
that lost any (`deleted: true` for a deleted one), or without `--since`
`{ file, anchors: [{ anchor, heading }] }`. git runs without a shell. At most
10,000 docs at once. Exit 2 outside a git repository or for a ref that is not a
commit.

`--redirects <file>` keeps those outside links working: it also writes a map of
`{ doc, from, to }`, one for each removed anchor with one clear new anchor (none
tied, the rule `links --check --fix` uses), `doc` the doc's path from the top
of the repository. A tied one is named on stderr and left out. With
`--redirects-format js` the file is a small script instead, no network and no
eval: loaded on a page whose path ends with the doc's (`/docs/guide`,
`/docs/guide.html` or `/guide/` for `docs/guide.json`), it swaps an old
`#install` in the address for `#installation` with `history.replaceState`.
`--merge` adds to the map already in the file, so redirects pile up across
releases: an older entry that led to an anchor removed now leads on to its new one.

`--unused` names the sections a reader can reach only by scrolling: each
heading anchor and block id that no doc given links to, grouped by doc, top-level
headings first. A `#name` link counts within its doc, `guide.json#install` and
`[[Guide#Install]]` across docs, each resolved as `links --check` resolves it,
and a toc block counts for the items it shows (`--ignore-toc` leaves those out).
`--min-level 2` skips h1s; `--json` prints `{ file, unused: [{ anchor, text,
level }] }` for each doc with any, `text` and `level` null for a block id.
A doc over 32 MiB is named on stderr and not read, and the run exits 2.

`--rename guide.json#setup --to "Getting set up"` rewords a heading from the
command line, its first run's marks kept, and moves every link to its old anchor
in the docs given (else the doc's folder) to its new one: `#setup` in the doc,
`./guide.json#setup` in others, `[[Guide#Setup]]` and toc items, with the
same edits the editor's Update links makes. Each changed doc is written in
place, and each link moved is named. `--keep-id` gives the heading its old
anchor as its id instead, so no link changes; `--dry-run` names each doc and
link and writes nothing. An anchor the doc has no heading for is a usage error
naming the closest.

## Toc

```console
$ npx portable-doc toc guide.json --write
guide.json: wrote the toc at /blocks/1
$ npx portable-doc toc guide.json --check
guide.json: toc up to date
$ npx portable-doc toc --check docs/
docs/notes.json: toc out of date at /blocks/2; run portable-doc toc --write
```

Keeps a doc's `toc` block in step with its headings. The items of the first
block of type `toc` (nested ones too) become the doc's headings, nested ones
too, each `{ text, level, anchor }`; the anchor is the heading's `id`, else
the slug `render --format html --heading-ids` gives it (`-2`, `-3` for
repeats), so the rendered page's links land. A doc with no `toc` block gets
one after its first top-level heading, or at the top. `--depth N` (1 to 6)
and `--numbered` set the block's `depth` and `numbered` fields. The changed
doc must validate, else its errors are listed, nothing is written and it exits
1. Without `-o` or `--write` it prints the doc; `--write` rewrites the file,
laid out as `format` lays it out. `--check` writes nothing and exits 1 when
the block is missing or out of date, for CI. Both take many files and
folders (`toc --check docs/`): each doc out of date is named on stdout,
current ones are not, and a folder's docs with no `toc` block are left
alone. A doc whose repeated key or inexact number a rewrite would change is
refused (exit 2), as `merge` refuses it.

`--staged` and `--since <ref>` take only the docs that changed, picked as
`validate --staged` and `validate --since` pick them, with `--check` or
`--write`; the files given after `--` are git pathspecs, a doc with no
`toc` block is left alone, and nothing changed exits 0. `--check --staged`
reads each staged doc from the git index; `--write --staged` rewrites the
file in the working tree and says to `git add` it again. `hook install
--format` puts `toc --check --staged` in the pre-commit hook.

```console
$ npx portable-doc toc --check --since origin/main
docs/guide.json: toc out of date at /blocks/1; run portable-doc toc --write
```

## Cards

```console
$ npx portable-doc cards docs
docs/index.json: 2 cards, written
$ npx portable-doc cards docs --check
docs/index.json: 2 cards, up to date
```

A landing page of cards for a folder, kept in step with it. Each doc in the
folder and each subfolder gets one card in a `cards` block of the landing
doc (`index.json` in the folder, or `-o`): the doc's title, its
`meta.summary` or else its first 25 words as `excerpt` gives them, its
`meta.image` when set, and a relative link to it. A subfolder's card takes
the title of its `index.json`, else the folder's name. Docs with
`meta.draft` true are left out. A missing landing doc is made, titled with
the folder's name. The block carries `meta.generated`, so a refresh replaces
only it: the rest of the doc, written by hand, is kept. `--depth N` lists
docs N folders down; `--sort title` orders the cards by title, else they
follow `meta.order`, then the path. `--check` writes nothing and exits 1
when the block is missing or out of date, for CI.

## FAQ

```console
$ npx portable-doc faq --from faq.csv -o faq.json
faq.json: 2 questions, written
```

A support team's FAQ spreadsheet as a docs page. `--from` names a CSV inside
the folder, read as `import` reads one (RFC 4180 quoting, its first row the
column names, at most 5,000 rows). Each row becomes a level-2 heading, the
question, with its answer under it read as Markdown, so links, lists and code
in a cell come through. The doc has `meta.kind` `faq`. The columns are
`question` and `answer`, in any case, or the ones `--question-col` and
`--answer-col` name. With `--group-col` the questions go under a level-2
heading per group, at level 3; rows with no group go under Other. A question
asked twice is merged into the first, its answer added, with a note on
stderr; a row with no answer is named on stderr and left out.

## Tree

```console
$ npx portable-doc tree guide.json
heading  /blocks/0  id guide  Guide
section  /blocks/1  Install Info: Run the installer.
  heading  /blocks/1/blocks/0  Install
  callout  /blocks/1/blocks/1  Info: Run the installer.
    paragraph  /blocks/1/blocks/1/slots/body/0  Run the installer.
```

Every block, nested ones too (in a section, a callout's body, a tab), in
document order, indented by nesting: its type, its block path, its id when set
and the first 40 characters of its plain text. When a `validate` path such as
`/blocks/3/body/2/items/0` is hard to picture, the tree shows where it is.
`--depth N` lists blocks down to nesting level N; `--depth 1` lists only the
top blocks. `--at PATH`, `--at ID` or `--at '#anchor'` prints only the
branch holding one block, found as `get` finds it (a block path, else a block
id, else a heading's page anchor as `render --heading-ids` writes it): each of
its ancestors, then the block and what it holds, indented as above; `--depth`
then counts from that block. A path with no block exits 2 naming the deepest
block path on the way; an id or anchor with none exits 2 naming the nearest id
or anchor. `--json` prints the same as a list of
`{ type, id, path, depth, text }`, depth 1 for a top block, with
`ancestor: true` or `false` on each row under `--at`. An empty doc prints
`<file>: no blocks` and exits 0; bad JSON exits 2.

## Stats

```console
$ npx portable-doc stats notes.json
notes.json: 4 blocks (callout 1, heading 1, paragraph 2), 12 words, 1 heading, 1 link, 0 images, 1 min read
```

How big a doc is: its blocks by type, nested ones too (in a section, a
callout's body, a tab), the words in its plain text as `render --format text`
prints it, its headings, links and image blocks, and a reading time at 230
words a minute, rounded up. Give a folder, or more than one file, and each
doc gets its line, then a `total` line. `--json` prints one doc as
`{ file, blocks, types, words, headings, links, images, minutes }`, and more
than one as `{ docs, total }`. `--sections` adds, under each doc's line, one
line per part cut at each top-level heading of the shallowest level present
(blocks before the first heading are the intro): the heading's text, its
words, reading minutes and blocks; in JSON each doc gains
`sections: [{ heading, path, words, minutes, blocks }]`, `heading` null
for the intro and `path` the part's first block, as `/blocks/N`.
`--top N` keeps only the N docs with the most words, most first, ties in
file-name order: one line each with its words, reading minutes and blocks
(its sections under it with `--sections`), then the `total` line of every
doc; in JSON, `{ top, total }`. N is a whole number from 1.
`--csv` prints, for a spreadsheet, a header row
`file,words,minutes,blocks,headings,links,images`, one row per doc in
file-name order (with `--top`, only the top docs) and, for more than one
doc, a `total` row of every doc; a file name holding a comma, quote or line
break is quoted as RFC 4180 says. It cannot go with `--json` or
`--sections`. `--markdown` prints the same rows as a Markdown table to paste
into a pull request or a wiki, under the header
`| File | Words | Minutes | Blocks | Headings | Links | Images |`, with a
bold `**Total**` row for more than one doc and, with `--sections`, each
doc's sections as indented rows under it; a `|` or line break in a file
name is escaped. It cannot go with `--json` or `--csv`.
`--readability` adds how hard the prose is to read: its sentences, the
words a sentence on average, the longest sentence in words with the path of
its block, and a reading ease score, Flesch for English (`meta.lang`
absent or `en`; higher is easier, syllables counted by vowel groups) and
LIX for any other language, which reads Norwegian, Swedish and Danish (lower
is easier). A sentence ends at `.`, `!`, `?` or `…` before a space, or at
a line break; headings are not sentences, and code, terminal, table and
equation blocks are left out. With `--sections` each section gets its own;
in JSON a doc and each section gain `readability: { sentences, averageWords,
longestWords, longestPath, measure, score }`, `measure` `Flesch` or
`LIX`, `longestPath` and `score` null with no sentence; `--csv` adds
the columns `sentences,average_words,longest_words,longest_path,measure,score`
and `--markdown` the columns Sentences, Words a sentence, Longest and Score.
With a `budget` in `portable-doc.json`, the one `check` reads (its
`paths` folders included), each doc's line ends with the share of its
limits it uses, `budget words 95%, minutes 41%` (rounded down; only the
limits set), and with `--sections` each section's line with its share of
`sectionWords` and `sectionMinutes`. In JSON a doc gains
`budget: { words, minutes }`, null where a limit is unset, with
`sections: [{ heading, path, words, minutes }]` under `--sections`;
`--csv` adds `budget_words,budget_minutes`. With no budget nothing is
added; `--no-config` leaves the file out. `--near 90` (90 when no number
follows) prints only the docs at or over that percent of any limit, the doc's
or a section's, highest first: one line each with its highest percent, then
each section at or over it, or `no doc is at or over 90% of its budget`; in
JSON `{ near, docs: [{ file, percent, budget }] }`. A CI step can warn with
it before `check` fails. It needs a budget and cannot go with `--csv`,
`--markdown` or `--top`.
`--since <ref>` says how much the docs changed since a git commit (a tag,
`main`, `HEAD~1`), for a release note: for each doc under the files and
folders given, its words, headings, links and images then and now with the
difference, `words 120 → 160 (+40)`, then a `total` line of every doc on
each side. A doc added since then is named `added`, one deleted
`removed`, and one moved with `git mv` (git's rename detection) is
compared under its new name, `renamed from <old name>`. Docs that did not
change are left out unless `--all`. Both sides are read as `diff --rev`
reads them, git run without a shell, up to 10000 docs a side, each under
32 MiB. `--json` prints `{ since, docs: [{ file, was, then, now, delta }],
total: { then, now, delta } }`, `then` null for an added doc and `now`
null for a removed one; `--markdown` prints a table to paste into release
notes, `| File | Change | Words | Headings | Links | Images |`, with a bold
`**Total**` row. It cannot go with `--csv`, `--sections`,
`--readability`, `--top` or `--near`, nor read stdin; outside a git
repository, or with a ref that is not a commit, it exits 2.
`--by folder` sums the docs per folder of a docs tree organised by area
(`guides/`, `reference/`), to see where the writing is: one line per
folder, most words first (ties by name), with its docs, words, headings,
links, images and reading minutes, then the `total` line. A folder is cut
`--depth N` levels under each folder given (1 when not given), so at depth
1 `docs/reference/api/keys.json` counts under `docs/reference`; a doc
nearer the top counts under the deepest folder it has, and a file given on
its own under its folder. `--json` prints `{ by, depth, folders: [{ folder,
docs, words, headings, links, images, minutes }], total }` and
`--markdown` a table with a bold `**Total**` row, under the header
`| Folder | Docs | Words | Headings | Links | Images | Minutes |`. With `--since <ref>` each
folder's docs, words, headings, links and images are given then and now with
the difference, `--json` as `folders: [{ folder, then, now, delta }]`
beside `since` and `total`. It cannot go with `--csv`, `--sections`,
`--readability`, `--top`, `--near` or `--authors`, nor read stdin.
`--by tag`, `--by kind` and `--by owner` print the same lines per tag
(`meta.tags` and `#tags`), doc kind (`meta.kind`, else the
`portable-doc.json` kind whose `match` takes the doc) or owner
(`meta.owner`), counted as stats counts each doc; a doc with none goes
under `(none)`, and one with several tags counts under each, with a note
that the groups add up to more than the total. `--json` prints `{ by,
groups: [{ group, docs, words, headings, links, images, minutes }], total,
overlap }` and `--markdown` heads the first column Tag, Kind or Owner.
They take no `--depth` and no `--since`.
`--trend week` (or `month`) says whether the docs are growing, shrinking
or rotting: at the end of each week (UTC, from Monday) or month it reads the
last commit before that end from git, git run without a shell, and counts the
docs under the files and folders given there as `stats` counts them: one
row per period, from the first commit's to the newest's, with its docs, words
and top-level sections. `--since 2026-01-31` leaves out the periods before
the date, and only the newest 104 periods are kept. `--problems` adds each
period's `check` problems by check (validate, lint and links, lint with
`portable-doc.json`'s choices; links are checked against the folder now).
Each version is read once, up to 32 MiB, as `history` reads it.
`--json` prints `[{ period, docs, words, sections, problems }]`,
`problems` null without `--problems`. Outside a git repository it exits 2.
`report --trend` draws the same series on the report page.
An unreadable file or bad JSON exits 2 and gets no row.

## Find

```console
$ npx portable-doc find "fuel dock" docs
docs/harbour.json  /blocks/3/slots/body/0  paragraph  The fuel dock opens at six.  (under Hours)
docs/visits.json  /blocks/1  paragraph  …after the long swim, call the fuel dock on channel 9.
```

Where a sentence lives in a folder of docs: each block, nested ones too (in a
section, a callout's body, a tab), whose plain text holds the words. Case does
not count, and runs of spaces and line breaks count as one space. Each line is
the file, the block path, the type and the text around the words, then
`(under Hours)`: the nearest heading before the block, so you know which
section to open; a block before any heading has none. When a block
and a block inside it both hold the words, only the inner one is listed. Give a
folder and every `.json` file under it is read. `--type image` lists only
blocks of that type, and the words become optional: `find --type image docs`
lists every image in the folder, nested ones too. An unknown type exits 2 and
names the closest one. `find --regex 'TODO|FIXME' docs` matches a JavaScript
regular expression (`u` and `i` flags) instead of the words, such as
`\d{3}-\d{4}` for a phone number; every argument is then a file or folder.
A pattern that does not compile, or that can match empty text, exits 2.
`--files` prints each file that has a match once instead, with a tab and
its count of blocks, such as `2 blocks`, in file-name order, so
`find --files TODO docs | cut -f1` lists the docs to open; it works with
`--type` and `--regex` too.
`--json` prints a list of `{ file, path, type, snippet, under }`, `under`
the heading's text or `null`, or of
`{ file, blocks }` with `--files`. Exit 0 when a
block holds the words, 1 when none does, 2 for an unreadable file, bad JSON
or a file that is not a doc.

## Search

```console
$ npx portable-doc search "install cli" docs
docs/start.json#install  2.53  Install  Run npm **install** portable-doc to add the **CLI** to your project.
docs/faq.json#upgrading  1.96  Upgrading  When a newer release is out, **install** it again from the **CLI**.
```

The sections that best answer a few words, across a folder of docs: each doc is
split at its headings, nested ones too, and each section is ranked by BM25 over
its words. A word in the heading counts three times; case and accents fold, so
`cafe` finds `Café` and `ø` reads as `o`; common English and Norwegian
words such as `how`, `the` and `og` are left out. Each line is the
file and the section's `#anchor`, as `render --heading-ids` writes it, the
score, the heading and a one-line snippet with the matched words as
`**word**`. Blocks before a doc's first heading make a section of their own,
shown as the file alone. `find` lists every block that holds the exact words in
file order; `search` puts the best sections first. `--limit 3` prints at most
three (default 10). `--json` prints a list of `{ file, anchor, heading, path,
score, snippet, blocks }`: `path` the heading's block path and `blocks` the
paths of the section's blocks that hold a word.

`--index search.json` answers from the file `portable-doc index` wrote for the
same files, named as search is given them, so a large folder answers at once:
while every doc keeps the size and time stamped there, or else the same bytes,
no doc is read, and the ranking and snippets are those a fresh build gives. When
a doc was added, removed or edited since, every doc is read as without it, and
`--update-index` rewrites the file, keeping each doc's page address. The
`index` key of `portable-doc.json` gives the file too. Exit 0 when a section
holds a word, 1 when none does, 2 for an unreadable file, bad JSON, a file that
is not a doc or an index that cannot be rewritten.

`--serve` keeps one folder's search open on `127.0.0.1` for an editor plugin, a
script or a local docs site: it builds the index once, prints its address (`--port`
picks the port; the default 0 takes a free one) and answers `GET /search?q=<words>&n=<limit>`
with the list `--json` prints, and `GET /health` with `{ docs, built }`. Saves rebuild
the index, and a check every two seconds catches changes missed by the file watcher.
It answers only a Host header of `127.0.0.1` or `localhost` (403 otherwise, so a page
that points its own name at this machine gets nothing), sends no CORS headers, refuses
a `q` over 500 characters or an `n` over 100, gives each request 2 seconds and reads
no doc outside the folder. Ctrl-C stops it.

## Which

```console
$ npx portable-doc which "harbour notes" docs
docs/notes.json  Harbour notes
$ npx portable-doc which berths docs
docs/guide.json#berths  Harbour guide
```

The doc a few words name, for scripts and people who know a doc by its title,
not its path. Each doc under the folders (the current folder when none is
given) is ranked by how well the words match its title, its `meta.aliases`
and its headings, folded as `search` folds them: case and accents fold and
common words such as `the` are left out. A word matches a word that is the
same, that it starts, or that is one letter off. A title match weighs 3, an
alias 2 and a heading 1, times the share of the words it holds, and at least
half the words must match. It prints the best doc's path, or with a heading
match its `path#anchor`, and its title. `--all` lists the best 10 with
their scores, `--json` prints `[{ path, anchor, title, score }]`. No
body text is matched, so a folder of 10,000 docs answers in well under a
second. Exit 0 when a doc matches, 1 when none does, 2 for an
unreadable file, bad JSON or a file that is not a doc.

## Related

```console
$ npx portable-doc related docs
docs/guide.json
  0.42  docs/notes.json
docs/notes.json
  0.42  docs/guide.json
```

For each doc, the docs most like it, so a reader who finishes a page finds what
else covers the same ground. Every pair is scored in one pass over the words
`search` indexes (folded, a heading word counted three times, common words left
out, each word weighted down by how many docs hold it): the cosine of the two
docs' word weights, plus 0.1 for each tag both use and 0.2 when either links to
the other. No network, no model. `--top 5` lists five for each (1 to 10,
default 3), `--doc docs/guide.json` only that doc's, and `--json` prints
`[{ doc, related: [{ doc, score }] }]`. `--write` ends each doc with a
Related section, a heading with id `related` and a list (id `related-list`)
linking each match by its title; a later run replaces that section rather than
adding another, and does not count it as words or links. Exit 0 listed or
written, 1 when a doc would not validate with its section and is left as it is,
2 for a usage error or a doc that cannot be read or written.

## Duplicates

```console
$ npx portable-doc duplicates docs --min-words 5
2 copies, identical
  docs/guide.json: /blocks/2  Stop the server before you back it…
  docs/notes.json: /blocks/4  Stop the server before you back it…
```

Finds the warnings, prerequisites and install steps copied into many docs,
so copies that drift apart are seen before readers get two answers. Every
paragraph, list item and callout of at least `--min-words` words (default
20) is read with its words folded as `search` folds them. Copies with the
same words make one group; a text whose word 3-grams overlap another's by
`--similarity` or more (0.5 to 1, default 0.9; one word changed in 30 scores
about 0.8) joins it, marked `differs` with the words it adds (+) and lacks
(-). Only texts that share one of their rarest 3-grams are ever compared, so a
folder of thousands of docs takes seconds. `--json` prints `[{ similarity, copies: [{ file, path }] }]`.
Exit 0 listed, 2 for a usage error or a doc that cannot be read.

## Vars

```json
{ "vars": { "product": "Acme", "version": "2.3", "support": "help@example.com" } }
```

A product name, the current version, a support address or a download link,
written once in `portable-doc.json`'s `vars` (names of letters, digits and
dashes, each to a string) instead of in hundreds of docs, so a rename or a
release is one edit. Each `{{name}}` in a doc's text and link addresses is
filled with its value when `render`, `publish`, `convert`, `excerpt` and
`feed` write output; the doc file keeps `{{name}}`. Code blocks, inline code
and text with a code mark keep `{{ }}` as written, `\{{name}}` writes a
literal `{{name}}`, and a name the config lacks stays as written. A filled
link address that would be `javascript:`, `data:` or `//host` is refused
and stays as written. `portable-doc vars docs` lists each var with its value
and how many times the docs use it (`--json`: `[{ name, value, uses }]`);
`check` names each unknown `{{name}}` with the closest var, and notes a var
no doc uses. The playground fills vars when its Settings hold a
`portable-doc.json`. `new --template`'s own `{{placeholders}}` are filled
when the doc is made, so none is left to read as a var (unless
`--keep-placeholders` keeps it).

## Redact

```console
$ npx portable-doc redact guide.json -o public/guide.json
guide.json: /blocks/1/content/0/value: email (17 characters)
guide.json: /blocks/5: private (212 characters)
```

Takes out, before a doc goes out, email addresses, phone numbers, keys and tokens
(by their shapes, and long random hex or base64 in code), addresses only the
writer's network reaches (as lint's `link-local` reads them) and blocks with role
`private` or `meta.private: true`. Each finding becomes `[redacted <kind>]` and is
printed by file, path, kind and length, never the text found. `-o` writes the
result, `--check` exits 1 when anything would go, for CI, `--keep` leaves kinds,
and portable-doc.json's `redact.allow` lists strings never redacted.

## Index

```console
$ npx portable-doc index docs -o search.json --base-url https://example.org/docs/
search.json: 2 docs, 7 sections
```

The search index of a folder as one compact JSON file, so a static docs site
(a Hugo, Next.js or plain HTML one) can search its pages with no server and no
index of its own. It holds what `search` builds: each doc split at its
headings, nested ones too, each section's heading, `#anchor`, block paths and
texts, and each folded word with the sections that hold it and its weight there,
a heading word three times. The reader `@portable-doc/cli/search-reader` is one
file with no imports, so a browser loads it as is, and `searchFile(index,
words, { limit })` answers with the sections `search --json` gives, in the
same order with the same scores and snippets, plus each doc's `url`:

```js
import { searchFile } from './search-reader.js';
const index = await (await fetch('/search.json')).json();
searchFile(index, 'install windows', { limit: 5 }); // [{ file, url, heading, anchor, score, snippet, ... }]
```

`--base-url` gives each doc a page address, its path under the folder with
`.json`, `.md` or `.markdown` replaced by `--ext` (`.html` by default,
or `/` for folder-style addresses); with no `-o` the index goes to stdout.
`--sitemap` also writes `sitemap.xml` beside the index, each page's
address with the day its doc last changed in git, and `robots.txt` naming
it (one already there is kept unless `--force`); drafts and docs with
`meta.noindex` are left out. A `sitemap.xml` already there that index did
not write is kept too, and nothing is written (exit 2), unless `--force`.
At most 10,000 docs, and an index over 20 MB stops with a message. Exit 0
when written, 2 for a usage error, an unreadable file, bad JSON, a file that is
not a doc or an index too big to write.

## Tasks

```console
$ npx portable-doc tasks notes
notes/standup.json
  [ ] Book the room  (under Actions)  /blocks/3/items/0
  [ ] Send the agenda  (under Actions)  /blocks/3/items/0/children/0/items/1
```

The checklist items still open across a folder of docs, so no doc has to be
opened to see what is left. A checklist is a list with `task: true`; its items
are found at any depth: in a section, a callout body, a tab or a nested list.
Each line is the item's box, its words, `(under <heading>)` for the nearest
heading before it and its block path, grouped by file. A folder stands for
every `.json` file under it, with the same `portable-doc.json` skips as
`check`; a doc with no checklist prints nothing. `--all` lists the done items
too, as `[x]`. `--json` prints a list of `{ file, path, index, checked,
text, under }`: `path` the list's block path and `index` the item's place in
it. `--markdown` prints one checklist to paste into an issue, each item with its
file and heading. `--count` prints each file's open and done count, as JSON
with `--json`. Exit 0; with `--check` exit 1 while any item is open, for a
release checklist in CI. Exit 2 for an unreadable file, bad JSON or a file that
is not a doc.

```console
$ npx portable-doc tasks docs --by owner --today 2026-12-03
@ada
  [ ] @ada send the draft due:2026-12-01  (under Actions)  (overdue)  docs/monday.json  /blocks/2/items/0
@bo
  [ ] @bo review  (under Actions)  docs/monday.json  /blocks/2/items/1
(no owner)
  [ ] Book the room  (under Actions)  docs/monday.json  /blocks/2/items/2
```

Meeting notes become an action list: an item that starts or ends with
`@name` (letters, digits, `-` and `_`) has that owner, and one with
`due:YYYY-MM-DD`, `due:today` or `due:tomorrow` has that due date; the
item's words stay as written. `--owner ada` lists one owner's items,
`--overdue` only the open items due before today, marked `(overdue)`, and
`--by owner` groups by owner instead of file, the unowned last. `--today`
sets the day those count from, the current date in UTC by default. `--json`
rows carry `owner` and `due` when the item names them, and `--markdown`
names them after the file. `--check --overdue` exits 1 only while an item is
overdue.

`--ics` turns the action items into a calendar file, so they show up in
Outlook, Google Calendar or Apple Calendar: one to-do (an iCalendar VTODO)
per open item with a due date, `--all` adds the open items with none.
Each to-do has the item's words, its due day, the doc's title and heading,
the doc's `meta.tags` as categories and the owner as `X-OWNER`; with
`--base-url` its page's address too. `-o tasks.ics` writes the file.
Its UIDs come from each doc's path and the item's id (else its block path)
and its DTSTAMP from the newest doc's last git commit, so a second run gives
the same file and a calendar that imports it again updates the to-dos rather
than doubling them. `--owner ana --ics` makes one person's calendar.

## Words

```console
$ npx portable-doc words docs --not-in words.txt
3  harbor  docs/harbour.json:/blocks/2
1  recieve  docs/visits.json:/blocks/0/slots/body/1
```

Spell checkers do not read PortableDoc JSON, so `words` lists each distinct
word of the docs' plain text, most frequent first: its count, the word, and
the file and block path where it is first seen. A word is a run of letters and
digits in any script, with single apostrophes or hyphens inside it, and case
does not count (Unicode case folding, so `Harbour` and `harbour` are one
word). A word is counted once, in the innermost block that holds it. Give a
folder and every `.json` file under it is read. `--not-in words.txt` reads
a file of allowed words, one per line, with `#` comment lines, and lists only
the words not in it, so a team keeps a project dictionary and CI shows new or
misspelled words. `--skip-type code,code-tabs,terminal` leaves out every
block of those types and every block inside them, so identifiers from code
samples stay out of the list; an alias stands for its type, and an unknown
type exits 2 and names the closest one. `--min 3` hides words seen fewer than three times.
`--json` prints a list of `{ word, count, places }`, with up to five
`{ file, path }` places per word. Exit 0 when listed, 1 when `--not-in`
lists any word, 2 for an unreadable file, bad JSON or a file that is not a doc.

`--top` lists instead the 30 words the docs use most (`--top 10` for ten, up
to 500), with each one's count and share of all words, so writers spot
overused jargon and a team sees its real vocabulary. Code, link addresses and
ids are not read, words fold as search folds them (case and accents), a word
ending in s counts with the word without it when the docs use both, and the
common words search skips are left out. `--bigrams` counts two words side by
side instead, such as `rate limit`; `--per-doc` gives each doc its own top
ten; `--json` prints `{ word, count, share }` rows.

`--unknown` lists the words lint's spelling rule names, from the same
dictionaries (portable-doc.json's `lint.dictionaries` and `lint.words`) and
the same words: text runs, not code, links, ids or terms, folded as the rule
folds them. Each comes with its count, the `file:path` it is first seen at and
`likely typo of "receive"` when a known word is one edit away and the word is
seen once or twice; `--json` gives `{ word, count, first, typo }`.
`--write words.txt` then adds every listed word not flagged as a typo to that
word list, a file inside the folder read, one per line, sorted and without the
words it holds, and prints how many it added, so a team turns on the spelling
rule in one step and is left with the typos to fix.

## Terms

```console
$ npx portable-doc terms --suggest docs
email (7 uses)
  5  email  docs/visits.json:/blocks/2
  2  e-mail  docs/harbour.json:/blocks/0
GitHub (5 uses)
  4  GitHub  docs/setup.json:/blocks/1
  1  Github  docs/visits.json:/blocks/4
```

lint's terms rule holds a team to its spellings once they are in
`lint.terms` (see [Lint](#lint)), but nobody knows which pairs to list until a
reviewer spots one. `terms --suggest` reads the words of every doc, as the terms
rule reads them (code, maths, terminal blocks and addresses left out), and groups
those that differ only by case, a hyphen or a space: `email` and `e-mail`,
`Github` and `GitHub`, `login` and `log in`. Each group with two spellings or
more is listed, most used spelling first, with each spelling's count and the file
and block path where it is first seen. A capital at a sentence start is not a
spelling of its own: `Email` opening a sentence counts as `email` when the docs
write `email` elsewhere. A folder stands for every `.json` doc and `.md` note
under it; at most 10,000 docs are read, each at most 32 MiB, and at most 500
groups listed.

`--write` adds each group whose most used spelling has at least 3 uses and 70
percent of them to `lint.terms` in `portable-doc.json` (the nearest one, else a
new one in the working folder), mapping each other spelling to it, and prints what
it added; a two-word spelling (`in to` is right beside `into` in its place),
a spelling only its first capital apart and a word `lint.terms` names already
are left out. `--json` prints a list of `{ uses, spellings, added }`.
Exit 0 when listed, 2 for an unreadable file, bad JSON, a file that is not a doc
or a `portable-doc.json` that cannot be written.

## Cite

```console
$ npx portable-doc cite papers --references refs.json
cited:
  knuth1984  2  papers/intro.json, papers/method.json
missing:
  lamprt1994  1  papers/method.json  closest lamport1994
unused:
  unused2001
```

A research folder with a references doc needs to know which references are
used, which citations point at nothing and which entries could go. `cite` reads
every `[@key]` citation in the docs, as the Pandoc and Quarto imports keep them
(inline code such as `[@knuth1984, p. 4]`), and the references doc
`portable-doc.json`'s `references` names (or `--references`): a block per
entry, its id the citation key, as `import refs.bib` writes it. It lists each
cited key with its count and the docs citing it, most cited first; then missing,
each key cited that no reference has, with the closest key within 2 edits; then
unused, each reference no doc cites (one that is a missing key's closest is taken
as meant, so not listed). Without a references doc it lists the cited
keys only. A folder stands for every `.json` doc under it; at most 10,000 docs
are read, each at most 32 MiB.

`--check` exits 1 when a citation is missing, for CI. `--json` prints
`{ references, cited, missing, unused }`. Exit 0 when listed, 2 for an
unreadable file, bad JSON or a file that is not a doc.

## Tags

```console
$ npx portable-doc tags docs
3  ops
1  Ops
1  ops/oncall
$ npx portable-doc tags docs --similar
ops (4 uses)
  3  ops
  1  Ops
$ npx portable-doc tags --rename ops operations docs --write
docs/pager.json: /meta/tags: ops -> operations
docs/pager.json: /blocks/1/content/1: #ops/oncall -> #operations/oncall
2 changes
```

Docs carry tags in `meta.tags` (from front matter, Notion, Keep, Bear and more)
and as `#tag` nodes in their text, and a folder grows near-duplicates such as
`ops`, `Ops` and `operations`. `tags` lists each tag with its count of uses,
most used first; a nested tag such as `ops/oncall` is a tag of its own.
`--docs` lists the docs that use each tag, `--similar` groups the tags that
differ only by case, a plural s or a hyphen, and `--json` prints a list of
`{ tag, count, docs }` (with `--similar`, of `{ uses, tags }`).

`--rename <old> <new>` rewrites the tag in each doc's `meta.tags` (a tag already
there is not repeated) and in each `#tag` node or mark, nested tags too:
renaming `ops` turns `#ops/oncall` into `#operations/oncall`. `--remove <tag>`
drops the tag and those nested under it; a `#tag` node goes from the text. Each
change is printed; nothing is written without `--write` (`--dry-run` says so
outright), and a doc that would not validate after the change is left as it is
(exit 1). A folder stands for every `.json` doc under it; at most 10,000 docs
are read, each at most 32 MiB. Exit 2 for an unreadable file, bad JSON, a file
that is not a doc or one that cannot be written.

`--index` writes a page per topic: `tags/<tag>.json` under the first folder
given (or `--out <folder>`), each a list of links to the docs carrying the tag
with their `meta.summary` or first words, by title, and `tags/index.json`
linking every tag page with its count of docs. The pages carry
`meta.generated: true`, are rewritten on each run and are never read back as
docs; with `lint.tags` set, a tag outside it gets no page and a note.
`publish --tag-pages` adds the same pages to a site, in its own form.

## Strings

```console
$ npx portable-doc strings export guide.json --to nb -o guide.nb.xlf
wrote guide.nb.xlf: 6 units
$ npx portable-doc strings import guide.json guide.nb.xlf -o guide.nb.json
untranslated: /blocks/3/caption, source words kept
```

Translation tools such as Weblate, Crowdin, Poedit and Lokalise read XLIFF 2.0
and gettext PO, not PortableDoc JSON. `strings export` writes one unit per
text a reader sees (the title, headings, paragraphs, list items, table cells,
tab labels, expandable summaries, quote sources, button and note labels,
bylines, alt and caption), keyed by its JSON pointer, with the block type as a
note; code, terminal, diff, equation and filetree blocks are left out, and so is
a label, quote source, byline item, plain list item or plain table cell that is
only an address, a number or an ISO date. Code inside a sentence is not
translated either: it is a placeholder, and the note shows the code it stands
for. `--format po` writes PO,
the pointer as each entry's `msgctxt`. `--format csv` writes a spreadsheet
for teams without a translation tool: columns `id` (the pointer), `type`,
`source`, an empty `target` and `note` (what each placeholder stands for),
UTF-8 with a BOM so Excel opens it, each cell guarded against formulas. Marks,
links and other inline nodes are placeholders, `<pc id="1">…</pc>` and
`<ph id="2"/>` in XLIFF and `<1>…</1>` and `<2/>` in PO and CSV; a
translator keeps them around the right words and they come back as they were.
`strings import` reads the file (XLIFF or PO by its content, CSV by its header
row, separated by commas, semicolons or tabs), puts each translation at its
pointer, sets `meta.lang` to the file's target language (or `--to`) and keeps
ids and structure. A unit with no translation (or a fuzzy PO entry), or whose
placeholders do not match the source, keeps its source words; one whose source
changed since the export is left alone; each is listed on stderr. Exit 0 when
written, 1 when the translated doc does not validate (its errors are listed and
nothing is written), 2 for a usage error, an unreadable file, bad JSON or a file
that is not a doc.

## Translations

```console
$ npx portable-doc translations docs
layout suffix, source en
lang  done  missing  incomplete  stale
de    0     1        0           1
nb    1     0        1           0

missing     de  faq.de.json  no translation of faq.json
stale       de  guide.de.json  guide.json changed its words in 3f2a9c1
incomplete  nb  guide.nb.json  lacks "Upgrading"
```

Docs kept in several languages fall behind quietly. `translations` reads a
folder kept as `guide.json` beside `guide.nb.json` and `guide.de.json`, or as
top-level `en/`, `nb/` and `de/` folders named by language tags (`portable-doc.json`'s
`translations.layout`, `"suffix"` or `"folders"`, overrides the guess), pairs
each source doc (`--source`, default `en`) with its translations and, for each
language that has any, names the source docs with no translation, the
translations lacking sections the source has or holding extra ones (headings
matched by id, else by place among the headings of their level), and, in a git
repository, the translations whose newest commit is older than the source's
newest commit that changed its words; a commit that only reorders keys or
re-indents does not count. git runs without a shell.

`--check` exits 1 on any problem, for CI. `--json` prints `{ languages, problems }`;
the MCP `translations` tool gives the same for docs sent to it, without the git part.

## Excerpt

```console
$ npx portable-doc excerpt guide.json --chars 60
Getting started Install the package, then open a terminal…
```

A site's `<meta name="description">`, a feed item or a search result needs a
doc's first words as one line. `excerpt` prints the first 40 words of the
doc's readable text, ending in `…` when it cut, as `toExcerpt` from
`@portable-doc/text` writes it: code, tables, the toc, images and dividers
are left out, a link keeps its words and a list its items' words.
`--words N` (1 to 500) and `--chars N` (20 to 1000) set the length; the
characters count `…` and are graphemes, so the cut falls after a whole word
and never inside an emoji. Given both, the shorter cut wins; `--chars` alone
drops the 40-word default. `--section install` (or `#install`) excerpts
only the blocks under the top-level heading with that id or anchor; a name
the doc has not exits 2, naming the closest section and every one. Give a folder, or more
than one file, and each doc gets a `file: excerpt` line; `--json` prints a
list of `{ file, excerpt }`. A doc with no words prints an empty excerpt and
exits 0; a length out of range exits 2, as does an unreadable file, bad JSON
or a file that is not a doc.

`--index site/docs.json` writes what a static site's index page, tag pages and
"recent docs" need as one JSON file: `{ docs }`, a row per doc under the
folder (`portable-doc.json`'s skips applied) of `{ path, title, excerpt,
date, updated, tags, words, minutes, draft }`. The title is the doc's
`title`, else its first heading, else its file name; `date`, `updated` and
`tags` come from its meta as importers name them (`keywords` reads as tags);
the excerpt follows `--words` and `--chars`, and words and minutes are
`stats`' counts. Rows go newest `date` first, undated ones last, then by
path. A doc with `meta.draft` true is left out unless `--drafts`, and
`--by-tag` adds `tags`, each tag (sorted) with its docs' paths. Nothing comes
from the clock, so the file diffs cleanly when committed. At most 10,000 docs,
each under 32 MB; a doc that cannot be read exits 2 and writes nothing.

## Meta

```console
$ npx portable-doc meta guide.json --suggest-summary
The fuel dock opens at six; see the harbour notes. Install the CLI with npm, then run check on your docs.
```

`meta.summary` feeds excerpts, feeds and search, but most docs have none.
`meta --suggest-summary` drafts one from the doc's own sentences for a writer
to accept or edit. The prose is cut into sentences as `long-sentence` cuts it,
headings, code, tables and callouts left out; each sentence scores the sum of
its words' weights, a word's count in the doc against how many of the docs
given hold it, as `related` weighs words. The best `--sentences N` (default 2)
are printed in the doc's order, at most 600 characters, cut after a whole word;
a tie goes to the earlier sentence. No model and no network, so two runs print
the same lines. A folder prints one `file: summary` line per doc.

`--write` sets `meta.summary` where it is missing or blank, if the doc still
validates, and keeps a summary written by hand unless `--force` is given too.

## Versions

```console
$ npx portable-doc versions --check
```

- Checks docs kept per product version: `portable-doc.json`'s
  `"versions": { "folders": ["v1", "v2"], "latest": "latest" }` lists the
  version folders oldest first (each must be a folder), and `latest` names the
  folder `publish --latest` writes the newest version's pages under.
- Names each link from a doc in one version to a doc in another (a link into
  the latest folder is fine), and each doc an older version has that the newest
  lacks, by its path in the version or a newest doc's `meta.aliases`. An
  older doc with `meta.removed` set to true is counted as removed, not missing.
- `--json` prints each version's links, missing and removed docs;
  `--check` exits 1 on a crossing link or a missing page. Nothing is
  fetched: versions are folders, not git refs.

## Feed

```console
$ npx portable-doc feed posts --base-url https://example.org/blog -o feed.xml
posts/notes.json: no meta.date or meta.published as an ISO date, left out of the feed
feed.xml: 12 entries
```

A blog or changelog kept as docs gets a feed readers can follow. Each `.json`
doc under the folder is one entry, newest first and then by path: its title
(else its first heading, else its file name), `meta.date` or
`meta.published` (an ISO date, a bare day being midnight UTC) as published,
`meta.updated` as when it changed, a 160-character `toExcerpt` summary and a
link to its path under `--base-url`, `.json` replaced by `--ext` (`.html`
by default, or `/` for folder-style addresses). Its id is a `tag:` URI from
the host, the published day and the path, so it holds from one build to the
next. A doc with `meta.draft` true is left out; so is a doc with no date,
named in one stderr line. `--format atom` (the default) writes Atom 1.0, every
text XML-escaped; `--format json` writes JSON Feed 1.1. `--title` and
`--author` name the feed (the folder's name by default), `--limit N` keeps
the newest N and `--content` adds each doc's rendered HTML. `-o` writes a
file instead of stdout. With `-o`, `--per-tag` also writes
`feeds/<tag>.xml` (`.json` with `--format json`) beside it for each
tag in the docs' `meta.tags`, titled `<title> — <tag>`, with the same
entry rules and `--limit` per feed, each file named on stderr; a tag's
file name is its slug, `-2` and `-3` added when two tags slug alike,
and `--tags a,b` writes only those tags' feeds. `--base-url` is required
and must be http or https; without it, or with an unreadable doc or bad JSON,
feed exits 2 and writes nothing.

## Digest

```console
$ npx portable-doc digest posts --since 2026-11-01 --base-url https://example.org/docs -o digest.eml
digest.eml: 2 docs
```

The weekly "what changed in the docs" email, drafted for you. `--since` takes a
day (`2026-11-01`: the docs whose `meta.date`, `meta.published` or
`meta.updated` is on or after it) or a git commit (`main`, `v1.2`: the
docs added or changed since it, as `stats --since` reads them). Drafts
(`meta.draft` true) are left out. Each doc, newest first, is its title as a
link under `--base-url` (`.json` replaced by `--ext`, `.html` by
default), its 160-character `toExcerpt` and its date; `--by tag` groups
them under each tag in `meta.tags`. The HTML body comes from the email
writer (`toEmailHtml`), the text body from `toPlainText`, wrapped at 72
with numbered link notes. `-o` writes one `.eml` with both parts that a
mail app opens as a draft; `--html` and `--text` write them as files
instead; with neither, the `.eml` goes to stdout. `--title` sets the
subject ("Docs since <since>" by default). Nothing is sent and nothing is
fetched: `--base-url` is only written into links.

## Get

```console
$ npx portable-doc get guide.json /blocks/5/blocks/1 --format markdown
### On a Mac
$ npx portable-doc get guide.json instal
guide.json: no block with id instal
Did you mean install?
```

One block, by the block path `outline`, `find`, `links` and `diff` print,
or by its id, nested blocks too: for a script or an agent that has the path
and wants the block without `jq`. Failing both, a heading by the page anchor
a link to it holds (`#install`, as `render --heading-ids` and
`outline --markdown` give it), for a person who has the page link. `--format` is `json` (the default, the
block as it is in the doc), `markdown`, `text` or `html`: the block as
`render --format html` writes a whole doc, React renderer, field and embed
blocks on, to paste into a page or a bug report; it needs
`npm run react:build` once, else exits 2 saying so. Exit 0 when the block is
there, 1 when it is not (naming the nearest path, id or anchor within two edits), 2 for
a usage error, an unreadable file, bad JSON or a file that is not a doc.
`--path` prints only the block's path and a newline (`get guide.json '#install' --path`), so a script
chains it into `set` or `tree` without parsing JSON; with `--format` it is a usage error.
Several keys (`get guide.json intro '#setup' /blocks/4`) print each block in key order, the doc read once:
JSON as a list, `--path` a line each, other formats apart by a blank line; a key that names nothing
is named on stderr with its nearest, the rest still print, and the exit is 1.
`--format csv` prints a table or sheet block as CSV (`get report.json sales --format csv > sales.csv`):
its head, then each row, CRLF line ends, a text cell starting with `=`, `+`, `-` or `@` given a
leading `'` so a spreadsheet shows it, not runs it. A chart prints its data: a head row of `label`
and each series' name, then a row per point, its x label first (`table --from-csv` reads it back);
any other block is a usage error, exit 2.
Every other text format `render --format` writes (`latex`, `asciidoc`, `rst`, `slack` and the rest of
its table) prints the block alone as a doc of its own, as `render` writes that doc
(`get guide.json '#install' --format latex`); `docx` and `slides` make a file of a whole doc, so
they are a usage error naming `render`.

## Section

```console
$ npx portable-doc section guide.json --list
h1 #guide  Guide  162 words  line 3
h2 #install  Install  120 words  line 21
$ npx portable-doc section guide.json '#install' > install.md
$ npx portable-doc section guide.json '#install' --replace install.md --write
guide.json: replaced #install, 6 blocks -> 7
```

Editing one part of a long doc in a text editor means hand-editing its JSON.
`section` prints one top-level heading and the blocks under it, up to the
next heading as high, as readable Markdown (`--format text`, `json` or
`round-trip` for the others, or any other text format `render --format` writes: `html`,
`latex`, `asciidoc`, `slack` and the rest of its table, the section as a doc of its own, title
and meta kept, as `render --section` writes it; `docx` and `slides` make a file of a whole doc,
so they are a usage error naming `render`). The section is named by the heading's id, its
`#anchor` (as `render --heading-ids` writes it) or its block path, and it
is cut as `render --section` and the MCP section tool cut it. A name the doc
has not exits 2 and names the closest. `--list` prints each top-level
heading with its level, anchor, text, its section's words and the line of the
doc it starts at (`--format json` for a list).

`--replace install.md` imports the edited Markdown (`-` reads stdin) and
puts it in the section's place. When it starts with a heading at the
section's level, that heading takes the old one's place and keeps its id
unless it gives its own `{#id}`; otherwise the old heading stays and the
Markdown becomes its body. The rest of the doc is left as it was. New blocks
get fresh ids, never one the doc has, each named on stderr with the import's
notices. A result that does not validate is refused, exit 1, and nothing is
written. The new doc goes to stdout, to `-o`, or back to the file with
`--write`.

## Append

```console
$ npx portable-doc append guide.json --from notes.md --under '#install' --write
guide.json: new block id high-water
guide.json: new block id paragraph-1
guide.json: appended 2 blocks under #install
$ cat notes.md | npx portable-doc append guide.json --position start --json
```

Adding a meeting's action items, a changelog entry or a bot's report to a doc
should not mean importing it to a scratch doc and merging by hand. `append`
reads Markdown from stdin or `--from` (`--format html` or `text` for the
others; a `.html` or `.txt` file is read as its ending says) with the reader
and notices `import` uses, and adds its blocks at the end of the doc, or at
the end of the section `--under` names: a top-level heading's id, its
`#anchor` as `section` names it, or its words. `--position start` puts them
first instead, just after the heading. A heading the doc has not exits 2 and
names the closest. The doc's title and meta stay as they were; nothing is
fetched, and image addresses are kept as written.

When the doc gives its blocks ids, each new block gets one as `ids` gives
them, and a new id the doc already has takes the first free `-2`, each named
on stderr. The new doc is validated first: one that does not validate exits 1
and nothing is written. It goes to stdout, to `-o`, or back to the file with
`--write`; `--json` prints `{ ok, doc, added, notices }`.

## Set

```console
$ npx portable-doc set guide.json /blocks/0 level=3 --write
guide.json: set /blocks/0
$ npx portable-doc set guide.json install level=9
guide.json: value_not_allowed at /blocks/4/level: 9 is above 6
guide.json: not changed, the doc would not validate
```

One block's fields, by the block path `outline`, `lint` and `validate`
print or by its id, found as `get` finds it: for a script or an agent that
has the path and wants to fix that block without `jq`. A value that parses as
JSON is that JSON (`level=3`, `ordered=true`, `items=[...]`); anything else
is a string (`text=Hello there`). A dotted key sets a field inside the block:
`action.href=...` (objects are made when missing) or `items.2.checked=true` (a
whole-number step is an existing list item; a step past the end or through a
string exits 2, naming it). `key=` with nothing after it removes the
field; `type` and `id` cannot be removed. The changed doc must validate, else
its errors are listed, nothing is written and it exits 1. Without `-o` or
`--write` it prints the doc; `--write` rewrites the file, laid out as
`format` lays it out. Exit 1 also when the block is not there (naming the
nearest path or id), 2 for a usage error, an unreadable file, bad JSON, a file
that is not a doc, a doc whose repeated key or inexact number a rewrite would
change, or a file that cannot be written.

`set --type code docs language=js` sets the fields on every block of that type,
nested ones too, in each file given (a folder reads every `.json` under it).
It lists each change (file, block path, `key: old -> new`) and exits 1 when
there is any; with `--write` it rewrites each changed file and exits 0. A doc
that would no longer validate is refused with its errors and left as it is
(exit 1); the others are still written. An unknown type exits 2 naming the
nearest one; `-o` is refused with `--type`. A dotted key works as it does for
one block, in each block of the type.

`set guide.json intro --block callout.json --write` replaces the whole block
with the JSON object in the file (`--block -` reads stdin): for a regenerated
table or a translated paragraph, or to change a block's type or nested
content. The new block keeps the old id when it has none, so links and later
edits by id still work; a different id is allowed but must not clash with
another block's. The doc must still validate, else nothing is written (exit 1).
`--block` takes no `key=value` and no `--type` (exit 2).

`set --doc guide.json title="Install guide" meta.lang=nb meta.tags='["setup"]'`
sets keys on the doc itself rather than a block: `title`, and `meta.<key>` for
any key (`meta` is made when missing); `key=` removes one. `blocks` cannot be
set this way, and a bare blocks array has no keys to set (exit 2). The doc must
still validate, else nothing is written, and `-o` and `--write` work as for a block.

## Table

```console
$ npx portable-doc table prices.json prices sort Price --numeric --desc --write
prices.json: table /blocks/1 sorted by column 2
$ npx portable-doc table prices.json prices add-column Notes --after Item --write
prices.json: table /blocks/1 added column 2
```

One table's common edits, without rewriting its nested JSON by hand: the
table is found by its id or block path, as `get` finds a block. `sort
<column>` orders the body rows by that column's plain text, compared character
by character with no locale, so every machine gives the same order (`--numeric` reads each cell as a
number, cells that are not one last; `--desc` turns it round); the head row
stays where it is. `transpose` swaps rows and columns, the head row becoming
the head column. `add-column <title>` adds an empty column with that head
cell, at the end or `--after <column>`; `remove-column <column>` removes one;
`drop-empty-rows` removes the body rows with no words. A column is its head
cell's text or its number from 1; one the table has not exits 1, naming its
columns. Cells move whole, so bold, links and each cell's align go with them,
and a `cols` entry, such as a `num` column's, follows its column. The changed
doc must validate, else nothing is written (exit 1). Without `-o` or
`--write` it prints the doc. For a chart block, `--from-csv <file>` in place of an action
replaces its data from a spreadsheet's CSV, as `get --format csv` writes it
(`table report.json sales --from-csv sales.csv --write`): the first column the x labels, each other
column a series named by its head cell; its kind, caption and other axes stay. The file must be
inside the doc's folder; a value that is not a number exits 1, naming its line and column.

`--to-chart`, in place of an action, makes a table of numbers a chart block:
the first column's labels become the x labels, each other column a series
named by its head cell, numbers read as `render --table-tools` sorts them
(1,234, 12%, $5). Dates, month names or numbers in order in the first column
make a line chart, anything else a bar chart; a cell that is not a number, such
as "n/a", exits 1 naming it. `--from-chart` turns a chart back into a table.
The lsp offers the same as Make a chart and Show as table.

## Apply

```console
$ npx portable-doc apply guide.json --ops ops.json --write
guide.json: applied 2 ops
$ npx portable-doc apply guide.json --ops ops.json --dry-run
op 0 (set-text): changed paragraph intro
op 1 (remove-block): removed callout old-note
$ npx portable-doc apply guide.json --ops ops.json --dry-run --diff
guide.json → guide.json after ops.json: 0 added, 1 removed, 0 moved, 1 changed
~ paragraph intro: content: The tide turns at [-noon.-]{+one.+}
- callout old-note at [3]
$ npx portable-doc apply guide.json --ops bad.json
bad.json: op 1 (patch-block) refused: block_not_found intro-paragrap
Did you mean intro-paragraph?
guide.json: not changed, the batch was refused
```

The edit ops the MCP `apply_ops` tool takes (`insert-after`,
`remove-block`, `move-block`, `set-text`, the link and list item ops
and the rest), from the command line: for a person or a script that has a list of
edits an agent drafted, or wants the same edits on many docs. The ops are a JSON
array, or an object with an `ops` array, in the file `--ops` names or on
stdin. They run in order, all or nothing: one refused op refuses the batch,
naming its index (from 0) and why, and a result that would not validate is
refused with its errors; nothing is written then and it exits 1. Without `-o`
or `--write` it prints the changed doc; `--write` rewrites the file, laid out
as `format` lays it out. `--dry-run` prints one line per op with what it
changed and writes nothing. `--diff`, with `--dry-run` (in place of
those lines) or after writing with `-o` or `--write`, prints what the ops
change as `diff` prints it: one line per added, removed, moved or changed
block, changed words marked `[-old-]{+new+}`. `--diff=json` prints
`diff --json`'s object, whose `changes` and `summary` are what MCP
`apply_ops` gives with `diff: true`, and `--diff=html` writes
`diff --html`'s page to the file `--diff-out` names. A refused batch prints
the refusal and no diff. `--json` prints `{ ok, doc, changes, summary }`,
the changes and summary as `diff --json` gives them, after writing the doc with `-o` or
`--write`, or `{ ok: false, op, error }` for a
refused op. Exit 2 for a usage error, an unreadable file, bad JSON, a file that
is not a doc, ops that are not a list, or a file that cannot be written.

## Types

```console
$ npx portable-doc types callout
callout: widget
  collapsed    boolean            optional
  collapsible  boolean            optional
  content      inline[]           optional
  ...
  slots        { body: block[] }  optional
  ...
```

With no type, every block type with its tier, then the aliases and the type
each stands for. With a type, or an alias such as `h2` (an alias of heading
with level 2), its fields: name, JSON type, required or optional, and the
allowed values where the schema names them. The facts come from the synced
schema, as the MCP `blocks` tool shows them to agents. `--json` prints the
same for scripts. `--tier element|widget|section` lists only the types of one
tier and the aliases of them; another tier exits 2 and names the three.
`--markdown` prints the list, or a type's fields with required yes or no, as a
Markdown table to paste into a CMS guide, a wiki or a PR; it does not go with
`--json` or `--example`. `--field caption` turns the question round: each
block type that has a caption field, with its JSON type, required or optional
and allowed values, in the same table; an alias comes under its type and
`--tier` narrows the list. No type with that field exits 1 and names the
closest field name. With `--example`, the smallest block of that type
as JSON, its required fields filled with plain values, that `validate` passes;
an alias gives the type it stands for. A type with no such block exits 1. An
unknown type exits 2 and names the closest one.

`--usage [folder]` turns to the docs: in one pass over every doc under the
folder (the current one by default), nested blocks included, it counts each
block type, each inline mark and each field in use (such as `table.spans` or
`image.darkSrc`), most used first, with the number of docs using each, so a
team knows what its docs depend on before it changes a writer, a theme or the
spec. An alias such as `h2` is counted under its current type, with a note.
`--where table.spans` lists the file and block path of each use of a type,
field or mark, and exits 1 when no doc uses it; `--unused` lists the spec's
block types no doc uses. `--json` gives `{ blocks, marks, fields }`.

## Schema

```console
$ npx portable-doc schema -o portable-doc.schema.json
```

Prints a draft-07 JSON Schema for a whole doc: a blocks array, or an object
with `blocks` and, beside it, `title`, `meta` or any other key. Each block is
the schema `validate` checks, inlined, so the file stands alone. An editor
given it completes block types and field names and flags an unknown type.
`-o` writes the same bytes to a file. In VS Code, map your docs to it in
`settings.json`:

```json
{
  "json.schemas": [
    { "fileMatch": ["docs/**/*.json"], "url": "./portable-doc.schema.json" }
  ]
}
```

Or name it in one doc with a `"$schema": "./portable-doc.schema.json"` key.

`--type callout` prints the schema for one block of that type instead, for a
CMS field or a form builder that edits just that block; an alias such as `h2`
gives the type it stands for, and an unknown type exits 2 naming the closest.

`--ts -o portable-doc.d.ts` writes TypeScript instead: `PortableDoc`, `Inline`
and `Block`, one interface per block type keyed by type, so a misspelt field or
an unknown type is a type error; with `--type` it prints that interface alone.

`--config -o portable-doc.config.schema.json` writes the schema for
`portable-doc.json` instead, built from the keys the config reader takes, so
an editor completes its keys, lint rules and values and flags a misspelt one.
Map it with `{ "fileMatch": ["**/portable-doc.json"], "url": "./portable-doc.config.schema.json" }`.

## Links

```console
$ npx portable-doc links notes.json
https://example.com/tides  tide tables  /blocks/1
/img/harbour.jpg  The harbour at dawn  /blocks/2
https://example.com/fuel  Fuel dock  /blocks/3/slots/body/0
```

Every address a doc holds, nested blocks too (in a section, a callout's body,
a card), so you can check them before publishing: inline links, as a link
mark or a link node, and the `href`, `src`, `poster` and `url` of blocks
such as an image, a video or a card's action, and each wikilink as `[[target]]`
(`--json` adds `kind: "wikilink"` and its `target`). Each line is the address, its
words (the link text, or an image's alt, an action's label) and the block path
it sits in. `--json` prints a list of `{ href, text, path }`. Give a folder,
or more than one file, and each doc's links are listed under its name (`--json`:
a list of `{ file, links }`). A doc without links prints `<file>: no links`
and exits 0; an unreadable file or bad JSON exits 2.

```console
$ npx portable-doc links --by-address docs
2  https://example.com/tides  docs/harbour.json, docs/tides.json
1  ./guide.json  docs/harbour.json
```

`--by-address` lists each distinct address once, most used first, with how
many places use it and the files they are in, so before moving a page or
retiring an image you see what points at it. Addresses that differ only in
their `#fragment` stay separate. `--json` prints a list of `{ href, count,
places: [{ file, path }] }`; `--by-address` with `--check` is a usage error.

```console
$ npx portable-doc links --by-domain --fold-www docs
docs.example.com  5 links, 3 addresses, 2 docs
example.org  2 links, 1 address, 2 docs
```

`--by-domain` groups every `http` and `https` link by its host, lower-cased,
most links first, with how many distinct addresses (the `#fragment` dropped) and
docs use it, so before a vendor changes domain or a site shuts down you see how
much depends on it. `--fold-www` counts `www.example.org` as `example.org`,
`--top N` keeps the N biggest, and `--json` prints a list of `{ domain, links,
addresses, docs }`. It asks no site; with `--check --external` the check runs as
below and each domain line then ends in how many of its addresses were dead
(`--json` adds `domains`, each with `dead`).

`--csv` prints a header row and one RFC 4180 row per link (`file,href,text,path`),
or per address with `--by-address` (`href,count,files`), for a link audit in a
sheet; a cell starting with `=`, `+`, `-`, `@`, a tab or a carriage return gets a
leading `'` so it is not run as a formula. `--csv` with `--json` or `--check` is
a usage error.

```console
$ npx portable-doc links --check docs
docs/guide.json: missing ./img/map.png at /blocks/4
docs/guide.json: missing #instal at /blocks/6; did you mean #install?
4 relative or #name links checked, 2 missing; 2 other links skipped (URLs, /paths, mailto:, tel:, data:)
```

`--check` looks up each relative address (`./guide.json`, `../img/a.png`,
`other.html#part`) from the doc's folder, so a renamed file does not break its
links silently. A `#name` link must be a heading anchor of the same doc (as
`render --heading-ids` writes it) or a block id in it, and `./guide.json#install`
must name one in `guide.json`, so a renamed heading does not break its links
either. A wikilink (`[[Guide]]`, `[[Guide#install]]`), as Barkdown writes it, must
name a doc given to the run, folder or files, by its title or its file name without
`.json`, and a `#heading` one of that doc's anchors or block ids, case ignored; a
`[[Gide]]` that names none is missing, with `did you mean [[Guide]]?`.
Each one that is not there prints `<file>: missing <address> at <block
path>` and the run exits 1; when a heading anchor, block id or file in the
target's folder is within two edits of it, the line ends in `; did you mean
<address>?`, as most dead links are a typo or a renamed heading. URLs, `/`
paths, `mailto:`, `tel:` and `data:` are skipped and counted on the summary
line. For a site that links from its root, `--check --root docs` looks up each
`/` path (`/guide/setup.json#install`, `/img/map.png`) from that folder with the
same rules; `//` host addresses stay skipped. A doc on stdin has no folder, so
relative links there are a usage error.
`--check --external` asks each distinct `http`/`https` address once (HEAD, GET when
HEAD is refused, 8 at a time, up to 5 redirects, `--timeout` seconds each, 10 by
default) and prints `<file>: dead <address> at <block path> (<status>)` for each place
using one that answers 4xx or 5xx (`404`), does not answer (`timeout`) or does not
resolve (`dns`), so a page that is gone fails the run too; `403` and `429` print
`warning` lines and do not fail. Only public addresses are asked: a link to localhost, a
private, loopback or link-local address (cloud metadata at `169.254.169.254`), or a
host or redirect that leads to one, is never requested and prints a `warning` line
with status `refused`, so a run in CI on a pull request's docs cannot reach the
runner's own network. Each address is asked straight from this machine, after its host is
looked up and checked; `HTTP_PROXY`/`HTTPS_PROXY` are not used, as a proxy would look
the host up again where it cannot be checked.
`--check --json` prints `{ missing: [{ file, href, path, near }], checked, skipped }`
instead, `near` the did-you-mean address or `null`, so a script or a bot can post
each dead link where it is; a file that cannot be read adds `errors: [{ file,
message }]` and exits 2.

```console
$ npx portable-doc links --check --fix docs
docs/guide.json: fixed ./setup.json#ports -> ./set-up.json#ports at /blocks/2
docs/guide.json: fixed #instal -> #install at /blocks/5
docs/guide.json: missing ./img/map.png at /blocks/4
2 fixed, 1 left missing
```

`--check --fix` rewrites each missing relative `.json` address, `#name` or
`[[target]]` that has one clear match (one nearest file, heading anchor, block
id or title within two edits, none tied) in place, in every place `relink`
writes, keeping the `#name` when only the file moved, and lists the rest as
`--check` does; it exits 0 only when nothing is left missing. A `.md` note, or a
doc the rewrite would make invalid, is not written. `--dry-run` prints `would
fix` lines and writes nothing. `--json` prints `{ fixed: [{ file, path, from,
to }], left: [{ file, href, path, near }] }`. `check --fix` runs it too, after
`lint --fix`.

```console
$ npx portable-doc links --suggest docs
docs/guide.json: /blocks/3: "Rate limits" -> ./api.json#rate-limits
```

`--suggest` finds where a doc names another doc in plain words ("see the Rate
limits section") without linking it, so readers can follow and backlinks see it.
It indexes each doc's title, `meta.aliases` and level 1 and 2 headings (with
their anchors), then reads every other doc's text once: whole words, case
ignored, the longest name first, a name being two words or more or one
capitalised word of four letters or more. Headings, code and existing links are
skipped, and so is a name held by more than one doc or one of the doc's own
headings. Each line is the first mention of an address in a doc; `--json`
prints `[{ file, path, words, target }]`. `--suggest --apply` links those
mentions in place, keeping their marks and ids, and writes each doc as
`format` does.

```console
$ npx portable-doc links --create-missing docs
created docs/rate-limits.json
created docs/guides/setup.json
created 2 stub docs
```

`--create-missing` lets a team link first and write later, as a wiki does: a stub
doc (title, `meta.stub: true`, a paragraph linking the docs that point at it) for each
`[[Rate Limits]]` naming no doc, as `rate-limits.json` beside the linking doc, and each
missing `./guides/setup.json`, once each, only inside the folder and never over a file.
`--template runbook` adds that template's blocks; `--dry-run` writes nothing. `check`
ends with a `stubs` note naming them and `report` lists them, so stubs do not hide.

## Graph

```console
$ npx portable-doc graph docs/
docs/guide.json  1 out  1 in
docs/index.json  2 out  0 in
docs/tides.json  0 out  2 in
$ npx portable-doc graph docs/ --to tides.json
docs/guide.json  /blocks/3  the tide tables
docs/index.json  /blocks/1  Tides
$ npx portable-doc graph docs/ --orphans --root-doc index.json
no orphans
```

`graph` shows how a folder of docs hangs together. It reads every doc once and
collects an edge for each link from one doc to another among them: a relative
address (`./guide.json`, `../tides.json#install`, the `#name` ignored) and a
`[[wikilink]]` naming a doc by its title or file name without `.json`, case
ignored, as `links --check` resolves them. A link from a doc to itself is no
edge. It lists each doc with its outgoing and incoming counts. `--to tides.json`
lists that doc's backlinks: the linking doc, the block path and the link's words.
`--orphans` lists the docs no other doc links to and exits 1 when there are any;
`--root-doc index.json` exempts the index or README every reader starts from.
`--from index.json --max-depth 3` walks the links breadth-first from that start
page and lists each doc it reaches with its click depth and shortest path as a
chain of titles (`Home → Guide → Tides`), marks the docs more than three clicks
deep as beyond, and lists the docs no path reaches at all; `--check` exits 1
when there is one of either, so CI can hold a folder to "everything within three
clicks of the index".
`--clusters` finds the islands orphans miss: groups of docs that link to each
other and never to the rest (links taken both ways, wikilinks resolved as above).
It lists each group largest first with its docs, marks the one holding the root
doc (`--root-doc`, else the top index or README) as main, and for every other
group names a bridge: the doc in main whose title shares the most words with one
of the group's docs, the place a link would join them. `--check` exits 1 when
there is more than one group.
`--dot` writes Graphviz (`graph docs/ --dot | dot -Tsvg > docs.svg`) and
`--json` prints `{ nodes, edges }`. `--mermaid` writes a Mermaid flowchart that
GitHub and every PortableDoc renderer draw: a node per doc named by its title,
an edge per linking pair (`|2|` when two links make it) and the orphans dashed;
over 200 docs it groups each folder in a subgraph. `--doc -o docs/map.json`
writes a map doc: that flowchart in a diagram block, a table of each doc with
its counts and a link to it, and a list of the orphans, so `render` and
`preview` show the folder as one page. Exit 2 for a file that is not a doc or a `--to`
doc not in the graph. `--html docs/graph.html` writes one offline page that draws
the folder: a box per doc in a column per folder, a line per linking pair, the
orphans outlined dashed and the root doc starred; hover a doc to light its links,
click it to list them with their words. The layout is a fixed grid, so the same
folder gives the same page; it needs no Graphviz.

## Images

```console
$ npx portable-doc images --sizes guide.json
./img/hero.png  The harbour at dawn  (no size)  file 1600x900  /blocks/0
https://example.com/map.jpg  Map  640x480  file (not read)  /blocks/3/child
```

Every image a doc holds, nested blocks too: each `image`, `figure` with a
`src` and `field-image`, with its src, its alt (a field-image's label), the
width and height the block sets and its block path. Give a folder, or more than
one file, and each doc's images are listed under its name. `--json` prints rows
of `{ file, path, type, src, alt, width, height }`.

`--check` looks up each local src (`./img/hero.png`, `../a.png`) from the doc's
folder and prints `<file>: missing <src> at <block path>` for each file that is
not there, and the run exits 1, so a renamed or forgotten image fails CI before
it ships. URLs, `/` paths and `data:` are skipped and counted on the summary
line; `--root site` looks up each `/` path from that folder, as `links` does.
`--check --json` prints `{ missing: [{ file, src, path }], checked, skipped }`.

Pages jump while an image loads when it has no width and height. `--sizes`
reads each local file's real size from its PNG, JPEG, GIF or WebP header and
shows it next to the block's (`fileWidth` and `fileHeight` with `--json`);
`--sizes --write` sets `width` and `height` from the file on each image block
that sets neither, in place, and leaves a block that sets either as it is.
A size that is set but wrong stretches the picture: `check` names it
(`image-size`), and `--fix` sets the height of each image or figure whose
declared ratio is over 2% off its local file's (inside the doc's folder) so
it keeps its width at the file's ratio, in place.

Many images have a caption but no alt, and `image-alt` flags them all.
`--fill-alt` gives each image with no alt its caption, or the caption of the
figure that holds it, with a leading `Figure 3:` or `Fig. 3.` label taken
off, when 3 to 150 characters are left and they are not a file name, in place.
It prints one line per image filled and one per image still without alt
(`{ filled, missing }` with `--json`); no alt is made from anything but a
caption. `lint --fix` does the same, and so do the editor's quick fixes.

Docs that hold their pictures inline as `data:` addresses grow to megabytes.
`--extract` names each `data:image` src (png, jpeg, gif or webp; svg too
with `--allow-svg`) it would write to `<doc>-images/<hash>.<ext>` beside the
doc; `--extract --write` writes each picture once, as import does, and points
each image, figure and field-image at its file, with width and height when the
block sets neither. One that does not decode or is over 20 MB is left with a
message and the run exits 1; at most 1000 are moved a run.

Docs repos gather screenshots no doc uses any more. `images docs/ --unused`
walks the folder for png, jpg, jpeg, gif, webp, svg and avif files (dot folders
and `portable-doc.json`'s excludes left out), reads every image, figure, card
media, field-image and link address in every doc under it, each resolved from
its doc's folder, and lists the image files none of them names, largest first,
with their size and a total. It deletes nothing: remove them with `git rm`.
`--json` prints rows of `{ file, bytes }`. At most 10000 docs and 50000
files are walked; a doc that cannot be read is named and the run exits 2, as
the images only it names may then be listed.

## Relink

```console
$ npx portable-doc relink ./tides.json ./harbour/tides.json content/
content/notes.json: /blocks/1: ./tides.json -> ./harbour/tides.json
content/notes.json: /blocks/3/slots/body/0: ./tides.json#noon -> ./harbour/tides.json#noon
$ npx portable-doc relink ./tides.json ./harbour/tides.json content/ --write
content/notes.json: relinked 2
```

When a page or an image moves, every doc that links it must change, and
editing JSON by hand misses the nested ones. `relink` finds each address
equal to the old one, or the old one with a `#fragment` (the fragment is
kept), in the places `links` reads: link marks and link nodes, and the
`href`, `src`, `poster` and `url` of blocks, nested blocks too. Other
addresses are left alone. Without `--write` it names each place (the file,
the block path, old -> new) and exits 1 when there is one, so a CI step can
catch a stale link. `--write` rewrites each file that has one, laid out as
`format` lays it out, and names it. A folder stands for every `.json` file
under it. Exit 2 for an unreadable file, bad JSON, a file that is not a doc,
or one that cannot be written.

When a whole site or folder moves, `--prefix` moves every address under
the old prefix to the new one, keeping the rest of it (path, query,
`#fragment`):

```console
$ npx portable-doc relink --prefix https://old.example/docs/ https://docs.example/ content/
content/guide.json: /blocks/2: https://old.example/docs/a#x -> https://docs.example/a#x
content/guide.json: /blocks/4: https://old.example/docs/img/b.png -> https://docs.example/img/b.png
```

Each prefix ends with `/` or is a whole scheme and host, such as
`https://docs.example`, so `https://old.example/docs/` never matches
`https://old.example/docs-old/`; any other prefix is a usage error (exit 2).

`--json` prints the places as a list of `{ file, path, from, to }` for
scripts, and with `--write` the files it rewrote as `{ file, relinked }`.
A file it could not read, or left as it is, adds one last entry
`{ errors: [{ file, message }] }`. It works with `--prefix`; the exit
codes are the same.

When many pages move at once, `--map <file>` reads one old and new pair
per line, separated by spaces or a tab (blank lines and `#` lines are
skipped), and moves them all in one pass over each doc:

```console
$ cat moves.txt
# old            new
./tides.json     ./harbour/tides.json
./old-faq.json   ./help/faq.json
$ npx portable-doc relink --map moves.txt content/ --write
content/notes.json: relinked 2
moves.txt:3: nothing links to ./old-faq.json
```

Each address takes the first pair that matches, so an address a pair moved
is not moved again by a later one. With `--prefix` every pair is a prefix
pair. A pair that moved nothing is named on stderr; a line with one word or
three is a usage error naming its line. The output, `--json` rows and exit
codes are the same as for one pair.

A typo in the new address would break every link at once, so before a
doc's places `relink` names on stderr each new address that is relative
and not there from that doc's folder, or whose `#name` is not in the doc
it names, as `links --check` looks them up, with the nearest one when it
is close: `content/notes.json: ./harbour/tide.json is not there (did you
mean ./harbour/tides.json?)`. URLs and `/paths` are not looked up. With
`--json` they are one more entry, `{ warnings: [{ file, to, near }] }`,
`near` null when nothing is close. The exit codes stay the same.

When headings were renamed, `anchors --since <ref> --redirects map.json`
writes a map of each removed anchor to its new one. `--redirects map.json`
reads that map (json or js) and rewrites the links to the old anchors: each
`#from` link inside the doc, each relative link to it ending `#from`
from any other doc given, and each `[[Page#from]]` wikilink that names
it, as `links --check` resolves them. It writes each doc it changes,
naming each place, unless `--dry-run` (then it exits 1 when there is one):

```console
$ npx portable-doc relink --redirects map.json content/
content/guide.json: /blocks/4: #install -> #installation
content/notes.json: /blocks/1: ./guide.json#install -> ./guide.json#installation
```

An entry whose old anchor is still in its doc is stale and skipped, as is
one whose new anchor is not there; each is named on stderr, and with
`--json` in a last `{ skipped: [{ doc, from, to, why }] }` entry. A
doc that would not validate after the change is left as it is (exit 2).

When a site moves to a new domain, `--domain <old host> <new host>` moves
every http and https link on it, in link marks, link nodes and the `href`,
`src`, `poster` and `url` of blocks, to the new host. The host is
matched case folded; the scheme, any `user@` and port, the path, the query
and the `#fragment` stay exactly as written. It writes each doc it
changes, names each place, then the total; nothing is fetched:

```console
$ npx portable-doc relink --domain old.example.com docs.example.com content/
content/guide.json: /blocks/2: http://Old.Example.com/a?b=1#c -> http://docs.example.com/a?b=1#c
content/guide.json: /blocks/5: https://old.example.com/img/boat.png -> https://docs.example.com/img/boat.png
moved 2 links in 1 doc
```

`--include-subdomains` moves hosts under the old one too, each keeping its
own part (`api.old.example.com` becomes `api.docs.example.com`);
`--https` makes the scheme of each moved address https. `--dry-run`
names each place and the total and writes nothing (exit 1 when there is
one); `--json` prints the places as `{ file, path, from, to }`. A doc
that would not validate after the change is left as it is (exit 2).

## Rename

```console
$ npx portable-doc rename guide/setup.json guide/install.json
guide/setup.json -> guide/install.json
guide/intro.json: /blocks/2: ./setup.json#ports -> ./install.json#ports
notes/todo.json: /blocks/0: ../guide/setup.json -> ../guide/install.json
notes/todo.json: /blocks/4: [[setup]] -> [[install]]
```

Moving a doc by hand breaks every link to it, and `relink` needs each old
and new address worked out per folder. `rename` moves the doc (it never
overwrites a file) and rewrites, in every doc under the root, each relative
address to it, its `#fragment` kept and its path made relative to the doc
that links it, and each `[[wikilink]]` that names it by file name. A
wikilink by title is left, as the title did not change. The moved doc's own
relative addresses are rewritten too, so they name the same files from its
new folder. It prints the move, then one line per address it rewrote.

Reorganising a tree moves whole folders. Given a folder and its new path
(`rename guides handbook/guides`), `rename` moves each doc under the
folder, and each file under it that a doc links, such as an image, to the
same place under the new path, with `git mv` where git tracks the file. In
one pass it rewrites each address into the folder from outside, each address
from a moved doc to a file outside, and an address between moved docs only
if their places changed. Wikilinks stay, as no file name changes. It prints
a line per moved file before the rewritten addresses; `--json` adds
`files: [{ from, to }]`. A new path inside the folder is refused, and so is
a file already at a new path, unless `--force`.

Docs ordered by name prefixes (`01-intro.json`, `02-setup.json`) need
every later file renamed, and its links fixed, when one is inserted.
`rename <folder> --number` renames each doc right in the folder (not
`index.json`), and each subfolder whose name starts with a number, to
`01-`, `02-` and on in reading order, keeping the rest of each name:
first in the order the folder's `index.json` links them, then by their old
number, then the unnumbered docs by title. `--width 3` gives `001-`. The
moves are ordered so none lands on a name still in use (two docs swapping
names go by a spare name), use `git mv` where git tracks the file, and
rewrite every address and file-name `[[wikilink]]` to a renamed doc as a
move does. A name it would take that another file holds is refused.
`--dry-run` prints the renames and rewrites and writes nothing.

Notes linked by title break when the title changes. `--title <title>`,
with a new path or without one (`rename notes/release.json --title "Launch
checklist"`), gives the doc that title, and its first h1 too when it read
the old title, and rewrites each `[[Old title]]`, `[[Old title#Heading]]`
or `[[Old title|words]]` that names it, as `links --check` resolves one
(case and outer spaces ignored), to the new title, keeping the `#Heading`
and any stored alias. Plain links display the new title. Markdown import
treats `[[Plan|Plan]]` as `[[Plan]]`, so both follow a title change.
It prints `title: old -> new` after the move line. An old
title that another doc has too, as its title or file name, is refused
naming both, as is a new title another doc has: the links could not be told
apart.

The root is the git top (the current folder outside git), or `--root
<folder>`, less the folders `portable-doc.json` excludes. `--dry-run`
prints the same lines and writes nothing; `--json` prints `{ moved: { from,
to }, retitled: { from, to }, changed: [{ file, path, from, to }] }`, `moved`
only on a move and `retitled` only with `--title`. A doc that would not validate
after the change, or whose rewrite would change a value as `format` sees
it, refuses the move and nothing is written (exit 2), and so does a new path
that is there already. It reads at most 10,000 docs, each at most 32 MiB,
and stops with a message past that; a `.json` file that is not a doc, such
as `package.json`, is skipped.

## Replace

```console
$ npx portable-doc replace Harbor Harbour content/
content/notes.json: /blocks/0: Boats leave Harbor at noon. -> Boats leave Harbour at noon.
content/notes.json: /blocks/2: Harbor rules -> Harbour rules
$ npx portable-doc replace Harbor Harbour content/ --write
content/notes.json: replaced 2
```

When a product or a term is renamed, every doc that names it must change,
and `sed` on JSON also hits keys, ids and escapes. `replace` finds the old
words only where a reader sees them: each inline text leaf's value and the
`text`, `title`, `caption`, `alt` and `label` of blocks, nested blocks
too. Ids, types and addresses are left alone (`relink` moves addresses).
Without `--write` it names each place (the file, the block path, the text
around it before and after) and exits 1 when there is one. `--write`
rewrites each file that has one, laid out as `format` lays it out, and names
it. `--ignore-case` matches the old words whatever their case. `--word`
matches them only as a whole word, with no letter, digit or `_` of any
script next to them, so `cat` leaves `catalog` and `concat` alone.
`--regex` reads the old words as a JavaScript regular expression and the new
ones as its replacement, with `$1`, `$2` and `$<name>` for its groups:
`replace --regex 'v(\d+)\.x' 'v$1.0' docs/` turns `v2.x` into `v2.0`. A
pattern that does not compile or can match empty text is a usage error, and
`--word` cannot go with it (write `\b`). `--type heading` changes the
words only in blocks of that type, nested ones too, so a paragraph that
quotes the old name is left alone; `--type image` changes only alt and
caption text, an alias such as `h2` means its type, and an unknown type
names the closest one. A match is
found within one text leaf: a phrase split across bold and plain text is not
changed, only counted on a last line. A folder stands for every `.json` file
under it. Exit 2 for an unreadable file, bad JSON, a doc whose repeated key or
inexact number a rewrite would change, or a file that cannot be written.

`--json` prints the places as a list of `{ file, path, before, after }`
for scripts and review bots, with the same text around the words as the
lines show, and with `--write` the files it rewrote as `{ file, replaced }`.
Phrases split across marks add `{ split: n }`, and a file it could not read,
or left as it is, adds one last entry `{ errors: [{ file, message }] }`, as
`relink --json` does. The exit codes are the same.

## Lint

```console
$ npx portable-doc lint notes.json
notes.json: heading-jump at /blocks/3: h2 is followed by h4; make it h3
notes.json: image-alt at /blocks/5: the image has no alt text; say what it shows in alt
notes.json: link-words at /blocks/6: the link to https://example.com/fuel has no words; give it text that says where it goes
notes.json: empty-paragraph at /blocks/7: the paragraph has no words; write some or remove it
notes.json: duplicate-anchor at /blocks/9: the anchor #install is also the heading's at /blocks/2, so links reach that one only; give one other words or its own id
notes.json: linked-heading-id at /blocks/4: the heading has no id and 2 links reach its anchor #setup, so editing its words breaks them; give it the id setup
notes.json: bare-url at /blocks/10: the link to https://example.com shows the address as its words; give it words that say where it goes
notes.json: long-paragraph at /blocks/11: the paragraph has 212 words, more than 150; split it
notes.json: alt-filename at /blocks/12: the alt text IMG_1234.jpg is a file name; say what the image shows
notes.json: link-vague at /blocks/13: the link to https://example.com/tides says only "click here"; give it words that say where it goes
notes.json: table-head at /blocks/14: the table has 4 rows and no head row, so screen readers name no columns; give it a head
notes.json: long-sentence at /blocks/17: the sentence "The boats leave the harbour at…" has 41 words, more than 35; split it
notes.json: repeated-word at /blocks/18: "the the" has the word twice in a row; remove one
notes.json: link-ambiguous at /blocks/20: the link to tides.json reads "the guide", as does the link to fuel.json at /blocks/19; give each words that say where it goes
notes.json: heading-empty at /blocks/21: the h2 heading has no words; write some or remove it
notes.json: heading-case at /blocks/22: the heading "Install The Tool" is not in sentence case; write "Install the tool"
notes.json: insecure-link at /blocks/23: the address http://example.com/fuel is not encrypted; use https://example.com/fuel if the site serves it
notes.json: spelling at /blocks/24: "recieve" is in no dictionary, used 2 times; did you mean "receive"?
notes.json: footnote-unused at /blocks/26: note 2 ("Tide tables are printed yearly.") has no [2] marker in the doc; refer to it or remove it
notes.json: footnote-missing at /blocks/25: the marker [4] has no note 4: the footnote block holds 3 notes; write the note or remove the marker
notes.json: alt-long at /blocks/15: the alt text has 212 characters, more than 150; keep what the image shows and put the rest in a caption
notes.json: terms at /blocks/16: "e-mail" is not the word the team uses; write "email"
```

What a doc can do that the schema accepts but readers suffer from, nested
blocks too (in a section, a callout's body, a tab): a heading level that skips
one (h2, then h4), an image with no `alt`, a link with no words, a
paragraph with no words, two headings with the same anchor (so `#install`
reaches the first only, in the HTML render with `--heading-ids` and in
`outline --markdown`), a heading with no id that links reach by its anchor
(`linked-heading-id`, below), a link whose words are its own address, a paragraph
of more than 150 words (`--max-words 250` sets the most, a whole number
from 20), alt text that is a file name or path, such as `IMG_1234.jpg`
or `./img/hero.png` (it ends in an image extension, or has no space and a
slash or an underscore before digits), a link whose words say nothing of
where it goes (`click here`, `here`, `read more`, `more`, `this link`,
`link`, and the Norwegian `her`, `les mer`, `trykk her`: the whole
words, any case), a table of more than one row with no head row (screen
readers then name no columns), a sentence of more than 35 words in prose
(`--max-sentence-words 45` sets the most, a whole number from 10; headings,
code, tables and terminals are left out), the same word twice in a row
(`the the`, any case, across bold or italic too; numbers and pairs often
meant, such as `that that` and `had had`, are left alone), two links
whose words are the same, any case and spacing, but whose addresses differ
once an `#anchor` and a trailing slash are left off (a screen reader says
the words, not the address; named once, at the second, with both addresses),
a heading with no words (empty, or only whitespace), a heading not in the
case `lint.headingCase` in `portable-doc.json` sets, `"sentence"` or `"title"`
(off when unset: sentence case flags a word after the first that starts
with a capital, unless after a colon; title case flags a short word, such as
`the`, `of` or `and`, left capitalised and a longer one left lower, the first
and last words and the word after a colon always capitalised; a word in all
caps such as `API`, with a capital past its first letter such as `GitHub`,
or one the terms list puts in is left as it is; code is left out), an
`http://` address in a link, an image's `src` or a card's action, with the
`https://` form named (`localhost` and `127.0.0.1` left alone; nothing is
fetched), a word in none of the team's dictionaries (spelling, below), and
alt text of more than 150 characters
(read in one breath; put the rest in a caption), a note of the doc's
footnote block that no `[n]` marker refers to (footnote-unused) and a
marker `[n]` with no note n (footnote-missing), markers read as import
numbers them from `[^name]`, outside code and the notes themselves (a doc
with no footnote block has none), and a word the team's
terms list replaces. The list is `lint.terms` in `portable-doc.json`, such as
`{ "e-mail": "email", "Github": "GitHub" }`, or the path of a JSON file
holding it; each key is matched as a whole word, case and all, in a block's
words and alt text, never in code, terminal, diff and equation blocks, inline
code or maths, or a link's address.

`spelling` is off until `lint.dictionaries` in `portable-doc.json` names one or
more files under the repo, from its folder, such as
`{ "dictionaries": ["words/en.txt"], "words": ["portable-doc"] }`: a plain list, one
word per line (`#` lines skipped), or a Hunspell `.dic` read as its stems, with
no affix expansion, so give every form; up to 50 MB in all, read once a run.
`lint.words` are the team's own. A word outside code, maths and addresses
(`https://…` typed as words too) in none of them, any case, is named once
a doc at its first place, with how often it is used and up to three words
within two edits: `"recieve" is in no dictionary, used 2 times; did you mean
"receive"?` (for the first 200 such words a doc). Words with a digit, of one
letter or all in capitals (`API`) are left alone, and so is a hyphenated
word whose parts are known.

`tag-unknown` is off until `lint.tags` in `portable-doc.json` lists the team's
tags, such as `{ "tags": ["ops", "billing"] }`, so a free-typed tag (`Ops` beside
`ops`, `billling`) does not split a topic. Each tag in `meta.tags` or a `#tag`
node outside the list is named with the closest allowed tag: one that differs only
by case, a hyphen or a plural s, as `tags --similar` groups them, else the nearest
by edits. A nested tag counts when its parent is listed (`ops/oncall` under
`ops`). `--fix` renames a tag when exactly one allowed tag is that near (within
two edits), everywhere in the doc, as `tags --rename` does.

`link-domain` is off until `lint.domains` in `portable-doc.json` lists the sites
docs may link to, such as `{ "domains": ["example.com", "*.example.org"] }`: each
matches its own host, and one with a leading `*.` its subdomains too. Every
`http` and `https` address on another host, in a link, an image, an embed, a
card or an action, is named with its host and the closest allowed one.
Relative links, `#anchors` and `mailto:` are never flagged, nothing is
fetched, and `--fix` leaves it to you.

`table-wide` names a table of more than `lint.maxColumns` columns (default 7,
from 3 to 30) and a table with a cell of more than `lint.maxCellWords` words
(default 60): in email, chat and on a phone they scroll sideways or read as a
wall of text, so split the table or make it a list. `image-heavy` names an
image whose `src` is a local file inside the doc's folder, resolved as `images`
resolves it, that weighs more than `lint.maxKB` kilobytes (default 500, from 50
to 20,000). A path out of the folder is never read, web and `data:` images are
not weighed and nothing is fetched; MCP lint and the playground, which have no
files, weigh `data:` images by their decoded size instead. `check --cache`
lints a doc with a local image again each run, as its file may have changed.

`linked-heading-id` names a heading with no `id` whose anchor links reach, with
how many: its anchor comes from its words, so those links break the day someone
edits them. Links are found and resolved as `links --check` does: a `#install`
link in the same doc, and over a folder or more than one file a
`./setup.json#install` link in any of them too; one doc counts its own links
only, as `check` and `lsp` count each doc's. A heading whose anchor is already a block's id is left alone. `--fix` gives
the heading the anchor the links use as its id, so nothing changes for readers and
the words can change. One line
each: `file: rule at /path: fix`. A doc's first heading may be any level.
`--ignore bare-url,duplicate-anchor` leaves those rules out; an unknown rule
name is a usage error that lists the rules. `--only image-alt,alt-filename`
runs just those rules, so a team can turn on one rule at a time; it takes
the same names, and cannot go with `--ignore`. `--json` prints a list of
`{ rule, path, message }`; give a folder, or more than one file, and
`--json` prints a list of `{ file, problems }`. Exit 1 when any doc has a
problem, 0 when none; an unreadable file, bad JSON or a file that is not a
doc (no blocks array, such as a `package.json` in the folder) exits 2, and
with `--json` a file that failed is a row `{ file, error: { kind, message } }`,
one file too.

```json
{ "lint": { "severity": { "heading-jump": "error", "long-sentence": "warning", "bare-url": "off" } } }
```

`lint.severity` in `portable-doc.json` gives a rule its severity: `error`,
`warning` (every rule's default) or `off`, which leaves the rule out as
`--ignore` does, unfixed by `--fix` too. Each problem of a rule it lists shows
that severity first on its line (`notes.json: error heading-jump at
/blocks/3: ...`), as `severity` in its `--json` row and in `--format compact`;
a rule it does not list prints as before. An unknown rule, or a value other
than those three, is a config error, exit 2. lint still exits 1 for any
problem; `check --fail-on error` fails CI on errors alone.

`--fix` first repairs what needs no words from a person: a heading that
jumps becomes the level after the one before it (h2 then h4 gives h3), and
the headings under it move up as much, until one at or above its old level;
an empty paragraph is removed, nested ones too; a word the terms list
replaces gets the team's word, and the marks on it (bold, a link) stay; of a
word twice in a row one is taken out, and the one with more marks (a bold
`the`) stays; a heading not in `lint.headingCase`'s case is recased, word
by word, and its marks stay; a heading links reach by its anchor gets that anchor
as its `id`. With `--fix-footnotes` too, each note no
marker uses is removed and the notes after it move up, their markers
renumbered with them (`[3] -> [2]`); a note may be wanted, so plain
`--fix` leaves notes alone. Each fix is named on stderr,
`notes.json: fixed heading-jump at /blocks/3: h4 -> h3`. The fixed doc is
printed (the problems left then go to stderr), written with `-o file`, or
with `--write` each file that had a fix is rewritten. Then the fixed doc is
linted, so the exit says what is left: alt text, link words and splitting a
long paragraph or sentence need a person. `--ignore` leaves a rule unfixed too, and `--only` fixes just the rules it names. A doc whose repeated key or
inexact number a rewrite would change is left as it is and exits 2.

`--fix --dry-run` writes nothing and lints nothing: for each doc a fix would
change it prints what changes as `diff` prints it, the doc as read against
the doc fixed, a heading's level and a replaced word marked
`[-e-mail-]{+email+}`; a doc no fix changes prints nothing. It exits 1 when
any doc would change, so a CI step can say "run lint --fix". `--diff=json`
prints `diff --json`'s object instead,
`{ equal, from, to, summary, changes }`, a list of them for a folder or more than one file. `--diff` with
`--write` or `-o` prints the same listing after writing, before the problems left.

## Accessibility

```console
$ npx portable-doc accessibility docs --min 90
60  docs/guide.json
  image-alt 2 (-20)
  lang 1 (-10)
  heading-jump 1 (-5)
  link-vague 1 (-5)
  fix 1: give each image alt text that says what it shows (+20)
  fix 2: set meta.lang to the language the doc is written in, such as en or nb-NO (+10)
  fix 3: step headings down one level at a time (+5)
100  docs/notes.json
```

A score from 0 to 100 for each doc, for readers using screen readers and
keyboards, so a folder's weakest doc is the first one listed. Each finding
takes its points off 100: lint's own `image-alt` 10, `link-words` 8,
`table-head` 8, `heading-jump` 5, `link-vague` 5, `alt-filename` 5,
`alt-long` 2 and `alt-repeated` 2 (run through lint itself, with its
default choices), and from the doc, `caption-alt` 10 (a captioned figure's
image with no alt text), `lang` 10 (no `meta.lang`, or one that is not a
BCP 47 tag) and `top-heading` 8 (no h1, or more than one). Contrast is the
theme's: a doc holds no colours. Each doc lists its findings by kind with
counts and the three fixes that would raise its score most. `--json`
prints `[{ doc, score, findings, top }]`, and `--min 90` exits 1 when any
doc scores below 90, for CI. `report` shows each doc's score in its
Accessibility column, and the MCP `accessibility` tool gives the same JSON.
Exit 0 scored, 1 below `--min`, 2 for a usage error or a doc that cannot be read.

## TUI surface

`portable-doc tui-surface guide.json` checks headings, image fallbacks and
layout at 80×24, 100×32 and 160×48 terminal cells. The report points to the
blocks that overflow even with ordinary wrapping. Use `--json` for the full
Stage 1 checkpoint, including reading order and block paths, and Stage 2
translation hints. Pipe JSON through stdin or give one file. The command
exits 1 when the checkpoint needs changes and 2 on usage or input errors.
Run `validate` for schema checks.

JavaScript callers can import `analyzeTuiSurface` from
`@portable-doc/cli/tui-surface`.

## Email audit

`portable-doc email-audit newsletter.json` checks for a subject and preheader,
labeled links, absolute addresses, image alt text and dimensions, raw HTML, and
content that exceeds the 600px email column's table or nesting budgets. Use
`--json` for the checkpoint result with the code, JSON pointer and message of
each finding. Pipe JSON through stdin or give one file. The command exits 1
when the checkpoint needs changes and 2 on usage or input errors. Run
`validate` for schema checks.

JavaScript callers can import `auditEmail` from `@portable-doc/cli/email-audit`.

## Web audit

`portable-doc web-audit guide.json` checks heading and landmark order, image alt
text and dimensions, URL safety, and whether the body contains readable content.
It estimates table and code overflow at 1280, 768 and 375px using fixed pixel
budgets. Use `--json` for the Stage 1 checkpoint and Stage 2 layout hints.
JSON pointers address the input directly (`/blocks/0` for an object, `/0`
for a bare array). Pipe JSON through stdin or give one file. The command exits
1 when the checkpoint needs changes and 2 on usage or input errors. Run
`validate` for schema checks.

JavaScript callers can import `auditWebSurface` from `@portable-doc/cli/web-audit`.

## Preflight

```console
$ npx portable-doc preflight docs
check          fail 1
links          fail 1
accessibility  pass
drafts         skipped: doc status is not in portable-doc yet
reviews        skipped: review dates are not in portable-doc yet
translations   pass

check:
  broken.json at /blocks/0/type: "nope" is not a PortableDoc block type

links:
  guide.json at /blocks/2: ./setup.json is not there
```

Before a docs release, `preflight` runs the checks a docs team would run one by
one, through each command's own code: `check`'s errors (validate, docs that
cannot be read, and lint rules `portable-doc.json`'s `lint.severity` makes
errors), dead relative links and anchors as `links --check` finds them, docs
scoring under `preflight.minA11y` (default 80) on `accessibility`, and
source docs with no translation as `translations` finds them. Draft and review
checks are listed as skipped until doc status and review dates are in
portable-doc. Each area gets one line, pass, fail with its count, or skipped
with why, then the first five problems of each area that fails; it exits 1
when any area fails. `--skip links,translations` leaves areas out, and
`--json` prints `{ areas: [{ name, status, count, problems, reason? }] }`.

## Check

```console
$ npx portable-doc check content/
content/broken.json: validate unknown_block_type at /blocks/1/type: "nope" is not a PortableDoc block type
content/notes.json: lint image-alt at /blocks/5: the image has no alt text; say what it shows in alt
content/notes.json: links missing at /blocks/6: ./guide.json is not there
validate: 1 problem
lint: 1 problem
links: 1 problem
```

The three checks a docs folder needs before a merge, in one step with one exit
code: `validate` (schema errors), `lint` (authoring problems) and `links`
(relative links to files that are not there, as `links --check`), run in that
order over the same files. A folder stands for every `.json` file under it.
One line per problem, `file: check rule at /path: message`, then one line per
check with its count. `--skip lint,links` leaves checks out; an unknown check
name is a usage error. `--ignore bare-url` and `--max-words 250` set lint
as `lint --ignore` and `lint --max-words` do, so a team's lint choices hold
in the one CI step; an ignored rule is not fixed by `--fix` either. An
unknown rule, fewer than 20 words, or either with `--skip lint` is a usage
error. `--json` prints a list of `{ file, check, rule, path, message }`;
a file it cannot read or parse is a row in it too, with check `read`, rule
`read` or `json` and, for bad JSON, its `line` and `column`.
`--github` prints each problem as a GitHub Actions annotation on
its file, titled `check rule` (validate as `::error`, lint and links as
`::warning`), then a `::notice` with the counts, so a pull request shows each
problem where it is; it cannot go with `--json`. GitHub shows at most 10 error
and 10 warning annotations per step and silently drops the rest, so `--github`
annotates the first 10 of each, sorted by file and line, then prints a
`::notice` saying how many more there are and a plain log line for each;
`--annotation-limit 5` sets another cap, from 1 to 50. The exit code still
counts every problem. When GitHub sets
`GITHUB_STEP_SUMMARY`, `--github` also appends a job summary to that file, so a
failed run's page says why: a heading with passed or failed, a table of problems
per check, and a table of the first 50 problems with their file, line, check,
rule and message, escaped as `explain --markdown` escapes them, then how many
more there are. It only appends, and writes nothing when the variable is unset.
Exit 0 when every check
is clean, 1 when any lists a problem, 2 for a usage error, an unreadable file or
bad JSON. It does not read stdin.

`--only lint,links` runs just the checks it names, the others not at all, so a
CI step can look at one thing; it cannot go with `--skip`. `--rule
heading-jump,dead-link` reports, counts and fails on just the rules it names:
any lint rule, validate reason code, `dead-link` (the links check's
`missing` rows) or budget rule, in every output form, and a check that
reports none of them does not run. An unknown check or rule is a usage error
naming the closest (`headin-jump`: did you mean `heading-jump`), as is a
rule whose check does not run, or either flag with `--write-baseline`. MCP
`check` takes them as `only_checks` and `rule`.

```json
{ "budget": { "docWords": 3000, "sectionMinutes": 8, "paths": { "reference/": { "docWords": 10000 } } } }
```

```console
$ npx portable-doc check content/
content/guide.json: budget doc-words at (root): the doc has 4120 words, over the budget of 3000 (docWords)
content/guide.json: budget section-minutes at /blocks/14: the section "Setup" takes 9 min to read, over the budget of 8 (sectionMinutes)
validate: 0 problems
lint: 0 problems
links: 0 problems
budget: 2 problems
```

A `budget` in `portable-doc.json` adds a fourth check, `budget`, so a doc
that has grown past what anyone reads fails CI: `docWords` and
`docMinutes` limit a whole doc, `sectionWords` and `sectionMinutes` each
top-level section, each optional and a whole number from 1. Words and minutes
are counted as `stats` and `stats --sections` count them (230 words a
minute, rounded up; sections cut at the shallowest heading level, blocks before
the first heading the intro), and each problem names the count, the limit and
its key, a section by its heading and first block. `paths` gives a folder,
from the config's folder, its own limits, which win over the budget's for
every doc under it (the deeper folder winning). Its rules are
`doc-words`, `doc-minutes`, `section-words` and `section-minutes`, in
every output form (`budget/doc-words` in `--sarif` and `--gitlab`).
Without a budget the check does not run and prints no count; `--skip budget`
or `--no-config` leaves it out. An unknown key or a wrong value is a config
error, exit 2. MCP `check` takes the same limits as its `budget` argument.

```json
{ "kinds": { "rfc": { "match": "rfcs/**", "sections": [{ "heading": "Problem" }, { "heading": "Proposal", "minWords": 50 }, { "heading": "Alternatives", "optional": true }] } } }
```

`kinds` in `portable-doc.json` adds a check, `structure`: each doc of a kind
(one its `match` globs take, from the config's folder, or one whose
`meta.kind` names it) must have the kind's sections in the order listed. A
section is the first heading whose text is its `heading` or one of its
`aliases`, case-insensitive, at its `level` when it gives one. Its rules:
`missing-section` (a section not `optional` is not there),
`section-order`, `short-section` (fewer words than its `minWords`, up to
the next heading as deep or shallower) and `unknown-kind` (a `meta.kind`
the config does not define), each message naming the kind and the heading, in
every output form. Without kinds the check does not run; `--skip structure`
leaves it out.

A screenshot swapped for a bigger one, or a ratio typed by hand, leaves an
image whose declared `width` and `height` no longer fit its file, so the page
stretches or blurs it. `image-size` reads each local image's size inside its
doc's folder, as `images --sizes` does (never outside it; URLs and `data:`
are skipped), and reports `image-ratio` when the declared ratio is over 2%
off the file's and `image-upscaled` when the declared width is over twice
the file's, each naming both sizes. `images --fix` mends the ratio. It runs
when a doc sets a local image's width, or when `--only` or `--rule` names
it; `--skip image-size` leaves it out.

```json
{ "vars": { "product": "Acme", "version": "2.3" } }
```

`vars` in `portable-doc.json` adds a check, `vars`: `unknown-var` for each
`{{name}}` in a doc's text or link addresses the config does not define,
naming the closest (`{{prodcut}}`: did you mean `{{product}}`), and
`unsafe-var` for a link address a var would turn into one no output keeps
(`javascript:`, `data:`, `//host`). Code and `\{{name}}` are not
read. A var no checked doc uses is a note on stderr, failing nothing. Without
vars the check does not run; `--skip vars` leaves it out.

```json
{ "lint": { "severity": { "heading-jump": "error", "long-sentence": "warning" } } }
```

Each lint problem of a rule `lint.severity` in `portable-doc.json` lists (see
Lint) carries that severity in every output form: first on its line
(`content/a.json: error lint heading-jump at /blocks/3: ...`), as `severity`
in its `--json` row, as `::error` or `::warning` in `--github`, as its result's
`level` in `--sarif`, in `--format compact`, and as `major` or `minor` in
`--gitlab`. `--fail-on error` exits 1 only for errors: every validate, links,
budget and read problem, and each lint problem of a rule set to `error`; the
warnings are still listed, and exit 0 when they are all there is.
`--fail-on warning`, the default, fails on any problem, as before. MCP `lint`
and `check` give each row the `severity` their `config` argument's
`lint.severity` sets.

```console
$ npx portable-doc check content/ --fix
content/old.json: fixed 3 (upgrade 1, lint 2)
content/notes.json: lint image-alt at /blocks/5: the image has no alt text; say what it shows in alt
validate: 0 problems
lint: 1 problem
links: 0 problems
```

`--fix` first rewrites each doc in place the way `upgrade --write` (old
field names to current) and `lint --fix` (heading jumps, empty paragraphs)
do, and names each file it changed with how many fixes of each; then it mends
each dead link with one clear match as `links --check --fix` does, a line each
(`content/old.json: fixed #instal -> #install at /blocks/5`), then runs the
checks on the fixed files, so what is left is what needs a person. A doc with a
key repeated in one object, or a number JSON cannot keep exactly, is left as it
is and named on stderr. With `--skip links` the links are left as written.
With `--json` the fixed files are named on stderr;
with `--github` what is left is still annotated. `--fix --dry-run` writes
nothing and runs no check: it prints what the fixes would change as `diff`
prints it, each doc as read against the doc fixed, then a `would fix` line
per link, and exits 1 when anything would change, 0 when nothing would;
`--diff=json` prints a list of `diff --json`'s objects instead.

```console
$ npx portable-doc check --github --since origin/main -- 'docs/*.json'
::warning file=docs/notes.json,title=lint image-alt::/blocks/5: the image has no alt text; say what it shows in alt
::notice title=check::validate: 0 problems; lint: 1 problem; links: 0 problems
```

`--staged` and `--since <ref>` check only the docs that changed, picked as
`validate --staged` and `validate --since` pick them: `--staged` the
version in git's index of each added, copied, modified or renamed `.json`
doc, so a half-staged file is checked as it will be committed, and `--since`
each doc added or changed since the merge base of the ref and `HEAD`,
uncommitted edits included, a deleted one skipped. Files given after `--` are
git pathspecs. Every output form, `--skip` and `portable-doc.json` work
as for files given; `--fix` goes with `--since` but not with
`--staged`, as it rewrites the working tree. Links are still looked up in
the working tree, so a changed doc that links to an unchanged one is fine.
Outside a git checkout, or with an unknown ref, it exits 2. `hook install
--check` puts `check --staged` in a pre-commit hook.

```console
$ npx portable-doc check content/ --write-baseline check-baseline.json
validate: 0 problems
lint: 0 problems
links: 0 problems
baseline: 212 hidden, written to check-baseline.json
$ npx portable-doc check content/ --baseline check-baseline.json
content/new.json: lint image-alt at /blocks/2: the image has no alt text; say what it shows in alt
content/notes.json: lint bare-url at /blocks/4: fixed; --prune-baseline drops it from the baseline
validate: 0 problems
lint: 1 problem
links: 0 problems
baseline: 211 hidden, 1 fixed
```

A baseline lets an old docs repo turn on a lint rule or a budget today and fix
what is already there later. `--write-baseline <file>` records every problem
of the run as a JSON list of `{ file, check, rule, path, fingerprint }`, the
fingerprint the one `--gitlab` gives: a hash of the file, check, rule and
block path, so a block moved down a few lines, or a doc reformatted, keeps it.
`--baseline <file>` then hides each problem in it, ends with how many it hid,
and fails only on the rest, so CI goes red on new problems alone. An entry no
longer found among the docs and checks of the run is named as fixed, and
`--prune-baseline` rewrites the file without it. `"baseline":
"check-baseline.json"` in `portable-doc.json`, a path from its folder, does
what `--baseline` does on every run, so CI need not pass the flag. Fingerprints
hold each file's path from the folder check runs in, so run it from the same
folder each time. The baseline file is never checked as a doc. Every output form
takes a baseline: `--json` prints `{ problems, baselined, fixed }`,
`--github` adds the baseline to its `::notice`, and `--format compact`,
`--sarif`, `--junit` and `--gitlab` report the rest, with the baseline line on
stderr.
A baseline it cannot read is exit 2.

```console
$ npx portable-doc check --new-since origin/main -- 'docs/*.json'
docs/notes.json: lint image-alt at /blocks/7: the image has no alt text; say what it shows in alt
validate: 0 problems
lint: 1 problem
links: 0 problems
new-since origin/main: 2 old problems left
```

`--new-since <ref>` asks only "did this change add problems", with no baseline
file to write or keep. It checks the docs `--since` picks, each also as it was
at the merge base of the ref and `HEAD`, read as `diff --rev` reads a doc at a
commit, and reports and fails only on problems whose fingerprint, the one
`--baseline` uses, the doc did not have then; a last line counts the old
problems left. A doc added since has only new problems. Links are judged on the
folder now, both sides. Every output form takes it: `--json` prints
`{ problems, old }`, and `--format compact`, `--sarif`, `--junit` and
`--gitlab` put the last line on stderr. It cannot go with `--since` or
a baseline, and `portable-doc.json`'s baseline is not used with it. With
`--staged` it checks the staged docs instead, against the merge base of the
ref and `HEAD`, as the pre-commit hook `hook install --new-only` writes runs
`check --staged --new-since HEAD`.

```console
$ npx portable-doc check content/ --cache
validate: 0 problems
lint: 0 problems
links: 0 problems
```

`--cache` keeps each doc's problems in `.portable-doc-cache.json`, beside
`portable-doc.json` (or in the folder check runs in when there is none), so the
next run checks again only the docs that changed and a large docs repo
rechecks in about a second, with the same output as a full run. A doc's stored
problems are used while a hash of its bytes and one of `portable-doc.json`,
the lint flags and the portable-doc version both match; its links are checked
again whenever any checked doc's path or anchors changed, or when it links to a
file that is not one of the checked docs. With `--fix` each rewritten doc is
stored as fixed. The cache is plain JSON and safe to delete; one that is
corrupt or from another version is ignored with one line on stderr, and it is
never checked as a doc. `--cache-file <file>` keeps it in another file, for a
CI cache step. It cannot go with `--staged` or `--since`. Add
`.portable-doc-cache.json` to `.gitignore`: it is a local file, not one to
commit.

```console
$ npx portable-doc check content/ --profile
validate: 0 problems
lint: 0 problems
links: 0 problems
profile: 41.2 ms over 20 docs
  10.1 ms  validate
  23.0 ms  lint
   8.1 ms  links
slowest docs:
  6.3 ms  content/guide.json (validate 1.2, lint 4.0, links 1.1)
slowest rules:
  9.4 ms  spelling
  3.1 ms  long-sentence
```

`--profile` says where a slow run's time went, so a docs CI that takes minutes
can be fixed where it costs: after the usual output it prints each check's
total, the 10 slowest docs with their time per check and the 10 slowest lint
rules, timed on a monotonic clock in milliseconds. With `--json` the output is
`{ problems, profile }` (beside `baselined` and `fixed` with a baseline), the
profile `{ total, checked, checks, docs, rules }`; with `--github`,
`--format compact` or a report the table goes to stderr. Timing changes no
problem, count or exit code, and without the flag nothing is printed. With
`--cache` a doc taken from the cache is timed as read from it.

```yaml
- run: npx portable-doc check content/ --sarif -o check.sarif
- uses: github/codeql-action/upload-sarif@v3
  if: always()
  with:
    sarif_file: check.sarif
```

`--sarif` prints one SARIF 2.1.0 log, the format GitHub code scanning, GitLab
and most review tools read, so each problem stays listed on the pull request
across runs and a team can dismiss one. Its tool is `portable-doc`, with a
rule per validate reason code (`validate/unknown_block_type`), lint rule
(`lint/image-alt`) and links check (`links/missing`), each with what it
flags and the fix; each problem is a result on its file (a relative path) at its
block's JSON pointer and the line and column the block starts on, validate and
links as `error`, lint as `warning`. A file it cannot read or parse is a
result too. `-o check.sarif` writes the log to a file instead of stdout; it
cannot go with `--json` or `--github`, and `--fix` names fixed files on
stderr.

`--junit` prints the problems as JUnit XML, which Jenkins, GitLab and Azure
DevOps show in their test tabs: a testsuite per check that ran, a testcase per
file, and a `failure` per problem with its rule, block path, line and message,
so a broken doc reads as a failed test. `--gitlab` prints a GitLab Code
Quality report, the JSON list a merge request's Code Quality widget reads: an
issue per problem with its `check_name` (`lint/image-alt`), a fingerprint
that stays the same while the problem stays in the same file, rule and block,
severity `major` (validate, links) or `minor` (lint), and its file and
line, the line `--sarif` gives. Each takes `-o file` as `--sarif` does,
and check's exit code stays the same. In `.gitlab-ci.yml`:

```yaml
check-docs:
  script: npx --no portable-doc check content/ --gitlab -o gl-code-quality.json
  artifacts:
    when: always
    reports:
      codequality: gl-code-quality.json
```

```console
$ npx portable-doc check content/ --format compact
content/broken.json:4:5: error validate/unknown_block_type: "nope" is not a PortableDoc block type
content/notes.json:21:5: warning lint/image-alt: the image has no alt text; say what it shows in alt
```

`--format compact` prints one line per problem, `file:line:col: severity
check/rule: message`, the form vim's quickfix list (`:cfile`, with vim's default
`errorformat`), `grep` and editors' problem matchers read, so no script has
to turn `--json` into it. The line and column are where the problem's block
starts, as `--sarif` gives them, or 1:1 when not known (a file that does not
parse at a known place); severity is `warning` for lint and `error` for the
rest; lines are sorted by file, then line; a message stays on one line, its
control characters escaped. No counts follow, and the exit code is the same.
`lint --format compact` and `validate --format compact` print the same form.
[examples/vscode/.vscode/tasks.json](../../examples/vscode/.vscode/tasks.json) is
a VS Code task that runs it on the open file with a problem matcher, so each
problem shows in the Problems panel at its line: copy it into your own
`.vscode` folder.

```console
$ npx portable-doc check content/ --format ndjson
{"type":"problem","file":"content/broken.json","line":4,"col":5,"severity":"error","check":"validate","rule":"unknown_block_type","code":"validate/unknown_block_type","path":"/blocks/1/type","message":"\"nope\" is not a PortableDoc block type"}
{"type":"summary","docs":2,"problems":1,"errors":1,"warnings":0,"exit":1}
```

`--format ndjson` prints one JSON object per line as each doc is checked, so
an editor or CI tool shows the first problem on a folder of thousands of docs
long before the run ends, instead of waiting for `--json`'s one list. Each
problem is `{ type: "problem", file, line, col, severity, check, rule, code,
path, message }`: `--json`'s row, placed as `--format compact` places it,
with `code` as `check/rule`; a message is JSON-escaped, so a line never holds
a raw newline. The last line is `{ type: "summary", docs, problems, errors,
warnings, exit }`, with `baselined` and `fixed` beside a baseline and `old`
with `--new-since`. `--fail-on`, `--rule`, `--baseline`, `--new-since`
and `--cache` hold as with `--json`, so the problems are the same set;
`--write-baseline` cannot go with it. `lint --format ndjson` and `links
--check --format ndjson` print the same lines (`links` adds `checked` and
`skipped` to the summary).

## Approvals

```json
{ "approvals": { "required": ["policies/**", "runbooks/**"], "approvers": ["Ana", "Ben"] } }
```

Policies, runbooks and regulated docs need a record that a named person
approved this exact text. `portable-doc approve policy.json --by Ana` sets
the doc's `meta.approval` to `{ by, date, hash }` (`--note` adds a note,
`--date` sets the day), the hash a sha256 of the doc's content with
`meta.approval` left out and its keys sorted: re-indenting keeps the
approval, a changed word makes it stale. With `approvals.approvers` set,
another name is refused. `approve --status docs` lists each doc as
approved, stale or unapproved (`--json`: `[{ file, state, by, date }]`),
and `check`'s approval check names each doc an `approvals.required` glob
takes that is unapproved or stale, with who approved it and when
(`--skip approval` leaves it out). This is a record, not a signature:
nothing is signed or sent anywhere, and whoever can edit a doc can edit its
record, so pair it with your forge's reviews.

## Report

```console
$ npx portable-doc report content/ -o report.html
$ npx portable-doc report content/ --json --fail-on problems
```

`report` writes one HTML page of a docs folder's health, to open after CI or
keep as its artifact. It runs `check`'s validate, lint and links over the
same docs `check` picks, counts each doc as `stats` does and links the docs
as `graph` does. The page holds a summary line (docs, problems per check,
orphans, dead links), a table of the docs (file, title, words, minutes,
problems, the score `accessibility` gives, links in and out) that sorts
by a click on a column head, each row opening on its problems with their block paths, and the lists of dead links
and orphans. With a `budget` in `portable-doc.json`, each row opens on
the percent of its size budget the doc uses, as `stats` shows it, and in
JSON each doc gains `budget: { words, minutes, sections }`. It needs no
script and no outside file and carries the
Content-Security-Policy `render --standalone` uses, so it opens offline.
`--json` writes the same data as `{ summary, docs, deadLinks, orphans }`.
`--markdown` writes it as Markdown to paste into a pull request comment
or a wiki page: a totals line, a table of problems by check, the 20 docs
with the most problems (each file a relative link, its title, words and
problems), and the dead links and orphans, 50 of each at most and then an
"and N more" line. Every piece of text is escaped as `explain --markdown`
escapes it. With `--since <ref>` it lists only the docs added or changed
since the merge base of the ref and `HEAD`; the totals still count them all.
It exits 0 whatever the docs hold, as a report; `--fail-on problems` exits
1 when a check lists a problem or a doc cannot be read. At most 10,000 docs.

A repo that took up lint with `check --baseline` gets the same view here:
`--baseline <file>` (or the `baseline` key of `portable-doc.json`, as
`check` reads it) leaves each problem the baseline holds out of the lists,
matched by `check`'s own fingerprints. Each row says how many it left out,
the summary line counts new problems and baselined ones apart, and
`--fail-on problems` fails only on new ones. `--show-baselined` lists
them too, in their own section, closed until clicked. In JSON the summary
and each doc gain `baselined`, a count, and `--show-baselined` adds a
top-level `baselined` list. The baseline file is never reported as a doc,
and one it cannot read is exit 2.

A pull request's report can be about the change alone: `--new-since <ref>`
lists only the docs added or changed since the merge base of the ref and
`HEAD`, each with only the problems `check --new-since` calls new, by the
same fingerprints against the doc at the ref, and gives the folder's problem
totals at the ref and now beside them. With `--markdown` the summary leads
with "N new problems in M docs" and the tables list only the new ones; in
JSON the summary gains `since`, `new: { problems, docs }` and
`totals: { then, now }`. `--fail-on problems` then fails only on a new
problem. It cannot go with `--since` or a baseline.

`--trend week` (or `month`) adds a Growth section: the docs' words and
count per period, read from git as `stats --trend` reads them, drawn as
an inline SVG line chart (words solid on the left axis, docs dashed on the
right) with no chart library, and beside it a table of each period's docs,
words, sections and problems by check for screen readers. In JSON the data
gains `trend: [{ period, docs, words, sections, problems }]`. It cannot go
with `--markdown`; outside a git repository it exits 2.

A release review asks what changed since the last release: `--save <file>`
also writes the report's data as JSON (each doc's problems, words and links,
the dead links and the totals) with `kind: "portable-doc report"`, and a
later `--compare <file>` adds a Changes section to the page and to
`--markdown`: the docs added and removed, the problems new and fixed
(matched by doc, check, rule and message, so a problem that only moved is
neither), the dead links gained and fixed, and the words then and now of
each doc that changed, largest change first. In JSON the data gains
`changes: { docs, problems, deadLinks, words }`. A saved file from a newer
version is read leniently, its unknown fields left; any other file is a
usage error, exit 2. It cannot go with `--new-since`.

## Inventory

```console
$ npx portable-doc inventory content/ --columns path,title,words,links_in,problems
path,title,words,links_in,problems
content/guide.json,Harbour guide,42,0,0
content/notes.json,Harbour notes,30,1,0
content/tides.json,Tides,6,1,0
$ npx portable-doc inventory content/ -o inventory.csv
```

A docs audit or a content plan lives in a spreadsheet, and `inventory`
writes it: one row per doc with its path, title, words, reading minutes,
sections and images (as `stats` counts them), links out (as `links` lists
them) and in (from the other docs, as `graph` finds them), owner
(`meta.owner`), tags, kind, when it last changed and who changed it (from
`git log`; outside git the file's time), how many problems `check` lists
and `meta.summary` or its first 20 words. The counts come from the same
functions those commands use, so the sheet agrees with them. The CSV is
RFC 4180 with a byte order mark so Excel reads it as UTF-8, and a cell
starting with `=`, `+`, `-` or `@` gets a leading `'` so a spreadsheet
does not run it as a formula. `--columns path,title,words` picks and orders
the columns; `--format json` (or `-o` a `.json` file) writes the same rows
as a JSON list, tags as a list. Exit 0 written, 2 for a usage error or a doc
that cannot be read (the others are still written).

## Badge

```console
$ npx portable-doc badge docs --metric problems --metric a11y -o badges
badges/problems.svg  problems | 0
badges/a11y.svg  accessibility | 100
```

Small flat SVG badges of a docs folder's health for a README, made in CI with no
badge service: nothing is fetched or posted. `--metric` takes `docs`, `words`,
`problems` (check's validate, lint and links, as `report` counts them),
`links` (dead links) and `a11y` (the docs' average `accessibility` score);
give it again for several badges, written to the folder `-o` names. Problems
are green at 0, amber up to 10 and red past; dead links green at 0, amber up to
2; accessibility green from 90, amber from 70; `--ok` and `--warn` move those
limits. `--label` changes the left text. Text is measured with a fixed table
for the badge's font, so the same folder gives the same bytes, and each badge
has a title and `aria-label` for screen readers. Exit 0 written, 2 for a usage
error or a doc that cannot be read.

## Watch

```console
$ npx portable-doc watch docs/
docs/notes.json: lint image-alt at /blocks/5: the image has no alt text; say what it shows in alt
total: 1 problem in 1 of 4 docs
docs/notes.json: clean now
total: 0 problems in 0 of 4 docs
```

`check` while writing: it checks every `.json` doc under the folder (the
working folder when none is given) once, printing each problem as `check`
does and a total, then watches the folder. Each time a doc is saved, it checks
that doc again and prints only what changed: the doc's problems when they
differ from before, `file: clean now` when they went away, and the new total.
A save that changes nothing prints nothing, and saves within 150 ms count as
one. Dot folders, `node_modules`, `portable-doc.json` and editor temp files
are left out. `--skip`, `--ignore`, `--max-words`, `--no-config` and
`portable-doc.json` work as for `check`. Restart `watch` after changing
`portable-doc.json`; the `references` doc it names is read again as it changes.
Ctrl-C stops it with exit 0.

`--fix` tidies each doc as it is saved, before the check: it moves old field
names as `upgrade --write` does, applies `lint --fix` (left out with
`--skip lint`; rules `--ignore` names stay unfixed), refreshes the toc of a
doc that has a toc block as `toc --write` does, and lays it out as
`format --write` does. The doc is written back only when its bytes change, and named
(`docs/notes.json: fixed lint 1, toc`), so the editor reloads it once; the
save that write causes is not checked again. A doc whose repeated key or
inexact number a rewrite would change is left as it is and named.

`--report <file>` keeps `report`'s HTML page of the folder up to date while
you write: it writes the page after the first check, and after each save
writes it again only when the report's data changed, so a save that fixes
nothing leaves the file alone and a reload extension does not flicker. Its
own write is never checked, even inside the watched folder, and it never
overwrites a doc. `--report-refresh` gives the page a meta refresh of 5
seconds, so a browser tab left open on it reloads by itself. At most 10,000
docs, as `report`. With `--baseline <file>` (or `portable-doc.json`'s
`baseline`) the page leaves the baseline's problems out and counts them
apart, and `--show-baselined` lists them in their own section, as
`report` does; the lines `watch` prints still name every problem. The
baseline is read once, at the start, and never checked as a doc.

`--json` prints one JSON object per line instead, for an editor task, a
status bar or a script to follow: after the first check an `initial` line
per doc, then a `changed` line for each save that changes the doc's
problems, fixes it or rewrites the report, and a `removed` line for each
doc that goes away. Each line is `{ event, file, problems, fixed, report,
time }`: `problems` holds the rows `check --json` prints, so one reader
serves both; `fixed` (with `--fix`) names what was tidied; `report`
is the page's file when it was written; `time` is when, in ISO form.

```json
{"event":"changed","file":"docs/notes.json","problems":[{"file":"docs/notes.json","check":"lint","rule":"image-alt","path":"/blocks/5","message":"the image has no alt text; say what it shows in alt"}],"time":"2026-12-03T10:00:00.000Z"}
```

## Lock

```console
$ npx portable-doc lock guide.json#install --section --reason "approved by counsel" --date 2026-12-01
guide.json: locked install, 2 blocks (approved by counsel, 2026-12-01)
$ npx portable-doc lock --list guide.json
guide.json /blocks/2 "Install": approved by counsel (2026-12-01)
guide.json /blocks/3 "Install the CLI with npm, then run check…": approved by counsel (2026-12-01)
```

Legal and policy text, once approved, should not change in passing. `lock`
sets `locked: true` on the block named after the doc by its `#anchor`, its
id or its block path (`guide.json#/blocks/4`), and with `--section` on the
heading and every block of its section, cut as `section` cuts it.
`--reason` keeps why in the doc's `meta.locks`, by block id (by block path
for a block with no id), as `{ reason, date }` (`--date`, else today), where
`check --locked-changed` and the editor's hover read it. The doc is written
back as `format` writes it. A name the doc has not exits 2 and names the
closest. `lock --list docs` prints each locked block with its doc, path,
first words and reason. `portable-doc unlock guide.json#install --section`
clears the locks and their reasons.

## Unlock

```console
$ npx portable-doc unlock guide.json#install --section
guide.json: unlocked install, 2 blocks
```

Clears what `lock` set: `locked: true` on the named block, or with
`--section` on the heading and every block of its section, and each reason
`meta.locks` kept for them. The doc is written back as `format` writes it.

## Lsp

```lua
vim.lsp.start({ name = 'portable-doc', cmd = { 'npx', 'portable-doc', 'lsp', '--stdio' } })
```

A language server for any editor with an LSP client (Neovim, Helix, Zed, Sublime
Text, VS Code with a generic client): start `portable-doc lsp` and it talks
Language Server Protocol on stdin and stdout. Each open `.json` doc gets
diagnostics as it is typed, without a save: bad JSON at its line and column,
every `validate` error as an Error and every `lint` problem as a Warning, each
at the line of the block it names, its code the reason code or the rule.
`portable-doc.json` above the doc sets the lint rules as it does for `lint`.
A `.json` file that is not a doc (no blocks, such as `package.json`) gets
none, and closing a doc clears them. An open `portable-doc.json` gets the
config reader's error as it is typed, at the key or list item it names, an
unknown key or rule with the closest one (`did you mean lint?`); a file of
1 MiB or more is not read. A key set to what its `extends` already gives gets
a Hint (`same as profile strict`); hover on a key shows its meaning, default
and value in effect with its source, as `portable-doc config` prints it, and
completion offers the keys of the object it is in, and rule names in
`lint.severity`, `lint.ignore` and `lint.only`. Hover on a block's `"type"` value shows
that type's fields, as `portable-doc types <type>` prints them. Hover inside a
diagnostic shows its full explanation, example and fix, as `portable-doc codes
<code>` or `lint --explain <rule>` prints it, and each diagnostic links to its
section on the docs site.

Code actions fix what `lint --fix` fixes: each problem of a rule `lint --rules`
marks `--fix` (a heading that jumps a level, an empty paragraph, a word the
terms list replaces, a word twice in a row and the rest) gets a quick fix, Fix:
and the rule, that rewrites its block as `lint --fix` would and `format` lays
it out (or removes the paragraph), and one fix-all action fixes the whole doc. A
block with no `"type"` gets the type its fields suggest, as `validate`'s
explanation guesses it. Refactors on the
block under the cursor make a paragraph an info callout (Make callout) or,
when its hard breaks cut it into two lines or more, a list (Split into list);
make a list a checklist and back (Make checklist, Make plain list); and put a
callout's content and body blocks in its place (Unwrap callout). Each keeps
the block id, is laid out as `format` writes it and is offered only when the
doc it gives validates. Convert to table makes a list whose items all hold one
separator (—, –, : or |) a table with a column per part, marks and links kept,
the first item its head when it reads as labels or when asked (Convert to table
with head); Convert to list makes a table of two to four columns a list of its
rows, the first cell in bold and the rest joined by " — ". Both keep the block
id and must validate; a list with nested items gets neither. Make a chart
makes a table of numbers a chart block, as `table --to-chart` does, and Show
as table turns a chart back; one that cannot convert, such as a column holding
"n/a", gets the action disabled with the reason. Promote section
and Demote section, on a top-level
heading, move it and every heading in its section one level up or down,
ids kept, offered only when every level stays 1 to 6 and lint's
heading-jump rule finds no new jump. On a link to a relative `.json` doc in its
folder, Convert to wikilink puts `[[Title#Heading]]` in its place (the file
name when titles clash), the link's words as its alias; on a wikilink that
resolves, Convert to relative link puts `./page.json#anchor` there with the
same words. Completion offers
every block type and alias with its tier inside a `"type"` value, and at a
block's key the fields its type has and the block lacks, required ones first,
as `portable-doc types <type>` lists them. In an `href` value it offers,
after `#`, the doc's heading anchors with their text and its block ids; after
`./`, `../` or a name, the relative path of each `.json` doc under the workspace
folder (at most 5,000 listed); after `other.json#`, that doc's anchors, read from
disk. At a new element of a blocks array (a doc's `blocks`, a callout's
`slots.body`, a tab's `blocks` or a list item's `children`), or in a `{}`
just typed there, it offers a snippet for each common block type (paragraph,
heading, list, checklist, callout, code, table, image, figure, toc, divider):
the block `portable-doc types <type> --example` builds, with tab stops on its
text and its tone or level, laid out as `format` writes it, and valid once
filled. The document outline is the doc's
headings, each nested under the heading above it, as `portable-doc outline`
lists them, each with its block's range. Go to definition on a `#link` (a
link mark or node, an action, card or toc `href`, a `./other.json#anchor`
or a `[[page#heading]]` wikilink) opens the block whose id or heading anchor
it names, in the other file when it is open or on disk. References list every
link in the doc to that block. Rename on a block's `"id"` value or on a
`#link` to it changes the id and every `#link` to it in the doc, as
`ids --rename` does, and refuses an id that is already used or not a valid
one. Rename on a `#tag` node's name or a string in `meta.tags` renames that
tag (the part up to the cursor: on `ops` in `ops/oncall`, `ops`) in every
doc under the workspace folder, as `tags --rename` does: in `meta.tags`, with
no tag repeated, and in each `#tag` node, nested ones too, so renaming `ops`
turns `#ops/oncall` into `#operations/oncall`. A new name some doc already
uses is allowed, and the editor says the two tags merge; at most 5,000 docs are
read, each at most 32 MiB. Completion after `#` in a text value, and inside
`meta.tags`, offers the tags the workspace folder uses, each with the number of
docs using it, most used first and a nested tag (`ops/oncall`) right after its
parent; hover on a `#tag` node or a `meta.tags` entry says how many docs use the
tag, links up to ten of them and names the tags `tags --similar` groups with it
(`also used: Ops`), from the same 5,000 docs read once per change. Formatting replaces the doc with what `portable-doc format` writes
(`--canonical` when `portable-doc.json` has `"format": { "canonical": true }`),
indented as the request's `tabSize` and `insertSpaces` ask (a tab, or that many
spaces; two when it names none), and range formatting lays out a selection that is one whole block; JSON that
does not parse, or a doc a rewrite would change a value of, gets no edit.
With `"lsp": { "onSave": ["format", "toc", "fix"] }` (any of them) in
`portable-doc.json`, a save tidies the doc as `watch --fix` does on disk:
the fixes `lint --fix` makes, a fresh toc when the doc has a toc block, and
the `format` layout, as one edit before it is written (willSaveWaitUntil,
offered only while a workspace folder's file asks). A doc that does not parse,
is over 32 MiB or would lose a value in a rewrite gets none.
Folding gives a range per block over more than one line, nested ones too, and
per top-level heading's section, from the heading to the block before the next
heading of its level or higher. Selection ranges grow from a value to its field,
its block, the parent block and the heading's section, for at most 10,000
positions per request (any past that get an empty range). Each link mark, link node
and block `href` is a clickable document link: a `#anchor` to the line of the
heading or block it names, a relative `.json` path to that file from the doc's
folder, `http` and `https` as they are. Each `#anchor` that names no heading
or block id, and each relative `.json` path that is not there, gets a Warning
with code `dead-link`, looked up as `links --check` does; web addresses are
never fetched. Inlay hints, for the range the editor asks, follow each `#anchor`
link with the text of the heading or block it names (`→ Set up the database`),
or `→ nothing`, and each block `"id"` with how many links in the doc point at
that block (`2 links`; none when no link does), resolved as the dead-link
check reads anchors. Semantic tokens colour the doc by meaning: each `"type"` value is a
`type` (with `deprecated` when its block holds a field under an old name `upgrade`
moves), each block `"id"` a `variable`, each `href`, `src` and wikilink
target a `string` with `link` (and `resolved` for a `#anchor` found in the
doc), and each `value`, `text`, `title` and `alt` a `string` with `text`;
the rest keeps the editor's JSON colours. A doc over 32 MiB gets no link work, no hints and no
tokens, and at most 5,000 links are checked per change. Renaming or moving a doc, or a folder of them, in the editor's
explorer rewrites the links to it first, as `portable-doc rename` does: in every doc
under the workspace folder, each relative link to it (its `#anchor` kept, the path
relative to the linking doc) and each `[[wikilink]]` that names it by file name. It
reads at most 5,000 docs, each at most 32 MiB; a rename whose edits would touch more
than 1,000 files gets no edit, and the editor shows a message. Workspace symbols
(Go to Symbol in Workspace) find headings, doc titles, block ids (with their
type) and tags (`#api`, each once with its count of docs, at its first use)
across the folder that match the query, case and accents folded as `search`
folds them (`cafe` finds Café): the name itself first, then its start, a word
start, anywhere in it, then its letters in order, and headings and titles before
ids and tags on a tie, each with its file and line, at most 200. The folder is
read once, at most 5,000 docs each at most 32 MiB, and then kept per file from the
editor's edits and file changes, so a query never reads it again. A code lens
above each top-level heading shows its section's words and reading time
(`120 words · 1 min`), counted as `stats --sections` counts them and
refreshed with the diagnostics as the doc is typed. A lens on the first line of
each doc shows its words, reading time and problems (Errors and Warnings),
`230 words · 1 min · 2 problems`, then `· 115% of budget` when
`portable-doc.json` sets `budget.docWords`; it follows the diagnostics too, and
under a workspace folder a click runs Folder health. Under a workspace folder
the first line also shows the doc's backlinks, `3 backlinks`, and each heading
another doc links to gets `1 link here`, links resolved as `graph` resolves
them (relative links, `#anchors` and `[[wikilinks]]`); a click runs
`portable-doc.showBacklinks`, which returns each linking place (doc, line and
link words) for the editor to list. The link index reads at most 5,000 docs,
each at most 32 MiB, once, then follows edits and file changes per file. A lens above each checklist
(a list with `task: true`, at any depth) shows `3 of 5 done`, counted as
`tasks` counts its items; on a checklist the actions Check all and Uncheck all
set every item's `checked` field, and Check this item checks the item under
the cursor, each laid out as `format` writes it. At most 500 checklists a doc
are counted, and a doc over 32 MiB gets none. On a code block followed by
another in its list, Compare with next code block inserts after the second the
`diff` block `diff --as-block` gives for the two. On a list of two or more items the actions
Sort items A to Z and Sort items Z to A reorder its items by their plain text, folded as
`find` folds it, numbers by value; each item moves with its nested lists, marks and
`checked` state, and an ordered list keeps its `start`. An unchecked item whose `due:` date, read
as `tasks` reads it, is before today (in UTC) gets an `overdue` Warning at its
line, `Due 2026-12-01, 2 days ago`, with the quick fix Check this item; one due
today gets an Information, and open docs are checked again as the day turns.
`"lsp": { "overdue": "off" }` in `portable-doc.json` turns it off. A toc
block that `toc --check` calls out of date gets an Information, code
`stale-toc`, and a lens above it, Contents out of date — refresh, that sends
Refresh contents' edit to the editor; a toc that matches gets the lens Contents
match the headings. A doc over 32 MiB gets neither. A typed doc is checked
300 ms after its last change, not at each one, and requests meanwhile answer at
once from its text and its last diagnostics; a doc gets at most 500
diagnostics, the most severe, after one Information at its top giving the
total. `"lsp": { "debounceMs": 300, "maxProblems": 500 }` in
`portable-doc.json` sets both; a `debounceMs` of 0 checks at each change.
The command `portable-doc.preview`, given `{ uri, format }` of an open doc,
returns `{ format, output }`: its text, saved or not, as `render` writes it,
for a preview pane beside the JSON. `html`, the default, is `render --format
html --standalone` (the React renderer, its stylesheet inline); any other text
format is `render --format <name>`, and one that makes a file (`docx`) is
refused with the text formats named. Images stay their addresses and nothing is
fetched. A doc that does not validate returns `{ format, problems }` instead.
When a previewed doc is checked again after typing, the server sends the
notification `portable-doc/previewChanged` with `{ uri }`, so the editor
asks again.
With `"references": "refs.json"` in `portable-doc.json`, typing `[@` in a
citation offers each key of that doc with its entry's first words (`Lamport, L.
(1994). LaTeX…`), filtered as typed; hover on a cited key shows its entry's full
line; and a key with no entry gets a Warning, code `citation-missing`, with a
quick fix to the closest key (`lamprt1994` to `lamport1994`). Keys are read as
`check`'s links check reads them; the doc is read only under 32 MiB, and again
only when it changes on disk. With `"vars"` in `portable-doc.json`, each
`{{name}}` it defines gets an inlay hint of its value (`= 2.3`), typing
`{{` completes the var names with their values, and `check`'s vars problems
(`unknown-var`, naming the closest var) are Warnings; a `{{name}}` in code
gets nothing, as `check` reads vars. `--stdio` is accepted, as clients pass it. Exit 0 after `shutdown` then `exit`; 1 on an
`exit` without `shutdown`, or when stdin ends first.

## Upgrade

```console
$ npx portable-doc upgrade old.json -o new.json
old.json: /blocks/0: text -> content
old.json: /blocks/2: code -> value
```

Writes the doc with each field stored under an old name (a heading's
`text`, a code block's `code`, the rest of the alias table) moved to its
current name, by the same rule every renderer reads it with, so the doc renders
the same before and after. stderr lists the path of each place it changed, with
the old and new names. Where a field held two values under two names, the one
the renderers read is kept and the other is listed as `dropped`. A doc with
no old names is written as it is and says `no old names`. `--json` prints
`{ changed, dropped }` on stdout and needs `-o` to a file. `-o` never
replaces the input file. A doc with a key repeated in one object, or a number
JSON cannot keep exactly, is left as it is: nothing is written and upgrade names
the line and column. Exit 0 whether or not anything changed; 2 for bad JSON, a
file that is not a doc, a doc a rewrite would change, or an output that cannot
be written.

```console
$ npx portable-doc upgrade --check content/
content/old.json: old names
content/old.json: /blocks/0: text -> content
$ npx portable-doc upgrade content/ --write
content/old.json: upgraded
$ npx portable-doc upgrade --check content/
```

`--write` rewrites in place each file that holds old names, names it on
stdout and lists its changes on stderr; `--check` names each such file, and
under it each place with its old and current names, as `--write` lists them,
and changes nothing, exiting 1, so a CI step fails on a doc saved with old names. A
folder stands for every `.json` file under it, as `validate` reads it.
With `--json` they print `{ ok, files: [{ file, changes: [{ path, from, to
}] }], errors: [{ file, message }] }` instead, `--write` adding each file's
`dropped`, with the same exit. They take no `-o`, cannot be used together,
and `--write` needs files, not stdin. `--write` leaves a file with a key repeated in one
object, or a number JSON cannot keep exactly, as it is and exits 2.

```console
$ npx portable-doc upgrade --names
asciicast.poster -> posterAt: renamed 2026-11-19; poster means an address on every other block
```

`--names` prints each old name upgrade moves, by owner, with its current
name and why it was renamed; `--json` prints them as
`[{ owner, from, to, reason }]`. It takes no file.

## Ids

```console
$ npx portable-doc ids --check notes.json
notes.json: /blocks/0: no id
notes.json: /blocks/2: no id
$ npx portable-doc ids notes.json -o notes-ids.json
notes.json: /blocks/0: id setup
notes.json: /blocks/2: id list-1
$ npx portable-doc ids notes-ids.json --rename setup install -o notes-renamed.json
notes-ids.json: /blocks/0: id install, 2 links moved
$ npx portable-doc ids pasted.json --dedupe -o pasted-fixed.json
pasted.json: /blocks/4: id setup -> setup-2, #setup links still mean the first block
```

Writes the doc with an id on every block that has none, nested blocks too (in
a section, a callout's body, a tab), so tools and links can address a block by
its id and not by its place. A heading gets a slug of its text (letters and
digits lowercased, every other run one dash), any other block its type and a
number (`list-1`, `paragraph-2`), with `-2`, `-3` or the next number
when the id is taken. Each id is unique in the doc, and ids already set are
kept as they are. stderr lists each id it added. `-o` never replaces the
input file. A doc imported from Markdown has no ids; this gives it some.

`--rename <old> <new>` gives the block with id `<old>` the id `<new>`
and points each address in the doc equal to `#<old>` (link marks, link
nodes, an action's `href`) at `#<new>`, so renaming a heading leaves no
dead `#` link behind; stderr names the block and how many links moved. It
refuses, writes nothing and exits 2 when no block has `<old>` (naming the
nearest id), or `<new>` is empty or already used.

`--dedupe` fixes the `duplicate_block_id` errors `validate` gives, as
in docs pasted together or copied block by block: each block whose id an
earlier block already has gets the first `-2`, `-3` suffix no block in the
doc has, so an id already set is never renamed. A `#` link keeps pointing at the first block, as a
browser reads it today, so no link changes meaning; stderr names each rename
and says so. With `--check` it names each repeated id, writes nothing and
exits 1 when one repeats.

`--write` gives the ids in place (with `--dedupe`, renames repeats): each
file or folder doc that changes is rewritten as `format` writes it and named
(`docs/guide.json: 7 ids added`); one that needs nothing is untouched, and
one whose repeated key or inexact number a rewrite would change is left, exit 2.

`--check` names each block with no id and changes nothing, exiting 1, so a
CI step fails on a doc whose blocks cannot be addressed. A folder stands for
every `.json` file under it, as `validate` reads it. Exit 2 for bad JSON, a
file that is not a doc, or an output that cannot be written.

## Split

```console
$ npx portable-doc split guide.json -o parts/
parts/00-intro.json
parts/01-install.json
parts/02-use-it.json
$ npx portable-doc split guide.json -o parts/ --dry-run
parts/00-intro.json    2 blocks   31 words
parts/01-install.json  12 blocks  640 words
parts/02-use-it.json   7 blocks   212 words
```

Cuts a long doc into pages: the doc's top-level blocks are cut at each heading
of `--level` (1 to 6, default 2), and each part is written as its own doc,
named `NN-<slug>.json` after its heading (the slug as `ids` makes it), so
the files sort in document order. Blocks before the first heading go to
`00-intro.json`. Each part keeps the doc's other keys, such as `meta`, and
its title is the doc's title and the heading's text (`Guide — Install`).
Every block lands in exactly one part, so each part validates when the doc
does. The `-o` folder is made when missing; a file already there stops the
run before anything is written, unless `--force`. One line per written file.
With `--index`, `index.json` is written too: a doc titled as the input,
with a heading and a list whose items link each part (`./01-install.json`)
with its heading's words, in order, so `links --check` on the folder finds
every one; it obeys `--force` like the parts.
A `#link` whose heading or block went to another part becomes
`./03-configure.json#configure`, its anchor in that part, and one whose
anchor changes in its own part (`#setup-2` to `#setup`) follows it, so
`links --check` on the folder finds every one; links to names the doc does
not have are left. A relative image or file link in the doc's blocks is
rewritten to name the same file from the new folder: `./img/a.png` in
`docs/guide.json` becomes `../docs/img/a.png` in `parts/`. One that holds a
`{{name}}` from `vars`, or that names no file beside the doc but does in the
new folder, stays as written, and so do all in a doc read from stdin.
`meta.image` and `meta.cover` are not rewritten.
Each is one line on stderr, as `merge` names its links
(`<part>: <path>: link #configure -> ./03-configure.json#configure`);
`--keep-links` leaves every address as it was.
With `--dry-run`, nothing is written and no folder is made: one line per
file the split would write (the parts, and `index.json` with `--index`)
with its blocks and words as `stats` counts them, and
`exists, --force replaces it` after a file already there, so you can see
where the cuts fall and try another `--level` first, and `N links would
move` on stderr; `--json` prints `[{ file, blocks, words, exists }]` instead.
With `--max-words 700` the parts are as large as fit in 700 words instead:
consecutive sections are grouped into one part, named after its first heading,
and a section over the budget on its own is cut at its next level of
subheadings (its own heading and any text before the first one going with the
first), deeper again where needed. A section with no subheading to cut at is
kept whole as one part, with a line on stderr naming it and its words. Words
are counted as `stats --sections` counts them; `--max-minutes 3` is the
same at 230 words a minute. Links between the parts, `--index` and
`--dry-run` work as above, so `--dry-run --json` shows each part's words.
Exit 2 for a usage error, bad JSON, a file that is not a doc or has no blocks,
a file already there, or a file that cannot be written.

## Move section

```console
$ npx portable-doc move-section guide.json '#install' install.json
guide.json #install -> install.json: 3 blocks
install.json: /blocks/2: id note -> note-2
guide.json: /blocks/1: #install -> ./install.json#install
notes/todo.json: /blocks/0: ../guide.json#install -> ../install.json#install
```

Splitting a long guide one section at a time by hand means cutting JSON
from one file, pasting it into another and hunting down every `#anchor`
link. `move-section` cuts one top-level heading and the blocks under it, up
to the next heading as high, as `section` cuts it, and puts them at the end
of the target doc, or after one of its sections with `--after #anchor`. A
target that is not there is made, titled with the heading's text. A block id
the target already has gets `-2`, `-3`, as `merge` renames it. A section
the doc has not exits 2 and names the closest.

Every `#link` to a block that moved follows it: in the doc it left, and as
`./from.json#name` in each doc under the root (the git top, else the
current folder, or `--root <folder>`), each becomes `./to.json#<its anchor
there>`, relative to the doc that links it. The moved blocks' own links still
name the same places from their new doc. It prints the move, each renamed id
and each rewritten link; `--dry-run` prints the same and writes nothing, and
`--json` prints `{ moved, renamed, changed }`. Both docs, and each doc whose
links changed, must validate after the move, else nothing is written (exit
1). It reads at most 10,000 docs, each at most 32 MiB.

## Merge

```console
$ npx portable-doc merge intro.json usage.json -o guide.json
usage.json: /blocks/2/blocks/0: id intro -> intro-2
```

Joins chapters kept as separate docs into one: the blocks of each input, in
order, under the first doc's title, `meta` and other keys. Each title, key or
`meta` key of a later input that the merged doc does not keep is one line on
stderr (`b.json: meta.lang nb left out; the merged doc keeps en`), so an
English and a Norwegian doc, or a draft and a published one, never lose the
difference without a word; `--headings`, `--title-page` and `--title` name
no title.
Concatenating by hand gives `duplicate_block_id`; here a block id (nested ones too) already
used by an earlier block gets `-2`, `-3` and so on, and each rename is one
line on stderr, so the merged doc validates when the inputs do. Without
`-o` the doc goes to stdout; `-o` never overwrites one of the inputs.
Exit 2 for a usage error, bad JSON, a file that is not a doc, or a file that
cannot be written.

A folder stands for every `.json` under it, sorted by name, so the parts
`split -o parts/` writes join back in order with `merge parts/ -o guide.json`;
the `index.json` that `split --index` writes is left out, with a line on
stderr. Folders and files can be mixed; fewer than two docs in all is a usage
error. `--title T` gives the merged doc the title T in place of the first
doc's.

`--headings` puts a heading (level 2, or `--level n`) above each input's
blocks: its title, else its file name without `.json`, so the joined guide
shows where each chapter starts. Its id is a slug of that text, with `-2` when
an id is taken. The heading is written with `content`, so `upgrade --check`
finds no old name in it. `--nest` moves each input's own headings down so they
sit under its heading: with the default h2, two guides that each open with an
h1 give an h2 per guide and h3 sections, so `lint` finds no heading jump. A
heading never goes past h6; each one held there is one line on stderr.

A link from one input to another (`./02-setup.json#setup`), or to its own
`#name`, becomes the `#anchor` that place has in the merged doc: `#setup`,
or `#setup-2` when merge renamed it, so the parts `split` wrote link each
other again once joined. A bare file link goes to that input's `--headings`
heading, else its first block. Any other relative image or file link in the
blocks is rewritten to name the same file from the `-o` file's folder, so
`./img/a.png` in `a/x.json` and in `b/y.json` become `./a/img/a.png` and
`./b/img/a.png`; topic pages do the same. One that holds a `{{name}}` from
`vars`, or that names no file beside its input but does in the `-o` folder,
stays as written, and so do all on stdout or from stdin. `meta.image` and
`meta.cover` are not rewritten.
Each is one line on stderr (`link <old> ->
<new>`); `--keep-links` leaves every address as it was.

`--title-page T` starts the merged doc with an h1 of T and a list naming
each input (its title, else its file name), each a link to that input's
first heading: its `--headings` heading, else its own first one, so a
handbook made of several docs opens with its parts. `--toc` puts a `toc`
block after that list, else after the first top-level heading, filled as
`portable-doc toc` fills it, so `toc --check` finds it up to date;
`--depth n` sets its depth. With `--headings` the toc lists each input's
heading with its sections under it.

`--by-tag billing` builds one topic page from a folder: every doc whose
`meta.tags` hold `billing`, in the folder's order (`--by-date`: oldest
`meta.date` first), each under a heading that links back to its file, after
a paragraph naming the tag and the number of parts. `--sections` adds each
top-level section whose heading holds `#billing` from the other docs. Ids and
links are joined as above, and `--toc` puts a contents block after the
opening paragraph. `--all-tags` writes such a page for every tag, to
`topics/<tag>.json` (or the `-o` folder); the page or folder written is
never read as a part. Exit 1 when no doc carries the `--by-tag` tag.

## Merge file

`portable-doc merge-file <base> <ours> <theirs>` is a git merge driver for
docs. Two branches that edit different blocks of one doc merge cleanly, even
when their edits sit on nearby JSON lines, and the result is always a valid
doc. Blocks are matched as `diff` matches them (by id, else by content); a
block changed on one side takes that change, a block added on one side keeps
its place, and a block removed on one side and unchanged on the other goes. A
block both sides changed differently becomes a `Merge conflict` callout (tone
`warning`) holding ours, then theirs, and the driver exits 1 so git marks the
file as conflicted: edit the callout down to one version and commit. Title and
meta merge the same way. When a side is not a doc, the same doc key changed
on both sides, or the result would not validate, ours is left as it is and the
driver exits 1, so git shows its own conflict.

Set it up once per clone, then name the files it merges in `.gitattributes`:

```console
$ npx portable-doc hook install --merge-driver
installed: merge driver portable-doc in .git/config
```

`--merge-driver` writes these two lines of git config, which can be set by hand
instead:

```sh
git config merge.portable-doc.name "portable-doc merge by block"
git config merge.portable-doc.driver "npx portable-doc merge-file %O %A %B --marker-size %L"
```

And `.gitattributes`, committed, sends the docs to it:

```text
*.json merge=portable-doc
```

## Hook

```console
$ npx portable-doc hook install
installed: .git/hooks/pre-commit
```

Puts a git pre-commit hook in the repo that runs `npx portable-doc validate
--staged`, so a commit with an invalid doc in it is refused, naming each
error. The hook goes where git runs hooks from: the folder `core.hooksPath`
names when it is set (a relative one is from the top of the checkout), else
the repo's own hooks folder (`git rev-parse --git-path hooks`). Its lines sit
between a begin and an end comment line, so they can be found again.

A pre-commit hook that is already there and not ours is left alone: `install`
says so and exits 1. `--append` adds our lines to its end instead, and makes
it executable. `hook uninstall` removes only our lines, and the file too when
nothing but `#!/bin/sh` is left. `hook status` prints `installed`, `not
installed` or `foreign` (a pre-commit hook without our lines) and the file,
exiting 0 only when installed. Outside a git checkout every action exits 2.

`hook install --check` puts `npx portable-doc check --staged` in the hook
instead, so a commit is also refused for a lint problem or a relative link to a
missing file, in the docs it stages (see [Check](#check)). Both sit between
the same lines, so `uninstall` and `status` find either; to switch, run
`hook uninstall` and install again.

`hook install --format` also puts `npx portable-doc format --check --staged`
and `npx portable-doc toc --check --staged` in the hook, after validate (or
check, with `--check`), so a commit is refused for a staged doc not laid out
as `format` lays it out or with a stale `toc` block, naming each file to fix
(see [Format](#format) and [Toc](#toc)).

`hook install --pre-push` puts a git pre-push hook in the same folder instead,
for teams that commit freely and check before sharing. For each branch a push
carries it runs `npx portable-doc check --since` the commit the remote has
(for a new branch, or one whose remote commit was not fetched, its merge base
with the remote's default branch), so the docs changed since are checked and a
push with a failing one is refused, with check's output. A deleted branch is not
checked, and a branch with nothing on the remote to compare with is let through
with a note. `--append` keeps a pre-push hook not ours, as for pre-commit;
`hook uninstall --pre-push` and `hook status --pre-push` act on that hook
only. A plain `hook status` reports the pre-push hook too when there is one,
on a second line; its exit stays the pre-commit hook's.

`hook install --new-only` makes either hook refuse only the problems a commit
or push adds, so a repo with old problems and no baseline can still edit its
old docs. The pre-commit hook runs `npx portable-doc check --staged --new-since
HEAD` (before the first commit, plain `check --staged`), the pre-push hook
`check --new-since` instead of `--since`, each holding the docs against how
they were then (see [Check](#check)); a problem whose fingerprint was already
there lets the commit through. `hook status` prints `installed (new-only)` for
such a hook. When the `portable-doc.json` at the top of the checkout sets a
baseline, `install` says so on stderr and writes the hook without
`--new-only`, running `check`, so the baseline keeps doing that work.

```console
$ npx portable-doc hook status
installed: .git/hooks/pre-commit
$ git commit -m "Add notes"
docs/notes.json: unknown_block_type at /blocks/1/type: "nope" is not a PortableDoc block type
```

## Completion

```console
$ eval "$(npx portable-doc completion bash)"
```

Prints a completion script for bash, zsh, fish or PowerShell. It completes the command
names, each command's long options (read from its `--help` text), the values
a flag's usage names as `a|b|c` (`diff --color`, `render --format`,
`new --template`) and the shells after `completion`, the block
types and aliases after `types` and `--type`, the reason codes after
`codes`, and files otherwise; it is built from the command files, so a new
command completes too. Those lists are written into the script. What changes
with the folder comes from a hidden `portable-doc __complete` the script runs:
the docs under the current folder (less `portable-doc.json`'s `exclude`)
after `section`, `get`, `links`, `anchors` and `move-section`, a doc's
anchors after `guide.json#` (or after `#` following the doc), and the rule,
check and format ids after `check --rule`, `--only`, `--skip`,
`--ignore` and `import --from`. It reads no file outside the current folder
and parses only the doc before the `#`.
Install it once per shell:

- bash: add `eval "$(portable-doc completion bash)"` to `~/.bashrc`.
- zsh: `portable-doc completion zsh > "${fpath[1]}/_portable-doc"`, then
  start a new shell (`compinit` must run in `~/.zshrc`); or add
  `source <(portable-doc completion zsh)` to `~/.zshrc` after `compinit`.
- fish: `portable-doc completion fish > ~/.config/fish/completions/portable-doc.fish`.
- PowerShell (Windows, or pwsh anywhere): add
  `portable-doc completion powershell | Out-String | Invoke-Expression` to `$PROFILE`.

Any other shell is a usage error and exits 2.
<!-- commands:end -->

## A config file

A team's lint choices and the folders to leave out can live in one
`portable-doc.json`, so they need not be typed on every run:

```json
{
  "lint": { "ignore": ["bare-url"], "maxWords": 250, "terms": { "e-mail": "email", "Github": "GitHub" } },
  "exclude": ["drafts/**", "fixtures/**"]
}
```

The nearest `portable-doc.json` counts, from the working folder up to the git
root (outside git, up to the file system's root). `lint` and `check` take its
lint choices; its `exclude` holds for every command that walks a folder.
`lint.ignore` and `lint.only` take rule names, as `--ignore` and `--only` do,
one or the other; `lint.maxWords` is `--max-words` and `lint.maxSentenceWords`
`--max-sentence-words`; `lint.maxColumns`, `lint.maxCellWords` and `lint.maxKB`
set `table-wide`'s and `image-heavy`'s limits. `lint.terms` is the team's
words, each word lint flags to the word to use instead, or the path, from the
file's folder, of a JSON file holding them; `lint --fix` and `check --fix` put
the team's word in. `lint.headingCase`, `"sentence"` or `"title"`, turns on
`heading-case` (MCP lint's `heading_case`); `--fix` recases each heading. `lint.quotes`, `"any"`,
`"curly"` or `"straight"`, turns on `typography`, with `lint.dash` (`"en"` or `"em"`) the dash
`--fix` writes for `--` between words. `exclude` takes globs, from
the file's folder (`**` any folders, `*` and `?` within a name); a file is left
out of every folder walk when a glob matches its path or a folder on it. A file
named on the command line is still read. For one run, such as a CI job for one
team's area, `check`, `lint`, `links`, `report`, `stats`, `words`, `tasks`,
`graph` and `search` take `--include <glob>` and `--exclude <glob>`, each as
often as needed, after these skips: the globs hold against each walked file's
path from the folder given (or a folder on it), with `/` between names on every
system and case counting; `--include` keeps only the files one matches,
`--exclude` leaves out the ones one matches. A glob that matches no file prints
a warning, and a folder they leave empty is a usage error. A flag wins over the file: `--ignore`
or `--only` replaces both rule lists, `--max-words` and `--max-sentence-words` their numbers, and
`--no-config` on `lint`, `check` or `validate` leaves the file out.
`"format": { "canonical": true }` makes `lsp` format docs as `format --canonical`
does. `"lsp": { "onSave": ["format", "toc", "fix"] }`, any of the three, makes
`lsp` tidy each doc as it is saved, `"lsp": { "overdue": "off" }` stops its overdue
checklist warnings, and `"lsp": { "debounceMs": 300, "maxProblems": 500 }` sets how long
it waits after typing to check a doc and how many problems a doc shows; see Lsp above. `"budget": { "docWords": 3000, "sectionMinutes": 8 }` sets the size
limits `check` holds each doc and top-level section to, with `paths` for a
folder's own; see Check above. `"references": "references.json"`, a doc from
the file's folder such as `import refs.bib` writes, makes `check`'s links check
resolve each `[@key]` citation (as the Markdown import keeps Pandoc's) against
its block ids and report a key it lacks as `missing`; a references doc it cannot
read exits 2. `"journal": "journal"` is the folder, from the file's folder,
`new --daily` writes the day's note into; see New above. The file is checked strictly: bad JSON, an
unknown key or rule, or a wrong value exits 2 with the file and the key named.

Many repos can share one set of rules with `extends`: `"strict"` or
`"relaxed"`, the profiles `init --profile` writes, or the path, from the
file's folder, of a team's shared `portable-doc.json` in the same repo:

```json
{ "extends": "../shared/docs.json", "lint": { "maxWords": 300 } }
```

What it names is merged under the file's own keys: objects key by key, a list
or value replaced whole (a file's own `lint.ignore` or `lint.only` replaces
both of the shared lists). A shared file may extend another, at most 5 files
past the first; each is checked strictly, and its paths (`lint.terms`,
`lint.dictionaries`, `baseline` and the rest) stay from its own folder. A
cycle is refused naming the chain, as is a path outside the git root or a URL:
nothing is fetched. Every command that reads the file, `lint`, `check`,
`watch` and `lsp` among them, gets the merged settings; MCP's `config`
argument and the playground's Settings take the profile names.

## In a pre-commit hook or CI

```sh
# a pre-commit hook that refuses a commit with an invalid doc in it; see Hook above
npx portable-doc hook install
```

```yaml
# a CI step
- run: npm ci
- run: npx portable-doc validate --json -- content/*.json > validate.json
```

Scripts and bots that read `--json` output can rely on its fields: each
command's shape is a JSON Schema in [`json-shapes/`](json-shapes/), and
`json-shapes.test.mjs` checks every command's real output against it, so a
renamed or dropped field fails the tests before it reaches a caller.

## Adding a command

Each command is one file in [`commands/`](commands/), named after it: its
place in the list, its usage, its `--help` text, its section of this README
and its code. A command file is a plain `name.js`, the name in lowercase
letters, digits and dashes; any other file there, such as an editor's lock or
backup, is skipped. A command may not be named `help`, since that word is the
built-in usage: a `help.js` there stops every command from loading, with an
error naming the file. `portable-doc --help`, the dispatch and the sections above are
built from that folder, so there is no other list to update. After adding or
changing a command, run `node packages/cli/readme.mjs` to rewrite the
sections; `npm run check` fails while they differ. A command whose usage names
`--json` also needs its output's shape in [`json-shapes/`](json-shapes/).

`node --test packages/cli/*.test.mjs` runs the bin against the fixtures and a live preview.
The html render and preview tests need the built React renderer, so run
`npm run react:build` once first, or use `npm test`, which builds it.
