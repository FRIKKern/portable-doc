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
**Monday 21 December.** 36 PRs merged, most of them about one promise: a document written to a file format reads back as the same document. 20 fixes in 19 formats, among them Markdown, LaTeX, RTF, Jira and Org, keep bold, code, links and callouts that used to come back broken, and XWiki is a new format to write to. package.json and Brewfile imports now hide a URL password in every field they show, not only in code cells. In CI, a rerun can no longer turn a real slowdown green: it times the old and the new code side by side. [The full day](docs/news/2026-12-21.md)
- **Formats read back right:** XWiki 2.1 is a new output format, and 20 fixes in 19 formats keep marks, links, code and callouts through a write and a read. ([#3026](https://github.com/FRIKKern/portable-doc/pull/3026), [#3720](https://github.com/FRIKKern/portable-doc/pull/3720), [#3209](https://github.com/FRIKKern/portable-doc/pull/3209), [#3354](https://github.com/FRIKKern/portable-doc/pull/3354), [#3452](https://github.com/FRIKKern/portable-doc/pull/3452), [#3456](https://github.com/FRIKKern/portable-doc/pull/3456), [#3463](https://github.com/FRIKKern/portable-doc/pull/3463), [#3468](https://github.com/FRIKKern/portable-doc/pull/3468), [#3479](https://github.com/FRIKKern/portable-doc/pull/3479), [#3484](https://github.com/FRIKKern/portable-doc/pull/3484), [#3491](https://github.com/FRIKKern/portable-doc/pull/3491), [#3496](https://github.com/FRIKKern/portable-doc/pull/3496), [#3503](https://github.com/FRIKKern/portable-doc/pull/3503), [#3511](https://github.com/FRIKKern/portable-doc/pull/3511), [#3513](https://github.com/FRIKKern/portable-doc/pull/3513), [#3527](https://github.com/FRIKKern/portable-doc/pull/3527), [#3537](https://github.com/FRIKKern/portable-doc/pull/3537), [#3538](https://github.com/FRIKKern/portable-doc/pull/3538), [#3539](https://github.com/FRIKKern/portable-doc/pull/3539), [#3556](https://github.com/FRIKKern/portable-doc/pull/3556), [#3565](https://github.com/FRIKKern/portable-doc/pull/3565), [#3615](https://github.com/FRIKKern/portable-doc/pull/3615), [#3641](https://github.com/FRIKKern/portable-doc/pull/3641))
- **Hidden secrets:** package.json and Brewfile imports hide URL passwords in all shown fields, and a secret that starts inside a URL’s password is hidden to its end. ([#3647](https://github.com/FRIKKern/portable-doc/pull/3647), [#3649](https://github.com/FRIKKern/portable-doc/pull/3649), [#3719](https://github.com/FRIKKern/portable-doc/pull/3719))
- **Checks and Barkpark sync:** A rerun measures a timing failure on base and head, seven unseen planted faults are now caught, and four syncs brought Barkpark’s new save recipe and lazy media. ([#3709](https://github.com/FRIKKern/portable-doc/pull/3709), [#3682](https://github.com/FRIKKern/portable-doc/pull/3682), [#3672](https://github.com/FRIKKern/portable-doc/pull/3672), [#3715](https://github.com/FRIKKern/portable-doc/pull/3715), [#3722](https://github.com/FRIKKern/portable-doc/pull/3722), [#3714](https://github.com/FRIKKern/portable-doc/pull/3714), [#3717](https://github.com/FRIKKern/portable-doc/pull/3717), [#3721](https://github.com/FRIKKern/portable-doc/pull/3721), [#3712](https://github.com/FRIKKern/portable-doc/pull/3712))

**Sunday 20 December.** 42 PRs merged. Parts 2 to 7 of the URL masking redesign landed, so all seven are merged: complete URLs, Markdown link targets, curl and systemd commands and JSON strings now hide just the password or secret value, and Bruno hides secret-named JSON fields at import. 12 PRs add checks for editor and format journeys, from typing that saves to two windows editing one paragraph, and a CLI or MCP rename now keeps a plain wikilink plain. Two red runs on main were CPU-check noise, not slower code, and a sync fix that never reached main was landed again. [The full day](docs/news/2026-12-20.md)
- **Masking redesign:** Complete URLs, Markdown link targets, shell and systemd commands and JSON strings hide only the secret part; 2, 117 and 42 of 14,882 pinned outputs changed, nothing hidden before shows. ([#3673](https://github.com/FRIKKern/portable-doc/pull/3673), [#3687](https://github.com/FRIKKern/portable-doc/pull/3687), [#3690](https://github.com/FRIKKern/portable-doc/pull/3690), [#3694](https://github.com/FRIKKern/portable-doc/pull/3694), [#3693](https://github.com/FRIKKern/portable-doc/pull/3693), [#3659](https://github.com/FRIKKern/portable-doc/pull/3659), [#3681](https://github.com/FRIKKern/portable-doc/pull/3681), [#3695](https://github.com/FRIKKern/portable-doc/pull/3695))
- **Editor journeys:** Tests for typing, splitting, pasting a table, undo, two windows, reconnect and old clients saving, plus a fix that keeps [[Plan]] plain when Plan is renamed. ([#3674](https://github.com/FRIKKern/portable-doc/pull/3674), [#3676](https://github.com/FRIKKern/portable-doc/pull/3676), [#3675](https://github.com/FRIKKern/portable-doc/pull/3675), [#3686](https://github.com/FRIKKern/portable-doc/pull/3686), [#3668](https://github.com/FRIKKern/portable-doc/pull/3668), [#3667](https://github.com/FRIKKern/portable-doc/pull/3667), [#3665](https://github.com/FRIKKern/portable-doc/pull/3665), [#3683](https://github.com/FRIKKern/portable-doc/pull/3683))
- **Barkpark sync:** The sync checks every input before it replaces a file and rolls back a failed write; two syncs brought the editor’s conflict fix and its pack-aware slash menu. ([#3699](https://github.com/FRIKKern/portable-doc/pull/3699), [#3680](https://github.com/FRIKKern/portable-doc/pull/3680), [#3697](https://github.com/FRIKKern/portable-doc/pull/3697), [#3703](https://github.com/FRIKKern/portable-doc/pull/3703), [#3679](https://github.com/FRIKKern/portable-doc/pull/3679), [#3660](https://github.com/FRIKKern/portable-doc/pull/3660))
<!-- news:end -->

## What happened

<!-- timeline:start -->
- **Today** · 123 changes · import reads a CocoaPods Podfile (*.podfile, or --from podfile) as an iOS dependency doc: a facts table of platform, sources (credentials hidden) and flags, per target a heading nested under its abstract target and a pods table (pod, constraint, source, subspecs, note), hooks shown as code and other Ruby listed under "Evaluated at runtime", never run ([#3032](https://github.com/FRIKKern/portable-doc/pull/3032))
- **Yesterday** · 71 changes, 1 milestone closed · LaTeX import: an enumerate's \setcounter{enumi} reads back as its start, so a list toLatex numbers from 3 keeps it ([#3260](https://github.com/FRIKKern/portable-doc/pull/3260))
- **This week** · 31 changes, 2 milestones closed · Markdown inline import: a comment opener in an enclosing link's suffix keeps the trailing word; never-closed labels are walked once ([#3182](https://github.com/FRIKKern/portable-doc/pull/3182))
- **Last week** · 76 changes
- **This month** · 1239 changes, 1 milestone closed
- **Last month** · 477 changes, 101 milestones closed
- **Earlier** · 3 changes, 5 milestones closed
<!-- timeline:end -->

</details>

## The Barkpark family

[Barkpark](https://github.com/FRIKKern/barkpark) · [PortableDoc](https://github.com/FRIKKern/portable-doc) · [Agility Editor](https://github.com/FRIKKern/agility-editor) · [Fluid Editor](https://github.com/FRIKKern/fluid-editor) · [Barkpark Studio](https://github.com/FRIKKern/barkpark-studio) · [Barkever](https://github.com/FRIKKern/barkever) · [Barkdown](https://github.com/FRIKKern/barkdown) · [BarkBot](https://github.com/FRIKKern/barkbot) · [Minmacs](https://github.com/FRIKKern/minmacs) · [Barkpark Supervision](https://github.com/FRIKKern/barkpark-supervision)

[Apache 2.0](LICENSE) · Knitted lettering, parcel and rose stitch by [Barkpark](https://github.com/FRIKKern/barkpark-supervision/tree/main/brand) · [Geist fonts](scripts/hero/Geist-OFL.txt)
