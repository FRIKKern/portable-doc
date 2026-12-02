// Shows a doc as a talk: `npm start -- talk.json` here writes talk.html, one slide per top-level
// heading (the heading and the blocks under it). Blocks before the first heading make a title slide.
// The deck is portable-doc's own `render --format slides`; this script runs it on one file.
// deck(doc) → { slides, overflow, html } is the pure part (scripts/example-slides.test.mjs).
import { deck as slidesDeck, overflowLine } from '@portable-doc/cli/slides'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** The doc as slides and one HTML page, paper-surface.css inline: render --format slides's deck. */
export const deck = (doc, { css = readCss(), ...rest } = {}) => slidesDeck(doc, { css, ...rest })

function readCss() {
  return fs.readFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), 'utf8')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const input = path.resolve(process.argv[2] ?? 'talk.json')
  const output = input.replace(/(\.json)?$/i, '.html')
  const { overflow, html } = deck(JSON.parse(fs.readFileSync(input, 'utf8')))
  for (const s of overflow) console.error(`${path.basename(input)}: ${overflowLine(s)}`)
  fs.writeFileSync(output, html)
  console.log(`wrote ${output}`)
}
