# Vite plugin example

Ship docs in the bundle already rendered. With `portableDoc()` in
[`vite.config.mjs`](vite.config.mjs), importing a `.pdoc.json` file gives the rendered doc,
built once at compile time:

```js
import doc from './intro.pdoc.json'
doc.html      // renderPortableDocument with headingIds
doc.text      // toPlainText
doc.headings  // headingAnchors: [{ level, text, id }], the ids the html carries
doc.title     // the doc's title, else its first heading
```

A doc that fails `validate` stops the build with its reason code and JSON path, such as
`unknown_block_type at /blocks/0`. Other `.json` imports are left to Vite.

The plugin is [`src/plugin.mjs`](src/plugin.mjs). It imports nothing from Vite, so
[scripts/example-vite-plugin.test.mjs](../../scripts/example-vite-plugin.test.mjs) calls its
`transform` directly. `npm install && npm run dev` here serves [`src/intro.pdoc.json`](src/intro.pdoc.json)
with a Contents list.
