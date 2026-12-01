import { describe, it, expect } from 'vitest'
import { renderPortableDocument } from '../src'

const toDocs = (href: string) => href.replace(/^\.\/([^#]*)\.json/, '/docs/$1')

const doc = [
  { type: 'paragraph', id: 'p1', content: [{ type: 'link', href: './a.json#x', children: [{ type: 'text', value: 'node' }] }] },
  { type: 'paragraph', id: 'p2', content: [{ type: 'text', value: 'mark', marks: [{ type: 'link', attrs: { href: './a.json#x' } }] }] },
  { type: 'image', src: './img.json', alt: 'A' },
  { type: 'action', label: 'Go', href: './a.json#x' },
  { type: 'paragraph', id: 'p3', content: [{ type: 'link', href: '#top', children: [{ type: 'text', value: 'top' }] }] },
]

describe('resolveUrl', () => {
  it('rewrites an inline link, a link mark, an image src and an action href', () => {
    const html = renderPortableDocument(doc, { resolveUrl: toDocs })
    expect(html).toContain('<a href="/docs/a#x">node</a>')
    expect(html).toContain('<a href="/docs/a#x">mark</a>')
    expect(html).toContain('src="/docs/img"')
    expect(html).toContain('<a href="/docs/a#x" class="bp-button">Go</a>')
    expect(html).not.toContain('./a.json')
  })

  it('does not pass a #anchor to the resolver', () => {
    const seen: string[] = []
    const html = renderPortableDocument(doc, { resolveUrl: (h) => (seen.push(h), '/x') })
    expect(seen).not.toContain('#top')
    expect(seen).toContain('./a.json#x')
    expect(html).toContain('<a href="#top">top</a>')
  })

  it('writes # for an answer the renderer refuses', () => {
    const html = renderPortableDocument(doc.slice(0, 1), { resolveUrl: () => 'javascript:x' })
    expect(html).toContain('<a href="#">node</a>')
    expect(html).not.toContain('javascript')
  })

  it('keeps the address when the resolver throws or answers a non-string', () => {
    const throws = () => {
      throw new Error('no')
    }
    for (const resolveUrl of [throws, () => 42, () => undefined]) {
      expect(renderPortableDocument(doc, { resolveUrl: resolveUrl as never })).toBe(renderPortableDocument(doc))
    }
  })

  it('without the option, renders as before', () => {
    const html = renderPortableDocument(doc)
    expect(html).toContain('<a href="./a.json#x">node</a>')
    expect(html).toContain('src="./img.json"')
    expect(renderPortableDocument(doc, { resolveUrl: undefined })).toBe(html)
  })
})
