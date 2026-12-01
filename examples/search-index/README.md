# Search index example

Site search with no server. Each heading section of every `docs/<name>.json` becomes one record,
with the anchor the rendered page gives that heading, so a result lands on the right place.

```sh
npm start                  # docs/*.json -> search-index.json
npm start -- install node  # the same, then prints the matches
```

A record is `{ file, heading, anchor, href, text }`: `href` is `guide.html#install`, the anchor
from `headingAnchors` in `@portable-doc/react`, and `text` is the section's plain text.

A static page loads the JSON and calls `search`, which reads only the index, so it runs in the page as is:

```js
// search, snippet, fold, wordsOf and WORD, copied from src/index.mjs
const index = await (await fetch('/search-index.json')).json()
search(index, 'install node') // [{ file, heading, href, snippet, hits }], most hits first
```

Every word must be in the section; case and accents fold, and a hit in the heading counts two.
The script is [`src/index.mjs`](src/index.mjs); [scripts/example-search-index.test.mjs](../../scripts/example-search-index.test.mjs)
runs `buildIndex(docs)` and `search(index, words)` on the samples.
