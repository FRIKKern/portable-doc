import { describe, it, expect } from 'vitest'
import { renderPortableDocument } from '../src'

const doc = [
  { type: 'heading', level: 2, text: 'Intro' },
  { type: 'paragraph', text: 'Body' },
  { type: 'h3', content: [{ type: 'text', value: 'Intro' }] },
  { type: 'heading', level: 2, id: 'mine', text: 'Intro' },
]

describe('headingIds', () => {
  it('two headings with the same text get intro and intro-2', () => {
    const html = renderPortableDocument(doc, { headingIds: true })
    expect(html).toContain('<h2 id="intro">Intro</h2>')
    expect(html).toContain('<h3 id="intro-2">')
  })

  it('a heading with an id keeps its own', () => {
    const html = renderPortableDocument(doc, { headingIds: true })
    expect(html).toContain('<h2 id="mine">Intro</h2>')
  })

  it('slugs letters and digits of any script and escapes the id', () => {
    const html = renderPortableDocument(
      [
        { type: 'heading', text: 'Æble & Øl 2' },
        { type: 'heading', id: 'a"b', text: 'x' },
      ],
      { headingIds: true },
    )
    expect(html).toContain('<h2 id="æble-øl-2">')
    expect(html).toContain('<h2 id="a&quot;b">')
  })

  it('writes no id without the option', () => {
    const html = renderPortableDocument(doc)
    expect(html).not.toContain(' id=')
    expect(html).toContain('<h2>Intro</h2>')
  })
})
