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
**Saturday 19 December.** 159 PRs merged. 102 change what a writer writes or a reader reads, most so a doc reads back as written: a space at the edge of a link or inline code now survives in 11 formats, a no-break space in 6. 21 made a slow path linear: a line that starts like a Hugo shortcode, which every Markdown read checks, took 60,196 ms of CPU with 2,000 spaces and now takes under 1 ms. A URL password holding an @ is now hidden whole in 12 importers and 16 PRs stop names like constructor from reading built-in members, but the same password fix for Postman was reverted the same day after it leaked part of a token. [The full day](docs/news/2026-12-19.md)
- **Round trips:** Edge spaces round links and code, no-break spaces, line breaks, a mark inside the same mark and marks beside punctuation now read back as written. ([#3580](https://github.com/FRIKKern/portable-doc/pull/3580), [#3575](https://github.com/FRIKKern/portable-doc/pull/3575), [#3544](https://github.com/FRIKKern/portable-doc/pull/3544), [#3572](https://github.com/FRIKKern/portable-doc/pull/3572), [#3550](https://github.com/FRIKKern/portable-doc/pull/3550), [#3555](https://github.com/FRIKKern/portable-doc/pull/3555), [#3542](https://github.com/FRIKKern/portable-doc/pull/3542), [#3505](https://github.com/FRIKKern/portable-doc/pull/3505))
- **Linear time:** 21 slow paths now take one pass: 100 kB of dashes writes to MoinMoin in about 1 ms, not 7.2 s, and 16,000 alike POD headings take 21 ms, not 7.2 s. ([#3598](https://github.com/FRIKKern/portable-doc/pull/3598), [#3499](https://github.com/FRIKKern/portable-doc/pull/3499), [#3648](https://github.com/FRIKKern/portable-doc/pull/3648), [#3599](https://github.com/FRIKKern/portable-doc/pull/3599), [#3523](https://github.com/FRIKKern/portable-doc/pull/3523), [#3558](https://github.com/FRIKKern/portable-doc/pull/3558), [#3554](https://github.com/FRIKKern/portable-doc/pull/3554), [#3595](https://github.com/FRIKKern/portable-doc/pull/3595))
- **Safer imports:** Passwords holding @ are hidden whole, built-in names stay words, and a seven-part masking redesign starts by pinning today’s output after the Postman revert. ([#3634](https://github.com/FRIKKern/portable-doc/pull/3634), [#3637](https://github.com/FRIKKern/portable-doc/pull/3637), [#3640](https://github.com/FRIKKern/portable-doc/pull/3640), [#3646](https://github.com/FRIKKern/portable-doc/pull/3646), [#3654](https://github.com/FRIKKern/portable-doc/pull/3654), [#3656](https://github.com/FRIKKern/portable-doc/pull/3656), [#3612](https://github.com/FRIKKern/portable-doc/pull/3612), [#3643](https://github.com/FRIKKern/portable-doc/pull/3643))

**Friday 18 December.** 208 PRs merged. 110 of them made a slow path linear: a DocBook title holding 200,000 spaces took 245,745 ms of CPU on main and now fits a 300 ms budget. 88 more make docs read back as written, among them quote cites in 12 formats, list starts in 9 and checklists in 6. Portable Doc now reads Barkpark’s split schema, with a public pack of 46 goldens, and imports YouTube and Vimeo players as video blocks. [The full day](docs/news/2026-12-18.md)
- **Linear time:** Writers, importers, lint, publish and MCP paths that took the square of their input now run in linear time; Slack Blocks with 100,000 spaces went from 67 s to a 200 ms budget. ([#3314](https://github.com/FRIKKern/portable-doc/pull/3314), [#3308](https://github.com/FRIKKern/portable-doc/pull/3308), [#3302](https://github.com/FRIKKern/portable-doc/pull/3302), [#3304](https://github.com/FRIKKern/portable-doc/pull/3304), [#3390](https://github.com/FRIKKern/portable-doc/pull/3390), [#3443](https://github.com/FRIKKern/portable-doc/pull/3443), [#3438](https://github.com/FRIKKern/portable-doc/pull/3438), [#3441](https://github.com/FRIKKern/portable-doc/pull/3441))
- **Round trips:** Quote cites, numbered list starts, checklists and marks side by side now read back as the writer wrote them. ([#3363](https://github.com/FRIKKern/portable-doc/pull/3363), [#3358](https://github.com/FRIKKern/portable-doc/pull/3358), [#3351](https://github.com/FRIKKern/portable-doc/pull/3351), [#3397](https://github.com/FRIKKern/portable-doc/pull/3397), [#3369](https://github.com/FRIKKern/portable-doc/pull/3369), [#3389](https://github.com/FRIKKern/portable-doc/pull/3389), [#3458](https://github.com/FRIKKern/portable-doc/pull/3458), [#3455](https://github.com/FRIKKern/portable-doc/pull/3455))
- **Barkpark’s split schema:** Validation reads core plus packs, YouTube and Vimeo players import as video, and the master check leaves the CLI. ([#3265](https://github.com/FRIKKern/portable-doc/pull/3265), [#3286](https://github.com/FRIKKern/portable-doc/pull/3286), [#3294](https://github.com/FRIKKern/portable-doc/pull/3294), [#3219](https://github.com/FRIKKern/portable-doc/pull/3219), [#3338](https://github.com/FRIKKern/portable-doc/pull/3338))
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
