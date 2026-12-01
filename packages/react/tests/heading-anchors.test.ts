import { describe, it, expect } from 'vitest'
import { headingAnchors, renderPortableDocument } from '../src'

const doc = [
  { type: 'heading', level: 1, id: 'intro', text: 'Setup' },
  { type: 'paragraph', text: 'Body' },
  {
    type: 'section',
    blocks: [
      { type: 'heading', level: 2, text: 'Setup' },
      { type: 'paragraph', text: 'Nested' },
    ],
  },
  { type: 'h3', content: [{ type: 'text', value: 'Setup' }] },
  { type: 'heading', content: [{ type: 'text', value: 'Æble & Øl' }] },
]

const idsInHtml = (html: string) => [...html.matchAll(/<h[1-6] id="([^"]*)"/g)].map((m) => m[1])

describe('headingAnchors', () => {
  it('gives the ids a headingIds render writes, in order', () => {
    const anchors = headingAnchors(doc)
    expect(anchors.map((a) => a.id)).toEqual(idsInHtml(renderPortableDocument(doc, { headingIds: true })))
    expect(anchors.map((a) => a.id)).toEqual(['intro', 'setup', 'setup-2', 'æble-øl'])
  })

  it('gives each heading its level and text', () => {
    expect(headingAnchors(doc).map(({ level, text }) => ({ level, text }))).toEqual([
      { level: 1, text: 'Setup' },
      { level: 2, text: 'Setup' },
      { level: 3, text: 'Setup' },
      { level: 2, text: 'Æble & Øl' },
    ])
  })

  it('reads a document object as the renderer does', () => {
    expect(headingAnchors({ blocks: doc }).map((a) => a.id)).toEqual(['intro', 'setup', 'setup-2', 'æble-øl'])
  })

  it('gives [] for a doc without headings', () => {
    expect(headingAnchors([{ type: 'paragraph', text: 'Only prose' }])).toEqual([])
    expect(headingAnchors([])).toEqual([])
    expect(headingAnchors(null)).toEqual([])
  })
})
