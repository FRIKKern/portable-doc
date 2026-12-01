import { describe, it, expect } from 'vitest'
import { renderPage, renderPortableDocument, type Block } from '../src'

const blocks: Block[] = [{ type: 'paragraph', text: 'Hello' }]

describe('renderPage', () => {
  it("writes a whole page with the doc's title, escaped, and the render in the paper-surface div", () => {
    const page = renderPage({ title: 'A <b>', blocks } as Parameters<typeof renderPage>[0])
    expect(page.startsWith('<!doctype html>\n')).toBe(true)
    expect(page).toContain('<title>A &lt;b&gt;</title>')
    expect(page).toContain(`<div class="bp-paper-surface">${renderPortableDocument(blocks)}</div>`)
    expect(page).toContain('Hello')
  })

  it('takes the title option over the doc title, else PortableDoc', () => {
    expect(renderPage(blocks, { title: 'Mine' })).toContain('<title>Mine</title>')
    expect(renderPage(blocks)).toContain('<title>PortableDoc</title>')
  })

  it('links cssHref once and writes css inline in a style', () => {
    const linked = renderPage(blocks, { cssHref: '/s.css' })
    expect(linked.match(/<link rel="stylesheet"[^>]*>/g)).toEqual(['<link rel="stylesheet" href="/s.css">'])
    expect(linked).not.toContain('<style>')
    const inline = renderPage(blocks, { css: 'p{}' })
    expect(inline).toContain('<style>\np{}\n</style>')
    expect(inline).not.toContain('<link')
    expect(renderPage(blocks, { css: 'p{}</style><script>' })).not.toContain('</style><script>')
  })

  it("passes render options through and writes the doc's lang on the surface", () => {
    const page = renderPage({ blocks: [{ type: 'heading', level: 1, text: 'Hi' }], meta: { lang: 'nb' } }, { headingIds: true })
    expect(page).toContain('<div class="bp-paper-surface" lang="nb"><h1 id="hi">')
  })
})
