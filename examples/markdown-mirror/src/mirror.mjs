// Review docs as Markdown in git: `npm run out` here writes mirror/<name>.md for each
// docs/<name>.json in round-trip Markdown and prints each block that Markdown cannot keep;
// `npm run in` reads mirror/ back into docs/, so an edit made in the Markdown lands in the doc.
// mirrorOut(doc) and mirrorIn(markdown) are the pure parts (scripts/example-markdown-mirror.test.mjs
// runs them); the rest only reads and writes the two folders, and only when run as main.
import { readMarkdown, toMarkdown } from '@portable-doc/text'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

/** One doc as { markdown, lost }: front matter for its title and meta, then each block. */
export const mirrorOut = (doc) => toMarkdown(doc, { mode: 'round-trip' })

/** Round-trip Markdown back as a doc: its front matter's title and meta, and its blocks. */
export function mirrorIn(markdown) {
  const { blocks, front } = readMarkdown(markdown)
  const { title, ...meta } = front?.keys ?? {}
  return { ...(title === undefined ? {} : { title }), ...(Object.keys(meta).length ? { meta } : {}), blocks }
}

/** The names of the files in `dir` that end in `ext`, without it, sorted. */
const names = (dir, ext) =>
  fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(ext)).sort().map((f) => f.slice(0, -ext.length)) : []

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const root = new URL('../', import.meta.url)
  const [docs, mirror] = [new URL('docs/', root), new URL('mirror/', root)]
  const way = process.argv[2]
  if (way === 'out') {
    fs.mkdirSync(mirror, { recursive: true })
    for (const name of names(docs, '.json')) {
      const { markdown, lost } = mirrorOut(JSON.parse(fs.readFileSync(new URL(`${name}.json`, docs), 'utf8')))
      fs.writeFileSync(new URL(`${name}.md`, mirror), markdown)
      console.log(`wrote mirror/${name}.md`)
      for (const l of lost) console.log(`  ${name}: ${l.path} ${l.type ?? 'value'} not kept: ${l.reason}${l.fix ? ` (${l.fix})` : ''}`)
    }
  } else if (way === 'in') {
    for (const name of names(mirror, '.md')) {
      const doc = mirrorIn(fs.readFileSync(new URL(`${name}.md`, mirror), 'utf8'))
      fs.writeFileSync(new URL(`${name}.json`, docs), `${JSON.stringify(doc, null, 2)}\n`)
      console.log(`wrote docs/${name}.json`)
    }
  } else {
    console.error('usage: node src/mirror.mjs out|in')
    process.exitCode = 2
  }
}
