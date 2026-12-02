# Slides example

Present a doc without copying it into slide software. Each top-level heading starts a slide that
holds it and the blocks under it; blocks before the first heading make a title slide under the
doc's title.

```sh
npm start -- talk.json   # writes talk.html beside it
npx portable-doc render talk.json --format slides -o talk.html   # the same deck, from the CLI
```

`talk.html` is one file: the paper-surface CSS and a small script are inline, and its
Content-Security-Policy runs only that script, so it works offline. Arrow keys, space and Page
Up/Down move, Home and End jump; the slide number sits in the URL hash (`talk.html#3`), so a link
opens that slide. Printing gives one slide per page.

The script is [`src/deck.mjs`](src/deck.mjs): `deck(doc)` returns `{ slides, html }` from
`@portable-doc/cli`'s `deck`, the one `render --format slides` uses.
[scripts/example-slides.test.mjs](../../scripts/example-slides.test.mjs) runs it on
[`talk.json`](talk.json).
