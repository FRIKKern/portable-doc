import { describe, it, expect } from 'vitest'
import { renderPortableDocument } from '../src'

const toDocs = (href: string) => href.replace(/^\.\/(\w+)\.json/, '/docs/$1')

const doc = (href: string) => [
  { type: 'paragraph', id: 'p1', content: [{ type: 'link', href, children: [{ type: 'text', value: 'node' }] }] },
  { type: 'paragraph', id: 'p2', content: [{ type: 'text', value: 'mark', marks: [{ type: 'link', attrs: { href } }] }] },
  { type: 'image', src: href, alt: 'A' },
  { type: 'action', label: 'Go', href },
]

describe('resolveUrl', () => {
  it('rewrites an inline link, a link mark, an image src and an action href', () => {
    const html = renderPortableDocument(doc('./a.json#x'), { resolveUrl: toDocs })
    expect(html).toContain('<a href="/docs/a#x">node</a>')
    expect(html).toContain('<a href="/docs/a#x">mark</a>')
    expect(html).toContain('src="/docs/a#x"')
    expect(html).toContain('<a href="/docs/a#x" class="bp-button">Go</a>')
    expect(html).not.toContain('./a.json')
  })

  it('does not pass a #anchor', () => {
    const seen: string[] = []
    const html = renderPortableDocument(doc('#top'), { resolveUrl: (h) => (seen.push(h), '/elsewhere') })
    expect(seen).toEqual([])
    expect(html).toContain('<a href="#top">node</a>')
  })

  it('writes # for an answer the renderer refuses', () => {
    const html = renderPortableDocument(doc('./a.json'), { resolveUrl: () => 'javascript:x' })
    expect(html).toContain('<a href="#">node</a>')
    expect(html).toContain('<a href="#">mark</a>')
    expect(html).not.toContain('javascript:')
  })

  it('keeps the address when the resolver throws or returns a non-string', () => {
    const plain = renderPortableDocument(doc('./a.json#x'))
    const throws = () => {
      throw new Error('no')
    }
    expect(renderPortableDocument(doc('./a.json#x'), { resolveUrl: throws })).toBe(plain)
    const odd = (() => 42) as unknown as (h: string) => string
    expect(renderPortableDocument(doc('./a.json#x'), { resolveUrl: odd })).toBe(plain)
  })

  it('without the option writes the same HTML as before', () => {
    const html = renderPortableDocument(doc('./a.json#x'))
    expect(html).toContain('<a href="./a.json#x">node</a>')
    expect(html).toContain('src="./a.json#x"')
    expect(renderPortableDocument(doc('./a.json#x'), { resolveUrl: undefined })).toBe(html)
  })
})
