import { describe, it, expect } from 'vitest'
import { renderPortableDocument } from '../src'

const docs = (href: string) => (href.startsWith('./') ? href.replace(/^\.\/(\w+)\.json/, '/docs/$1') : href)

const doc = (href: string) => [
  { type: 'paragraph', id: 'p1', content: [{ type: 'link', href, children: [{ type: 'text', value: 'node' }] }] },
  { type: 'paragraph', id: 'p2', content: [{ type: 'text', value: 'mark', marks: [{ type: 'link', attrs: { href } }] }] },
  { type: 'image', src: './a.png', alt: 'pic' },
  { type: 'action', label: 'Go', href },
]

describe('resolveUrl', () => {
  it('rewrites an inline link, a link mark, an image src and an action href', () => {
    const resolveUrl = (href: string) => (href === './a.png' ? 'https://img.example.com/a.png' : docs(href))
    const html = renderPortableDocument(doc('./a.json#x'), { resolveUrl })
    expect(html).toContain('<a href="/docs/a#x">node</a>')
    expect(html).toContain('<a href="/docs/a#x">mark</a>')
    expect(html).toContain('<img src="https://img.example.com/a.png"')
    expect(html).toContain('<a href="/docs/a#x" class="bp-button">Go</a>')
    expect(html).not.toContain('a.json')
  })

  it('does not pass a #anchor', () => {
    const seen: string[] = []
    const html = renderPortableDocument(doc('#top'), { resolveUrl: (h) => (seen.push(h), '/elsewhere') })
    expect(seen).toEqual(['./a.png'])
    expect(html).toContain('<a href="#top">node</a>')
  })

  it('writes # for an answer the URL check refuses', () => {
    const html = renderPortableDocument(doc('./a.json'), { resolveUrl: () => 'javascript:x' })
    expect(html).toContain('<a href="#">node</a>')
    expect(html).toContain('<a href="#" class="bp-button">Go</a>')
    expect(html).not.toContain('javascript')
  })

  it('keeps the address when the resolver throws or returns a non-string', () => {
    const plain = renderPortableDocument(doc('./a.json#x'))
    const thrower = () => {
      throw new Error('no')
    }
    expect(renderPortableDocument(doc('./a.json#x'), { resolveUrl: thrower })).toBe(plain)
    expect(renderPortableDocument(doc('./a.json#x'), { resolveUrl: (() => 42) as never })).toBe(plain)
    expect(plain).toContain('<a href="./a.json#x">node</a>')
  })

  it('without the option writes the same HTML as before', () => {
    expect(renderPortableDocument(doc('./a.json#x'), { resolveUrl: undefined })).toBe(renderPortableDocument(doc('./a.json#x')))
    expect(renderPortableDocument(doc('./a.json#x'))).toContain('<img src="./a.png"')
  })
})
