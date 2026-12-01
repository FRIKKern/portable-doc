import { describe, it, expect } from 'vitest'
import { renderPortableDocument } from '../src'

const doc = [
  { type: 'heading', level: 1, id: 'guide', text: 'Guide' },
  { type: 'paragraph', text: 'Guide body' },
  { type: 'heading', level: 2, id: 'install', text: 'Install' },
  { type: 'paragraph', text: 'Install body' },
  { type: 'heading', level: 3, id: 'mac', text: 'Mac' },
  { type: 'paragraph', text: 'Mac body' },
  { type: 'heading', level: 2, id: 'use', text: 'Use' },
  { type: 'paragraph', text: 'Use body' },
]

describe('section option', () => {
  it('renders the heading and the blocks under it, up to the next same-level heading', () => {
    const html = renderPortableDocument(doc, { section: 'install' })
    for (const t of ['Install', 'Install body', 'Mac', 'Mac body']) expect(html).toContain(t)
    for (const t of ['Guide', 'Use']) expect(html).not.toContain(t)
  })

  it('reads a whole { blocks } document the same', () => {
    expect(renderPortableDocument({ blocks: doc }, { section: 'install' })).toBe(
      renderPortableDocument(doc, { section: 'install' }),
    )
  })

  it('renders nothing for an unknown id or a non-heading id', () => {
    expect(renderPortableDocument(doc, { section: 'nope' })).toBe('')
    const withPara = [{ type: 'paragraph', id: 'p', text: 'x' }, ...doc]
    expect(renderPortableDocument(withPara, { section: 'p' })).toBe('')
  })

  it('renders the whole doc without a section', () => {
    const html = renderPortableDocument(doc)
    for (const t of ['Guide body', 'Install body', 'Mac body', 'Use body']) expect(html).toContain(t)
  })
})
