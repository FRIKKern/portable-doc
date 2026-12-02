# Notes vault example

A folder of Obsidian-style Markdown notes becomes checked, linked docs and one e-book, with the
commands a notes user already has: `import`, `links --check`, `images --check` and `book`.

```sh
npm start   # reads vault/, writes docs/ and vault.epub
```

[`vault/`](vault) holds four notes about a garden. Each has front matter (`title:` and a
`tags: [...]` list), [[wikilinks]] with aliases (`[[Soil|good soil]]`) and headings
(`[[Compost#Turning the pile]]`), one image in `attachments/`, and one dead link on purpose:
`[[Mulsh]]` in `garden.md`.

Each step and what it shows:

1. `import vault/ -o docs/` writes one doc per note: the front matter's title is the doc's `title`,
   its tags go under `meta.tags`, and each wikilink stays a wikilink with its target and words.
2. The attachments are copied beside the docs, so `./attachments/beds.svg` still finds its file.
3. `links --check docs/` resolves each `[[target]]` and `[[target#heading]]` by a doc's title or file
   name, and reports the one it cannot: `docs/garden.json: dead [[Mulsh]] ...; did you mean [[Mulch]]?`.
4. `images --check docs/` finds every local image (none missing here).
5. `book docs/ -o vault.epub` writes an EPUB 3 with one chapter per note and the image packed in.

The script is [`src/vault.mjs`](src/vault.mjs): `buildVault({ vault, out, epub })` runs each command
through the CLI's `main()` and returns `{ docs, deadLinks, missingImages, chapters }`.
[scripts/example-notes-vault.test.mjs](../../scripts/example-notes-vault.test.mjs) runs it into a
temporary folder, with no network.
