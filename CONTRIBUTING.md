# Contributing

```
bp task (one milestone step) ─► branch + PR here or in the app repo ─► checks green
        ▲                                                                   │
        └── close with evidence: sha, run, screenshot ◄── review by someone else
```

## How we work

- **Work is tracked in Barkpark**, under goal `task-88d88a6e15e5a2eb`. The Barkpark GitHub bridge mirrors it to [FRIKKern/barkpark#24888](https://github.com/FRIKKern/barkpark/issues/24888); the roadmap picture and the README timeline read from there.
- **One step per PR.** Name the step in the title: `R1.3: gen_spec writes blocks.schema.json`.
- **Steps that touch another repo** land there (Barkpark, Barkdown, Barkever, barkpark-studio) and link back to the step's task.
- **Every step has a rollback line** in its PR before it merges (Z5).
- **Evidence on close:** what ran, where to see it, screenshots for anything you can see.
- **`spec/`, `goldens/`, `conformance/`, `packages/editor/`, `SOURCE.json` and `examples/vscode/portable-doc.schema.json` arrive only through `sync/barkpark` PRs.** Fix them in Barkpark; the hourly sync brings them here ([0003](docs/decisions/0003-pull-sync.md), [0012](docs/decisions/0012-editor-copy-by-sync.md)). `npm run check` fails on a hand edit.
- **No squash of history you didn't write.** The editor's history arrives at R5 with its original commits.

## Before you push

Before you push, run `npm run fences`; it runs the repo-wide scans CI runs. It takes seconds and builds nothing; each red scan prints a `Fix:` line.

```sh
npm run fences
npm run check
```

A root test file sits directly in `scripts/` or `packages/<name>/`; the run looks no deeper, and `scripts/test-files.mjs` refuses to start while a `*.test.mjs` is in a subfolder, naming where to move it. A test that starts `portable-doc lsp --stdio` does it with `lspChild` from `scripts/lib/lsp-child.mjs` and gives each test `{ timeout: LSP_TIMEOUT_MS }`, so a failed assertion cannot leave the server running and hang the run.

GitHub runs `npm run check` on every push to `main` and every pull request ([check workflow](.github/workflows/check.yml)), split into two parallel jobs: one runs `npm run check:fast` and half the root tests, the other the rest. The job named `check` is green only when both are. When the repository variable `USE_STUDIO_RUNNER` is `true`, pushes and pull requests from branches in this repository run on the owner's Mac Studio (self-hosted, label `studio-pd`); pull requests from forks run on GitHub's `ubuntu-latest`, need the owner's approval to run at all, and are refused by the Studio runners themselves if a fork's edited workflow asks for them. Setting the variable to `false` sends everything back to `ubuntu-latest`. A red run on `main` is fixed before anything else lands.

A speed or growth test that reads over its bar is measured, never rerun away. It takes one more reading by itself before it fails, and names both ([0025](docs/decisions/0025-a-cpu-budget-reads-twice.md)), so time work with `underBudget` that does the same each time: input the work edits is built in its `before`. Rerunning a shard that failed a CPU budget or a growth ratio (a test file using `scripts/lib/growth-ratio.mjs`, `cpu-budget.mjs`, `thread-cpu.mjs` or `cpu-reference.mjs`) does not turn it green by passing once more. The rerun times that test on the change's base and head, 7 pairs on the same runner, and stays red when head fails more runs than base, or takes 1.2 times base's time or more ([0024](docs/decisions/0024-a-rerun-measures-a-timing-failure.md)). A rerun after any other failure runs as before.

## Run it

```sh
npm run roadmap      # redraw docs/images/roadmap.svg from the board
npm run heatmap      # redraw docs/images/conformance.svg from conformance/
npm run timeline     # rewrite README's timeline block from main's commits and the board
npm run alias-types  # rewrite packages/text/alias-types.js from the alias table and spec/
npm run sync -- ../barkpark   # copy spec/, goldens/, conformance/ and packages/editor/ from a Barkpark checkout, write SOURCE.json and examples/vscode/portable-doc.schema.json
npm run test         # build React, run the root tests
npm run react:build  # build @portable-doc/react
npm run react:test   # run @portable-doc/react's vitest
npm run fences       # the repo-wide scans alone, in seconds, no React build: links, doc rules, source fences
npm run check        # check:fast, then the root tests
npm run check:fast   # links (no symlinks), doc rules, pack stamp, SOURCE.json and editor; build React, React typecheck and vitest
npm run docs:site    # build dist/docs-site (or --out <dir>); open playground.html to try the format
```

The editor is in `packages/editor/`, copied by the sync ([0012](docs/decisions/0012-editor-copy-by-sync.md)); the workbench and the host pages arrive with R2 and R5.

## Adding an import format

```
packages/text/formats/<id>.js        a format @portable-doc/text reads (no Node)
packages/cli/import-formats/<id>.js  a format the command line reads (a zip, a folder, Node)
        │  export const format = { order, id, name, ends, read | module/is/run, … }
        ▼
import · convert --from · MCP import · playground · docs site · README tables
```

A new format is its reader's module, its tests and **one format file**. The file exports only `format`:
`order` (its place in the table: among formats sharing an ending, the first whose `root` rule takes the text
wins), `id` (the file's name), `name`, `ends`, and `read` (or `module`, `is` and `run` for one Node reads),
plus `help` (its paragraph in `import --help`) and `sample` (a short text of it: the MCP, playground and
import-formats tests read every format from text by it, so a format read from text needs one). Import
helpers come from `import-kit.js` or `format-kit.js`, never from `import-formats.js`.

Never list the format by hand anywhere else:

- not as a row in `packages/cli/import-formats.js` (it lists none);
- not as a root export of `@portable-doc/text` or in its `index.d.ts` (the readers there are frozen; a new
  one is reached through its file, `@portable-doc/text/formats/<id>`, typed by `formats.d.ts`), so it needs
  no NOT_A_WRITER pin;
- not in `import --help` or a README: the MCP README's format lists and the text README's import formats
  table are written by the housekeeping job through the day's `routine/<date>` batch, and their tests let
  them lag by whole formats. No new "From X" README section either; the words go in `help`.

**Secrets.** `scripts/import-secrets.test.mjs` (one of `npm run fences`) runs every registered format over its
fixture in `scripts/fixtures/import-secrets/`, where tokens, passwords, keys, auth headers, cookies and DSN
credentials are planted (`@@name@@`, from `planted.mjs`), and fails when a planted value, or a key or token
`redact` finds, is in the import. A new format brings `<id>.<ending>` there, planting a secret in each place it
can carry one, or a line in `as-written.json` saying it keeps text as written and promises to hide nothing.
Ask `packages/text/secret-name.js` whether a name is a secret's, or `ruleFor` in `secret-floor.js` for a format that has a
list of names there (a list only grows), and give the finished doc to `hidesKeys`; never keep a redaction of the
format's own. `scripts/import-table.test.mjs` runs one set of made-up
secrets and one set of ordinary values through the imports of settings files, `.http` files and HAR: a new one brings a line in
`scripts/fixtures/import-table.mjs`, saying how it writes a setting, a value, a command and a note. The imports of
Postman, Insomnia and Bruno have rules of their own (`hidesByOwnRules`) and are not in it.

`packages/cli/import-formats-folder.test.mjs` fails on a format listed by hand, and
`import-formats-order.test.mjs` on a change to how an older format's ending is told apart. Still shared:
an importer of an export that is no file ending (a `.json` or `.html` told apart by its content, such as
Roam or Ghost) is a branch in `commands/import.js`, and a format with a flag of its own adds the flag there.

## Adding a writer

```
packages/text/writers/<name>.js        a writer @portable-doc/text runs (no Node)
packages/cli/render-formats/<name>.js  a render format the command line writes itself (a zip, Node)
scripts/lib/writers/<name>.mjs         a registry writer built in another package (React, the editor)
        │  export const writer = { order, format: { name, writer, about, key, … write }, registry: [{ order, name, … write }] }
        ▼
render --format · MCP render and convert · playground tabs · docs site · `portable-doc formats` · writer registry · README tables
```

A new writer is its module, its tests and **one writer file**. The file exports `writer`: `order` (its
format's place in render's list), `format` (the render row: `name`, the file's name, `writer`, `about`,
`key`, `ending`, `mcp`, `options`, `flags`, `write`, and `label` and `file` for a playground tab,
`readme` for its paragraph in render's README section) and `registry` (the writers every writers-keep
test walks, each with its own `order`). It may also export the function its registry writer names.
Never list the writer by hand anywhere else: not in `packages/cli/formats.js`, `text-formats.js` or
`scripts/lib/writers.mjs` (they list none), not as a root export of `@portable-doc/text` or in its
`index.d.ts` (a new one is reached through its file, `@portable-doc/text/writers/<name>`, typed by
`writers.d.ts`), and not in a README (the housekeeping job writes render's README section and the text
README's formats table through the day's `routine/<date>` batch; their tests let them lag by whole writers).
`packages/cli/writers-folder.test.mjs` fails on a writer listed by hand, and `writers-order.test.mjs` on a
change to an older writer's order, row or output. Still shared: a format with a flag of its own adds the
flag to `commands/render.js`, and a format with an MCP render option of its own adds it to
`packages/mcp/tools/render.js`.

What each writers-keep test (and `writers-escape`, `writers-parse`) owes a writer is declared in the
writer's own file: the file exports `keeps`, by registry writer and then by test: `keeps: { 'RTF': { code: { unread: 'why' },
lists: { excused: [['checked', 'why']] }, callouts: { shows: 'label' }, parse: { parse: { as: 'xml' } } } }`. It is
test-side: render, MCP and the playground read only `writer`, and the playground's bundle leaves `keeps` out.
A test reads its per-writer tables from there (`declared`, `excusedOf` and `readOf` in
`scripts/lib/writers.mjs`), so a new writer brings its own: a reader where a test has one for its kind,
else `unread` with why, and `excused` rows for what it loses. Every reason keeps its words; a test fails
on a row nothing needs, as before. Reading code stays in the tests: a writer of a new kind that wants a
test to read it adds that reader there. `packages/text/writers-keeps.test.mjs` fails on a topic or field
no test reads.

## Decisions

A decision gets its own page in `docs/decisions/NNNN-title.md`. Pages are superseded by a new page, never edited.
