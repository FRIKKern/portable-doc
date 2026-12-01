// Keep README.md generated from a doc: `npm run readme` here writes README.md from
// docs/readme.json as readable Markdown (no front matter, no heading anchors) under a comment
// that says so; `npm run readme -- --check` writes nothing and exits 1 naming the first line that
// differs, for a CI step. sync(doc, current) is the pure part
// (scripts/example-readme-sync.test.mjs runs it); the rest reads and writes, only when run as main.
import { toMarkdown } from '@portable-doc/text'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

export const COMMENT = '<!-- Generated from docs/readme.json by `npm run readme`: edit that file, not this one. -->'

/** The README text for `doc`, and whether `current` differs: { text, stale, line } (line: the first differing one, 1-based, else null). */
export function sync(doc, current) {
  const text = `${COMMENT}\n\n${toMarkdown(doc, { frontMatter: false, headingIds: false })}`
  if (current === text) return { text, stale: false, line: null }
  const [want, have] = [text.split('\n'), String(current ?? '').split('\n')]
  let i = 0
  while (i < want.length && want[i] === have[i]) i++
  return { text, stale: true, line: i + 1 }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const root = new URL('../', import.meta.url)
  const readme = new URL('README.md', root)
  const doc = JSON.parse(fs.readFileSync(new URL('docs/readme.json', root), 'utf8'))
  const current = fs.existsSync(readme) ? fs.readFileSync(readme, 'utf8') : ''
  const { text, stale, line } = sync(doc, current)
  if (process.argv.includes('--check')) {
    if (stale) {
      console.error(`README.md is stale from line ${line}: run npm run readme and commit it`)
      process.exitCode = 1
    } else console.log('README.md matches docs/readme.json')
  } else if (stale) {
    fs.writeFileSync(readme, text)
    console.log('wrote README.md')
  } else console.log('README.md already matches docs/readme.json')
}
