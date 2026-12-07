[![PortableDoc roadmap: milestones R0 to R7, each with the reward it ships and its status on the board](docs/images/roadmap.svg)](docs/ROADMAP.md)

[![PortableDoc conformance: every block type in the goldens against every renderer, pass, fail, missing or unchecked](docs/images/conformance.svg)](conformance/CONFORMANCE.md)

One cell per golden per renderer, drawn from [`conformance/`](conformance/); every red cluster is a task under R6.

## Vision

One document format for every Barkpark app. A Paper, a Barkdown note or a Barkever note is written once and reads and edits the same everywhere: Barkpark Studio, the web, Barkdown, Barkever, barkpark-studio and the phone.

Today the format's rules live inside [Barkpark](https://github.com/FRIKKern/barkpark) and are rendered in eight places that drift apart. This repo becomes their one home: the spec, the goldens every renderer must pass, the edit ops, the editor and the JS renderers. They move here one reward at a time, with no downtime ([0001](docs/decisions/0001-one-home.md)).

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

## A doc in a new app: one npm i, five lines

`npm i @portable-doc/react` (0.1.0-alpha.1, on npm today), then [`render.mjs`](examples/ten-lines/render.mjs) prints a doc as HTML. [A test](scripts/ten-lines.test.mjs) runs it on every push and holds it to 10 lines, one dependency and names that release exports. The F05 recording is still to make.
```js
import { readFileSync } from 'node:fs'
import { renderPortableDocument } from '@portable-doc/react'
const file = process.argv[2] ?? new URL('./doc.json', import.meta.url)
const doc = JSON.parse(readFileSync(file, 'utf8'))
process.stdout.write(renderPortableDocument(doc.blocks))
```

## News

<!-- news:start -->
**Sunday 6 December.** 100 pull requests merged, between 00:12 and 22:08 Oslo time. import gained 41 new developer, config, schema and API formats (from GraphQL, SQL, Terraform and Protobuf to HAR, nginx, systemd, Postman and tsconfig) plus 6 HTML/Word improvements, and render added 19 new outputs including TEI P5, Fountain, Pandoc JSON, Djot, Obsidian Canvas and Mastodon/Bluesky threads. A new secrets-guard suite requires every registered importer to either pass planted-secret tests (25 of 111 formats) or explicitly declare as-written (86 formats), backed by 18 follow-up secret-hiding, escaping and containment fixes (four edge cases remain tracked as TODO at Sunday's close). publish --readme, examples/ten-lines, reproducible docs-site CI builds and a dry-run sync back to Barkpark also landed; all 100 are merged to main, not released. [The full day](docs/news/2026-12-06.md)
- **Formats in and out:** 41 new import sources (GraphQL, JSON Schema, AsyncAPI, Avro, SQL, Terraform, Protobuf, .env.example, .http, Makefile, Dockerfile, HAR, nginx, systemd, Postman, Bruno, Insomnia, package.json, tsconfig, Markua and 21 more) plus 6 HTML/Word upgrades; 19 new render formats (TEI, Fountain, Tana, mindmap, RDoc, Texinfo, GIFT, Kanban, thread, Anki, Muse, VimWiki, Pandoc JSON, Haddock, MoinMoin, Canvas, Neorg, txt2tags, Djot) and standalone feedback/print fixes ([#2806](https://github.com/FRIKKern/portable-doc/pull/2806), [#2834](https://github.com/FRIKKern/portable-doc/pull/2834), [#2827](https://github.com/FRIKKern/portable-doc/pull/2827), [#2864](https://github.com/FRIKKern/portable-doc/pull/2864), [#2867](https://github.com/FRIKKern/portable-doc/pull/2867), [#2875](https://github.com/FRIKKern/portable-doc/pull/2875), [#2946](https://github.com/FRIKKern/portable-doc/pull/2946), [#3023](https://github.com/FRIKKern/portable-doc/pull/3023), [#2773](https://github.com/FRIKKern/portable-doc/pull/2773), [#2785](https://github.com/FRIKKern/portable-doc/pull/2785), [#2832](https://github.com/FRIKKern/portable-doc/pull/2832), [#2920](https://github.com/FRIKKern/portable-doc/pull/2920), [#2944](https://github.com/FRIKKern/portable-doc/pull/2944), [#2961](https://github.com/FRIKKern/portable-doc/pull/2961), [#2841](https://github.com/FRIKKern/portable-doc/pull/2841), [#2950](https://github.com/FRIKKern/portable-doc/pull/2950))
- **Secrets guard and containment:** secrets-guard suite requires every registered importer to either pass planted-secret tests (25 of 111 formats) or explicitly declare as-written (86 formats), with 18 follow-up PRs hiding Bearer/JWT/cookie/connection-string credentials across importers and redact (four failing edge cases remain tracked as TODO at Sunday's close), plus book meta.cover containment and Starlight asset allow-listing ([#2886](https://github.com/FRIKKern/portable-doc/pull/2886), [#2977](https://github.com/FRIKKern/portable-doc/pull/2977), [#3010](https://github.com/FRIKKern/portable-doc/pull/3010), [#3025](https://github.com/FRIKKern/portable-doc/pull/3025), [#3009](https://github.com/FRIKKern/portable-doc/pull/3009), [#2752](https://github.com/FRIKKern/portable-doc/pull/2752), [#2758](https://github.com/FRIKKern/portable-doc/pull/2758))
- **Publishing, examples and Barkpark sync:** publish --readme writes and checks a repo README from a doc; examples/ten-lines and README show a 5-line render; docs-site builds reproducibly and runs in CI; SOURCE.json/THIRD-PARTY.md pin upstream provenance; Barkpark sync and dry-run reverse sync land ([#2831](https://github.com/FRIKKern/portable-doc/pull/2831), [#3037](https://github.com/FRIKKern/portable-doc/pull/3037), [#3047](https://github.com/FRIKKern/portable-doc/pull/3047), [#3016](https://github.com/FRIKKern/portable-doc/pull/3016), [#3012](https://github.com/FRIKKern/portable-doc/pull/3012), [#3034](https://github.com/FRIKKern/portable-doc/pull/3034), [#3035](https://github.com/FRIKKern/portable-doc/pull/3035), [#2996](https://github.com/FRIKKern/portable-doc/pull/2996), [#3036](https://github.com/FRIKKern/portable-doc/pull/3036))

**Friday 4 December.** 184 pull requests merged. import learned 17 new sources, from Typst, Jira and OpenAPI to Slack, captions and man pages, render 7 new formats such as OpenDocument, RTF and Marp, and publish now writes Obsidian, Notion and Starlight. A portable-doc.json can extend a strict or relaxed profile or a shared file, layer by subfolder and fill {{vars}}, lint gained 14 rules, and 20 new tests each hold every writer to one more thing, catching bugs in Word, email, AsciiDoc, DocBook and the chat writers. At least 54 pull requests redo an earlier one and five turned main green again; all of it is merged to main, not released. [The full day](docs/news/2026-12-04.md)
- **Formats in and out:** 17 new import sources, among them Typst, Jira, DITA, OpenAPI, Slack, WebVTT and roff; render writes odt, RTF, Creole, DokuWiki, gemtext, Zim and Marp; publish writes Obsidian, Notion and Starlight, with a sitemap and search ([#2001](https://github.com/FRIKKern/portable-doc/pull/2001), [#2023](https://github.com/FRIKKern/portable-doc/pull/2023), [#2161](https://github.com/FRIKKern/portable-doc/pull/2161), [#2164](https://github.com/FRIKKern/portable-doc/pull/2164), [#2012](https://github.com/FRIKKern/portable-doc/pull/2012), [#2074](https://github.com/FRIKKern/portable-doc/pull/2074), [#2311](https://github.com/FRIKKern/portable-doc/pull/2311), [#2226](https://github.com/FRIKKern/portable-doc/pull/2226), [#2278](https://github.com/FRIKKern/portable-doc/pull/2278), [#2303](https://github.com/FRIKKern/portable-doc/pull/2303), [#2389](https://github.com/FRIKKern/portable-doc/pull/2389))
- **Team rules:** init --profile and extends start a repo from strict or relaxed, portable-doc config says where each setting comes from, a subfolder's file layers over the root, kinds require sections, and 14 new lint rules ([#1937](https://github.com/FRIKKern/portable-doc/pull/1937), [#1947](https://github.com/FRIKKern/portable-doc/pull/1947), [#1969](https://github.com/FRIKKern/portable-doc/pull/1969), [#2297](https://github.com/FRIKKern/portable-doc/pull/2297), [#2188](https://github.com/FRIKKern/portable-doc/pull/2188), [#2280](https://github.com/FRIKKern/portable-doc/pull/2280), [#2132](https://github.com/FRIKKern/portable-doc/pull/2132), [#2397](https://github.com/FRIKKern/portable-doc/pull/2397))
- **Writers held to more:** 20 tests hold every writer to quotes, marks, list items, steps, diagrams, links, empty docs and big docs; each import format and each writer is now one file, so two such PRs no longer conflict ([#1952](https://github.com/FRIKKern/portable-doc/pull/1952), [#2000](https://github.com/FRIKKern/portable-doc/pull/2000), [#2034](https://github.com/FRIKKern/portable-doc/pull/2034), [#2038](https://github.com/FRIKKern/portable-doc/pull/2038), [#2258](https://github.com/FRIKKern/portable-doc/pull/2258), [#2090](https://github.com/FRIKKern/portable-doc/pull/2090), [#2109](https://github.com/FRIKKern/portable-doc/pull/2109), [#2126](https://github.com/FRIKKern/portable-doc/pull/2126))
<!-- news:end -->

## What happened

The housekeeping job keeps this list on main; a branch that changes it fails `npm run check`.
<!-- timeline:start -->
- **Today** · 18 changes · render --format pmwiki writes a doc as PmWiki page text: (:title:), ! headings, every mark, [[links]], Attach: images, nested * # lists, : term : definitions, || tables with ||! heads, [@ code @], -> quotes, >>tone&lt;&lt; callouts and ---- ([#2988](https://github.com/FRIKKern/portable-doc/pull/2988))
- **Yesterday** · 99 changes, 1 milestone closed · Connection strings: a URL password holding / # ? or @, query and ; pair passwords and token users hidden (dotenv, Dockerfile, Makefile, redact) ([#3025](https://github.com/FRIKKern/portable-doc/pull/3025))
- **Last week** · 1517 changes
- **Last month** · 100 changes, 101 milestones closed
- **Earlier** · 3 changes, 5 milestones closed
<!-- timeline:end -->

## Where things live (one fact, one home)

| What | Where |
|---|---|
| Why, plan, steps, rules Z1–Z10; milestones | Paper [`portabledoc-plan`](https://guerrilla.barkpark.cloud/papers/portabledoc-plan); [`docs/ROADMAP.md`](docs/ROADMAP.md) |
| The format spec; the journeys (the spec of "works") and the quality bar | [`SPEC.md`](SPEC.md); [`JOURNEYS.md`](JOURNEYS.md), [`QUALITY.md`](QUALITY.md) |
| Synced from Barkpark, never edited here: the spec as JSON Schema; the goldens every renderer must pass, stamped; each renderer's result on them | [`spec/`](spec/), source in [`SOURCE.json`](SOURCE.json) ([0003](docs/decisions/0003-pull-sync.md)); [`goldens/`](goldens/); [`conformance/`](conformance/), drawn as [`conformance.svg`](docs/images/conformance.svg) ([0005](docs/decisions/0005-conformance-heatmap.md)) |
| The doc validator and its reason codes, used by the `portable-doc` command and the MCP server; the shared cases every reader and writer is tested against | [`packages/validate/`](packages/validate/CODES.md), [`fixtures/`](fixtures/) ([0004](docs/decisions/0004-validate.md)) |
| The MCP server an agent uses to look up block types, validate, explain, apply ops to and render a doc as HTML, Markdown or text, with no server needed | [`packages/mcp/`](packages/mcp/README.md) ([0006](docs/decisions/0006-mcp.md)) |
| A doc as Markdown or plain text, for prompts, email, search and diffs, and Markdown back into a doc | [`packages/text/`](packages/text/README.md) |
| The `portable-doc` command: validate, explain, render, diff, import and preview files, in a hook or CI | [`packages/cli/`](packages/cli/README.md) |
| The React renderer, code highlighting and accessible reader tabs; the docs site (spec, block types, golden pages, host gallery) and its playground, built into `dist/docs-site/` by `npm run docs:site` | [`packages/react/`](packages/react/README.md), [`packages/code/`](packages/code/README.md); [`scripts/generate-docs-site.mjs`](scripts/generate-docs-site.mjs), [`scripts/playground/`](scripts/playground/) |
| How we work, and the commands to run | [`CONTRIBUTING.md`](CONTRIBUTING.md), [`AGENTS.md`](AGENTS.md) |
| Decisions; what the move touches, in numbers | [`docs/decisions/`](docs/decisions/), one page each; [`docs/SCOPE.md`](docs/SCOPE.md) |
| Status, who does what | Barkpark tasks under goal `task-88d88a6e15e5a2eb`, mirrored to [FRIKKern/barkpark#24888](https://github.com/FRIKKern/barkpark/issues/24888) and the [PortableDoc board](https://github.com/users/FRIKKern/projects/3). Never in docs |
| License (Apache-2.0); ported code; the old 10-type version | [`LICENSE`](LICENSE); [`THIRD-PARTY.md`](THIRD-PARTY.md); tag [`legacy-v0.4`](https://github.com/FRIKKern/portable-doc/tree/legacy-v0.4) ([0002](docs/decisions/0002-reuse-this-repo.md)) |
