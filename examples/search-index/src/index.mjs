// Site search with no server: `npm start` here writes search-index.json, one record per heading
// section of each docs/<name>.json, and a static page loads it and calls search(index, words).
// buildIndex(docs) and search(index, words) are the pure parts (scripts/example-search-index.test.mjs
// runs them); the rest only reads docs/ and writes the index, and only when run as main.
import { headingAnchors } from '@portable-doc/react'
import { toPlainText } from '@portable-doc/text'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const isHeading = (b) => b && typeof b === 'object' && /^(heading|h[1-3])$/.test(b.type)
const WORD = /[\p{L}\p{N}]+/gu
/** A word as search compares it: accents dropped, lower case, so "Café" finds "cafe". */
const fold = (w) => w.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const wordsOf = (text) => (fold(text).match(WORD) ?? [])

/**
 * One record per heading section of each doc, in order: { file, heading, anchor, href, text }.
 * `docs` is [{ file: 'guide.json', doc }]; the anchor is the one headingAnchors(doc) gives the
 * heading, so href (guide.html#install) lands where the rendered page puts it. Blocks before the
 * first heading, when they have text, are a record of their own under the doc's title, anchor ''.
 */
export function buildIndex(docs) {
  const records = []
  for (const { file, doc } of docs) {
    const page = file.replace(/\.json$/, '.html')
    const blocks = Array.isArray(doc) ? doc : doc.blocks ?? []
    const anchors = headingAnchors(doc)
    let next = 0
    let section = { heading: doc.title ?? page, anchor: '', blocks: [] }
    const close = () => {
      const text = toPlainText(section.blocks).trim()
      if (section.anchor || text) records.push({ file, heading: section.heading, anchor: section.anchor, href: section.anchor ? `${page}#${section.anchor}` : page, text })
    }
    for (const b of blocks) {
      if (!isHeading(b)) { section.blocks.push(b); continue }
      close()
      // A heading nested in another block is in headingAnchors too; step past it to this one's.
      const heading = toPlainText([b]).trim()
      const at = anchors.findIndex((a, i) => i >= next && a.text === heading)
      const a = anchors[at === -1 ? next : at]
      next = (at === -1 ? next : at) + 1
      section = { heading, anchor: a?.id ?? '', blocks: [] }
    }
    close()
  }
  return records
}

/** Up to `span` words of `text` around its first word in `want`, with … where it is cut. */
function snippet(text, want, span = 24) {
  const tokens = [...text.matchAll(WORD)]
  const hit = Math.max(0, tokens.findIndex((t) => want.has(fold(t[0]))))
  const [from, to] = [Math.max(0, hit - 6), Math.min(tokens.length, Math.max(0, hit - 6) + span)]
  if (!tokens.length) return ''
  const start = tokens[from].index
  const end = tokens[to - 1].index + tokens[to - 1][0].length
  return `${from > 0 ? '…' : ''}${text.slice(start, end)}${to < tokens.length ? '…' : ''}`
}

/**
 * The records holding every word of `words`, most hits first (a hit in the heading counts two),
 * as { file, heading, href, snippet, hits }. Case and accents fold; no words, or a word in no
 * record, gives [].
 */
export function search(index, words) {
  const want = [...new Set(wordsOf(String(words ?? '')))]
  if (!want.length) return []
  const found = []
  index.forEach((r, order) => {
    const [head, body] = [wordsOf(r.heading), wordsOf(r.text)]
    const count = (w) => 2 * head.filter((x) => x === w).length + body.filter((x) => x === w).length
    const per = want.map(count)
    if (per.some((n) => n === 0)) return
    found.push({ order, file: r.file, heading: r.heading, href: r.href, snippet: snippet(r.text || r.heading, new Set(want)), hits: per.reduce((a, b) => a + b, 0) })
  })
  return found.sort((a, b) => b.hits - a.hits || a.order - b.order).map(({ order, ...m }) => m)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const root = new URL('../', import.meta.url)
  const dir = new URL('docs/', root)
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
  const index = buildIndex(files.map((file) => ({ file, doc: JSON.parse(fs.readFileSync(new URL(file, dir), 'utf8')) })))
  fs.writeFileSync(new URL('search-index.json', root), `${JSON.stringify(index, null, 2)}\n`)
  console.log(`wrote search-index.json: ${index.length} sections from ${files.length} docs`)
  const query = process.argv.slice(2).join(' ')
  if (query) for (const m of search(index, query)) console.log(`  ${m.href}  ${m.heading}: ${m.snippet}`)
}
