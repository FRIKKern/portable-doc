# Notes vault example

Turn a folder of Obsidian-style Markdown notes into checked docs and one e-book. The sample
[`vault/`](vault/welcome.md) holds four notes with front matter tags, `[[wikilinks]]` with
words (`[[Setup|setting it up]]`) and headings (`[[Setup#Install]]`), one picture, and one
dead link on purpose: `[[Glosary]]`.

```sh
npm start   # writes docs/ and vault.epub here
```

Each step is one portable-doc command, run in order by [`src/vault.mjs`](src/vault.mjs):

1. `import vault/ -o docs/` makes each note a doc. Its front matter's `title:` becomes the doc's
   title and its `tags:` go under `meta`; each `[[wikilink]]` stays a wikilink.
2. The files beside the notes (here `img/map.svg`) are copied to the same place under `docs/`, so
   a relative address still finds them. A Markdown image imports as a link to its file; a
   paragraph that is only such a link becomes an image block, so the book shows the picture.
3. `links --check docs/` resolves each `[[note]]` by title or file name and each `[[note#heading]]`
   by the heading's anchor, case ignored. It prints the dead one with the nearest title:
   `docs/welcome.json: missing [[Glosary]] at /blocks/3; did you mean [[Glossary]]?`
4. `images --check docs/` looks up each image block's file.
5. `book docs/ -o vault.epub` writes an EPUB 3 book, one chapter per note, the picture packed in.

The run exits 1 while a link or picture is missing; fix `[[Glosary]]` in
[`vault/welcome.md`](vault/welcome.md) and it exits 0. The book is written either way.
[scripts/example-notes-vault.test.mjs](../../scripts/example-notes-vault.test.mjs) runs it on
the sample vault.
