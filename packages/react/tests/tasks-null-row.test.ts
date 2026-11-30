import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// A null row in a tasks snapshot reads as an empty row, as the task board reads it: the other rows
// still render and the whole render never throws. Roadmap's unplaced fallback goes the same way.
const snapshot = [null, { title: 'A' }]

describe('a tasks block with a null snapshot row', () => {
  for (const type of ['tasks', 'task-list', 'roadmap']) {
    it(`${type} renders the other rows`, () => {
      let html = ''
      expect(() => {
        html = renderPortableDocument([{ type, snapshot } as unknown as Block], {})
      }).not.toThrow()
      expect(html).toContain('>A</span>')
    })
  }
})
