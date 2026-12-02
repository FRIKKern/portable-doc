# Slides example

Present a doc without copying it into slide software. Each top-level heading starts a slide that
holds it and the blocks under it; blocks before the first heading make a title slide.

```sh
npm start -- talk.json   # writes talk.html beside it
```

Without this folder, the CLI writes the same page:
`npx portable-doc render talk.json --format slides -o talk.html` (`--heading-level 3` starts a
slide at level 3 headings too).

`talk.html` is one file: the paper-surface CSS and a small script are inline, so it works offline.
Arrow keys, space and Page Up/Down move, Home and End jump; the slide number sits in the URL hash
(`talk.html#3`), so a link opens that slide. Printing gives one slide per page.

The deck is the CLI's [`slides.js`](../../packages/cli/slides.js), which
[`src/deck.mjs`](src/deck.mjs) imports as `@portable-doc/cli/slides`: `deck(doc)` returns
`{ slides, html }`, each slide the heading and the blocks under it.
[scripts/example-slides.test.mjs](../../scripts/example-slides.test.mjs) runs it on
[`talk.json`](talk.json).
