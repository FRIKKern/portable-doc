# Slides example

Present a doc without copying it into slide software. Each top-level heading starts a slide that
holds it and the blocks under it; blocks before the first heading make a title slide.

```sh
npm start -- talk.json   # writes talk.html beside it
```

`talk.html` is one file: the paper-surface CSS and a small script are inline, so it works offline.
Previous and Next buttons, arrow keys, space and Page Up/Down move; the slide number sits in the URL
hash (`talk.html#3`), so a link opens that slide, and a heading's id (`talk.html#how`) opens the slide
holding it. Printing gives one slide per page.

The deck is the CLI's: `portable-doc render talk.json --format slides -o talk.html` writes the same
page. [`src/deck.mjs`](src/deck.mjs) calls `deck(doc)` from `@portable-doc/cli/slides`, which returns
`{ slides, html }`, each slide its heading and the blocks under it, rendered by `renderPortableDocument`.
[scripts/example-slides.test.mjs](../../scripts/example-slides.test.mjs) runs it on
[`talk.json`](talk.json).
