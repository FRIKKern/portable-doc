import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { PortableDoc, renderPortableDocument, type Block, type PortableDocument } from '../src'

const blocks: Block[] = [{ type: 'paragraph', content: [{ type: 'text', value: 'שלום' }] }]
const root = (html: string) => html.slice(0, html.indexOf('>') + 1)

describe('<PortableDoc> lang and dir on its root', () => {
  it("writes the doc's meta.lang and meta.dir", () => {
    const doc: PortableDocument = { blocks, meta: { lang: 'he', dir: 'rtl' } }
    const html = renderToStaticMarkup(<PortableDoc value={doc} />)
    expect(root(html)).toBe('<div class="bp-paper-surface" lang="he" dir="rtl">')
  })

  it('lets the props override meta', () => {
    const doc: PortableDocument = { blocks, meta: { lang: 'he', dir: 'rtl' } }
    const html = renderToStaticMarkup(<PortableDoc value={doc} lang="pt-BR" dir="ltr" />)
    expect(root(html)).toBe('<div class="bp-paper-surface" lang="pt-BR" dir="ltr">')
  })

  it('takes the props for a bare block array', () => {
    const html = renderToStaticMarkup(<PortableDoc value={blocks} lang="ar" dir="auto" />)
    expect(root(html)).toBe('<div class="bp-paper-surface" lang="ar" dir="auto">')
  })

  it('leaves out a lang that is not a language tag and a dir that is not ltr, rtl or auto', () => {
    const doc: PortableDocument = { blocks, meta: { lang: 'x y', dir: 'sideways' } }
    expect(root(renderToStaticMarkup(<PortableDoc value={doc} />))).toBe(
      '<div class="bp-paper-surface">',
    )
    const bad = { lang: 'x y', dir: 'sideways' as 'ltr' }
    expect(root(renderToStaticMarkup(<PortableDoc value={blocks} {...bad} />))).toBe(
      '<div class="bp-paper-surface">',
    )
  })

  it('writes neither without props or meta', () => {
    expect(root(renderToStaticMarkup(<PortableDoc value={{ blocks }} />))).toBe(
      '<div class="bp-paper-surface">',
    )
  })

  it('leaves renderPortableDocument unchanged', () => {
    const doc: PortableDocument = { blocks, meta: { lang: 'he', dir: 'rtl' } }
    expect(renderPortableDocument(doc)).toBe(renderPortableDocument(blocks))
  })
})
