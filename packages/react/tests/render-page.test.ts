import { describe, it, expect } from 'vitest'
import { renderPage, renderPortableDocument, type Block } from '../src'

const blocks: Block[] = [{ type: 'paragraph', text: 'Hello page' }]
// A doc with a top-level title, as the CLI and the playground store it.
const titled = (title: string) => ({ title, blocks })

describe('renderPage', () => {
  it("writes a whole page with the doc's title escaped and the render in the paper-surface div", () => {
    const html = renderPage(titled('A <b>'))
    expect(html.startsWith('<!doctype html>\n<html lang="en">')).toBe(true)
    expect(html).toContain('<title>A &lt;b&gt;</title>')
    const body = html.slice(html.indexOf('<body>'), html.indexOf('</body>'))
    expect(body).toContain(`<div class="bp-paper-surface">${renderPortableDocument(blocks)}</div>`)
    expect(body).toContain('Hello page')
    expect(html).not.toContain('<style>')
    expect(html).not.toContain('<link')
  })

  it('takes the title option over the doc, and PortableDoc with neither', () => {
    expect(renderPage(titled('Doc'), { title: 'Mine' })).toContain('<title>Mine</title>')
    expect(renderPage(blocks)).toContain('<title>PortableDoc</title>')
  })

  it('links cssHref once with one <link rel="stylesheet">', () => {
    const html = renderPage(blocks, { cssHref: '/s.css' })
    expect(html.match(/<link rel="stylesheet"/g)).toEqual(['<link rel="stylesheet"'])
    expect(html).toContain('<link rel="stylesheet" href="/s.css">')
  })

  it('writes css inline in a <style>, closing no early </style>', () => {
    expect(renderPage(blocks, { css: 'p{}' })).toContain('<style>\np{}\n</style>')
    expect(renderPage(blocks, { css: 'p{}</style><script>' })).not.toContain('</style><script>')
  })

  it("passes render options on, and the doc's meta.lang and meta.dir to the page", () => {
    const doc = { blocks: [{ type: 'heading', level: 1, text: 'Intro' }] as Block[], meta: { lang: 'he', dir: 'rtl' } }
    const html = renderPage(doc, { headingIds: true })
    expect(html).toContain('<html lang="he" dir="rtl">')
    expect(html).toContain('id="intro"')
  })
})
