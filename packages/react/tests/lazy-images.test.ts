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
      expect(tag.match(/ loading=/g)).toHaveLength(1)
      expect(tag.match(/ decoding=/g)).toHaveLength(1)
      expect(tag).toContain(' loading="lazy" decoding="async"')
    }
  })

  it('loads article images lazily by default and leaves field images alone', () => {
    const tags = imgs(renderPortableDocument(doc, { blocks: fieldBlocks }))
    expect(tags).toHaveLength(4)
    for (const tag of tags.slice(0, 3)) {
      expect(tag).toContain('data-bp-lightboxable="true" loading="lazy" decoding="async" style=')
    }
    expect(tags[3]).toContain('class="bp-field__img"')
    expect(tags[3]).not.toMatch(/ loading=| decoding=/)
  })
})
