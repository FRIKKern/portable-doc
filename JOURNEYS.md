# Journeys

The spec of "works". Format journeys (F) pass on every renderer. Editor journeys (E) pass on every host page (layer 1) and in every real app (layer 2) before a release. Nobody signs off their own journey.

## Format

| Id | Milestone | Journey | Proof |
|---|---|---|---|
| F01 | R1 | Every renderer renders every block type that has a golden as the goldens say | conformance heatmap |
| F02 | R2 | A doc saved in any app opens unchanged in every other app | round-trip report |
| F03 | R4 | A broken doc is refused with the same reason by the JS validator, Elixir and MCP | reason table |
| F04 | R4 | AI writes 50 docs through MCP; none is invalid | run report |
| F05 | R6 | A new app renders a doc with one `npm i` and 10 lines | [GIF](docs/images/ten-lines.gif) |

## Editor

| Id | Milestone | Journey | Proof |
|---|---|---|---|
| E01 | R2 | Type a paragraph; it saves | GIF per app |
| E02 | R2 | Enter splits, Backspace merges, across blocks | GIF |
| E03 | R2 | Paste rich text, Markdown, a table; shape survives | before/after |
| E04 | R2 | Undo and redo across blocks and pastes | GIF |
| E05 | R2 | `[[link]]` typed, pasted, aliased; title stays live | GIF |
| E06 | R2 | Slash menu inserts every block type | screenshot grid |
| E07 | R2 | A remote edit arrives while I type; my keys win | two-window GIF |
| E08 | R2 | Offline, reconnect: pending edits flush, nothing lost | GIF + op log |
| E09 | R2 | Read = Edit: the same doc looks the same in reader and editor | heatmap |
| E10 | R2 | Phone width and dark mode | screenshot grid |
| E11 | R2 | Pickers: image, reference, card media (Studio hosts) | GIF |
| E12 | R3 | Upgrade with no downtime: a new version rolls out, old clients still save | replay report |

## Independent sign-off

A non-builder verified this journey on `origin/main` at `d2808a517ee482e813af6a6db426ec4873fa2f30` on 2026-12-15 (macOS arm64, Node 22.23.5, npm 10.9.9).

| Id | Milestone | Journey | Proof |
|---|---|---|---|
| F01 | R1 | Every renderer renders every block type that has a golden as the goldens say | [Conformance heatmap](docs/images/conformance.svg) with 480 of 480 rows passing |

`node scripts/check-pack.mjs` verified the pack. Each of the six [renderer reports](conformance/CONFORMANCE.md) had one passing row for each of the 80 golden types. The editor canvas used host paint for 26 of them. `npm run heatmap` reproduced the committed SVG byte for byte with pack stamp `5cae0ca4a7f5`. Verification used the synced reports. The upstream renderer jobs were not rerun.

A non-builder verified these journeys on `origin/main` at `6b777507ba879c524d6505aef62ad725e2a048b6` on 2026-12-15 (macOS arm64, Node 22.23.5, npm 10.9.9).

| Id | Milestone | Journey | Proof |
|---|---|---|---|
| Email | R7.3 | [The email example](examples/email/src/email.mjs) renders both parts with [the text package](packages/text/README.md#email) before a React build | Opened both parts in Mutt. All 80 golden inputs produced both parts. |
| F03 | R4 | JS, Elixir and MCP refuse the same 34 broken fixtures | [Reason table](#reason-table) with 36 matching code and path pairs and 120 accepted controls |
| F04 | R4 | Write [50 new drafts](docs/journeys/f04.json) through MCP and validate each result | [Run report](#run-report) with 50 accepted and 0 invalid |
| F05 | R6 | Render a document in a new app with one install and five lines of JavaScript | [GIF of the command output](docs/images/ten-lines.gif) |

### Email

From a clean checkout, `npm ci` added 252 packages. `npm --prefix examples/email start` wrote `examples/email/out/starter.eml` (7,554 bytes, SHA-256 `5de6c86aa78987fee2c3d08ddfaa178a55c176a78b538dac4b13b6c463480c0b`). The same file was produced on the earlier merge `e47c9522a7f0ed78519c58da43e1da9825e7fd11` with both `npm ci` and `npm ci --no-audit --no-fund`.

Opened the file read-only in Mutt 2.2.13, first as plain text and then as HTML with `textutil`. Both showed “Hello, PortableDoc”, the list, callout, code and table. The longest plain-text line was 71 cells. The numbered note and HTML link both pointed to the spec. No mail was sent.

| Command, in order | Result |
|---|---|
| `node --test packages/text/email-html.test.mjs scripts/example-email.test.mjs` | 10 passed, including the decoded heading, paragraph and five callout tones from [the reference](goldens/email.html) |
| `npm run react:build` | ESM, CJS and declarations built |
| `env -u NO_COLOR TMPDIR=/private/tmp node --test packages/text/{email-html,html-agree,writers-keep-images,writers-keep-footnotes}.test.mjs scripts/example-email.test.mjs` | 18 passed |
| `node --test packages/cli/writers-order.test.mjs` | 5 passed |

The broader 18-test command needs the build. On the earlier merge, a pre-build attempt failed to load three test files with `ERR_MODULE_NOT_FOUND` for `@portable-doc/react/dist/index.mjs`. The example and the 10 email tests ran without it. No tests skipped.

### Reason table

The [replay](docs/journeys/verify.mjs) compares each [broken fixture](fixtures/broken/) with its expected codes and JSON pointers. One fixture has three errors. The controls cover 11 valid fixtures, 80 block inputs, the nested list and both sides of 14 operations.

| Reason | JS | Elixir | MCP |
|---|---|---|---|
| `block_not_object` | 5 | 5 | 5 |
| `duplicate_block_id` | 3 | 3 | 3 |
| `missing_required_field` | 3 | 3 | 3 |
| `unknown_block_type` | 4 | 4 | 4 |
| `value_not_allowed` | 5 | 5 | 5 |
| `not_a_doc` | 3 | 3 | 3 |
| `portable_text_block` | 7 | 7 | 7 |
| `too_deep` | 1 | 1 | 1 |
| `wrong_field_type` | 5 | 5 | 5 |

### Run report

Each draft started with an empty document. The stdio MCP server applied `insert-markdown` through `apply_ops`. All 50 first attempts passed the returned check, a separate MCP `validate` call, `@portable-doc/validate` and `Barkpark.PortableDoc.Validate`. The last line hashes the 50 returned documents with their draft numbers.

```text
F03: 34 refused, 36 matching code/path pairs, 120 accepted
F04: 50 written, 50 accepted, 0 invalid, 130 blocks, 7 types
8e06659b58c91a5b4da1abd4f1ee25582f80f1f23386bce46f1ab437b32d9a84
```

<details><summary>Replay F03 and F04</summary>

Run from the repository root in zsh after `npm ci` and `npm run react:build`. Set `BARKPARK` to a local Barkpark checkout containing the [synced commit](SOURCE.json). The run used Elixir 1.18.4, OTP 27.3.4 and the cached Jason 1.4.5 Hex archive.

```sh
set -e -o pipefail
D=$(mktemp -d)
git -C "$BARKPARK" archive a0940220802e9b56cf5c5162dade39f2d043d34b \
  api/lib/barkpark/portable_doc/{spec.ex,spec/fields.ex,tiers.ex,validate.ex,validate} \
  api/priv/portable_doc/spec/blocks.schema.json | tar -xf - -C "$D"
cmp spec/blocks.schema.json "$D/api/priv/portable_doc/spec/blocks.schema.json"
mkdir "$D/lib" "$D/jason"
tar -xf "$HOME/.hex/packages/hexpm/jason-1.4.5.tar" -C "$D/jason"
tar -xzf "$D/jason/contents.tar.gz" -C "$D/jason"
(cd "$D" && elixirc --warnings-as-errors -o lib jason/lib/**/*.ex &&
  elixirc --warnings-as-errors -pa lib -o lib api/lib/barkpark/portable_doc/{spec.ex,spec/fields.ex,tiers.ex,validate/{place_layout,schema,value_depth}.ex,validate.ex})
node docs/journeys/verify.mjs "$D/lib"
```

</details>

### New app

Copied only [doc.json](examples/ten-lines/doc.json) and [render.mjs](examples/ten-lines/render.mjs) to an empty folder outside the workspace. `npm i @portable-doc/react` added two packages. `npm ls --depth=0` showed `@portable-doc/react@0.1.0-alpha.1`. After `node render.mjs > doc.html`, `textutil -format html -convert txt -stdout doc.html` printed both lines.

```text
Hello, PortableDoc
One npm i and a few lines turn this doc into a page.
```

`uv run scripts/record-ten-lines.py` printed `0.1.0-alpha.1`, the HTML below and stamp `6157c8564d83395ec3b4d41b1d1193f0d920132ef77bc1689232fe3b7e04776d`. The five-frame GIF matched the committed recording byte for byte.

```html
<h1>Hello, PortableDoc</h1><p>One npm i and a few lines turn this doc into a page.</p>
```
