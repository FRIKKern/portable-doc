# Slides example

Present a doc without copying it into slide software. Each top-level heading starts a slide that
holds it and the blocks under it; blocks before the first heading make a title slide.

```sh
npm start -- talk.json   # writes talk.html beside it
```

`talk.html` is one file: the paper-surface CSS and a small script are inline, so it works offline.
Arrow keys, space and Page Up/Down move; the slide number sits in the URL hash (`talk.html#3`), so
a link opens that slide. Printing gives one slide per page.

The CLI does the same: `portable-doc render talk.json --format slides -o talk.html`.
[`src/deck.mjs`](src/deck.mjs) calls its [`packages/cli/slides.js`](../../packages/cli/slides.js):
`deck(doc)` returns `{ slides, html, notices }`, a notice for each slide too long to fit.
[scripts/example-slides.test.mjs](../../scripts/example-slides.test.mjs) runs it on
[`talk.json`](talk.json).
