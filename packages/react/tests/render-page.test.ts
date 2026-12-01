import { describe, it, expect } from 'vitest'
import { renderPage, renderPortableDocument, type Block } from '../src'

const blocks: Block[] = [{ type: 'paragraph', text: 'Hello page' }]

describe('renderPage', () => {
  it("writes a whole page titled from the doc's title, escaped, with the render in the paper surface", () => {
    const page = renderPage({ blocks, title: 'A <b>' } as { blocks: Block[] })
    expect(page.startsWith('<!doctype html>\n')).toBe(true)
    expect(page).toContain('<title>A &lt;b&gt;</title>')
    expect(page).toContain(`<body>\n<div class="bp-paper-surface">${renderPortableDocument(blocks)}</div>\n</body>`)
    expect(page).not.toContain('<style>')
    expect(page).not.toContain('<link')
  })

  it('takes the title option first, and falls back to PortableDoc', () => {
    expect(renderPage({ blocks, title: 'Doc' } as { blocks: Block[] }, { title: 'Mine' })).toContain('<title>Mine</title>')
    expect(renderPage(blocks)).toContain('<title>PortableDoc</title>')
  })

  it('links cssHref once', () => {
    const page = renderPage(blocks, { cssHref: '/s.css' })
    expect(page.match(/<link rel="stylesheet"[^>]*>/g)).toEqual(['<link rel="stylesheet" href="/s.css">'])
  })

  it('writes css in a <style>, and cannot be closed early', () => {
    expect(renderPage(blocks, { css: 'p{}' })).toContain('<style>\np{}\n</style>')
    expect(renderPage(blocks, { css: 'p{}</style><script>' })).not.toContain('</style><script>')
  })

  it('passes render options through and puts the doc lang on the page', () => {
    const page = renderPage({ blocks: [{ type: 'heading', level: 1, text: 'Go' }], meta: { lang: 'nb' } }, { headingIds: true })
    expect(page).toContain('<html lang="nb">')
    expect(page).toContain('<h1 id="go"')
  })
})
