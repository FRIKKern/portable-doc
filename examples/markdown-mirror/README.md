# Markdown mirror example

Review docs as Markdown diffs in git. Each `docs/<name>.json` keeps a `mirror/<name>.md` beside it,
written in round-trip mode, so the Markdown reads back as the same doc:

```sh
npm run out   # docs/<name>.json -> mirror/<name>.md, and each block the Markdown cannot keep
npm run in    # mirror/<name>.md -> docs/<name>.json, so an edit made in the Markdown lands in the doc
```

The title and meta open the Markdown as front matter. A block round-trip mode cannot keep (a
link to a `javascript:` address, say) is still written readably and printed as a line like
`notes.md: /blocks/1 paragraph not kept: address`; reading that mirror back would change it, so
fix the doc before you edit its mirror.

`mirrorOut(doc)` and `mirrorIn(markdown)` in [src/mirror.mjs](src/mirror.mjs) are the parts to
reuse. [scripts/example-markdown-mirror.test.mjs](../../scripts/example-markdown-mirror.test.mjs)
runs both against the workspace package.
