<picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/wordmark-dark.svg"><img src="docs/brand/wordmark-light.svg" alt="PortableDoc, a Barkpark project" width="760"></picture>

<a href="docs/ROADMAP.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/milestones-dark.svg"><img src="docs/brand/milestones-light.svg" alt="PortableDoc milestone snapshot" width="760"></picture></a>

Milestone snapshot · [Live status on the project board](https://github.com/FRIKKern/barkpark/issues/24888)

One document format for Barkpark. Write as web in [Agility Editor](https://github.com/FRIKKern/agility-editor), start from a safe automatic layout that keeps reading order and fields intact, then adapt each output with taste. [Format plan](docs/decisions/0016-surface-focus-and-graceful-translation.md)

| Focus | Outputs |
|---|---|
| Now | Web, email, and terminal |
| Next | Markdown with selective SVGs, PDF and print, Word, and EPUB |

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
**Sunday 13 December.** Six pull requests merged in Portable Doc. Barkpark’s five newer edit verbs (place, relate, unrelate, pin-frame and turn-into) now apply here as well. That let the next Barkpark sync land with 15 new files and 20 changed ones, after its check had failed on those verbs. CPU budgets now count in runs of a fixed reference task timed on the machine running the check, so the same tests pass on GitHub’s runners and on the project’s own runners with no budget or bar raised. Saturday’s recap and the housekeeping refresh came in through Saturday’s routine batch. [The full day](docs/news/2026-12-13.md)
- **Barkpark’s edit verbs and sync:** Apply place, relate, unrelate, pin-frame and turn-into through Portable Doc’s ops, refused the way Barkpark refuses them, and work against the fixtures the sync brought in. ([#3140](https://github.com/FRIKKern/portable-doc/pull/3140), [#3131](https://github.com/FRIKKern/portable-doc/pull/3131))
- **CPU budgets:** Run the full check on GitHub’s runners or the project’s own and get the same verdict, with every budget counted in runs of one fixed reference task and every bar unchanged. ([#3137](https://github.com/FRIKKern/portable-doc/pull/3137), [#3138](https://github.com/FRIKKern/portable-doc/pull/3138))
- **Batch and news:** Read Saturday’s recap in the README, and see the README timeline and conformance picture refreshed through the routine batch. ([#3136](https://github.com/FRIKKern/portable-doc/pull/3136), [#3135](https://github.com/FRIKKern/portable-doc/pull/3135))

**Saturday 12 December.** Three pull requests merged in Portable Doc, none in the import or export code. The hourly fixture sync from Barkpark landed again after two days stuck red, taking the copy from 17 Barkpark commits behind to 0, and a new npm run sync-lag shows that gap at any time. The roadmap now reads each milestone from its own issue, so it says 3 of 8 delivered where it wrongly said 6. Friday’s recap is in the README, and the housekeeping refresh came in through Friday’s routine batch. [The full day](docs/news/2026-12-12.md)
- **Barkpark sync:** Get the Barkpark fixtures up to date again, count how far behind they are with npm run sync-lag, and run the sync’s own check where main’s check runs. ([#3133](https://github.com/FRIKKern/portable-doc/pull/3133))
- **Roadmap:** Read each milestone’s status from its own issue on the board, so the roadmap shows R0 to R2 delivered and R3 to R7 still to do. ([#3133](https://github.com/FRIKKern/portable-doc/pull/3133))
- **Batch and news:** Read Friday’s recap in the README, and see the README timeline, roadmap and conformance pictures refreshed through the routine batch. ([#3134](https://github.com/FRIKKern/portable-doc/pull/3134), [#3132](https://github.com/FRIKKern/portable-doc/pull/3132))
<!-- news:end -->

## What happened

<!-- timeline:start -->
- **Today** · 3 changes · The last CPU ratio tests use the thread clock, and raw-html-fuzz measures past the young-heap step ([#3138](https://github.com/FRIKKern/portable-doc/pull/3138))
- **Yesterday** · 2 changes · docs(news): Friday 11 December ([#3134](https://github.com/FRIKKern/portable-doc/pull/3134))
- **This week** · 70 changes · mcp: a pattern V8 runs out of stack compiling is InvalidParams, not an internal error ([#3130](https://github.com/FRIKKern/portable-doc/pull/3130))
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
