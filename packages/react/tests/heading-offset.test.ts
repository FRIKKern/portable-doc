import { describe, it, expect } from 'vitest'
import { renderPortableDocument } from '../src'

const doc = [
  { type: 'heading', level: 1, text: 'Title' },
  { type: 'heading', level: 3, text: 'Deep' },
  { type: 'toc', items: [{ text: 'Title', level: 1, anchor: 'title' }] },
]

describe('headingOffset', () => {
  it('offset 1 turns h1 into h2', () => {
    const html = renderPortableDocument(doc, { headingOffset: 1 })
    expect(html).toContain('<h2>Title</h2>')
    expect(html).toContain('<h4>Deep</h4>')
    expect(html).not.toContain('<h1')
  })

  it('offset 4 caps an h3 at h6', () => {
    const html = renderPortableDocument(doc, { headingOffset: 4 })
    expect(html).toContain('<h6>Deep</h6>')
    expect(html).toContain('<h5>Title</h5>')
  })

  it('keeps heading ids and the toc unchanged', () => {
    const plain = renderPortableDocument(doc, { headingIds: true })
    const moved = renderPortableDocument(doc, { headingIds: true, headingOffset: 2 })
    expect(moved).toContain('<h3 id="title">Title</h3>')
    const toc = (h: string) => h.slice(h.indexOf('bp-toc'))
    expect(toc(moved)).toBe(toc(plain))
  })

  it("offset 'x', 1.5, -1 or 6 changes nothing", () => {
    const plain = renderPortableDocument(doc)
    for (const bad of ['x', 1.5, -1, 6, Number.NaN]) {
      expect(renderPortableDocument(doc, { headingOffset: bad as number })).toBe(plain)
    }
  })

  it('no offset matches today’s output', () => {
    const html = renderPortableDocument(doc)
    expect(html).toContain('<h1>Title</h1>')
    expect(html).toContain('<h3>Deep</h3>')
    expect(renderPortableDocument(doc, { headingOffset: 0 })).toBe(html)
  })
})
