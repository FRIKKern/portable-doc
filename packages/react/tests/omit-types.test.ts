import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// `omitTypes` leaves out blocks of the chosen types wherever they sit, so one doc can
// hold both what readers see and notes they should not.
const t = (value: string) => ({ type: 'text', value })
const p = (value: string) => ({ type: 'paragraph', content: [t(value)] }) as Block
const callout = (value: string) => ({ type: 'callout', tone: 'info', content: [t(value)] }) as Block
const section = (blocks: Block[]) => ({ type: 'section', blocks }) as Block
const doc: Block[] = [p('intro'), callout('top note'), section([p('inside'), callout('nested note'), p('after')])]

describe('omitTypes option', () => {
  it('leaves out a top-level callout and one nested in a section, keeping the rest', () => {
    const html = renderPortableDocument(doc, { omitTypes: ['callout'] })
    for (const w of ['intro', 'inside', 'after']) expect(html).toContain(w)
    for (const w of ['top note', 'nested note', 'bp-callout']) expect(html).not.toContain(w)
    expect(html).toBe(renderPortableDocument([p('intro'), section([p('inside'), p('after')])]))
  })

  it('takes a whole { blocks } document and leaves the input unchanged', () => {
    const copy = JSON.parse(JSON.stringify(doc))
    expect(renderPortableDocument({ blocks: doc }, { omitTypes: ['callout'] })).toBe(
      renderPortableDocument(doc, { omitTypes: ['callout'] }),
    )
    expect(doc).toEqual(copy)
  })

  it('renders as without it for a type no block has, an empty list, or a non-array', () => {
    const plain = renderPortableDocument(doc)
    expect(plain).toContain('nested note')
    expect(renderPortableDocument(doc, { omitTypes: ['nope'] })).toBe(plain)
    expect(renderPortableDocument(doc, { omitTypes: [] })).toBe(plain)
    expect(renderPortableDocument(doc, { omitTypes: 'callout' as unknown as string[] })).toBe(plain)
  })
})
