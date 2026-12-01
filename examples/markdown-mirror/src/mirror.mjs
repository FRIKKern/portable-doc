// Reviews docs as Markdown in git: `npm run out` writes mirror/<name>.md for each docs/<name>.json in
// round-trip Markdown and prints each block the Markdown cannot keep; `npm run in` reads each
// mirror/<name>.md back into docs/<name>.json, so an edit made in the Markdown lands in the doc.
// mirrorOut(doc) and mirrorIn(markdown) are the pure parts (scripts/example-markdown-mirror.test.mjs
// runs them); the rest only reads and writes the two folders, and only when run as main.
import { readMarkdown, toMarkdown } from '@portable-doc/text'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

/** One doc as { markdown, lost }: its title and meta as front matter, each block it cannot keep in lost. */
export const mirrorOut = (doc) => toMarkdown(doc, { mode: 'round-trip' })

/** Mirror Markdown as { doc, notices }: its front matter's title and meta on the doc, as import reads it. */
export function mirrorIn(markdown) {
  const { blocks, notices, front } = readMarkdown(markdown)
  const { title, ...meta } = front?.keys ?? {}
  return { doc: { ...(title === undefined ? {} : { title }), ...(Object.keys(meta).length ? { meta } : {}), blocks }, notices }
}

/** The names in a folder whose files end in `ext`, sorted, without it. */
const names = (dir, ext) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(ext)).sort().map((f) => f.slice(0, -ext.length)) : [])

/** A lost block as one line: where it is, its type and why. */
export const lostLine = (name, l) => `${name}.md: ${l.path} ${l.type ?? '-'} not kept: ${l.reason}${l.fix ? ` (${l.fix})` : ''}`

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const root = new URL('../', import.meta.url)
  const docs = new URL('docs/', root)
  const mirror = new URL('mirror/', root)
  const way = process.argv[2]
  if (way === 'out') {
    fs.mkdirSync(mirror, { recursive: true })
    for (const name of names(docs, '.json')) {
      const { markdown, lost } = mirrorOut(JSON.parse(fs.readFileSync(new URL(`${name}.json`, docs), 'utf8')))
      fs.writeFileSync(new URL(`${name}.md`, mirror), markdown)
      console.log(`wrote mirror/${name}.md`)
      for (const l of lost) console.log(lostLine(name, l))
    }
  } else if (way === 'in') {
    for (const name of names(mirror, '.md')) {
      const { doc, notices } = mirrorIn(fs.readFileSync(new URL(`${name}.md`, mirror), 'utf8'))
      fs.writeFileSync(new URL(`${name}.json`, docs), `${JSON.stringify(doc, null, 2)}\n`)
      console.log(`wrote docs/${name}.json`)
      for (const n of notices) console.log(`${name}.md:${n.line ?? '-'}: ${n.code} at ${n.path ?? '-'}`)
    }
  } else {
    console.error('usage: node src/mirror.mjs out|in')
    process.exitCode = 2
  }
}
