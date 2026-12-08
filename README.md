<picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/wordmark-dark.svg"><img src="docs/brand/wordmark-light.svg" alt="PortableDoc, a Barkpark project" width="760"></picture>

<a href="docs/ROADMAP.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/milestones-dark.svg"><img src="docs/brand/milestones-light.svg" alt="PortableDoc milestone snapshot" width="760"></picture></a>

Milestone snapshot · [Live status on the project board](https://github.com/FRIKKern/barkpark/issues/24888)

Write for the web in [Agility Editor](https://github.com/FRIKKern/agility-editor) using **Universal Block**, one document format for every Barkpark surface. A reversible **Safe Checkpoint** preserves structure and reading order before **Creative Endeavour** adapts the design to each medium. [Surface strategy](docs/decisions/0016-surface-focus-and-graceful-translation.md)

| Focus | Surfaces |
|---|---|
| Tier 1 · Now | Web, email, and terminal UI (TUI) |
| Tier 2 · Next | Markdown with selective SVGs, PDF and print, Word, and EPUB |

1. [Render a document in five lines](#quick-start) with the React package.
2. [Compare renderer results](conformance/CONFORMANCE.md) against the same examples.
3. [See what each milestone delivers](docs/ROADMAP.md).

[![PortableDoc conformance heatmap showing pass, fail, missing, and unchecked results by block type and renderer](docs/images/conformance.svg)](conformance/CONFORMANCE.md)

## Quick start

Install with `npm i @portable-doc/react`. Save [`render.mjs`](examples/ten-lines/render.mjs) beside a [sample `doc.json`](examples/ten-lines/doc.json), then run `node render.mjs > doc.html`.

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

<!-- timeline:start -->
- **Today** · 2 changes · docs: refresh the PortableDoc README and brand assets ([#3066](https://github.com/FRIKKern/portable-doc/pull/3066))
- **Yesterday** · 25 changes · Wire Tier 1 surface checks into the CLI ([#3064](https://github.com/FRIKKern/portable-doc/pull/3064))
- **Last week** · 1616 changes, 1 milestone closed
- **Last month** · 100 changes, 101 milestones closed
- **Earlier** · 3 changes, 5 milestones closed
<!-- timeline:end -->

## Where things live

| What | Where |
|---|---|
| Format | [Specification](SPEC.md), [JSON Schema](spec/), [Barkpark source](SOURCE.json) |
| Proof | [Reference documents](goldens/), [conformance](conformance/CONFORMANCE.md), [journeys](JOURNEYS.md), [quality bar](QUALITY.md) |
| Tools | [Command line](packages/cli/README.md), [React](packages/react/README.md), [text](packages/text/README.md), [agent tools](packages/mcp/README.md), [validation codes](packages/validate/CODES.md) |
| Direction | [Project plan](https://guerrilla.barkpark.cloud/papers/portabledoc-plan), [roadmap](docs/ROADMAP.md), [decisions](docs/decisions/), [project board](https://github.com/users/FRIKKern/projects/3) |
| Contribute | [Contributor guide](CONTRIBUTING.md), [working rules](AGENTS.md), [test fixtures](fixtures/), [upstream credits](THIRD-PARTY.md) |

<p><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/park-dark.svg"><img src="docs/brand/park-light.svg" alt="Giza and Nile Oasis Park with pyramids, palms, and lotus water" width="760"></picture></p>

[Apache 2.0](LICENSE) · Knitted lettering and rose stitch by [Barkpark](https://github.com/FRIKKern/barkpark)

[Agility Editor](https://github.com/FRIKKern/agility-editor) · [Fluid Editor](https://github.com/FRIKKern/fluid-editor) · [Barkpark Studio](https://github.com/FRIKKern/barkpark-studio)
