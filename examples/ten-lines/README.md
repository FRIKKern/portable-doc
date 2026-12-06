# Ten lines example

A doc rendered in a new app: one `npm i`, no build step, and `render.mjs` below prints
`doc.json` as a whole HTML page.

```sh
npm i @portable-doc/react
node render.mjs > page.html   # or: node render.mjs other.json
```

```js
import { readFileSync } from 'node:fs'
import { renderPage } from '@portable-doc/react'

const file = process.argv[2] ?? new URL('./doc.json', import.meta.url)
const doc = JSON.parse(readFileSync(file, 'utf8'))
process.stdout.write(renderPage(doc))
```

`renderPage` escapes the doc's text, so `<`, `>` and `&` in a paragraph stay text on the page.
`scripts/ten-lines.test.mjs` holds the example to 10 lines and one dependency.
