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
**Saturday 5 December.** 144 pull requests merged. import learned 15 new sources, from ChatGPT and Claude chat exports to screenplays, journal articles and Pandoc's JSON, render writes Markua and TiddlyWiki, and publish now builds GitBook, VitePress, mdBook and Azure DevOps wikis. A team can lock blocks, record who approved a doc's exact text and run a release's checks in one preflight, lint gained 24 rules, and single pages gained popovers, sidenotes, a high-contrast theme and print headers. Five fixes close holes: redact kept secrets nested past its depth limit, doc text could run as code in a Starlight build, and archive imports, publish and editor hovers could reach outside their folder; two test fixes take away the shared totals behind 28 of 33 red PR checks; all of it is merged to main, not released. [The full day](docs/news/2026-12-05.md)
- **Formats in and out:** 15 new import sources, among them chat exports, Djot, JATS, TEI, POD, MoinMoin, XWiki and Pandoc JSON; render writes Markua and TiddlyWiki; publish writes GitBook, VitePress, mdBook and Azure DevOps wikis ([#2458](https://github.com/FRIKKern/portable-doc/pull/2458), [#2712](https://github.com/FRIKKern/portable-doc/pull/2712), [#2726](https://github.com/FRIKKern/portable-doc/pull/2726), [#2777](https://github.com/FRIKKern/portable-doc/pull/2777), [#2741](https://github.com/FRIKKern/portable-doc/pull/2741), [#2745](https://github.com/FRIKKern/portable-doc/pull/2745), [#2704](https://github.com/FRIKKern/portable-doc/pull/2704), [#2716](https://github.com/FRIKKern/portable-doc/pull/2716), [#2695](https://github.com/FRIKKern/portable-doc/pull/2695), [#2719](https://github.com/FRIKKern/portable-doc/pull/2719), [#2753](https://github.com/FRIKKern/portable-doc/pull/2753), [#2724](https://github.com/FRIKKern/portable-doc/pull/2724))
- **Team rules and releases:** lock and unlock freeze a block, approve records who approved a doc's text, preflight runs a release's checks, portable-doc.json takes comments, --max-warnings ratchets warnings down, and 24 new lint rules ([#2694](https://github.com/FRIKKern/portable-doc/pull/2694), [#2562](https://github.com/FRIKKern/portable-doc/pull/2562), [#2748](https://github.com/FRIKKern/portable-doc/pull/2748), [#2572](https://github.com/FRIKKern/portable-doc/pull/2572), [#2608](https://github.com/FRIKKern/portable-doc/pull/2608), [#2604](https://github.com/FRIKKern/portable-doc/pull/2604), [#2588](https://github.com/FRIKKern/portable-doc/pull/2588), [#2689](https://github.com/FRIKKern/portable-doc/pull/2689))
- **Kept inside the folder:** redact refuses a doc it cannot read to the end; MDX and editor hovers escape doc text; archive imports, publish, lint --fix and editor hovers stay inside their folder; per-item pins and CPU headroom end most red checks ([#2269](https://github.com/FRIKKern/portable-doc/pull/2269), [#2616](https://github.com/FRIKKern/portable-doc/pull/2616), [#2682](https://github.com/FRIKKern/portable-doc/pull/2682), [#2617](https://github.com/FRIKKern/portable-doc/pull/2617), [#2756](https://github.com/FRIKKern/portable-doc/pull/2756), [#2610](https://github.com/FRIKKern/portable-doc/pull/2610), [#2662](https://github.com/FRIKKern/portable-doc/pull/2662))

**Friday 4 December.** 184 pull requests merged. import learned 17 new sources, from Typst, Jira and OpenAPI to Slack, captions and man pages, render 7 new formats such as OpenDocument, RTF and Marp, and publish now writes Obsidian, Notion and Starlight. A portable-doc.json can extend a strict or relaxed profile or a shared file, layer by subfolder and fill {{vars}}, lint gained 14 rules, and 20 new tests each hold every writer to one more thing, catching bugs in Word, email, AsciiDoc, DocBook and the chat writers. At least 54 pull requests redo an earlier one and five turned main green again; all of it is merged to main, not released. [The full day](docs/news/2026-12-04.md)
- **Formats in and out:** 17 new import sources, among them Typst, Jira, DITA, OpenAPI, Slack, WebVTT and roff; render writes odt, RTF, Creole, DokuWiki, gemtext, Zim and Marp; publish writes Obsidian, Notion and Starlight, with a sitemap and search ([#2001](https://github.com/FRIKKern/portable-doc/pull/2001), [#2023](https://github.com/FRIKKern/portable-doc/pull/2023), [#2161](https://github.com/FRIKKern/portable-doc/pull/2161), [#2164](https://github.com/FRIKKern/portable-doc/pull/2164), [#2012](https://github.com/FRIKKern/portable-doc/pull/2012), [#2074](https://github.com/FRIKKern/portable-doc/pull/2074), [#2311](https://github.com/FRIKKern/portable-doc/pull/2311), [#2226](https://github.com/FRIKKern/portable-doc/pull/2226), [#2278](https://github.com/FRIKKern/portable-doc/pull/2278), [#2303](https://github.com/FRIKKern/portable-doc/pull/2303), [#2389](https://github.com/FRIKKern/portable-doc/pull/2389))
- **Team rules:** init --profile and extends start a repo from strict or relaxed, portable-doc config says where each setting comes from, a subfolder's file layers over the root, kinds require sections, and 14 new lint rules ([#1937](https://github.com/FRIKKern/portable-doc/pull/1937), [#1947](https://github.com/FRIKKern/portable-doc/pull/1947), [#1969](https://github.com/FRIKKern/portable-doc/pull/1969), [#2297](https://github.com/FRIKKern/portable-doc/pull/2297), [#2188](https://github.com/FRIKKern/portable-doc/pull/2188), [#2280](https://github.com/FRIKKern/portable-doc/pull/2280), [#2132](https://github.com/FRIKKern/portable-doc/pull/2132), [#2397](https://github.com/FRIKKern/portable-doc/pull/2397))
- **Writers held to more:** 20 tests hold every writer to quotes, marks, list items, steps, diagrams, links, empty docs and big docs; each import format and each writer is now one file, so two such PRs no longer conflict ([#1952](https://github.com/FRIKKern/portable-doc/pull/1952), [#2000](https://github.com/FRIKKern/portable-doc/pull/2000), [#2034](https://github.com/FRIKKern/portable-doc/pull/2034), [#2038](https://github.com/FRIKKern/portable-doc/pull/2038), [#2258](https://github.com/FRIKKern/portable-doc/pull/2258), [#2090](https://github.com/FRIKKern/portable-doc/pull/2090), [#2109](https://github.com/FRIKKern/portable-doc/pull/2109), [#2126](https://github.com/FRIKKern/portable-doc/pull/2126))
<!-- news:end -->

## What happened

The housekeeping job keeps this list on main; a branch that changes it fails `npm run check`.
<!-- timeline:start -->
- **Today** · 42 changes · render --format vimwiki writes a doc as a VimWiki page to browse and edit in Vim: %title, %date and :tag: lines, = headings =, *bold* _italic_ ~~strike~~ `code`, [[url|words]], [[slug|words]] and [[#anchor]] links, {{src|alt}} images, nested - and 1. lists with [ ] and [X] boxes, term:: definitions, | tables with a |---| head line, {{{lang code, indented quotes and callouts, and ---- ([#2906](https://github.com/FRIKKern/portable-doc/pull/2906))
- **Yesterday** · 144 changes · import reads TEI P5 XML (.tei): the teiHeader into title and meta, divs as headings with their ids, hi/emph/code marks, ref links, line breaks, figures, tables, lists and gloss lists, quotes, foot notes and note callouts, TeX formulas and listBibl references ([#2777](https://github.com/FRIKKern/portable-doc/pull/2777))
- **This week** · 1373 changes · MCP words takes top and bigrams: the words or two-word phrases a doc, or a list of docs, uses most, with counts and shares as words --top prints them ([#2396](https://github.com/FRIKKern/portable-doc/pull/2396))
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
