import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// A toc level is a positive whole number or an all-digit string; anything else is level 1.
const toc = (items: unknown[]) =>
  renderPortableDocument([{ type: 'toc', numbered: true, items } as Block], {})

describe('a toc item level that is not a whole number', () => {
  it('renders at level 1 with a whole-number label', () => {
    const out = toc([
      { text: 'One', level: 1 },
      { text: 'Half', level: 1.5 },
      { text: 'Px', level: '2px' },
    ])
    expect(out).not.toContain('data-level="1.5"')
    expect(out).not.toContain('NaN')
    expect(out.match(/data-level="1"/g)?.length).toBe(3)
    expect(out).toContain('2. Half')
    expect(out).toContain('3. Px')
  })

  it('reads an all-digit string as its number', () => {
    const out = toc([
      { text: 'One', level: 1 },
      { text: 'Two', level: '2' },
    ])
    expect(out).toContain('data-level="2"')
    expect(out).toContain('1.1. Two')
  })
})
