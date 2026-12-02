// Publishes docs with Hugo: `npm start` here writes content/<name>.md for each docs/<name>.json in
// toMarkdown's flavor 'hugo': the doc's title and meta as +++ TOML front matter, figures, videos and
// callouts as Hugo's shortcodes, a link to ./x.json as {{< ref "x.md" >}}, and each heading ending in
// its {#anchor}, so a link to ../b/#options lands on that heading of the Hugo page. Copy content/
// into a Hugo site's content/.
// toHugo(doc) and buildContent(docs) are the pure parts (scripts/example-hugo.test.mjs runs them);
// the rest only reads docs/ and writes content/.
import { toMarkdown } from '@portable-doc/text'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

/** One doc as Hugo content Markdown: +++ front matter when it has a title or meta, shortcodes, {#anchor} headings. */
export const toHugo = (doc) => toMarkdown(doc, { flavor: 'hugo', headingIds: true })

/** [{ name, doc }] → [{ file, text }], one content/<name>.md per doc, in the order given. */
export function buildContent(docs) {
  return docs.map(({ name, doc }) => ({ file: `content/${name}.md`, text: toHugo(doc) }))
}

/** Each docs/<name>.json in a folder as { name, doc }, sorted by name. */
export function readDocs(dir) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => ({ name: f.slice(0, -'.json'.length), doc: JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8')) }))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const root = new URL('../', import.meta.url)
  for (const { file, text } of buildContent(readDocs(new URL('docs/', root)))) {
    const out = new URL(file, root)
    fs.mkdirSync(new URL('./', out), { recursive: true })
    fs.writeFileSync(out, text)
    console.log(`wrote ${fileURLToPath(out)}`)
  }
}
