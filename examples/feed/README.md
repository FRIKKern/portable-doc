# Feed example

A blog or changelog kept as docs gets an Atom feed. Each `docs/<name>.json` with a `meta.date`
(`YYYY-MM-DD`) becomes one entry, newest first: the doc's title, the date as `<updated>`, a summary
of at most 160 characters (`toExcerpt`) and the rendered HTML as content, linking to `<name>.html`.

```sh
npm start                                 # docs/*.json -> feed.xml
FEED_BASE=https://example.org/notes/ npm start
```

A doc with no date is left out of the feed, and `npm start` names it in a warning.

The script is [`src/feed.mjs`](src/feed.mjs): `buildFeed(docs, { base, title })` is the pure part,
returning `{ xml, warnings }`. [scripts/example-feed.test.mjs](../../scripts/example-feed.test.mjs)
runs it on the samples.
