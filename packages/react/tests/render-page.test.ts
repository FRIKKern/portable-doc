import { describe, it, expect } from 'vitest'
import { renderPage, renderPortableDocument, type Block } from '../src'

const blocks: Block[] = [{ type: 'heading', level: 2, text: 'Hello' }]
const doc = { title: 'A <b>', blocks }

describe('renderPage', () => {
  it("writes a whole page titled with the doc's title, escaped, around the render", () => {
    const page = renderPage(doc)
    expect(page.startsWith('<!doctype html>\n')).toBe(true)
    expect(page).toContain('<title>A &lt;b&gt;</title>')
    expect(page).toContain(`<body>\n<div class="bp-paper-surface">${renderPortableDocument(blocks)}</div>\n</body>`)
  })

  it('takes the title option over the doc, and PortableDoc with neither', () => {
    expect(renderPage(doc, { title: 'Mine' })).toContain('<title>Mine</title>')
    expect(renderPage(blocks)).toContain('<title>PortableDoc</title>')
  })

  it('links cssHref once and writes css inline', () => {
    const linked = renderPage(blocks, { cssHref: '/s.css' })
    expect(linked.match(/<link rel="stylesheet"[^>]*>/g)).toEqual(['<link rel="stylesheet" href="/s.css">'])
    expect(linked).not.toContain('<style>')
    expect(renderPage(blocks, { css: 'p{}' })).toContain('<style>\np{}\n</style>')
  })
})
