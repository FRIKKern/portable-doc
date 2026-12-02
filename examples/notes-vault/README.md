# Notes vault example

Turn a folder of Obsidian-style Markdown notes into checked, linked docs and one e-book, with the
`portable-doc` commands alone. [`vault/`](vault/) holds four notes with front matter tags,
`[[wikilinks]]` with aliases and `#headings`, one picture, and one dead link on purpose.

```sh
npm start   # vault/*.md -> docs/*.json, checked, then vault.epub
```

Each step, and what it shows:

1. `import vault -o docs`: one doc per note. `title:` becomes the doc's title, `tags: [coffee, beans]`
   its `meta.tags`, and `[[Grinding#Burr grinders|burr grinder]]` stays a wikilink with its alias.
   The `attachments/` folder is copied beside the docs.
2. `links --check docs`: every `[[target]]` must name a doc by title or file name, and every
   `#heading` an anchor in it. The dead one in `Beans.md` is reported with the nearest title:
   `missing [[Grindng]] …; did you mean [[Grinding]]?`, exit 1.
3. `images --check docs`: the picture's file is there, exit 0.
4. `book docs -o vault.epub`: one chapter per note in file-name order, a contents list from the
   headings, the picture packed in.

The script is [`src/vault.mjs`](src/vault.mjs): `vault({ notes, out })` runs the four commands through
`@portable-doc/cli`'s `main` and returns each one's exit and output.
[scripts/example-notes-vault.test.mjs](../../scripts/example-notes-vault.test.mjs) runs it into a
temporary folder.
