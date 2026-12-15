<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/brand/wordmark-dark.svg"><source media="(prefers-color-scheme: light)" srcset="docs/images/brand/wordmark-light.svg"><img src="docs/images/brand/wordmark-light.svg" alt="PortableDoc, a Barkpark project" width="640"></picture></p>

**PortableDoc is the document format shared by Barkpark apps.** Add a note once. The same words appear in both React layouts and in Markdown.

<p align="center"><a href="docs/ROADMAP.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/brand/milestones-dark.svg"><source media="(prefers-color-scheme: light)" srcset="docs/images/brand/milestones-light.svg"><img src="docs/images/brand/milestones-light.svg" alt="PortableDoc milestones, from the first comparison to the public playground" width="830"></picture></a></p>

## Three things matter most

1. [Insert a callout](goldens/ops/insert-after.json) after a paragraph by ID. The list below it stays intact.
2. [Check the result](packages/mcp/ops.test.mjs) against a saved example, called a golden.
3. [Compare the three outputs](scripts/check-readme.test.mjs). The callout text matches byte for byte, even when the markup changes.

<p align="center"><a href="docs/images/hero.svg"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/brand/hero-dark.svg"><source media="(prefers-color-scheme: light)" srcset="docs/images/brand/hero-light.svg"><img src="docs/images/brand/hero-light.svg" width="830" alt="An insert-after edit adds a Heads up callout to Onboarding. It matches the golden. Both React layouts (default and next-starter) and Markdown show the same 30 bytes of text."></picture></a></p>

## Run it

In a Node.js 22+ project, save [doc.json](examples/ten-lines/doc.json) and [render.mjs](examples/ten-lines/render.mjs) in the same folder. Run these commands there.

```sh
npm i @portable-doc/react
node render.mjs > doc.html
```

Open `doc.html` to see “Hello, PortableDoc”. [The example](examples/ten-lines/) uses five lines of JavaScript.

## Where we are

**3 of 8 milestones delivered.** Next, each app will use the exact editor version it tested.

| Today | What to check |
|---|---|
| [React](packages/react/README.md) renders HTML. [The text package](packages/text/README.md) writes Markdown. | The React package on npm is an alpha. The source code here includes the [Next.js starter layout](packages/react/README.md#nextjs-starter-look). |
| [Barkpark](SOURCE.json) still supplies the schema, editor and reference examples. | [The roadmap](docs/ROADMAP.md) shows when the editor will move here. |

## How we build it

The [specification](SPEC.md) defines the blocks. [Conformance reports](conformance/CONFORMANCE.md) compare the structure or text each renderer produces. [Editor journeys](JOURNEYS.md) follow changes through real apps.

[Command line](packages/cli/README.md) · [Agent tools](packages/mcp/README.md) · [Design decisions](docs/decisions/) · [Quality bar](QUALITY.md) · [Contributing](CONTRIBUTING.md) · [Live board](https://github.com/FRIKKern/barkpark/issues/24888)

<details><summary>News and project history</summary>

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

</details>

## The Barkpark family

[Barkpark](https://github.com/FRIKKern/barkpark) · [PortableDoc](https://github.com/FRIKKern/portable-doc) · [Agility Editor](https://github.com/FRIKKern/agility-editor) · [Fluid Editor](https://github.com/FRIKKern/fluid-editor) · [Barkpark Studio](https://github.com/FRIKKern/barkpark-studio) · [Barkever](https://github.com/FRIKKern/barkever) · [Barkdown](https://github.com/FRIKKern/barkdown) · [BarkBot](https://github.com/FRIKKern/barkbot) · [Minmacs](https://github.com/FRIKKern/minmacs) · [Barkpark Supervision](https://github.com/FRIKKern/barkpark-supervision)

[Apache 2.0](LICENSE) · Knitted lettering, parcel and rose stitch by [Barkpark](https://github.com/FRIKKern/barkpark-supervision/tree/main/brand) · [Geist fonts](scripts/hero/Geist-OFL.txt)
