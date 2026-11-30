# Spec

```
today (until R4.2)                         after R4.2
Barkpark Elixir block modules ── source     spec/blocks.schema.json here ── source
        │ mix barkpark.portable_doc.gen_spec          │ PR into Barkpark
        ▼                                             ▼
spec/blocks.schema.json here ── copy        Barkpark checks its modules against it
```

PortableDoc is a JSON document: an ordered list of blocks, each with a type from the closed set in `spec/blocks.schema.json` `definitions.blocks`. Every block belongs to one composition tier: `element` (a leaf), `widget` (composes elements into one unit) or `section` (owns the layout of its children). A doc type can declare structure rules per block kind: presence, cardinality and position.

A callout's content is its own first paragraph, its slots.body is the blocks after that paragraph, and neither field is a copy of the other. A callout's body holds any block a document may hold. The one depth limit every document has applies to it too. A callout with empty `content` and a body is allowed: an empty first line is not a missing one. Readers show the content, then every block of the body, in that order ([0014](docs/decisions/0014-callout-content-and-body.md)).

An importer nests blocks as deep as that one depth limit, one source level to one block level, and keeps every word nested deeper as text in the deepest block it keeps, with a notice that names that block.

What is here:

| Path | What |
|---|---|
| `spec/blocks.schema.json` | The block types, their fields and tiers, as JSON Schema; `definitions.constraints` holds the structure vocabulary: presence, cardinality, position |
| `goldens/` | Input docs and the exact output each renderer must give; `goldens/stamp.json` stamps them with the render version, CSS hash and gettext hash |
| `goldens/ops/` | The 9 edit verbs, as fixtures every editor and Barkpark's `Patch` must agree on |
| `SOURCE.json` | The Barkpark commit these files were copied from, and the hash of each file |

Stored docs say `"format": "portableDoc"`, and that never changes (Z6).
