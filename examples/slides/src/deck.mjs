// Shows a doc as a talk: `npm start -- talk.json` here writes talk.html, one slide per top-level
// heading (the heading and the blocks under it). Blocks before the first heading make a title slide.
// The deck is the CLI's own (portable-doc render --format slides): arrow keys and space move, the
// slide number sits in the URL hash, paper-surface.css is inlined, so the one file works offline and
// prints a slide per page. deck(doc) → { slides, html } is the pure part (scripts/example-slides.test.mjs).
import * as react from '@portable-doc/react'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { deck as cliDeck } from '../../../packages/cli/slides.js'

/** The doc as slides ({ anchor, text, words, html } each; the title slide's anchor is null) and one HTML page. */
export function deck(doc, { css = readCss(), headingLevel } = {}) {
  return cliDeck(doc, { react, css, headingLevel, title: 'PortableDoc slides' })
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
