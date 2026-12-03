[![PortableDoc roadmap: milestones R0 to R7, each with the reward it ships and its status on the board](docs/images/roadmap.svg)](docs/ROADMAP.md)

[![PortableDoc conformance: every block type in the goldens against every renderer, pass, fail, missing or unchecked](docs/images/conformance.svg)](conformance/CONFORMANCE.md)

One cell per golden per renderer, drawn from [`conformance/`](conformance/); every red cluster is a task under R6.

## Vision

One document format for every Barkpark app. A Paper, a Barkdown note or a Barkever note is written once and reads and edits the same everywhere: Barkpark Studio, the web, Barkdown, Barkever, barkpark-studio and the phone.

Today the format's rules live inside [Barkpark](https://github.com/FRIKKern/barkpark)
and are rendered in eight places that drift apart. This repo becomes their one
home: the spec, the goldens every renderer must pass, the edit ops, the editor and
the JS renderers. They move here one reward at a time, with no downtime
([0001](docs/decisions/0001-one-home.md)).

![Today: eight renderers drift apart inside Barkpark and three apps. Target: portable-doc holds spec, goldens, ops, editor and packages; every app pins a version and passes the goldens](docs/images/today-vs-target.svg)

## What we get

| Reward | Milestone |
|---|---|
| A change is proven in every app in minutes | R2 |
| A doc looks the same everywhere: one heatmap, all green | R1 → R6 |
| No app breaks by surprise: each pins a version it tested | R3 |
| AI and apps can't save a broken doc | R4 |
| The editor is fast to work on, in its own repo | R5 |
| A new app is one `npm i` | R6 |
| A public docs site and playground | R7 |

## News

<!-- news:start -->
**Tuesday 1 December.** 343 pull requests merged. The portable-doc command gained 21 commands, among them check, one CI step that runs validate, lint and the link check over a folder, and the MCP server, the tool server an AI agent talks to, gained matching tools and seven prompts that walk a model through a job. Markdown import now keeps front matter, footnotes, images, folded details, GitHub alerts and math, and four commands that could round a number or drop a repeated key while rewriting a file now refuse instead. 19 pull requests were second tries after an earlier one went red, and all of it is merged to main, not released. [The full day](docs/news/2026-12-01.md)
- **Command line:** check runs validate, lint and links --check in one CI step, with --fix and --github; new, find, replace, relink, set, merge, split and 13 more commands ([#396](https://github.com/FRIKKern/portable-doc/pull/396), [#525](https://github.com/FRIKKern/portable-doc/pull/525), [#409](https://github.com/FRIKKern/portable-doc/pull/409), [#294](https://github.com/FRIKKern/portable-doc/pull/294), [#245](https://github.com/FRIKKern/portable-doc/pull/245), [#344](https://github.com/FRIKKern/portable-doc/pull/344))
- **Agents:** portable-doc-mcp --config prints the setup for Claude, Cursor or VS Code; new lint, find, get and concat tools, and prompts such as fix_doc and review_doc ([#455](https://github.com/FRIKKern/portable-doc/pull/455), [#352](https://github.com/FRIKKern/portable-doc/pull/352), [#255](https://github.com/FRIKKern/portable-doc/pull/255), [#584](https://github.com/FRIKKern/portable-doc/pull/584), [#328](https://github.com/FRIKKern/portable-doc/pull/328), [#335](https://github.com/FRIKKern/portable-doc/pull/335), [#402](https://github.com/FRIKKern/portable-doc/pull/402))
- **Found and fixed:** four commands stop rounding numbers or dropping repeated keys as they rewrite; CSV output is guarded against spreadsheet formulas; the Barkpark sync merges again ([#208](https://github.com/FRIKKern/portable-doc/pull/208), [#285](https://github.com/FRIKKern/portable-doc/pull/285), [#601](https://github.com/FRIKKern/portable-doc/pull/601), [#704](https://github.com/FRIKKern/portable-doc/pull/704), [#381](https://github.com/FRIKKern/portable-doc/pull/381))

**Monday 30 November.** 4 pull requests merged, and most of the day's work landed as direct commits to main. The portable-doc command gained outline, types and upgrade, checks a whole folder or what git has staged, previews a folder, and writes one standalone HTML page that now carries a Content-Security-Policy. The playground opens and downloads files, adds any block type and jumps to a check error, and the docs site gained a conformance table and a reason codes page. GitHub now runs npm run check on every push to main and every pull request; it found main red, and the fixes ran through the day. [The full day](docs/news/2026-11-30.md)
- **Command line:** render --standalone writes one HTML page that opens offline, now with a Content-Security-Policy; new outline, types and upgrade commands ([#172](https://github.com/FRIKKern/portable-doc/pull/172))
- **Playground:** a share link that holds no doc is refused instead of emptying the editor, held by a test; open, download, add a block, click an error to find it ([#171](https://github.com/FRIKKern/portable-doc/pull/171))
- **Checks:** npm run check runs on every push to main and every pull request, and a running check on main is never cancelled ([#157](https://github.com/FRIKKern/portable-doc/pull/157), [#158](https://github.com/FRIKKern/portable-doc/pull/158))
<!-- news:end -->

## What happened

The housekeeping job keeps this list on main; a branch that changes it fails `npm run check`.
<!-- timeline:start -->
- **Today** · 60 changes · render --format jira writes a doc as Jira wiki markup: h1. to h6. headings, nested * and # lists with (/) and (x) checklists, ||head|| tables, {code:lang} or {noformat}, titled {info} {tip} {note} {warning} panels, !url|alt=…! images and footnotes as a numbered list at the end, every piece of text escaped ([#1492](https://github.com/FRIKKern/portable-doc/pull/1492))
- **Yesterday** · 233 changes · anchors --since names the anchors lost from a doc of thousands of renamed long headings in bounded time ([#1276](https://github.com/FRIKKern/portable-doc/pull/1276))
- **This week** · 720 changes · Markdown import reads a ```math fence and a lone $`tex`$ paragraph as equation blocks ([#705](https://github.com/FRIKKern/portable-doc/pull/705))
- **Last week** · 1 change
- **Last month** · 99 changes, 101 milestones closed
- **Earlier** · 3 changes, 5 milestones closed
<!-- timeline:end -->

## Where things live (one fact, one home)

| What | Where |
|---|---|
| Why, plan, steps, rules Z1–Z10 | Paper [`portabledoc-plan`](https://guerrilla.barkpark.cloud/papers/portabledoc-plan) |
| Milestones | [`docs/ROADMAP.md`](docs/ROADMAP.md) |
| The journeys (the spec of "works") and the quality bar | [`JOURNEYS.md`](JOURNEYS.md), [`QUALITY.md`](QUALITY.md) |
| The format spec | [`SPEC.md`](SPEC.md) |
| The spec, as JSON Schema (synced from Barkpark, never edited here) | [`spec/`](spec/), source in [`SOURCE.json`](SOURCE.json) ([0003](docs/decisions/0003-pull-sync.md)) |
| The goldens every renderer must pass, stamped (synced the same way) | [`goldens/`](goldens/) |
| Each renderer's result on the goldens (synced the same way) | [`conformance/`](conformance/), drawn as [`conformance.svg`](docs/images/conformance.svg) ([0005](docs/decisions/0005-conformance-heatmap.md)) |
| The doc validator and its reason codes, used by the `portable-doc` command and the MCP server; the shared cases every reader and writer is tested against | [`packages/validate/`](packages/validate/CODES.md), [`fixtures/`](fixtures/) ([0004](docs/decisions/0004-validate.md)) |
| The MCP server an agent uses to look up block types, validate, explain, apply ops to and render a doc as HTML, Markdown or text, with no server needed | [`packages/mcp/`](packages/mcp/README.md) ([0006](docs/decisions/0006-mcp.md)) |
| A doc as Markdown or plain text, for prompts, email, search and diffs, and Markdown back into a doc | [`packages/text/`](packages/text/README.md) |
| The `portable-doc` command: validate, explain, render, diff, import and preview files, in a hook or CI | [`packages/cli/`](packages/cli/README.md) |
| The React renderer; code highlighting and accessible reader tabs | [`packages/react/`](packages/react/README.md), [`packages/code/`](packages/code/README.md) |
| The docs site (spec, block types, golden pages, host gallery) and its playground, built into `dist/docs-site/` by `npm run docs:site` | [`scripts/generate-docs-site.mjs`](scripts/generate-docs-site.mjs), [`scripts/playground/`](scripts/playground/) |
| How we work, and the commands to run | [`CONTRIBUTING.md`](CONTRIBUTING.md), [`AGENTS.md`](AGENTS.md) |
| Decisions | [`docs/decisions/`](docs/decisions/), one page each |
| What the move touches, in numbers | [`docs/SCOPE.md`](docs/SCOPE.md) |
| Status, who does what | Barkpark tasks under goal `task-88d88a6e15e5a2eb`, mirrored to [FRIKKern/barkpark#24888](https://github.com/FRIKKern/barkpark/issues/24888) and the [PortableDoc board](https://github.com/users/FRIKKern/projects/3). Never in docs |
| License (Apache-2.0); ported code | [`LICENSE`](LICENSE); [`THIRD-PARTY.md`](THIRD-PARTY.md) |
| The old 10-type version | tag [`legacy-v0.4`](https://github.com/FRIKKern/portable-doc/tree/legacy-v0.4) ([0002](docs/decisions/0002-reuse-this-repo.md)) |
