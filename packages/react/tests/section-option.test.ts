import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// `section` renders one top-level heading and the blocks under it, up to the next
// heading of the same or a higher level, as the MCP section tool cuts it.
const h = (id: string, level: number) => ({ type: 'heading', id, level, text: id }) as Block
const p = (value: string) => ({ type: 'paragraph', content: [{ type: 'text', value }] }) as Block
const doc: Block[] = [
  h('guide', 1), p('guide text'),
  h('install', 2), p('install text'),
  h('mac', 3), p('mac text'),
  h('use', 2), p('use text'),
]

describe('section option', () => {
  it('renders the heading, its subsections and their blocks only', () => {
    const html = renderPortableDocument(doc, { section: 'install' })
    for (const w of ['install text', 'mac text', '>install<', '>mac<']) expect(html).toContain(w)
    for (const w of ['guide text', 'use text', '>guide<', '>use<']) expect(html).not.toContain(w)
    expect(html).toBe(renderPortableDocument(doc.slice(2, 6)))
  })

  it('takes a whole { blocks } document too', () => {
    expect(renderPortableDocument({ blocks: doc }, { section: 'use' })).toBe(renderPortableDocument(doc.slice(6)))
  })

  it('renders nothing for an id no heading has, or a block that is not a heading', () => {
    expect(renderPortableDocument(doc, { section: 'nope' })).toBe('')
    expect(renderPortableDocument([{ ...p('x'), id: 'para' } as Block], { section: 'para' })).toBe('')
  })

  it('renders the whole doc without a section', () => {
    expect(renderPortableDocument(doc)).toContain('guide text')
    expect(renderPortableDocument(doc)).toContain('use text')
  })
})
