import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// `contents` writes a nav of links to the doc's headings before the blocks, so a site
// does not build its contents list by hand.
const h = (level: number, text: string) => ({ type: 'heading', level, text }) as Block
const p = (text: string) => ({ type: 'paragraph', text }) as Block
const doc: Block[] = [h(1, 'Intro'), p('Hello'), h(2, 'Setup'), p('Steps'), h(3, 'Mac'), p('Brew')]

const hrefs = (html: string) => [...html.matchAll(/<a href="#([^"]*)"/g)].map((m) => m[1])
const headingIds = (html: string) => [...html.matchAll(/<h[1-6] id="([^"]*)"/g)].map((m) => m[1])

describe('contents option', () => {
  it('writes a nav before the first block, linking each heading by its id, nested by level', () => {
    const html = renderPortableDocument(doc, { contents: true })
    expect(html.startsWith('<nav class="bp-contents" aria-label="Contents">')).toBe(true)
    expect(html.indexOf('</nav>')).toBeLessThan(html.indexOf('<h1'))
    expect(hrefs(html)).toEqual(['intro', 'setup', 'mac'])
    expect(headingIds(html)).toEqual(['intro', 'setup', 'mac'])
    const nav = html.slice(0, html.indexOf('</nav>'))
    expect(nav).toMatch(/#intro">Intro<\/a><ol class="bp-contents__list"><li[^>]*><a href="#setup">Setup<\/a><ol/)
    expect(nav).toContain('<a href="#mac">Mac</a></li></ol></li></ol></li></ol>')
  })

  it('renders a whole { blocks } document the same as its array', () => {
    expect(renderPortableDocument({ blocks: doc }, { contents: true })).toBe(renderPortableDocument(doc, { contents: true }))
  })

  it('stops at h2 with depth 2', () => {
    const html = renderPortableDocument(doc, { contents: { depth: 2 } })
    expect(hrefs(html)).toEqual(['intro', 'setup'])
    expect(headingIds(html)).toEqual(['intro', 'setup', 'mac'])
  })

  it('writes no nav for a doc without headings, and none when off', () => {
    expect(renderPortableDocument([p('Only text')], { contents: true })).not.toContain('bp-contents')
    expect(renderPortableDocument(doc)).not.toContain('bp-contents')
  })

  it('keeps idPrefix on the links and puts the label through strings', () => {
    const html = renderPortableDocument(doc, { contents: true, idPrefix: 'post', strings: { Contents: 'Innhold' } })
    expect(html).toContain('aria-label="Innhold"')
    expect(hrefs(html)).toEqual(headingIds(html))
    expect(hrefs(html)[0]).toBe('postintro')
  })
})
