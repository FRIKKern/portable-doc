import { describe, it, expect } from 'vitest'
import { headingAnchors, renderPortableDocument, type Block } from '../src'

const doc: Block[] = [
  { type: 'heading', level: 1, id: 'intro', text: 'Setup' },
  { type: 'paragraph', text: 'Body' },
  {
    type: 'section',
    blocks: [
      { type: 'paragraph', text: 'Lead' },
      { type: 'h3', content: [{ type: 'text', value: 'Setup' }] },
    ],
  },
  { type: 'heading', level: 2, text: 'Setup' },
  { type: 'heading', text: 'Æble & Øl 2' },
]

// The id attributes on h1–h6 in the headingIds render, in order.
const renderedIds = (value: Block[]) =>
  [...renderPortableDocument(value, { headingIds: true }).matchAll(/<h[1-6] id="([^"]*)"/g)].map((m) =>
    m[1]!.replace(/&quot;/g, '"').replace(/&amp;/g, '&'),
  )

describe('headingAnchors', () => {
  it('gives the ids the headingIds render writes, in render order', () => {
    const anchors = headingAnchors(doc)
    expect(anchors.map((a) => a.id)).toEqual(renderedIds(doc))
    expect(anchors.map((a) => a.id)).toEqual(['intro', 'setup', 'setup-2', 'æble-øl-2'])
  })

  it('gives each heading its level and text', () => {
    expect(headingAnchors(doc).map(({ level, text }) => [level, text])).toEqual([
      [1, 'Setup'],
      [3, 'Setup'],
      [2, 'Setup'],
      [2, 'Æble & Øl 2'],
    ])
  })

  it('reads a whole { blocks } document the same', () => {
    expect(headingAnchors({ blocks: doc })).toEqual(headingAnchors(doc))
  })

  it('gives [] for a doc without headings', () => {
    expect(headingAnchors([{ type: 'paragraph', text: 'Only' }])).toEqual([])
    expect(headingAnchors(null)).toEqual([])
  })
})
