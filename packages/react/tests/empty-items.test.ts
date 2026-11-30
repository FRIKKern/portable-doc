import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// An item with nothing to show writes no empty shell: no blank bp-card, bp-note or
// bp-pnode (with its arrow). The text writers already leave such items out.
const count = (html: string, cls: string) => html.split(`class="${cls}"`).length - 1

describe('empty items', () => {
  it('cards render only the filled item', () => {
    const html = renderPortableDocument([{ type: 'cards', items: [{}, { title: 'B' }] } as Block])
    expect(count(html, 'bp-card')).toBe(1)
  })

  it('notes render only the filled item', () => {
    const html = renderPortableDocument([{ type: 'notes', items: [{}, { label: 'A' }] } as Block])
    expect(count(html, 'bp-note')).toBe(1)
  })

  it('pipeline renders only the filled node, with no arrow', () => {
    const html = renderPortableDocument([{ type: 'pipeline', nodes: [{}, { title: 'C' }] } as Block])
    expect(count(html, 'bp-pnode')).toBe(1)
    expect(html).not.toContain('bp-pipe__arr')
  })

  it('a list of only empty items writes nothing', () => {
    for (const b of [
      { type: 'cards', items: [{}] },
      { type: 'notes', items: [{}] },
      { type: 'pipeline', nodes: [{}] },
    ])
      expect(renderPortableDocument([b as Block])).not.toMatch(/bp-(cards|notes|pipe)/)
  })
})
