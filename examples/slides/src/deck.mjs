// Shows a doc as a talk: `npm start -- talk.json` here writes talk.html, one slide per top-level
// heading (the heading and the blocks under it). Blocks before the first heading make a title slide.
// The deck is the CLI's own, `portable-doc render --format slides`: @portable-doc/cli/slides cuts the
// doc and writes the page (keys, the slide number in the URL hash, a slide per printed page); this
// file hands it the plain renderer and paper-surface.css. deck(doc) → { slides, html } is the pure
// part (scripts/example-slides.test.mjs).
import { deck as slides } from '@portable-doc/cli/slides'
import { renderPortableDocument } from '@portable-doc/react'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** The doc as slides ({ anchor, text, words, html } each; the title slide's anchor is null) and one HTML page. */
export function deck(doc, { css = readCss() } = {}) {
  return slides(doc, { css, render: (blocks) => renderPortableDocument(blocks) })
}

function readCss() {
  return fs.readFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), 'utf8')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const input = path.resolve(process.argv[2] ?? 'talk.json')
  const output = input.replace(/(\.json)?$/i, '.html')
  const { html, notices } = deck(JSON.parse(fs.readFileSync(input, 'utf8')))
  for (const notice of notices) console.error(notice)
  fs.writeFileSync(output, html)
  console.log(`wrote ${output}`)
}
