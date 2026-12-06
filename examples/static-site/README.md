# Static site example

A folder of docs becomes a site you can publish: one HTML page per doc and an index.

```sh
npm start                     # reads docs/, writes out/
node src/build.mjs notes site # reads notes/, writes site/
```

Every `.json` doc under the folder, subfolders too, becomes `<name>.html`, rendered with
`PortableDoc` from `@portable-doc/react`: its title, a 160-character `toExcerpt` summary as the
meta description, and ids on its headings. A link to another doc's `.json` (`./b.json#options`)
points at its `.html`; an address with a scheme (`https:`) is left as it is. `index.html` lists
each page by its title, and `paper-surface.css` is copied beside them.

For reading a folder locally, `portable-doc preview` serves it without a build.

The script is [`src/build.mjs`](src/build.mjs): `buildSite([{ name, doc }])` returns
`[{ file, html }]` and writes nothing.
[scripts/example-static-site.test.mjs](../../scripts/example-static-site.test.mjs) runs it on
[`docs/`](docs).
