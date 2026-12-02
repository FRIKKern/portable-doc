# @portable-doc/mcp

```
MCP client ──stdio──► portable-doc-mcp
                        blocks     ─► spec/blocks.schema.json + goldens/blocks/ (read at startup)
                        validate   ─► @portable-doc/validate (packages/validate)
                        lint       ─► lint-options.js (ignore, only, max_words, terms, fix) ─► packages/cli/commands/lint.js, fix: packages/cli/lint-fix.js on a copy ─► { problems } or { doc, fixed, problems, valid }
                        explain    ─► reason codes + paths in plain words (CODES.md)
                        apply_ops  ─► ops/ : Barkpark Patch + editor intents, all or nothing, duplicates judged at the end
                        ids        ─► packages/cli/commands/ids.js fillIds on a copy ─► { doc, added: [{ path, id }] }
                        render     ─► validate, then
                                        html      ─► @portable-doc/react renderPortableDocument ─► { html }
                                                      (BARKPARK_URL set: POST $BARKPARK_URL/v1/plugins/bulldocs/render)
                                        markdown  ─► @portable-doc/text toMarkdown  ─► { markdown }
                                        text      ─► @portable-doc/text toPlainText ─► { text }
                        diff       ─► packages/cli/diff-core.js diffDocs ─► { same, summary, changes }
                        import_markdown ─► @portable-doc/text readMarkdown ─► { doc: { title?, meta?, blocks }, notices }
                        upgrade    ─► @portable-doc/text currentNames ─► { doc, changes, dropped }
                        find       ─► each block's toPlainText ─► { matches: [{ id, type, path, snippet }], more? }
                        section    ─► a top-level heading to the next one of its level or higher ─► { blocks, from, to, next }
                        get        ─► packages/cli/commands/get.js getBlock, then a heading anchor ─► { block, path }
                        links      ─► packages/cli/commands/links.js links ─► { links: [{ href, text, path }] }
                        stats      ─► packages/cli/commands/stats.js stats ─► { blocks, types, words, headings, links, images, minutes }
                        concat     ─► concat.js: blocks in order, repeated ids renamed, own #links follow ─► { doc, renamed, relinked }
                        images     ─► images.js ─► packages/cli/commands/images.js images + lint's alt rules ─► { images: [{ path, type, src, alt, width, height, problems }] }
                        toc        ─► toc.js ─► packages/cli/commands/toc.js writeToc on a copy ─► { doc, changed, path, toc }
                        relink     ─► relink.js ─► packages/cli/commands/relink.js moved on a copy ─► { doc, moved: [{ path, from, to }] }
```

| Tool | Takes | Gives |
|---|---|---|
| `validate` | `doc`, optional `explain` (a boolean) | `{ ok }` or `{ ok: false, errors: [{ code, path, message }] }`, at most `MAX_ERRORS` (1,000) errors, with `more` counting any left out; with `explain: true` a refused doc also gets `explanations`, the `explain` reply, in the same call |
| `lint` | `doc`, optional `ignore` or `only` (rule names), optional `max_words` (a whole number from 20, default 150), optional `terms` (the team's words, `{ "e-mail": "email" }`), optional `fix` (`true` or `false`, default `false`) | `{ problems: [{ rule, path, message }] }`, the list `portable-doc lint --json` prints for one doc: what the schema accepts but readers suffer from, nested blocks too, `heading-jump` (h2 then h4), `image-alt` (an image with no alt text), `link-words` (a link with no words), `empty-paragraph`, `duplicate-anchor` (two headings with the same anchor), `bare-url` (a link whose words are its address), `long-paragraph` (a paragraph of more than `max_words` words), `alt-filename` (alt text that is a file name, such as `IMG_1234.jpg`), `link-vague` (a link whose words say nothing of where it goes, such as `click here` or `les mer`), `table-head` (a table of more than one row with no head row) `alt-long` (alt text of more than 150 characters) and `terms` (a key of `terms` used as a whole word, case and all, outside code, maths and addresses, as `portable-doc.json`'s `lint.terms` sets for the CLI); `ignore` leaves the rules it names out and `max_words` sets the long-paragraph limit, as `portable-doc lint --ignore` and `--max-words` do; an unknown rule in `ignore` is `InvalidParams` naming the rules and the closest one, and so is a `max_words` that is not a whole number from 20; `path` is the JSON pointer of the block, so each is fixed with one `apply_ops` edit there; a clean doc gives `{ problems: [] }`; `only` keeps just the rules it names, as `portable-doc lint --only` does, and `only` with `ignore` is `InvalidParams`. `fix: true` fixes what needs no new words on a copy, as `portable-doc lint --fix` does: a heading that jumps a level is lowered with the headings under it an empty paragraph is removed and a key of `terms` gets its word, the marks on it kept, except for the rules left out; it gives `{ doc, fixed: [{ rule, path, before, after }], problems, valid: true }`, `doc` the fixed doc, one `fixed` row per fix (`heading-jump` with `before` `h4` and `after` `h3`; `terms` with `before` `e-mail` and `after` `email`; `empty-paragraph` with `before` `empty paragraph` and `after` `null`), `path` in the doc as sent, and `problems` what is left in the fixed doc, so an agent fixes heading jumps and empty paragraphs in one call; a fixed doc the validator would refuse is not given: the doc comes back as sent with `fixed: []`, `valid: false`, a `reason` and the validator's `errors`; a `doc` that is not a doc is `InvalidParams` |
| `explain` | `errors` (at most `MAX_ERRORS`), optional `doc` | `{ explanations: [{ code, path, where, under, text }] }`; with the doc, `under` is the plain text of the nearest top-level heading at or before the error's top-level block (else `null`, as it is with no doc), and an `unknown_block_type` text names the nearest real type (`Did you mean paragraph?`): the same name in other case, else the closest within 2 edits; a `missing_required_field` at a block's `/type` names the one type whose fields hold all the block's keys with the fewest extra (`Did you mean type "image"?` for `src` and `alt`), and nothing on no fit or a tie; a `duplicate_block_id` also gets `first`, the JSON pointer of the earlier block with that id, its text ending `The first block with this id is at block 1 (paragraph, id "a").`, so the right one is renamed (`null` with no doc) |
| `apply_ops` | `doc`, `ops` (≤ 100), `diff` (optional, default `false`) | `{ ok: true, doc, check }`, `check` being the `validate` reply for the edited doc (`{ ok: true }`, or `{ ok: false, errors }` when an edit left it broken, such as a heading at level 9; the edit still stands), or a tool error `{ ok: false, index, error }`. With `diff: true` it adds `changes` and `summary`, what `diff` gives between the doc sent and the doc returned; a refused batch has none |
| `ids` | `doc` | `{ doc, added: [{ path, id }] }`, the doc as `portable-doc ids` writes it: every block without an id gets a unique one, nested blocks too, a heading a slug of its text (`setup`, `setup-2`), any other block its type and a number (`list-1`); ids already set are kept, and `added` lists each new id with its block's path. The doc sent is not changed. Call it before `apply_ops` on a doc whose blocks have no ids |
| `render` | `doc`, optional `format`: `html` (default), `markdown`, `text`, `slack`, `discord`, `email`; optional `mode` for `markdown` only: `readable` (default), `round-trip`; optional `standalone` for `html` only (default `false`); optional `width` for `text` only, a whole number from 20 to 1000; optional `links`, readable mode only: `inline` (default) or `reference` for `markdown`, `inline` or `notes` for `text`; optional `heading_offset` for `markdown` readable only, a whole number from 0 to 5; optional `callouts` for `markdown` readable only: `label` (default), `github`, `mkdocs` or `docusaurus`; optional `section`, a heading's id, anchor (`install` or `#install`) or JSON pointer; optional `omit_types` for `markdown` and `text` readable only, a list of block types | `{ html }`, `{ markdown }` or `{ text }`; `slack` and `discord` give `{ messages }`, chat messages each under the platform's limit (4000, 2000), split between blocks and never inside a code fence, as `toChatMessages(doc, { flavor })` writes them; `email` gives `{ html, text, subject }`, an email ready to send, always locally: `html` the body styled inline for mail apps, `toEmailHtml(doc)` as `portable-doc render --format email` writes it, `text` the plain-text part, `toPlainText(doc, { width: 72, links: 'notes' })`, and `subject` the doc's `title`, else its first heading's text, else `PortableDoc`, as `examples/email` picks it; `email` takes `section`, and `standalone`, `links` or `heading_offset` with it is `InvalidParams` naming the format each applies to; `round-trip` gives `{ markdown, lost }`, Markdown that `fromMarkdown` reads back; `standalone: true` gives `{ html }` as one whole page that opens offline, the page `portable-doc render --standalone` writes, titled by the doc's `title`, else its `meta.title`, else `PortableDoc`, with `lang` and `dir` on `<html>` from its `meta` as the CLI reads them (`lang="en"` when it has none) (from the reader's html too when `BARKPARK_URL` is set; an unbuilt stylesheet is a tool error naming `npm run react:build`); `width` wraps `{ text }` at that many cells, as `toPlainText(doc, { width })` does, such as 72 for an email; `links` and `heading_offset` are what `toMarkdown(doc, { links: 'reference', headingOffset })` and `toPlainText(doc, { links: 'notes' })` take: reference links with their addresses under the Markdown, a numbered note per address under the text, headings moved down that many levels (`1` turns `#` into `##`); `callouts` is what `toMarkdown(doc, { callouts })` takes: GitHub alerts, MkDocs Material admonitions with `=== "Label"` tabs, or Docusaurus `:::type[Title]` admonitions with `<Tabs>`; `section` renders only that heading and the blocks under it, as the `section` tool cuts them, in every format and through the reader too, the doc cut before it is sent, and one that names no heading is `InvalidParams` worded as the `section` tool's; `omit_types` leaves blocks of those types out at any depth, as `toMarkdown(doc, { omitTypes: ['code'] })` does, and an entry that is not a block type is `InvalidParams` naming the closest one; one for the wrong format or with `round-trip` is `InvalidParams` naming it; a broken doc is a tool error `{ error, errors, more }` |
| `diff` | `a`, `b` (two docs), optional `ignore_ids` (default `false`) | `{ same, summary: { added, removed, moved, changed, doc }, changes }`, the changes `portable-doc diff --json` gives: `{ kind, type, id, from, to, fields }` for each added, removed, moved or changed block (and `kind: 'doc'` for the doc's own keys), with field and word changes; same docs give `{ same: true, changes: [] }`; `ignore_ids: true` matches and compares the blocks with every block id left out, nested ones too, as `portable-doc diff --ignore-ids` does, so a doc whose ids were filled again (by `ids`, or imported twice) gives `same: true`, and each change still names its block's `id`, from `a` for a removed block and from `b` for the rest; an `ignore_ids` that is not `true` or `false` is `InvalidParams`, and so is a side that is not a doc |
| `blocks` | optional `type` (a block type or alias) | no `type`: `{ blocks: [{ type, description }], aliases: [{ type, aliasOf, sets }] }`, the description being the tier and the type's own fields (the spec has no prose); with one: `{ type, aliasOf?, sets?, tier, fields: [{ name, type, required, enum?, minimum?, maximum?, description? }], example }`, `aliasOf` and `sets` only for an alias (`h2` gives `aliasOf: 'heading'`, `sets: { level: 2 }`), `example` the golden input or `null` |
| `outline` | `doc` | `{ headings: [{ level, text, path, id }] }`, the list `portable-doc outline --json` prints: every heading, nested ones too (in a section, a callout's body, a tab), in document order, `level` 1 to 6, `text` its plain text, `path` its JSON pointer and `id` its block id or `null`, so an agent finds the section to read with `section` or edit with `apply_ops` without reading the whole doc; a doc without headings gives `{ headings: [] }`; a `doc` that is not a doc is `InvalidParams` |
| `import_markdown` | `markdown` (a string) | `{ doc: { title?, meta?, blocks }, notices }`, the same import as `portable-doc import`: a doc `validate` accepts, its title and meta from plain front matter, and one notice `{ code, path, line, lines?, fix? }` for each thing the import kept or changed (such as `fence_not_json` for a `portabledoc` fence that is not JSON); a `markdown` that is not a string is `InvalidParams` |
| `upgrade` | `doc` | `{ doc, changes, dropped }`, as `portable-doc upgrade` writes it: the doc with each field stored under an old name (a heading's `text`, a code block's `code`, ...) moved to its current name, `changes` `[{ path, from, to }]` for each object whose keys moved, as `portable-doc upgrade --json` lists them, and `dropped` `[{ path, name, field }]` for each value that lost to the current name; a doc with no old names gives `changes: []` and the doc as it was; a `doc` that is not a doc is `InvalidParams` |
| `find` | `doc`, `text` (the words) | `{ matches: [{ id, type, path, snippet }] }`: each block, nested ones too (in a list item, a section, a callout's body), whose plain text holds `text`, case-insensitive, with any run of whitespace as one space, and with accents, letters like `æ`, `ø`, `ß` and `ł`, curly quotes and dashes read as plain ones (`cafe` finds `Café`, `blabaer` finds `Blåbær`, `strasse` finds `Straße`, `don't` finds `don’t`), in document order, a block that holds others before them; `id` is the block's id or `null`, `path` its JSON pointer, `snippet` up to 80 characters of its own text around the first hit, never cutting an emoji; at most 100 matches, with `more` counting the rest; an empty or blank `text` is `InvalidParams` |
| `section` | `doc`, `id` (a top-level heading's id, its JSON pointer `/blocks/<n>`, or, when no block id equals it, its anchor in a page link such as `install` or `#install`, as `render` with heading ids and `outline --markdown` write it) | `{ blocks, from, to, next }`: the heading and each block after it up to the next heading of the same or a higher level (`h1` to `h6` count by their level), `from` the heading's top-level index and `to` the index after the last block, as `slice` takes them, so a doc too big for one reply is read a section at a time; `next` the id of the heading that follows (its `/blocks/<n>` when it has none), or `null` at the end of the doc; `headings` each heading inside it after its own, nested ones too, as `outline` lists them (`{ level, text, path, id }`, `path` a pointer into the doc), so a subsection is read next by its `path`, `[]` when there is none; an `id` that names no top-level heading (a paragraph, a nested heading, a pointer past the end) is `InvalidParams` naming it |
| `get` | `doc`, `key` (a block's JSON pointer such as `/blocks/3/blocks/1`, as `find`, `outline` and `links` give it, else a block id, else a heading's anchor in a page link such as `install` or `#install`) | `{ block, path }`: the one block, nested ones too (in a section, a callout's body, a tab), as the doc holds it, and its JSON pointer, what `portable-doc get` prints, so an agent reads the block a path names without fetching the whole doc again; a `key` that names no block is `InvalidParams`, with `Did you mean` the closest path, id or anchor within two edits; a `doc` that is not a doc is `InvalidParams` |
| `links` | `doc`, `by_address` (optional, default `false`) | `{ links: [{ href, text, path }] }`, the list `portable-doc links --json` prints: every address in the doc, nested blocks too, in document order, from inline links (a link mark or a link node) and the `href`, `src`, `poster` and `url` of blocks such as an image or a card's action; `text` is its words (the link text, an image's `alt`, an action's `label`) and `path` the JSON pointer of the block that holds it, such as `/blocks/2/slots/action/0`, so a dead or unsafe link is fixed with one `apply_ops` edit to that block; a wikilink is listed as `{ href: '[[target]]', text, path, kind: 'wikilink', target }`; a doc without links gives `{ links: [] }`; `by_address: true` gives `{ addresses: [{ href, count, paths }] }` instead, each distinct address once, most used first (ties: first seen), as `portable-doc links --by-address` groups them, `paths` the JSON pointers using it, so each address is checked once; a `by_address` that is not `true` or `false` is `InvalidParams`; a `doc` that is not a doc is `InvalidParams` |
| `stats` | `doc`, `sections` (optional, default `false`), `readability` (optional, default `false`) | `{ blocks, types, words, headings, links, images, minutes }`, what `portable-doc stats --json` prints for one doc without its `file`: `blocks` every block, nested ones too (in a section, a callout's body, a tab), `types` the count of each block type sorted by name, `words` the words in its plain text, `headings`, `links` and `images` their counts, and `minutes` a reading time at 230 words a minute, rounded up, so an agent knows how big a doc is before it edits or summarises it; a doc with no blocks gives zeros; with `sections: true` it also gives `sections: [{ heading, id, path, words, minutes, blocks }]`, one per top-level section in document order as `portable-doc stats --sections` counts them, `heading` its plain text (`null` for the blocks before the first heading), `id` the heading's block id or `null`, and `path` its JSON pointer, which `section` takes as it is, so an agent sees which parts of a long doc are big and reads only those; with `readability: true` the doc, and with `sections: true` each section, also gets `readability: { sentences, averageWords, longest: { words, path }, score, scale }`, the numbers `portable-doc stats --readability` prints for its prose (code, tables, terminals and headings left out): `longest.path` the JSON pointer of the block holding the longest sentence, which `get` and `apply_ops` take, `scale` `'flesch'` (higher is easier) for an English `meta.lang` or none and `'lix'` (lower is easier) for any other, and `score` and `longest.path` `null` with no sentence, so an agent asked to make a doc easier to read measures it before and after; a `sections` or `readability` that is not `true` or `false`, or a `doc` that is not a doc, is `InvalidParams` |
| `concat` | `docs` (2 to 20 docs) | `{ doc, renamed: [{ from, to, path }], relinked: [{ from, to, path }] }`: one doc with every doc's blocks in order, copied, and the first doc's `title` and `meta` kept; each block id, nested blocks too (in a list item, a slot, a section), that an earlier block already uses becomes `id-2`, `id-3` and so on, the first not used anywhere in the doc, so the result passes `validate` where an `append-block` of a copied block would fail with `duplicate_block_id`; `renamed` lists each one, `path` the JSON pointer of its new id; a doc's own `#id` links to a block of its renamed (link marks, link nodes, action hrefs) become `#id-2` and are listed in `relinked`, `path` the JSON pointer of the link's block, while other docs' links are left as they were; fewer than 2 or more than 20 docs is `InvalidParams`, and so is a `docs` entry that is not a doc, naming its index |
| `images` | `doc` | `{ images: [{ path, type, src, alt, width, height, problems }] }`, the rows `portable-doc images --json` prints for one doc without their `file`, each with what a reader would miss: every `image`, `figure` with a `src` and `field-image`, nested blocks too (a figure's image, a section, a callout's body), in document order; `path` the block's JSON pointer (`/blocks/3/child` for a figure's image), `alt` its alt text (a figure's `alt` or `caption`, a field-image's `label`), `width` and `height` as the block sets them, else `null`; `problems` lists `no-alt`, `alt-filename` (alt text that is a file name, such as `IMG_1.jpg`, as `lint` judges it), `alt-long` (more than 150 characters), `no-size` (an `image` with no `width` or no `height`, so the page jumps as it loads) and `unsafe-src` (a `src` that is not `http`, `https`, a relative path or `data:image`, such as `javascript:` or `//host`), `[]` when there is nothing to fix, so an agent fixes each with one `apply_ops` edit to the block at its `path`; a doc without images gives `{ images: [] }`, and a `doc` that is not a doc is `InvalidParams` |
| `toc` | `doc`, optional `depth` (a whole number from 1 to 6), optional `numbered` (default `false`), optional `insert` (default `false`) | `{ doc, changed, path, toc }`, the doc `portable-doc toc` prints, on a copy: the first `toc` block's `items` (nested ones too) become every heading, nested ones too, each `{ text, level, anchor }`, the anchor the heading's `id` or the slug `render` with heading ids gives it; `changed` is `false` when the block was already current, what `portable-doc toc --check` judges; `path` is the block's JSON pointer and `toc` the block; `depth` and `numbered: true` set its `depth` and `numbered`, as `--depth` and `--numbered` do; a doc with no `toc` block is `InvalidParams` saying to add one, and `insert: true` adds one after its first top-level heading, or at the top, as the CLI does; a doc the new toc leaves invalid is a tool error `{ error, errors, more }`; a `doc` that is not a doc is `InvalidParams` |
| `relink` | `doc`, `from`, `to` (addresses), optional `prefix` (default `false`) | `{ doc, moved: [{ path, from, to }] }`, as `portable-doc relink --write` rewrites a file and `--json` lists it, on a copy: each address equal to `from`, or `from#fragment` (the fragment kept), in the places `links` reads (link marks, link nodes, and the `href`, `src`, `poster` and `url` of blocks, nested ones too) becomes `to`, ids and words untouched; `moved` lists each place, `path` the block's JSON pointer, the rows `relink --json` prints without their `file`; `prefix: true` moves every address under `from` to under `to`, as `--prefix` does, each prefix ending with `/` or a whole scheme and host; nothing to move gives `moved: []`; a `to` a reader would not follow (`javascript:`, `//host`, empty) is `InvalidParams`, and so is a `doc` that is not a doc |

Every tool declares the MCP annotations `readOnlyHint: true` and `idempotentHint: true`: nothing is stored, and the same arguments give the same answer. Only `render` sets `openWorldHint: true`, because with `BARKPARK_URL` set its `html` format posts the doc to Barkpark; the others set it to `false`.

Bad arguments are `InvalidParams` (-32602), and so are an unknown `format` or block `type`, and `tools/call` params that are not `{ name, arguments: {…} }`; `apply_ops`, `render` and `diff` need a blocks array (`{ blocks: [...] }` or `[...]`), while `validate` accepts any JSON value and returns validator diagnostics for invalid shapes. A refused op, a doc that does not validate and a failed render are tool results with `isError`.

An `apply_ops` refusal's `error` is `{ code, target, op }`, `index` the op refused:

| `code` | When |
|---|---|
| `invalid_op` | the op is not a known shape; `error` is `{ code, op }`, `op` the op as sent |
| `block_not_found` | an id or anchor the op needs is not in the doc |
| `duplicate_id` | an id would appear twice, judged after the whole batch; a table edit on a doc that already repeats an id gives `{ code, target }` |
| `type_mismatch` | a `patch-block` type differs from the target's, or a card or table edit hits another type |
| `locked_block` | a `remove-block`, `move-block` or `replace-block` targets a locked block, at any depth, or any op would shift a locked top-level block to another index; `patch-block` still edits a locked block, but drops `locked` and `role` from its patch, so the block keeps its own |
| `constraint` | the op would break a structural rule, such as a figure's direct child |
| `table_normalization_would_change_authored_data` | a table edit on a doc whose authored data Barkpark's normalizer would rewrite; `error` is `{ code }` |

A table edit (`patch-table-cells`, `patch-table-structure`) sends the table's current `shape`; no tool returns it, so build it from the table block. For this table:

```json
{ "type": "table", "id": "t1",
  "head": [[{ "type": "text", "value": "Name" }], [{ "type": "text", "value": "Age" }]],
  "rows": [[[{ "type": "text", "value": "Ada" }], [{ "type": "text", "value": "36" }]]] }
```

the shape is:

```json
{ "v": 1,
  "head": { "state": "row", "row": { "kind": "array", "cells": ["inline-array", "inline-array"] } },
  "rows": [{ "kind": "array", "cells": ["inline-array", "inline-array"] }] }
```

- `head.state` is `absent` (no `head` key), `null` (`head: null`), `empty` (`head: []`) or `row`; only `row` carries `row`.
- A row's `kind` is `array` (the row is a list of cells) or `cells-map` (an object with a `cells` list); `head` is always `array`.
- A cell is `inline-array` (a list of inline nodes) or `content-map` (an object with `content`), one per cell, in order.

Indexes count from 0: a cell's `row` and `column`, and the `:N` of `remove-row:N` and the other indexed actions. `row` counts body rows only; the head row is `area: "head"`, `row: 0`.

`set-link { id, from, to }` points every address equal to `from` in the block with that `id` at `to`: its link marks and link nodes, an action's `href`, an image's `src`, and those of the blocks inside it, as the `links` tool lists them. So a dead address `links` found is fixed with one op, without rebuilding the block's inline JSON; the edit lands as one `replace-block` of the rewritten block. A block with no link to `from` is `invalid_op`, and so is a `from` or `to` that is not a string; an unknown `id` is `block_not_found`, a repeated one `duplicate_id`.

`set-text { id, text }` replaces the words of the heading, paragraph, quote or pullquote with that `id` with one plain text node, `[{ "type": "text", "value": text }]`, as a `patch-block` of its `content`, so its id, level, tone and other fields stay. So rewording a block needs no inline JSON. Another block type is `type_mismatch`, an unknown `id` `block_not_found`, a repeated one `duplicate_id`, and a `text` that is not a string `invalid_op`.

Two ops succeed with the doc unchanged: `remove-block` on an unknown id, and `move-block` on an id that is not a top-level block (nested or unknown), since it moves top-level blocks only.

Every answer is JSON in `content[0].text`, because many clients read only `content`. `structuredContent` repeats it when both copies fit in one reply. A reply stays under 10 MiB − 256 KiB on the wire, inside the 10 MiB an MCP stdio client reads per message. An answer too big to send twice comes as compact JSON text alone, with no `structuredContent`. One too big to send once is a tool error that gives its size.

Other limits: 16 MiB per message in, 200,000 JSON values per call, a doc no deeper than `MAX_VALUE_DEPTH` (1,000 JSON levels) for `apply_ops`, `render` and `diff`, so the arguments that wrap it may nest 1,001 levels of arrays and objects (`validate` takes any depth and answers `too_deep`). A call with a table edit also counts the JSON inside strings that start with `[` or `{`, where Barkpark's normalizer puts it when it decodes the string: a list in the string's place, a map one level down, wrapped in a list. An `explain` location is at most 1,000 characters: a deep path keeps its innermost steps, and long keys, types and ids are cut at 100.

## Prompts

A client that lists prompts shows eight, each one user message. The first two walk the model through the safe path: draft in Markdown, `import_markdown`, `validate`, `explain` on errors, `apply_ops` by block id, `render` to show it. `fix_doc` starts from a doc that fails: `upgrade` old field names, `validate`, `explain` the errors, `find` a block by its words, `apply_ops` by id with `diff: true` to show what changed, `validate` until `{ ok: true }`, `render` markdown. `review_doc` reviews a doc: `validate`, `lint` and list each problem, `links` and name dead or unsafe addresses, `stats` with `readability: true` for size, reading time and how hard it is to read, then `apply_ops` edits by id with `diff: true`, shown to the person before they land. `make_accessible` makes a doc work for screen readers: `lint` with `fix: true`, `ids`, `images` and `lint` again, then `apply_ops` edits by id with `diff: true`: alt text written from the words around each image (or `alt: ""` for one that only decorates, named for a person to confirm), link words that say where they go (a `patch-block` of the block's content, since `set-text` would drop the link), a head row for each table; `stats` with `readability: true` until no sentence runs over 35 words, `validate`, and a closing list of what changed and what needs a person.

| Prompt | Takes | Gives |
|---|---|---|
| `write_doc` | `topic` | the steps, to write a doc about the topic |
| `draft_from_markdown` | `markdown` | the steps, with the Markdown as the draft |
| `fix_doc` | `doc` | the repair steps, with the doc's JSON text |
| `review_doc` | `doc` | the review steps, with the doc's JSON text |
| `translate_doc` | `doc`, `language` | `ids`, `section` a part at a time, `apply_ops` with `set-text` per block, `validate`, `render` markdown |
| `summarize_doc` | `doc`, `length` (optional words, default 100) | `stats`, `outline`, then `section` per top-level heading, a summary of about that length and a one-line excerpt |
| `edit_section` | `doc`, `section` (a heading id or anchor such as `#install`), `request` | `section` to read only that part, `apply_ops` by id (`set-text`, `add-item`) with `diff: true` shown to the person, `validate`, `render` markdown of that section |
| `make_accessible` | `doc`, `lang` (optional, the language new words are in; default the doc's own) | the accessibility steps, with the doc's JSON text |

A missing or blank argument, or an unknown prompt, is `InvalidParams` naming it. The prompts name only tools in this server; `prompts.test.mjs` checks each against `TOOLS`.

## Resources

A client that lists resources can attach the rules to a chat without a tool call. Each is JSON.

| Resource | Gives |
|---|---|
| `portable-doc://codes` | `{ codes: [{ code, refusedWhen }] }`, the reason codes table from `CODES.md` |
| `portable-doc://schema` | the draft-07 JSON Schema for a whole doc, as `portable-doc schema` prints it, to attach or to constrain a model's output |
| `portable-doc://templates/<name>` | the starter doc `portable-doc new --template <name>` writes, titled `Untitled`: `guide`, `changelog` or `meeting`, a shaped start to fill |
| `portable-doc://blocks/<type>` | the `blocks` tool's answer for that type: `{ type, tier, fields, example, markdown, text }`, with the example as `toMarkdown` and `toPlainText` write it, or `null` when the type has no example |

The list has one `blocks/<type>` per block type; an alias such as `h2` reads too. An unknown uri is `InvalidParams` naming it.

## Run

```sh
npm ci && npm run react:build && node packages/mcp/bin/portable-doc-mcp.mjs
```

The server takes no arguments: `--help` (or `-h`) prints the usage, tools and env vars, `--version` (or `-v`) prints the package version, `--config claude`, `--config cursor` or `--config vscode` prints the JSON to paste into that client to add the server (below), and any other argument exits 2.

No server and no env needed: every tool runs locally. Local html is `renderPortableDocument`'s inner HTML with the field and embed emitters loaded, without the `.bp-paper-surface` wrapper `<PortableDoc>` adds, so it matches Barkpark's reader byte for byte on every block golden; skin it with `paper-surface.css`, the `@portable-doc/react/paper-surface.css` export (`import '@portable-doc/react/paper-surface.css'`, built into `packages/react/dist`). It loads `packages/react/dist` on the first html render, so the other tools work unbuilt and an unbuilt html render says what to run. `blocks` reads the synced spec and goldens from the checkout and names a missing file in plain words. Every local render validates first, as Barkpark does.

A stdio MCP client starts it the same way. `node packages/mcp/bin/portable-doc-mcp.mjs --config claude` prints this entry with the bin's absolute path and names the client's config file on stderr; `cursor` prints the same `mcpServers` block, and `vscode` the `servers` block, with `"type": "stdio"`, that VS Code's `mcp.json` reads. By hand, run the client from the checkout root, or make the path absolute; leave `env` out to render locally:

```json
{
  "mcpServers": {
    "portable-doc": {
      "command": "node",
      "args": ["packages/mcp/bin/portable-doc-mcp.mjs"],
      "env": {
        "BARKPARK_URL": "https://barkpark.example",
        "BARKPARK_TOKEN": "<ingest token>"
      }
    }
  }
}
```

Set `BARKPARK_URL` to send `format: html` to Barkpark's reader instead (`markdown` and `text` stay local). The reader takes at most 2 MiB (`MAX_BODY_BYTES`), so a remote render refuses a doc over 2 MiB as JSON before it sends anything; `markdown`, `text` and local html have no such cap:

```sh
BARKPARK_URL=https://barkpark.example BARKPARK_TOKEN=<ingest token> node packages/mcp/bin/portable-doc-mcp.mjs
```

`BARKPARK_TOKEN` is the instance ingest token or an admin API token; it goes only into the render request's `Authorization` header and must be printable ASCII with no spaces. The token is never echoed in an error. The URL appears only when a request fails (`the reader at <url> failed: …`), as origin, path and the render route, with query and hash dropped; a `BARKPARK_URL` carrying a user or password is refused before any request. Barkpark validates before it renders (a broken doc comes back as its 422 with every violation) and stores nothing. It meters the route per token like its other POSTs; a 429 comes back as a tool error carrying Barkpark's retry hint.

`BARKPARK_TIMEOUT_MS` (a whole number from 1 to 60000, default 10000) bounds a remote render. At startup the server names on stderr, one line each, a timeout it ignores, a `BARKPARK_URL` it refuses, and a `BARKPARK_URL` set with `BARKPARK_TOKEN` missing or not printable ASCII (the token itself is never echoed). Only `render` with `BARKPARK_URL` touches the network.

## Prove it

| What | Command |
|---|---|
| Ops goldens, server, local render and `blocks`, explain, transcript, 5,000 recorded answers each from `patch.ex`, its batch fold, the intents and the normalizer, and the nine batch duplicate vectors | `npm run check` |
| The SDK client runs the tools on one doc: one render through the reader, two local Markdown renders (step 6, and step 8 as round-trip with what it lost) and a `blocks` lookup (step 7) | `node packages/mcp/transcript.mjs` → [`TRANSCRIPT.md`](TRANSCRIPT.md) |
| Steps 0–5 against a real Barkpark (one render call); [`LIVE.md`](LIVE.md) was recorded 2026-11-02, before the `blocks` tool, the local Markdown render (step 6), the block lookup (step 7) and the round-trip Markdown render (step 8), so rerun this with a live token to bring it level with `TRANSCRIPT.md` | `BARKPARK_URL=… BARKPARK_TOKEN=… node packages/mcp/transcript.mjs --live` → [`LIVE.md`](LIVE.md) |
| The six Patch ops against Barkpark's own Elixir | `node packages/mcp/differential.mjs ../barkpark 20000` |
| Re-record the answers `npm run check` replays | `node packages/mcp/differential.mjs ../barkpark 5000 11 packages/mcp/test/patch-elixir.json` |
| Batches against `Patch.apply_patches`: duplicates judged at the end ([0007](../../docs/decisions/0007-batch-duplicates.md)) | `node packages/mcp/differential.mjs ../barkpark 20000 1 --batch` |
| Re-record the batch answers | `node packages/mcp/differential.mjs ../barkpark 5000 11 packages/mcp/test/batch-elixir.json --batch` |
| Re-record the nine batch duplicate vectors (`test/batch-vectors.json`, full answers, for a second fold) | `node packages/mcp/vectors.mjs ../barkpark` |
| The three editor intents against `BlockOps.lower_editor_op` (needs a compiled `../barkpark/api`) | `node packages/mcp/differential.mjs ../barkpark 20000 1 --intents` |
| Re-record the intent answers | `node packages/mcp/differential.mjs ../barkpark 5000 11 packages/mcp/test/intents-elixir.json --intents` |
| `normalize_render_shapes` and the table preflight on random shapes | `node packages/mcp/differential.mjs ../barkpark 20000 1 --normalize` |
| Re-record the normalizer answers | `node packages/mcp/differential.mjs ../barkpark 5000 11 packages/mcp/test/normalize-elixir.json --normalize` |

Why it looks like this: [0006](../../docs/decisions/0006-mcp.md).
