# Markdown mirror example

Review docs as Markdown diffs in git, and edit them there. Each `docs/<name>.json` keeps a
`mirror/<name>.md` beside it, written in round-trip mode, so reading it back loses nothing.

```sh
npm run out   # docs/*.json -> mirror/*.md, and each block the Markdown cannot keep
npm run in    # mirror/*.md -> docs/*.json, so an edit in the Markdown lands in the doc
```

Commit both folders. A block listed by `npm run out` (an address import refuses, say) is written
readably, but `npm run in` would not bring it back the same: change that doc as JSON.

The script is [`src/mirror.mjs`](src/mirror.mjs): `mirrorOut(doc)` is
`toMarkdown(doc, { mode: 'round-trip' })` and `mirrorIn(markdown)` reads it back with the title
and meta from its front matter. [scripts/example-markdown-mirror.test.mjs](../../scripts/example-markdown-mirror.test.mjs)
runs both.
