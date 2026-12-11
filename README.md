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
**Thursday 10 December.** 14 pull requests merged in Portable Doc. Ten of them make Markdown import hide and show text the way a browser does when a page holds raw HTML such as style and script tags, comments, templates and SVG. One fix alone removed 1,830 of 2,131 known cases where hidden words showed, with no new ones across 480,000 generated test pages. The checks no longer hang for hours on a stuck test server, and housekeeping runs once a day. [The full day](docs/news/2026-12-10.md)
- **Markdown import:** Hide what a browser hides after raw style, script, comment, template, SVG and MathML tags, across blocks too, and keep an image’s alt text where a browser shows it. ([#3118](https://github.com/FRIKKern/portable-doc/pull/3118), [#3117](https://github.com/FRIKKern/portable-doc/pull/3117), [#3121](https://github.com/FRIKKern/portable-doc/pull/3121), [#3120](https://github.com/FRIKKern/portable-doc/pull/3120), [#3122](https://github.com/FRIKKern/portable-doc/pull/3122), [#3116](https://github.com/FRIKKern/portable-doc/pull/3116), [#3114](https://github.com/FRIKKern/portable-doc/pull/3114), [#3108](https://github.com/FRIKKern/portable-doc/pull/3108), [#3110](https://github.com/FRIKKern/portable-doc/pull/3110), [#3119](https://github.com/FRIKKern/portable-doc/pull/3119))
- **Checks and housekeeping:** Stop a stuck test server from holding a check to its six-hour limit, refuse tests that would never run, and refresh docs once a day. ([#3115](https://github.com/FRIKKern/portable-doc/pull/3115), [#3111](https://github.com/FRIKKern/portable-doc/pull/3111))
- **Guide and news:** Read the agent guide without its expired trial line, and Wednesday’s recap. ([#3112](https://github.com/FRIKKern/portable-doc/pull/3112), [#3113](https://github.com/FRIKKern/portable-doc/pull/3113))

**Wednesday 9 December.** Sixteen pull requests merged in Portable Doc. The terminal audit now measures whether more kinds of text fit in a column, from headings and quotes to words joined by Unicode spaces. Markdown import keeps more visible text around inline HTML labels. The search server also checks for changed files when file notifications arrive late. [The full day](docs/news/2026-12-09.md)
- **Terminal layout:** Check prose, quotes and list items for overflow, with better wrapping for emoji, punctuation and small kana. ([#3083](https://github.com/FRIKKern/portable-doc/pull/3083), [#3091](https://github.com/FRIKKern/portable-doc/pull/3091), [#3092](https://github.com/FRIKKern/portable-doc/pull/3092), [#3096](https://github.com/FRIKKern/portable-doc/pull/3096), [#3102](https://github.com/FRIKKern/portable-doc/pull/3102), [#3104](https://github.com/FRIKKern/portable-doc/pull/3104))
- **Markdown import:** Keep visible words around inline HTML and pin the remaining edge cases in a browser-reference test. ([#3076](https://github.com/FRIKKern/portable-doc/pull/3076), [#3090](https://github.com/FRIKKern/portable-doc/pull/3090), [#3094](https://github.com/FRIKKern/portable-doc/pull/3094), [#3098](https://github.com/FRIKKern/portable-doc/pull/3098), [#3101](https://github.com/FRIKKern/portable-doc/pull/3101), [#3105](https://github.com/FRIKKern/portable-doc/pull/3105), [#3106](https://github.com/FRIKKern/portable-doc/pull/3106))
- **Search and fixtures:** Check for input changes every two seconds and sync rendering fixtures from Barkpark. ([#3082](https://github.com/FRIKKern/portable-doc/pull/3082), [#3080](https://github.com/FRIKKern/portable-doc/pull/3080))
<!-- news:end -->

## What happened

<!-- timeline:start -->
- **Today** · 5 changes · mcp: a pattern V8 runs out of stack compiling is InvalidParams, not an internal error ([#3130](https://github.com/FRIKKern/portable-doc/pull/3130))
- **Yesterday** · 14 changes · L5: Close tags end only at HTML whitespace, as in a browser ([#3122](https://github.com/FRIKKern/portable-doc/pull/3122))
- **This week** · 51 changes · Keep raw Markdown label recovery linear (#3099) ([#3106](https://github.com/FRIKKern/portable-doc/pull/3106))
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
