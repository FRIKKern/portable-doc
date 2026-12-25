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
**Thursday 24 December.** Open or import a folder, and Portable Doc says how many files it did not read and names the first three. When a file can’t be read, it says in plain words what is wrong and, where it is known, on which line. Imports from reStructuredText, JATS, TWiki, PmWiki, XWiki, Pandoc and Jira keep words they used to lose, and four export formats keep more of the characters you wrote. [The full day](docs/news/2026-12-24.md)
- **Opening files:** Files in a folder that were not read are counted, with the first three by name, and a file that can’t be read is told of by line and column. ([#3755](https://github.com/FRIKKern/portable-doc/pull/3755), [#3758](https://github.com/FRIKKern/portable-doc/pull/3758), [#3763](https://github.com/FRIKKern/portable-doc/pull/3763))
- **Imports and exports:** A reStructuredText note that begins with a list is read, seven formats keep cells, titles and links, and txt2tags, Neorg, BBCode and Markdown keep spaces, colons and bold words. ([#3754](https://github.com/FRIKKern/portable-doc/pull/3754), [#3753](https://github.com/FRIKKern/portable-doc/pull/3753), [#3768](https://github.com/FRIKKern/portable-doc/pull/3768))
- **Barkpark sync and checks:** Three syncs brought the paper editor’s new paste notices and section saves, and a time limit is measured once more before a check fails. ([#3757](https://github.com/FRIKKern/portable-doc/pull/3757), [#3764](https://github.com/FRIKKern/portable-doc/pull/3764), [#3769](https://github.com/FRIKKern/portable-doc/pull/3769), [#3759](https://github.com/FRIKKern/portable-doc/pull/3759), [#3760](https://github.com/FRIKKern/portable-doc/pull/3760))

**Wednesday 23 December.** Open a settings file, a key file or a piece of code, and Portable Doc tells you why it is not read as a document and what to do instead, in the playground. The playground’s box for pasted Markdown has a note that asks you to look the text over for passwords and keys before you share the page. [The full day](docs/news/2026-12-23.md)
- **Opening files:** Settings files, key files and code are refused with a reason and a way on, and the other files in a folder are still read. ([#3751](https://github.com/FRIKKern/portable-doc/pull/3751))
- **Playground:** A note above the paste field says that pasted text is shown as it is, and that sharing the page shares it too. ([#3748](https://github.com/FRIKKern/portable-doc/pull/3748))
- **News:** Open the recap for 22 December from the project front page. ([#3750](https://github.com/FRIKKern/portable-doc/pull/3750))
<!-- news:end -->

## What happened

<!-- timeline:start -->
- **Today** · 12 changes · RESULT_ID: O1-PD-CRON-SPEED-01 A crontab of 100,000 jobs is read in about half the time, with the same words hidden ([#3766](https://github.com/FRIKKern/portable-doc/pull/3766))
- **Yesterday** · 1 change · docs(news): the day 2026-12-22 ([#3750](https://github.com/FRIKKern/portable-doc/pull/3750))
- **This week** · 48 changes, 1 milestone closed · Every import that hides something hides a key by its shape ([#3745](https://github.com/FRIKKern/portable-doc/pull/3745))
- **Last week** · 504 changes, 3 milestones closed
- **This month** · 1315 changes, 1 milestone closed
- **Last month** · 477 changes, 101 milestones closed
- **Earlier** · 3 changes, 5 milestones closed
<!-- timeline:end -->

</details>

## The Barkpark family

[Barkpark](https://github.com/FRIKKern/barkpark) · [PortableDoc](https://github.com/FRIKKern/portable-doc) · [Agility Editor](https://github.com/FRIKKern/agility-editor) · [Fluid Editor](https://github.com/FRIKKern/fluid-editor) · [Barkpark Studio](https://github.com/FRIKKern/barkpark-studio) · [Barkever](https://github.com/FRIKKern/barkever) · [Barkdown](https://github.com/FRIKKern/barkdown) · [BarkBot](https://github.com/FRIKKern/barkbot) · [Minmacs](https://github.com/FRIKKern/minmacs) · [Barkpark Supervision](https://github.com/FRIKKern/barkpark-supervision)

[Apache 2.0](LICENSE) · Knitted lettering, parcel and rose stitch by [Barkpark](https://github.com/FRIKKern/barkpark-supervision/tree/main/brand) · [Geist fonts](scripts/hero/Geist-OFL.txt)
