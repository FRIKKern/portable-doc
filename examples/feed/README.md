# Feed example

A blog or changelog kept as docs gets an Atom feed, so readers can follow it.

```sh
npm start   # reads docs/*.json, writes feed.xml
```

Each doc with a `meta.date` is one entry, newest first: its title, the date as `<updated>`, a
160-character `toExcerpt` summary, the rendered HTML as content and a link to `<name>.html` under
the base URL (`FEED_BASE`, else `https://example.com/`). A doc with no date is left out and named
in a warning.

The script is [`src/feed.mjs`](src/feed.mjs): `buildFeed(docs, { base, title })` returns
`{ xml, entries, warnings }` and writes nothing.
[scripts/example-feed.test.mjs](../../scripts/example-feed.test.mjs) runs it on [`docs/`](docs).
