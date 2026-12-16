# Ten lines example

Render `doc.json` as HTML with one `npm i` and five lines of JavaScript. No build step.

[Watch the terminal run (GIF)](../../docs/images/ten-lines.gif) or [edit the document in the playground](https://frikkern.github.io/portable-doc/playground.html#example=ten-lines).

```sh
npm i @portable-doc/react
node render.mjs > doc.html   # or: node render.mjs other.json
```

```js
import { readFileSync } from 'node:fs'
import { renderPortableDocument } from '@portable-doc/react'

const file = process.argv[2] ?? new URL('./doc.json', import.meta.url)
const doc = JSON.parse(readFileSync(file, 'utf8'))
process.stdout.write(renderPortableDocument(doc.blocks))
```

`renderPortableDocument` is in `@portable-doc/react` 0.1.0-alpha.1, the version on npm. It returns the
doc's HTML without a page around it, and it escapes the doc's text, so `<`, `>` and `&` in a
paragraph stay text. `scripts/ten-lines.test.mjs` holds the example to 10 lines, one dependency and
names that version exports. `scripts/f05-consumer.test.mjs` copies `render.mjs` alone into a new folder with
only what `npm pack` ships of this checkout's packages, and renders every golden input with it.
