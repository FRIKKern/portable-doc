import { describe, it, expect } from 'vitest'
import { renderPage, renderPortableDocument, type Block } from '../src'

const blocks: Block[] = [{ type: 'paragraph', text: 'Tides turn twice a day.' }]

describe('renderPage', () => {
  it("titles the page from the doc's title, escaped, and holds the render in the paper surface", () => {
    const doc = { title: 'A <b>', blocks }
    const page = renderPage(doc)
    expect(page.startsWith('<!doctype html>')).toBe(true)
    expect(page).toContain('<title>A &lt;b&gt;</title>')
    expect(page).toContain(`<div class="bp-paper-surface">${renderPortableDocument(blocks)}</div>`)
  })

  it('takes the title option first, and is PortableDoc with none', () => {
    const doc = { title: 'Doc', blocks }
    expect(renderPage(doc, { title: 'Page' })).toContain('<title>Page</title>')
    expect(renderPage(blocks)).toContain('<title>PortableDoc</title>')
  })

  it('links cssHref once and writes css in a style element', () => {
    const linked = renderPage(blocks, { cssHref: '/s.css' })
    expect(linked.match(/<link rel="stylesheet"[^>]*>/g)).toEqual(['<link rel="stylesheet" href="/s.css">'])
    expect(linked).not.toContain('<style>')
    const inline = renderPage(blocks, { css: 'p{}' })
    expect(inline).toMatch(/<style>\s*p\{\}\s*<\/style>/)
    expect(inline).not.toContain('<link')
  })

  it('cannot close its style element from the css', () => {
    const page = renderPage(blocks, { css: 'p{}</style><script>x</script>' })
    expect(page).not.toContain('</style><script>')
  })
})
