import { describe, it, expect } from 'vitest'
import { renderPortableDocument } from '../src'

const NEW_TAB = ' target="_blank" rel="noopener noreferrer"'

const marked = (href: string) => [
  { type: 'paragraph', id: 'p1', content: [{ type: 'text', value: 'tea', marks: [{ type: 'link', attrs: { href } }] }] },
]
const linkNode = (href: string) => [
  { type: 'paragraph', id: 'p1', content: [{ type: 'link', href, children: [{ type: 'text', value: 'tea' }] }] },
]

describe('externalLinks', () => {
  it("an https link mark opens in a new tab with 'new-tab', not without", () => {
    const doc = marked('https://example.com/a')
    expect(renderPortableDocument(doc, { externalLinks: 'new-tab' })).toContain(
      `<a href="https://example.com/a"${NEW_TAB}>tea</a>`,
    )
    const plain = renderPortableDocument(doc)
    expect(plain).toContain('<a href="https://example.com/a">tea</a>')
    expect(plain).not.toContain('target=')
  })

  it('an http link node and an action button open in a new tab', () => {
    expect(renderPortableDocument(linkNode('http://example.com/b'), { externalLinks: 'new-tab' })).toContain(
      `<a href="http://example.com/b"${NEW_TAB}>tea</a>`,
    )
    const action = [{ type: 'action', label: 'Go', href: 'https://example.com/c' }]
    expect(renderPortableDocument(action, { externalLinks: 'new-tab' })).toContain(
      `<a href="https://example.com/c"${NEW_TAB} class="bp-button">Go</a>`,
    )
  })

  it('#anchors, relative and mailto links never open in a new tab', () => {
    for (const href of ['#intro', '/docs/start', './next', 'mailto:a@example.com']) {
      for (const doc of [marked(href), linkNode(href)]) {
        const html = renderPortableDocument(doc, { externalLinks: 'new-tab' })
        expect(html).toContain('>tea</a>')
        expect(html).not.toContain('target=')
      }
    }
  })
})
