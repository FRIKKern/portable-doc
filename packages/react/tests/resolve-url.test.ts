import { describe, it, expect } from 'vitest'
import { renderPortableDocument } from '../src'

const toDocs = (href: string) => href.replace(/^\.\/([\w-]+)\.json/, '/docs/$1')

const linkNode = (href: string) => [
  { type: 'paragraph', id: 'p1', content: [{ type: 'link', href, children: [{ type: 'text', value: 'tea' }] }] },
]
const linkMark = (href: string) => [
  { type: 'paragraph', id: 'p1', content: [{ type: 'text', value: 'tea', marks: [{ type: 'link', attrs: { href } }] }] },
]
const image = (src: string) => [{ type: 'image', src, alt: 'cup' }]
const action = (href: string) => [{ type: 'action', label: 'Go', href }]

describe('resolveUrl', () => {
  it('rewrites an inline link, a link mark, an image src and an action href', () => {
    const opts = { resolveUrl: toDocs }
    expect(renderPortableDocument(linkNode('./a.json#x'), opts)).toContain('<a href="/docs/a#x">tea</a>')
    expect(renderPortableDocument(linkMark('./a.json#x'), opts)).toContain('<a href="/docs/a#x">tea</a>')
    expect(renderPortableDocument(image('./a.json#x'), opts)).toContain('<img src="/docs/a#x"')
    expect(renderPortableDocument(action('./a.json#x'), opts)).toContain('<a href="/docs/a#x" class="bp-button">Go</a>')
  })

  it('does not pass #anchors', () => {
    const seen: string[] = []
    const html = renderPortableDocument(linkNode('#top'), {
      resolveUrl: (h) => {
        seen.push(h)
        return '/elsewhere'
      },
    })
    expect(seen).toEqual([])
    expect(html).toContain('<a href="#top">tea</a>')
  })

  it('an answer the renderer refuses writes #', () => {
    const html = renderPortableDocument(linkNode('./a.json'), { resolveUrl: () => 'javascript:x' })
    expect(html).toContain('<a href="#">tea</a>')
    expect(html).not.toContain('javascript:')
  })

  it('a resolver that throws or returns a non-string keeps the address', () => {
    const boom = () => {
      throw new Error('no')
    }
    expect(renderPortableDocument(linkNode('./a.json'), { resolveUrl: boom })).toContain('<a href="./a.json">tea</a>')
    const odd = (() => 42) as unknown as (h: string) => string
    expect(renderPortableDocument(linkNode('./a.json'), { resolveUrl: odd })).toContain('<a href="./a.json">tea</a>')
  })

  it('without the option the HTML is as before', () => {
    for (const doc of [linkNode('./a.json#x'), linkMark('./a.json#x'), image('./a.json#x'), action('./a.json#x')]) {
      const plain = renderPortableDocument(doc)
      expect(plain).toContain('./a.json#x')
      expect(renderPortableDocument(doc, { resolveUrl: undefined })).toBe(plain)
      expect(renderPortableDocument(doc, { resolveUrl: (h) => h })).toBe(plain)
    }
  })
})
