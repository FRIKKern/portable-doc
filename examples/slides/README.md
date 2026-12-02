# Slides example

Present a doc without copying it into slide software. Each top-level heading starts a slide that
holds it and the blocks under it; blocks before the first heading make a title slide.

```sh
npm start -- talk.json   # writes talk.html beside it
```

`talk.html` is one file: the paper-surface CSS and a small script are inline, so it works offline.
Arrow keys, space and Page Up/Down move, Home and End jump; the slide number sits in the URL hash
(`talk.html#3`), so a link opens that slide. Printing gives one slide per page.

The deck is the CLI's own: `portable-doc render talk.json --format slides -o talk.html` writes the
same file. [`src/deck.mjs`](src/deck.mjs) runs `deck(doc)` from `@portable-doc/cli/slides`, which
returns `{ slides, overflow, html }`; a slide over 150 words is named on stderr and kept whole.
[scripts/example-slides.test.mjs](../../scripts/example-slides.test.mjs) runs it on
[`talk.json`](talk.json).
