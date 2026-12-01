// Keeps round-trip Markdown beside each doc, for reviews in git: `npm run out` writes
// mirror/<name>.md for each docs/<name>.json and prints each block the Markdown cannot keep;
// `npm run in` reads each mirror/<name>.md back into docs/<name>.json, so an edit made in the
// Markdown lands in the doc. mirrorOut(doc) and mirrorIn(markdown) are the pure parts
// (scripts/example-markdown-mirror.test.mjs runs them); the rest only reads and writes files.
import { readMarkdown, toMarkdown } from '@portable-doc/text'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

/** One doc as { markdown, lost }: round-trip Markdown, and each block or value it cannot keep. */
export const mirrorOut = (doc) => toMarkdown(doc, { mode: 'round-trip' })

/** Round-trip Markdown back as a doc: front matter's title and other keys as title and meta. */
export function mirrorIn(markdown) {
  const { blocks, front } = readMarkdown(markdown)
  const { title, ...meta } = front?.keys ?? {}
  return { ...(title === undefined ? {} : { title }), ...(Object.keys(meta).length ? { meta } : {}), blocks }
}

/** Each <name><ext> in a folder as { name, text }, sorted by name. */
function readAll(dir, ext) {
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(ext))
    .sort()
    .map((f) => ({ name: f.slice(0, -ext.length), text: fs.readFileSync(new URL(f, dir), 'utf8') }))
}

function write(url, text) {
  fs.mkdirSync(new URL('./', url), { recursive: true })
  fs.writeFileSync(url, text)
  console.log(`wrote ${fileURLToPath(url)}`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const root = new URL('../', import.meta.url)
  const [docs, mirror] = [new URL('docs/', root), new URL('mirror/', root)]
  const way = process.argv[2]
  if (way === 'out') {
    for (const { name, text } of readAll(docs, '.json')) {
      const { markdown, lost } = mirrorOut(JSON.parse(text))
      write(new URL(`${name}.md`, mirror), markdown)
      for (const l of lost) console.log(`  ${name}: ${l.path} (${l.type ?? 'value'}) not kept: ${l.reason}`)
    }
  } else if (way === 'in') {
    for (const { name, text } of readAll(mirror, '.md')) write(new URL(`${name}.json`, docs), `${JSON.stringify(mirrorIn(text), null, 2)}\n`)
  } else {
    console.error('usage: node src/mirror.mjs out|in')
    process.exitCode = 1
  }
}
