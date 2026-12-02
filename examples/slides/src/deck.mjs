// Shows a doc as a talk: `npm start -- talk.json` here writes talk.html, as
// `portable-doc render talk.json --format slides -o talk.html` does. The deck is built by the CLI's
// packages/cli/slides.js: one slide per top-level heading, a title slide for the blocks before the first,
// the slide number in the URL hash, paper-surface.css inline, a slide per printed page.
// deck(doc) → { slides, html, notices } is the pure part (scripts/example-slides.test.mjs).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { deck } from '../../../packages/cli/slides.js'

export { deck }

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const input = path.resolve(process.argv[2] ?? 'talk.json')
  const output = input.replace(/(\.json)?$/i, '.html')
  const { html, notices } = deck(JSON.parse(fs.readFileSync(input, 'utf8')))
  for (const notice of notices) console.error(notice)
  fs.writeFileSync(output, html)
  console.log(`wrote ${output}`)
}
