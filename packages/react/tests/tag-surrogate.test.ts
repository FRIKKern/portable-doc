import { describe, it, expect } from 'vitest'
import { renderPortableDocument } from '../src'

const para = (children: unknown[]) => [{ type: 'paragraph', id: 'p1', content: children }]

// encodeURIComponent throws URIError on a lone surrogate; a tag degrades instead.
describe('a tag name with a lone surrogate', () => {
  it('a tag node renders a bp-tag link and does not throw', () => {
    const html = renderPortableDocument(para([{ type: 'tag', name: 'a\ud800' }]))
    expect(html).toContain('class="bp-tag"')
    expect(html).toContain('href="/tags/a%EF%BF%BD"')
  })

  it('a tag mark renders a bp-tag link and does not throw', () => {
    const html = renderPortableDocument(
      para([{ type: 'text', value: 'x', marks: [{ type: 'tag', attrs: { name: '\udc00b' } }] }]),
    )
    expect(html).toContain('href="/tags/%EF%BF%BDb"')
  })

  it('a well-formed pair still encodes as before', () => {
    const html = renderPortableDocument(para([{ type: 'tag', name: '😀' }]))
    expect(html).toContain(`href="/tags/${encodeURIComponent('😀')}"`)
  })
})
