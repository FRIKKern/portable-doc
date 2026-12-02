// Shows a doc as a talk: `npm start -- talk.json` here writes talk.html, one slide per top-level
// heading (the heading and the blocks under it). Blocks before the first heading make a title slide.
// The deck itself is the CLI's: `portable-doc render talk.json --format slides -o talk.html` writes
// the same page. deck(doc) → { slides, html } is the pure part (scripts/example-slides.test.mjs).
import * as react from '@portable-doc/react'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { deck as cliDeck } from '../../../packages/cli/slides.js'

/** The doc as slides ({ anchor, text, html } each; the title slide's anchor is null) and one HTML page. */
export function deck(doc, { css = readCss(), ...options } = {}) {
  const { slides, html } = cliDeck(doc, { react, css, ...options })
  return { slides, html }
}

function readCss() {
  return fs.readFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), 'utf8')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const input = path.resolve(process.argv[2] ?? 'talk.json')
  const output = input.replace(/(\.json)?$/i, '.html')
  fs.writeFileSync(output, deck(JSON.parse(fs.readFileSync(input, 'utf8'))).html)
  console.log(`wrote ${output}`)
}
