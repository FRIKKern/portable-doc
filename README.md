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
**Wednesday 30 December.** The paper editor in Portable Doc got better at links. An address typed without https:// becomes a link, and Edit and Remove change only the link you point at. The menus for links, tags and emoji also stay inside the window. All of it came from Barkpark and is on main. [The full day](docs/news/2026-12-30.md)
- **The paper editor:** Type an address without https:// and get a link, change one of two links to the same address, and see the whole menu near the bottom of the window. ([#3806](https://github.com/FRIKKern/portable-doc/pull/3806))
- **Shared examples:** The examples that Barkpark’s readers are tested against now say that the mobile reader shows all the words in older papers. ([#3802](https://github.com/FRIKKern/portable-doc/pull/3802))

**Tuesday 29 December.** The paper editor in Portable Doc got two improvements from Barkpark. Moving a block is now its own Undo step, and search and replace finds words that are only partly bold or linked. Both are on main. The other two merges were Monday’s recap and a refresh of the front page. [The full day](docs/news/2026-12-29.md)
- **The paper editor:** Undo a move without losing the words you typed before it, and replace words that are partly formatted. ([#3799](https://github.com/FRIKKern/portable-doc/pull/3799))
- **News and front page:** Monday’s recap is on the project front page, and its timeline is up to date. ([#3800](https://github.com/FRIKKern/portable-doc/pull/3800), [#3798](https://github.com/FRIKKern/portable-doc/pull/3798))
<!-- news:end -->

## What happened

<!-- timeline:start -->
- **Today** · 1 change · docs(news): the day 2026-12-30 ([#3807](https://github.com/FRIKKern/portable-doc/pull/3807))
- **Yesterday** · 1 change · docs(news): the day 2026-12-29 ([#3803](https://github.com/FRIKKern/portable-doc/pull/3803))
- **This week** · 8 changes · docs(news): Monday 28 December ([#3800](https://github.com/FRIKKern/portable-doc/pull/3800))
- **Last week** · 73 changes, 1 milestone closed
- **This month** · 1819 changes, 4 milestones closed
- **Last month** · 477 changes, 101 milestones closed
- **Earlier** · 3 changes, 5 milestones closed
<!-- timeline:end -->

</details>

## The Barkpark family

[Barkpark](https://github.com/FRIKKern/barkpark) · [PortableDoc](https://github.com/FRIKKern/portable-doc) · [Agility Editor](https://github.com/FRIKKern/agility-editor) · [Fluid Editor](https://github.com/FRIKKern/fluid-editor) · [Barkpark Studio](https://github.com/FRIKKern/barkpark-studio) · [Barkever](https://github.com/FRIKKern/barkever) · [Barkdown](https://github.com/FRIKKern/barkdown) · [BarkBot](https://github.com/FRIKKern/barkbot) · [Minmacs](https://github.com/FRIKKern/minmacs) · [Barkpark Supervision](https://github.com/FRIKKern/barkpark-supervision)

[Apache 2.0](LICENSE) · Knitted lettering, parcel and rose stitch by [Barkpark](https://github.com/FRIKKern/barkpark-supervision/tree/main/brand) · [Geist fonts](scripts/hero/Geist-OFL.txt)
