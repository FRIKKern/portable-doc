# Markdown mirror example

Review docs as Markdown in git: each `docs/<name>.json` keeps a `mirror/<name>.md` beside it,
written in round-trip mode, so a reviewer reads a Markdown diff and an edit made there comes back.

```sh
npm run out   # docs/<name>.json → mirror/<name>.md, and each block the Markdown cannot keep
npm run in    # mirror/<name>.md → docs/<name>.json
```

`out` uses `toMarkdown(doc, { mode: 'round-trip' })`: the title and string meta open the file as
front matter, and a block it cannot keep (an image, say) is written readably and printed by its
path, since `in` would not bring it back. `in` reads with `readMarkdown`, as `portable-doc import`
does. `mirrorOut(doc)` and `mirrorIn(markdown)` are the pure parts.
