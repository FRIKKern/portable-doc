# Slides example

Present a doc without copying it into slide software. Each top-level heading starts a slide that
holds it and the blocks under it; blocks before the first heading make a title slide.

```sh
npm start -- talk.json   # writes talk.html beside it
npx portable-doc render --format slides talk.json -o talk.html   # the same deck, from the CLI
```

`talk.html` is one file: the paper-surface CSS and a small script are inline, so it works offline,
and a Content-Security-Policy lets only that script run. Arrow keys, space and Page Up/Down move,
Home and End jump; the slide number sits in the URL hash (`talk.html#3`), so a link opens that
slide. Printing gives one slide per page.

The deck is built by [`@portable-doc/cli/slides`](../../packages/cli/slides.js), the code behind
`render --format slides`; [`src/deck.mjs`](src/deck.mjs) inlines the CSS and writes the page.
`deck(doc)` returns `{ slides, html }`, each slide the blocks from its heading to the next.
[scripts/example-slides.test.mjs](../../scripts/example-slides.test.mjs) runs it on
[`talk.json`](talk.json).
