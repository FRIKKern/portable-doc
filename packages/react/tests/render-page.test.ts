import { describe, it, expect } from 'vitest'
import { renderPage, renderPortableDocument, type Block } from '../src'

// renderPage: one whole HTML page around the render, for a server that is not React.
const blocks: Block[] = [{ type: 'paragraph', content: [{ type: 'text', value: 'Hello page' }] }] as Block[]
const doc = { title: 'A <b>', blocks }

describe('renderPage', () => {
  it("writes a whole page: the doc's title escaped, the render in the paper surface", () => {
    const page = renderPage(doc)
    expect(page.startsWith('<!doctype html>\n')).toBe(true)
    expect(page).toContain('<title>A &lt;b&gt;</title>')
    expect(page).toContain(`<div class="bp-paper-surface">${renderPortableDocument(blocks)}</div>`)
    expect(page).toContain('Hello page')
    expect(page).not.toContain('<style>')
    expect(page).not.toContain('<link')
  })

  it('takes the title option over the doc, else writes PortableDoc', () => {
    expect(renderPage(doc, { title: 'Mine' })).toContain('<title>Mine</title>')
    expect(renderPage(blocks)).toContain('<title>PortableDoc</title>')
    const blank = { title: '  ', blocks }
    expect(renderPage(blank)).toContain('<title>PortableDoc</title>')
  })

  it('links cssHref once, escaped', () => {
    const page = renderPage(doc, { cssHref: '/s.css' })
    expect(page.match(/<link rel="stylesheet"[^>]*>/g)).toEqual(['<link rel="stylesheet" href="/s.css">'])
    expect(renderPage(doc, { cssHref: '/a".css' })).toContain('href="/a&quot;.css"')
  })

  it('writes css inline in a <style>, a </style in it kept inside', () => {
    expect(renderPage(doc, { css: 'p{}' })).toContain('<style>\np{}\n</style>')
    const page = renderPage(doc, { css: 'p{}</style><script>x</script>' })
    expect(page.match(/<\/style>/g)).toHaveLength(1)
  })

  it('passes render options on, and the doc lang onto the page', () => {
    const h = [{ type: 'heading', level: 1, text: 'Intro' }] as Block[]
    expect(renderPage(h, { headingIds: true })).toContain(renderPortableDocument(h, { headingIds: true }))
    const page = renderPage({ blocks, meta: { lang: 'nb' } })
    expect(page).toContain('<html lang="nb">')
    expect(page).toContain('<div class="bp-paper-surface" lang="nb">')
  })
})
