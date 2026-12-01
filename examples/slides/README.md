# Slides example

Present a doc without copying it into slide software. Each top-level heading starts a slide that
holds it and the blocks under it; blocks before the first heading make a title slide.

```sh
npm start -- talk.json   # writes talk.html beside it
```

`talk.html` is one file: the paper-surface CSS and a small script are inline, so it works offline.
Arrow keys, space and Page Up/Down move; the slide number sits in the URL hash (`talk.html#3`), so
a link opens that slide. Printing gives one slide per page.

The script is [`src/deck.mjs`](src/deck.mjs): `deck(doc)` returns `{ slides, html }`, each slide
`renderPortableDocument(doc, { section })` for its heading's anchor.
[scripts/example-slides.test.mjs](../../scripts/example-slides.test.mjs) runs it on
[`talk.json`](talk.json).
