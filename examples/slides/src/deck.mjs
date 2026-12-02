// Shows a doc as a talk: `npm start -- talk.json` here writes talk.html, as
// `portable-doc render talk.json --format slides -o talk.html` does: one slide per top-level heading
// (the heading and the blocks under it), blocks before the first heading a title slide. Arrow keys,
// space, Page Up and Down move, Home and End jump, the slide number sits in the URL hash, and
// paper-surface.css is inlined, so the one file works offline and prints a slide per page.
// deck(doc) → { slides, html } is the CLI's own, given the renderer and the stylesheet here.
import * as react from '@portable-doc/react'
import { deck as cliDeck } from '@portable-doc/cli'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** The doc as slides ({ anchor, text, html, words } each; the title slide's anchor is null) and one HTML page. */
export function deck(doc, { css = readCss(), headingLevel } = {}) {
  return cliDeck(doc, { react, css, headingLevel })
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
