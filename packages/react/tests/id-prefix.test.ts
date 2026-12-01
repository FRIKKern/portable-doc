import { describe, it, expect } from 'vitest'
import { headingAnchors, renderPortableDocument, type Block } from '../src'

const doc: Block[] = [
  { type: 'heading', level: 2, text: 'Install' },
  { type: 'paragraph', text: 'Body' },
  { type: 'heading', level: 2, text: 'Install' },
]

// The id attributes on h1–h6 in a render, in order.
const ids = (html: string) => [...html.matchAll(/<h[1-6] id="([^"]*)"/g)].map((m) => m[1])

describe('idPrefix', () => {
  it('writes the prefix before every heading id, still unique in the render', () => {
    expect(ids(renderPortableDocument(doc, { headingIds: true, idPrefix: 'a-' }))).toEqual(['a-install', 'a-install-2'])
  })

  it('gives headingAnchors the same ids', () => {
    expect(headingAnchors(doc, { idPrefix: 'a-' }).map((a) => a.id)).toEqual(['a-install', 'a-install-2'])
  })

  it('ignores a prefix with anything but letters, digits, - and _', () => {
    expect(ids(renderPortableDocument(doc, { headingIds: true, idPrefix: 'a b' }))).toEqual(['install', 'install-2'])
    expect(headingAnchors(doc, { idPrefix: 'a b' }).map((a) => a.id)).toEqual(['install', 'install-2'])
  })

  it('writes no id without headingIds', () => {
    expect(renderPortableDocument(doc, { idPrefix: 'a-' })).not.toContain(' id=')
  })
})
