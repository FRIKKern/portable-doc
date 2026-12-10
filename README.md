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
**Wednesday 9 December.** Sixteen pull requests merged in Portable Doc. The terminal audit now measures whether more kinds of text fit in a column, from headings and quotes to words joined by Unicode spaces. Markdown import keeps more visible text around inline HTML labels. The search server also checks for changed files when file notifications arrive late. [The full day](docs/news/2026-12-09.md)
- **Terminal layout:** Check prose, quotes and list items for overflow, with better wrapping for emoji, punctuation and small kana. ([#3083](https://github.com/FRIKKern/portable-doc/pull/3083), [#3091](https://github.com/FRIKKern/portable-doc/pull/3091), [#3092](https://github.com/FRIKKern/portable-doc/pull/3092), [#3096](https://github.com/FRIKKern/portable-doc/pull/3096), [#3102](https://github.com/FRIKKern/portable-doc/pull/3102), [#3104](https://github.com/FRIKKern/portable-doc/pull/3104))
- **Markdown import:** Keep visible words around inline HTML and pin the remaining edge cases in a browser-reference test. ([#3076](https://github.com/FRIKKern/portable-doc/pull/3076), [#3090](https://github.com/FRIKKern/portable-doc/pull/3090), [#3094](https://github.com/FRIKKern/portable-doc/pull/3094), [#3098](https://github.com/FRIKKern/portable-doc/pull/3098), [#3101](https://github.com/FRIKKern/portable-doc/pull/3101), [#3105](https://github.com/FRIKKern/portable-doc/pull/3105), [#3106](https://github.com/FRIKKern/portable-doc/pull/3106))
- **Search and fixtures:** Check for input changes every two seconds and sync rendering fixtures from Barkpark. ([#3082](https://github.com/FRIKKern/portable-doc/pull/3082), [#3080](https://github.com/FRIKKern/portable-doc/pull/3080))

**Tuesday 8 December.** 13 pull requests merged in Portable Doc. A new command reads source JSON to check heading order and image accessibility and estimate table and code overflow at three widths. Markdown export preserves more of the original formatting through re-import, and CLI checks handle invalid input and output paths more carefully. [The full day](docs/news/2026-12-08.md)
- **Web audit:** Analyze source JSON for headings, landmarks and images, and estimate table or code overflow at widths of 1,280, 768 and 375 pixels. ([#3065](https://github.com/FRIKKern/portable-doc/pull/3065))
- **Markdown export and validation:** Preserve escaped Markdown and inline code spaces through export and re-import, reject unreadable fields, and count missing array entries. ([#3068](https://github.com/FRIKKern/portable-doc/pull/3068), [#3069](https://github.com/FRIKKern/portable-doc/pull/3069))
- **Tooling and sync:** Protect CLI inputs and bound tool messages. Two sync merges refreshed the Barkpark conformance data. ([#3071](https://github.com/FRIKKern/portable-doc/pull/3071), [#3074](https://github.com/FRIKKern/portable-doc/pull/3074), [#3077](https://github.com/FRIKKern/portable-doc/pull/3077), [#3079](https://github.com/FRIKKern/portable-doc/pull/3079))
<!-- news:end -->

## What happened

<!-- timeline:start -->
- **Today** · 2 changes · #3109: Make two raw-label shapes linear; keep the broad backtick guard ([#3110](https://github.com/FRIKKern/portable-doc/pull/3110))
- **Yesterday** · 15 changes · Keep raw Markdown label recovery linear (#3099) ([#3106](https://github.com/FRIKKern/portable-doc/pull/3106))
- **This week** · 36 changes · Fix text import fences, aliases, numbers, and diffs ([#3073](https://github.com/FRIKKern/portable-doc/pull/3073))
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
