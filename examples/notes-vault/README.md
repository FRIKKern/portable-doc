# Notes vault example

Turn a folder of Obsidian-style Markdown notes into checked, linked docs and one e-book. The
[sample vault](vault/) has four notes with front matter tags, `[[wikilinks]]` with aliases and
`#headings`, one image, and one dead link on purpose.

```sh
npm run react:build   # once, at the repo root: book renders with it
npm start             # vault/ -> docs/*.json, the dead link named, then vault.epub
```

Each step is one `portable-doc` command:

1. `import vault/ -o docs/` writes a doc per note. Front matter `title:` is the doc's title and
   `tags: [harbour, start]` its `meta.tags`; `[[Tide tables#Spring tides|spring tides]]` stays a
   wikilink. The script then copies `vault/attachments/` beside the docs.
2. `links --check docs/` resolves each `[[target]]` by a doc's title or file name, and
   `#heading` by its heading. `[[Harbor map]]` names no note, so it is reported:
   `did you mean [[Harbour map]]?`. Run alone in CI, it exits 1 on a dead link.
3. `images --check docs/` finds the map's file.
4. `book docs/ -o vault.epub` makes an EPUB, one chapter per note, the image packed in.

The script is [`src/vault.mjs`](src/vault.mjs): `buildVault(vault, out)` runs the four steps in
memory and writes only under `out`. [scripts/example-notes-vault.test.mjs](../../scripts/example-notes-vault.test.mjs)
runs it in a temp folder.
