# Translation example

Hand a doc's words to translators without the JSON. Each `docs/<name>.json` gets a
`docs/<name>.strings.json` catalog: one entry per text a reader sees (title, headings,
paragraphs, list items, alt and caption), keyed by its JSON pointer, with the source words.

```sh
npm run extract     # docs/*.json -> docs/*.strings.json, keeping targets already filled
npm run apply -- nb # docs/*.json + the nb targets -> docs/*.nb.json, checked with validate
```

Translators add a target beside each source, keyed by language:
`"/blocks/0/content/0/value": { "source": "Before you start", "nb": "Før du begynner" }`.
`apply` puts each target at its pointer and sets `meta.lang`; ids and structure stay as they were.
An entry with no target keeps the source words and is listed; one whose source changed since
`extract` is listed too, and left alone.

The script is [`src/catalog.mjs`](src/catalog.mjs): `extract(doc)` and `apply(doc, catalog, lang)`
are the pure parts. [scripts/example-translate.test.mjs](../../scripts/example-translate.test.mjs)
runs both against [the sample](docs/guide.json) and [its filled catalog](docs/guide.strings.json).
