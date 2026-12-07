import { describe, it, expect } from 'vitest'
import { renderPortableDocument } from '../src'

const para = (content: unknown[]) => [{ type: 'paragraph', content }]

describe('link title attribute on HTML export', () => {
  it('emits an escaped title attribute on link nodes and link marks', () => {
    const html = renderPortableDocument(
      para([
        { type: 'link', href: 'https://example.com/guide', title: 'The "full" <guide> & \'notes\'', children: [{ type: 'text', value: 'guide' }] },
        ' ',
        { type: 'text', value: 'flat', marks: [{ type: 'link', href: '/flat', title: 'Flat & "quoted"' }] },
        ' ',
        { type: 'text', value: 'attrs', marks: [{ type: 'link', attrs: { href: '/attrs', title: '<Attrs> title' } }] },
      ]),
    )
    expect(html).toContain('<a href="https://example.com/guide" title="The &quot;full&quot; &lt;guide&gt; &amp; &#39;notes&#39;">guide</a>')
    expect(html).toContain('<a href="/flat" title="Flat &amp; &quot;quoted&quot;">flat</a>')
    expect(html).toContain('<a href="/attrs" title="&lt;Attrs&gt; title">attrs</a>')
  })

  it('omits title when absent or blank and leaves nested links as spans', () => {
    const html = renderPortableDocument(
      para([
        { type: 'link', href: 'https://example.com/a', children: [{ type: 'text', value: 'plain' }] },
        ' ',
        { type: 'link', href: 'https://example.com/b', title: '   ', children: [{ type: 'text', value: 'blank' }] },
        ' ',
        {
          type: 'link',
          href: 'https://example.com/outer',
          title: 'Outer',
          children: [{ type: 'link', href: 'https://example.com/inner', title: 'Inner', children: [{ type: 'text', value: 'nested' }] }],
        },
      ]),
    )
    expect(html).toContain('<a href="https://example.com/a">plain</a>')
    expect(html).toContain('<a href="https://example.com/b">blank</a>')
    expect(html).toContain('<a href="https://example.com/outer" title="Outer"><span>nested</span></a>')
    expect(html).not.toContain('Inner')
  })
})
