# Reason codes

| Code | Refused when | From | Fixtures | Elixir today (Barkpark `main` afb4063) |
|---|---|---|---|---|
| `not_a_doc` | the doc is neither a blocks array nor an object with a `blocks` array | the doc envelope | 3 | Papers only: `BlockOps.validate_render_shapes/1` → `{:invalid_paper_structure, %{"blocks" => ["must be an array when a Paper declares a block body"]}}` |
| `block_not_object` | a block is not an object | the schema root's `type: object` | 5 | `BlockOps.validate_block_elements/2` → `{:malformed_blocks, %{"blocks" => ["blocks[0] must be an object"]}}` on every write through `Content.Writer`. Descends `blocks`, `children`, `steps`, `tabs`, `columns`; not a figure's `child` |
| `portable_text_block` | an object the schema walk reaches is a Sanity Portable Text block (`_type: "block"` with `children`, `markDefs` or `listItem`) | Barkpark's own check | 7 | Partly: `Content.Validation` finding `:portable_text_not_portabledoc`, on a richText field with `"editor": "blocks"`, top-level blocks only (`richtext_blocks/1` + `Enum.with_index`); an error only on an enforcing dataset, else a warning. Nested blocks, list items, card media and inline content: not refused yet |
| `missing_required_field` | a field the schema lists in `required` is absent: a block's or an inline node's `type` | schema `required` | 3 | Block `type`, blocks fields only: `FieldVocabulary.validate/2` → `{:out_of_vocabulary, "a block without a type"}`. Papers: not refused (renders "invalid block"). Inline `type`: not refused yet |
| `unknown_block_type` | a block's `type` is not in the schema's type enum | schema root `properties.type.enum` | 4 | Papers: advisory only, `AuthoringWall` warning `unknown_block_children`, and only when the block has children. Blocks fields: `FieldVocabulary.validate/2` → `{:out_of_vocabulary, "block type … is not in this field's vocabulary"}` (that vocabulary is narrower than the schema) |
| `wrong_field_type` | a value has the wrong JSON type, or fits no `anyOf` shape | schema `type`, `anyOf` | 5 | Partly. Papers: `validate_render_shapes/1` refuses `list.items` and `table.rows` that are not arrays (`:invalid_paper_structure`). Ops: `Patch` refuses a `patch-block` value it cannot coerce (`{:invalid_op, …}`). Everything else: not refused yet |
| `value_not_allowed` | a value is outside `enum`, `const`, `minimum`, `maximum`, or matches a `not` | schema `enum`, `const`, `minimum`, `maximum`, `pattern`, `not`, `additionalProperties: false` | 5 | Not refused yet. Nearest: a blocks field refuses an integer heading level its styles leave out (`{:out_of_vocabulary, "heading level … is not in this field's vocabulary"}`) |
| `duplicate_block_id` | two blocks in the tree share a non-empty `id`; a whitespace-only `id` such as `" "` counts | Barkpark's own check | 3 | `BlockIds.project_block_ids_safely/1` → `{:duplicate_id, id}` on revision-fenced document ops and contextual history; `Patch` → `{:duplicate_id, id, op}` when an op adds one. A plain write keeps duplicates as they are |
| `too_deep` | the schema walk encounters a cycle, blocks nest more than `MAX_DEPTH` (100) levels, or a value nests more than `MAX_VALUE_DEPTH` (1000) JSON levels from the doc root | a limit of the walk | 1 | Blocks: yes, `Validate` caps block depth at 100 with `too_deep`. Values: yes, `Validate` refuses a value nested more than 1000 JSON levels with `too_deep`; its two cases, at the limit and one past it, are `goldens/limits/value-too-deep.json` |

Fixtures counts the files that expect the code; `mixed-three-codes.json` expects three at once.

## Rules

- `path` is a JSON pointer into the doc: `/blocks/2/level`. Each use of an `id` after the first is its own `duplicate_block_id`, at that later `id`, and its message names the first use: three blocks with id `a` give two errors, at `/blocks/1/id` and `/blocks/2/id`, each saying `id "a" is already used at /blocks/0/id`.
- Every error is found, not just the first, and a result lists up to `MAX_ERRORS` (1000) of them, the first found. With more, `more` says how many were left out: `{ ok: false, errors: [...1000], more: 99000 }`. Without, there is no `more`. `validate` keeps no state between calls and returns a result for any JSON value, BigInt, or cycle. The schema walk reports `too_deep` at each reference back to an ancestor. Siblings can share a value. Cycles in open fields still stop at `MAX_VALUE_DEPTH`. It reads properties, so a getter that throws still throws.
- Value depth counts every array and object from the doc root, which is level 1: a bare blocks array is level 1, `{ "blocks": [...] }` puts the array at level 2. It covers what the schema walk does not reach too (open fields, inline `children`, extra keys), so a valid doc can always be written back as JSON. A value at exactly `MAX_VALUE_DEPTH` passes. Each branch that goes past it gets its own `too_deep`, at its first array or object past the limit, and nothing under that is walked; 100,000 sibling arrays past the limit are 100,000 errors, listed up to `MAX_ERRORS`. A block already `too_deep` by `MAX_DEPTH` is not counted again. The count is `walkDepth`, exported so that the MCP argument limit and the Markdown import's fence count depth the same way.
- The walk reaches only what the schema describes. A value under an open field is not checked, Portable Text included, except for its depth. With a schema in `additionalProperties`, each extra value is checked against it.
- `value_not_allowed` also covers a string that fails `pattern` and each extra key when `additionalProperties` is false.
- A block past `MAX_DEPTH` gets only `too_deep`: nothing in or under it is checked, not even whether it is an object, and its `id` does not count toward duplicates. One exception: a Portable Text block there is `portable_text_block`, because that check runs first, wherever a value is reached.
- A value that fits no `anyOf` shape gets the errors of the first shape whose JSON type it has; with none, `wrong_field_type`.
- A message shows a string value clipped at 100 characters, then `…`, and never cuts an emoji in half, so a 1 MB type or id is not repeated whole. When no `anyOf` shape takes a value, the message names the JSON types the shapes take, in shape order: `no allowed shape takes true; expected integer or string`.
- The schema drives the checks. `compile(schema)` refuses a schema that uses a keyword or type it cannot follow, so a new rule in a synced schema fails `npm run check` instead of passing unchecked.
- Ids: JS counts every block it reaches through `$ref: "#"`, including card, callout, note and stage slots and list item children. Elixir's fence skips those, and also counts steps and tabs row ids. The fixtures stay where both agree.

## Not codes

| Considered | Why not |
|---|---|
| `unknown_field` | Objects are open by default. A closed object reports `value_not_allowed` at each extra key |
| `bad_nesting` | Tiers are classification only (`tiers.ex`: "nothing depends on it yet"); the schema allows any block at every `$ref: "#"` |
| `bad_format_marker` | The schema leaves inline fields and marks unspecified; `"format": "portableDoc"` is a Barkpark field setting, not doc content |
| structure constraints | Need a doc type's declarations (`Constraints.validate/2`), not the doc alone |

## Part 2 brief

Barkpark refuses each `fixtures/broken/*.json` doc with exactly its `expect` codes, one Elixir refusal per row above, and passes `fixtures/valid/` and the pack goldens. Rows marked "not refused" or "partly" are the work.
