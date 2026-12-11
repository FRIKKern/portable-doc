import { describe, it, expect } from 'vitest'
import { renderPortableDocument } from '../src'

const para = (children: unknown[]) => [{ type: 'paragraph', id: 'p1', content: children }]
const anchors = (html: string) => (html.match(/<a[\s>]/g) ?? []).length

// HTML forbids an anchor inside an anchor; a link mark under a link writes a span.
describe('a link never nests inside a link', () => {
  it('a link node whose child text carries a link mark renders one <a>', () => {
    const html = renderPortableDocument(
      para([
        {
          type: 'link',
          href: 'https://example.com/outer',
          children: [{ type: 'text', value: 'tea', marks: [{ type: 'link', attrs: { href: 'https://example.com/inner' } }] }],
        },
      ]),
    )
    expect(anchors(html)).toBe(1)
    expect(html).toContain('href="https://example.com/outer"')
    expect(html).toContain('tea')
  })

  it('a text with two link marks renders one <a>, for the first mark', () => {
    const html = renderPortableDocument(
      para([
        {
          type: 'text',
          value: 'tea',
          marks: [
            { type: 'link', attrs: { href: 'https://example.com/first' } },
            { type: 'link', attrs: { href: 'https://example.com/second' } },
          ],
        },
      ]),
    )
    expect(anchors(html)).toBe(1)
    expect(html).toContain('href="https://example.com/first"')
  })

  it('a tag node inside a link node renders one <a>, the tag as a span', () => {
    const html = renderPortableDocument(
      para([{ type: 'link', href: 'https://example.com/outer', children: [{ type: 'tag', name: 'tea' }] }]),
    )
    expect(anchors(html)).toBe(1)
    expect(html).toContain('<span data-tag="tea" class="bp-tag">#tea</span>')
  })

  it('a text with a link mark then a tag mark renders one <a>', () => {
    const html = renderPortableDocument(
      para([
        {
          type: 'text',
          value: 'tea',
          marks: [{ type: 'link', attrs: { href: 'https://example.com/outer' } }, { type: 'tag', attrs: { name: 'tea' } }],
        },
      ]),
    )
    expect(anchors(html)).toBe(1)
    expect(html).toContain('href="https://example.com/outer"')
    expect(html).toContain('data-tag="tea" class="bp-tag"')
  })

  it('a link whose children hold a bare array with a link or a tag renders one <a>', () => {
    const html = renderPortableDocument(
      para([{ type: 'link', href: '/a', children: [[{ type: 'link', href: '/b', children: ['x'] }]] }]),
    )
    expect(anchors(html)).toBe(1)
    expect(html).toContain('href="/a"')
    expect(html).toContain('x')
    const tagged = renderPortableDocument(para([{ type: 'link', href: '/a', children: [[{ type: 'tag', name: 'tea' }]] }]))
    expect(anchors(tagged)).toBe(1)
    expect(tagged).toContain('<span data-tag="tea" class="bp-tag">#tea</span>')
  })

  it('uses the default wikilink text inside a link node or mark', () => {
    const calls: unknown[] = []
    const link = { type: 'link', href: '/doc' }
    const wiki = { type: 'wikilink', target: 'Page', alias: 'Read' }
    const html = renderPortableDocument(para([
      { ...link, children: [wiki] },
      { type: 'text', value: 'Page', marks: [link, wiki] },
      { type: 'text', value: 'Page', marks: [wiki, link] },
      wiki,
    ]), {
      wikilink: (node) => {
        calls.push(node)
        return '<a href="/wiki">Wiki</a>'
      },
    })
    expect(calls).toEqual([wiki])
    expect(anchors(html)).toBe(4)
    expect(html.match(/class="bp-wikilink bp-wikilink--unresolved">Read<\/span>/g)).toHaveLength(3)
  })

  const tag = { type: 'tag', name: 'tea & cake' }
  const wiki = { type: 'wikilink', target: 'Page' }
  it.each([
    ['children', { ...wiki, children: [tag, { type: 'link', href: '/inner', children: ['Read'] }] }],
    ['marks', { type: 'text', value: 'Page', marks: [wiki, tag] }],
  ] as const)('gives a host wikilink anchor a label without inner anchors (%s)', (_, node) => {
    const html = renderPortableDocument(para([node]), {
      wikilink: (_node, label) => `<a href="/wiki">${label}</a>`,
    })
    expect(anchors(html)).toBe(1)
    expect(html).toContain('<a href="/wiki">')
    expect(html).toContain('<span data-tag="tea &amp; cake" class="bp-tag">#tea &amp; cake</span>')
  })

  it('keeps tags clickable in the default wikilink label', () => {
    const html = renderPortableDocument(para([{ ...wiki, children: [tag] }]))
    expect(html).toContain('<a href="/tags/tea%20%26%20cake" data-tag="tea &amp; cake" class="bp-tag">#tea &amp; cake</a>')
  })
})
