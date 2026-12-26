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
**Friday 25 December.** Word, LibreOffice and Excel files now come in closer to what you see when you open them. A numbered list goes on with the right number, equations and raised text are kept, a time reads 13:30 and not 0.5625, and a number keeps a common currency or unit. A CSV split at semicolons, as Excel saves it in Norwegian, comes in with its columns. [The full day](docs/news/2026-12-25.md)
- **Word and LibreOffice:** Numbers, equations, raised text, quotes, checklists and links are read, and an .odt you export keeps the space after a bold word. ([#3778](https://github.com/FRIKKern/portable-doc/pull/3778), [#3773](https://github.com/FRIKKern/portable-doc/pull/3773))
- **Excel and CSV:** The sheets left out are named, times, dates and seconds come in as shown, common currencies and units stay, and a CSV can be split at semicolons. ([#3779](https://github.com/FRIKKern/portable-doc/pull/3779), [#3780](https://github.com/FRIKKern/portable-doc/pull/3780), [#3781](https://github.com/FRIKKern/portable-doc/pull/3781), [#3777](https://github.com/FRIKKern/portable-doc/pull/3777))
- **Barkpark sync and news:** The paper editor’s undo that leaves other people’s words alone came in, and Thursday’s recap reached the README. ([#3771](https://github.com/FRIKKern/portable-doc/pull/3771), [#3772](https://github.com/FRIKKern/portable-doc/pull/3772), [#3767](https://github.com/FRIKKern/portable-doc/pull/3767))

**Thursday 24 December.** Open or import a folder, and Portable Doc says how many files it did not read and names the first three. When a file can’t be read, it says in plain words what is wrong and, where it is known, on which line. Imports from reStructuredText, JATS, TWiki, PmWiki, XWiki, Pandoc and Jira keep words they used to lose, and four export formats keep more of the characters you wrote. [The full day](docs/news/2026-12-24.md)
- **Opening files:** Files in a folder that were not read are counted, with the first three by name, and a file that can’t be read is told of by line and column. ([#3755](https://github.com/FRIKKern/portable-doc/pull/3755), [#3758](https://github.com/FRIKKern/portable-doc/pull/3758), [#3763](https://github.com/FRIKKern/portable-doc/pull/3763))
- **Imports and exports:** A reStructuredText note that begins with a list is read, seven formats keep cells, titles and links, and txt2tags, Neorg, BBCode and Markdown keep spaces, colons and bold words. ([#3754](https://github.com/FRIKKern/portable-doc/pull/3754), [#3753](https://github.com/FRIKKern/portable-doc/pull/3753), [#3768](https://github.com/FRIKKern/portable-doc/pull/3768))
- **Barkpark sync and checks:** Three syncs brought the paper editor’s new paste notices and section saves, and a time limit is measured once more before a check fails. ([#3757](https://github.com/FRIKKern/portable-doc/pull/3757), [#3764](https://github.com/FRIKKern/portable-doc/pull/3764), [#3769](https://github.com/FRIKKern/portable-doc/pull/3769), [#3759](https://github.com/FRIKKern/portable-doc/pull/3759), [#3760](https://github.com/FRIKKern/portable-doc/pull/3760))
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
