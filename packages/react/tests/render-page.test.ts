import { describe, it, expect } from 'vitest'
import { renderPage, renderPortableDocument } from '../src'

const blocks = [{ type: 'paragraph', id: 'p1', content: [{ type: 'text', value: 'tea' }] }]
// A doc with a top-level title, as the CLI and the playground store it.
const titled = (title: string) => ({ title, blocks })

describe('renderPage', () => {
  it("a doc titled 'A <b>' gives a whole page with that title escaped and the render in the paper-surface div", () => {
    const page = renderPage(titled('A <b>'))
    expect(page.startsWith('<!doctype html>\n')).toBe(true)
    expect(page).toContain('<title>A &lt;b&gt;</title>')
    expect(page).toContain(`<div class="bp-paper-surface">${renderPortableDocument(blocks)}</div>`)
    expect(page.trimEnd().endsWith('</html>')).toBe(true)
  })

  it('the title option wins over the doc title, and with neither the title is PortableDoc', () => {
    expect(renderPage(titled('Doc'), { title: 'Mine' })).toContain('<title>Mine</title>')
    expect(renderPage(blocks)).toContain('<title>PortableDoc</title>')
  })

  it("cssHref '/s.css' gives one stylesheet link, and css 'p{}' gives it in a style element", () => {
    const linked = renderPage(blocks, { cssHref: '/s.css' })
    expect(linked.split('<link rel="stylesheet" href="/s.css">').length - 1).toBe(1)
    expect(linked).not.toContain('<style>')
    const inline = renderPage(blocks, { css: 'p{}' })
    expect(inline).toContain('<style>\np{}\n</style>')
    expect(inline).not.toContain('<link')
  })

  it('a </style> in css cannot end the style element early, and a quote in cssHref stays in its attribute', () => {
    const page = renderPage(blocks, { css: 'p{}</style><script>x</script>', cssHref: '/a".css' })
    expect(page).not.toContain('</style><script>')
    expect(page).toContain('<link rel="stylesheet" href="/a&quot;.css">')
  })

  it("passes the render options on, and writes the doc's lang and dir like <PortableDoc>", () => {
    const heading = [{ type: 'heading', level: 1, text: 'Install' }]
    expect(renderPage(heading, { headingIds: true })).toContain(renderPortableDocument(heading, { headingIds: true }))
    const page = renderPage({ blocks, meta: { lang: 'he', dir: 'rtl' } }, { className: 'wide' })
    expect(page).toContain('<html lang="he">')
    expect(page).toContain('<div class="bp-paper-surface wide" lang="he" dir="rtl">')
  })
})
