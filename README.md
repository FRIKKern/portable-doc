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
**Monday 28 December.** Pages made with Portable Doc are easier to read. A slide deck has buttons and can be read on a phone, print shows every tab, and a search hit or a link opens the tab it is in. The command line tool keeps pictures and links right when you split, merge or import, and a translator now also gets tab names, show-more titles, quote sources and list items. All of it is on main. [The full day](docs/news/2026-12-28.md)
- **Slides and tabs:** Previous and Next under each slide, long slides that scroll, every tab on paper, and links that open the right slide or tab. ([#3793](https://github.com/FRIKKern/portable-doc/pull/3793), [#3795](https://github.com/FRIKKern/portable-doc/pull/3795))
- **Files in step:** split, merge and import --watch keep links pointing at the right files, and watch finds what check finds. ([#3792](https://github.com/FRIKKern/portable-doc/pull/3792), [#3794](https://github.com/FRIKKern/portable-doc/pull/3794), [#3791](https://github.com/FRIKKern/portable-doc/pull/3791))
- **Translation, licence and news:** strings export carries more of what a reader sees, the editor has the official licence text, and Sunday’s recap is on the project front page. ([#3796](https://github.com/FRIKKern/portable-doc/pull/3796), [#3790](https://github.com/FRIKKern/portable-doc/pull/3790), [#3797](https://github.com/FRIKKern/portable-doc/pull/3797))

**Sunday 27 December.** The paper editor, which is copied here from Barkpark, came in three times on Sunday. Table buttons act where you stand, a block you turn or move keeps your cursor in place, and a picture lands beside its list item or the page says why not. An app that shows the editor can be asked for the same upload twice. Nothing changed in the format, the imports or the exports. [The full day](docs/news/2026-12-27.md)
- **The paper editor:** Tables, blocks and pictures behave as in Barkpark’s main, and the editor’s contract goes from 1.27.0 to 1.29.0. ([#3785](https://github.com/FRIKKern/portable-doc/pull/3785), [#3787](https://github.com/FRIKKern/portable-doc/pull/3787), [#3789](https://github.com/FRIKKern/portable-doc/pull/3789))
- **News:** Open the recap for 26 December from the project front page. ([#3786](https://github.com/FRIKKern/portable-doc/pull/3786))
<!-- news:end -->

## What happened

<!-- timeline:start -->
- **Today** · 7 changes · docs(news): Sunday 27 December ([#3797](https://github.com/FRIKKern/portable-doc/pull/3797))
- **Yesterday** · 1 change · docs(news): the day 2026-12-26 ([#3786](https://github.com/FRIKKern/portable-doc/pull/3786))
- **Last week** · 72 changes, 1 milestone closed
- **This month** · 1819 changes, 4 milestones closed
- **Last month** · 477 changes, 101 milestones closed
- **Earlier** · 3 changes, 5 milestones closed
<!-- timeline:end -->

</details>

## The Barkpark family

[Barkpark](https://github.com/FRIKKern/barkpark) · [PortableDoc](https://github.com/FRIKKern/portable-doc) · [Agility Editor](https://github.com/FRIKKern/agility-editor) · [Fluid Editor](https://github.com/FRIKKern/fluid-editor) · [Barkpark Studio](https://github.com/FRIKKern/barkpark-studio) · [Barkever](https://github.com/FRIKKern/barkever) · [Barkdown](https://github.com/FRIKKern/barkdown) · [BarkBot](https://github.com/FRIKKern/barkbot) · [Minmacs](https://github.com/FRIKKern/minmacs) · [Barkpark Supervision](https://github.com/FRIKKern/barkpark-supervision)

[Apache 2.0](LICENSE) · Knitted lettering, parcel and rose stitch by [Barkpark](https://github.com/FRIKKern/barkpark-supervision/tree/main/brand) · [Geist fonts](scripts/hero/Geist-OFL.txt)
