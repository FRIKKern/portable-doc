<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/brand/wordmark-dark.svg"><source media="(prefers-color-scheme: light)" srcset="docs/images/brand/wordmark-light.svg"><img src="docs/images/brand/wordmark-light.svg" alt="PortableDoc, a Barkpark project" width="640"></picture></p>

**PortableDoc is the document format shared by Barkpark apps.** Add a note once. The same words appear in both React layouts and in Markdown.

<p align="center"><a href="docs/ROADMAP.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/brand/milestones-dark.svg"><source media="(prefers-color-scheme: light)" srcset="docs/images/brand/milestones-light.svg"><img src="docs/images/brand/milestones-light.svg" alt="PortableDoc milestones, from the first comparison to the public playground" width="830"></picture></a></p>

## Three things matter most

1. [Insert a callout](goldens/ops/insert-after.json) after a paragraph by ID. The list below it stays intact.
2. [Check the result](packages/mcp/ops.test.mjs) against a saved example, called a golden.
3. [Compare the three outputs](scripts/check-readme.test.mjs). The callout text matches byte for byte, even when the markup changes.

<p align="center"><a href="docs/images/hero.svg"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/brand/hero-dark.svg"><source media="(prefers-color-scheme: light)" srcset="docs/images/brand/hero-light.svg"><img src="docs/images/brand/hero-light.svg" width="830" alt="An insert-after edit adds a Heads up callout to Onboarding. It matches the golden. Both React layouts (default and next-starter) and Markdown show the same 30 bytes of text."></picture></a></p>

[Open Onboarding in the playground](https://frikkern.github.io/portable-doc/playground.html#example=onboarding). Change “five minutes” to “ten minutes” in the JSON, then compare the Render and Markdown tabs. [Browse the docs](https://frikkern.github.io/portable-doc/) for more block types.

## Run it

For the [five-line example](examples/ten-lines/), save [doc.json](examples/ten-lines/doc.json) and [render.mjs](examples/ten-lines/render.mjs) in the same folder. Run these commands there with Node.js 22+.

```sh
npm i @portable-doc/react
node render.mjs > doc.html
```

Open `doc.html` to see “Hello, PortableDoc”. [Watch the terminal run (GIF)](docs/images/ten-lines.gif) or [edit the same document in the playground](https://frikkern.github.io/portable-doc/playground.html#example=ten-lines).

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
**Wednesday 16 December.** The MCP server and the command line now refuse a document nested past 1,000 levels with too_deep, the same reason the validator and Barkpark give. Two new tests run 50 drafts through the MCP server with none invalid, and render all 80 golden block types from this checkout’s packed packages in a fresh app of at most ten lines. Validation also got faster: the CPU test went from 5.73 to 4.00 reference runs. [The full day](docs/news/2026-12-16.md)
- **Same reason everywhere:** MCP tools and the CLI’s redact answer too_deep for a too-deep doc, and the MCP README says explain reads its doc at any depth. ([#3177](https://github.com/FRIKKern/portable-doc/pull/3177), [#3179](https://github.com/FRIKKern/portable-doc/pull/3179), [#3181](https://github.com/FRIKKern/portable-doc/pull/3181))
- **Journeys in the check:** 50 drafts go through MCP with every bad write turned away, and a fresh app renders every golden from the packed packages. ([#3178](https://github.com/FRIKKern/portable-doc/pull/3178), [#3180](https://github.com/FRIKKern/portable-doc/pull/3180))
- **Import, validation and sync:** Validation takes about half the time, a comment opener in a link keeps the word after it, and Barkpark’s pack synced again. ([#3173](https://github.com/FRIKKern/portable-doc/pull/3173), [#3182](https://github.com/FRIKKern/portable-doc/pull/3182), [#3183](https://github.com/FRIKKern/portable-doc/pull/3183), [#3175](https://github.com/FRIKKern/portable-doc/pull/3175))

**Monday 14 December.** Markdown import now follows the browser more closely when a tag or a quotation mark is left open. The first fix slowed imports enough to fail a speed test. It was removed and a faster version landed the same day. [The full day](docs/news/2026-12-14.md)
- **Imported text:** The revised importer keeps text hidden by unfinished HTML out of the document. ([#3142](https://github.com/FRIKKern/portable-doc/pull/3142), [#3147](https://github.com/FRIKKern/portable-doc/pull/3147), [#3151](https://github.com/FRIKKern/portable-doc/pull/3151))
- **Timing:** The speed tests compare seven pairs of short and long runs with the same limits as before. ([#3150](https://github.com/FRIKKern/portable-doc/pull/3150), [#3153](https://github.com/FRIKKern/portable-doc/pull/3153))
- **Examples and tools:** A test reads at least 14 saved Markdown examples. The documentation and playground can now be published together. ([#3154](https://github.com/FRIKKern/portable-doc/pull/3154), [#3156](https://github.com/FRIKKern/portable-doc/pull/3156), [#3157](https://github.com/FRIKKern/portable-doc/pull/3157))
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
