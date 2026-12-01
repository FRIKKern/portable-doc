import { describe, it, expect } from 'vitest'
import { headingAnchors, renderPortableDocument } from '../src'

const doc = [
  { type: 'heading', level: 1, text: 'Setup' },
  { type: 'paragraph', text: 'Body' },
  { type: 'heading', level: 2, id: 'intro', text: 'Setup' },
  {
    type: 'section',
    blocks: [{ type: 'h3', content: [{ type: 'text', value: 'Setup' }] }],
  },
  { type: 'h2', text: 'Setup' },
]

const renderedIds = (value: unknown) =>
  [...renderPortableDocument(value as never, { headingIds: true }).matchAll(/<h[1-6] id="([^"]*)"/g)].map(
    (m) => m[1],
  )

describe('headingAnchors', () => {
  it('gives the ids a headingIds render writes, in order', () => {
    const anchors = headingAnchors(doc)
    expect(anchors.map((a) => a.id)).toEqual(renderedIds(doc))
    expect(anchors).toEqual([
      { level: 1, text: 'Setup', id: 'setup' },
      { level: 2, text: 'Setup', id: 'intro' },
      { level: 3, text: 'Setup', id: 'setup-2' },
      { level: 2, text: 'Setup', id: 'setup-3' },
    ])
  })

  it('reads a whole { blocks } document the same as its array', () => {
    expect(headingAnchors({ blocks: doc })).toEqual(headingAnchors(doc))
  })

  it('gives [] for a doc without headings', () => {
    expect(headingAnchors([{ type: 'paragraph', text: 'Only words' }])).toEqual([])
    expect(headingAnchors(null)).toEqual([])
  })
})
