import { describe, it, expect } from 'vitest'
import { renderPortableDocument } from '../src'
import { fieldBlocks } from '../src/field-blocks'

const doc = [
  { type: 'image', src: '/a.png', alt: 'A' },
  { type: 'figure', caption: 'Figure 1. B', child: { type: 'image', src: '/b.png', alt: 'B' } },
  { type: 'card', slots: { media: [{ src: '/c.png', alt: 'C' }], title: [{ type: 'heading', level: 3, text: 'T' }] } },
  { type: 'field-image', label: 'Cover', value: '/d.png' },
]

const imgs = (html: string) => html.match(/<img\b[^>]*>/g) ?? []

describe('lazyImages', () => {
  it('marks every image lazy: image, figure, card media and field image', () => {
    const tags = imgs(renderPortableDocument(doc, { blocks: fieldBlocks, lazyImages: true }))
    expect(tags).toHaveLength(4)
    for (const tag of tags) {
      expect(tag).toContain(' loading="lazy"')
      expect(tag).toContain(' decoding="async"')
    }
  })

  it('marks no image without the option', () => {
    const html = renderPortableDocument(doc, { blocks: fieldBlocks })
    expect(imgs(html)).toHaveLength(4)
    expect(html).not.toContain('loading=')
    expect(html).not.toContain('decoding=')
  })
})
