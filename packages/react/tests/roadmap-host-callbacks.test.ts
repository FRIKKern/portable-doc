import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// An unplaced roadmap lists its rows through the tasks emitter itself, not through the block
// dispatcher: that list is part of the roadmap, so the host's callbacks run for the roadmap only.
const unplaced = [{ type: 'roadmap', id: 'r1', snapshot: [{ title: 'Row', status: 'done' }] } as Block]

describe('an unplaced roadmap and the host callbacks', () => {
  it('blockAttributes adds its attribute once, to the roadmap', () => {
    const html = renderPortableDocument(unplaced, { blockAttributes: () => ({ 'data-x': '1' }) })
    expect(html).toContain('Row')
    expect(html.match(/data-x="1"/g)).toHaveLength(1)
  })

  it('blockAttributes is asked about the roadmap only', () => {
    const seen: string[] = []
    renderPortableDocument(unplaced, {
      blockAttributes: (block) => {
        seen.push(String(block.type))
        return {}
      },
    })
    expect(seen).toEqual(['roadmap'])
  })

  it('a tasks override does not replace part of the roadmap', () => {
    const html = renderPortableDocument(unplaced, { blockOverrides: { tasks: () => '<p>host</p>' } })
    expect(html).not.toContain('host')
    expect(html).toContain('Row')
  })
})
