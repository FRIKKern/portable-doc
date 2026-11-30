import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// task-detail's papers rail drops blank and non-string entries before it
// counts or slices, as the plain-text renderer does.
const detail = (papers: unknown[]) =>
  renderPortableDocument([{ type: 'task-detail', title: 'T', papers } as unknown as Block])

describe('task-detail papers rail', () => {
  it('renders one row for one real paper among blanks', () => {
    const html = detail(['', 'a', null])
    expect(html.match(/bp-rail__paper/g)?.length).toBe(1)
    expect(html).toContain('▸ a')
  })

  it('shows no Papers label when every entry is blank', () => {
    expect(detail([''])).not.toContain('Papers')
  })

  it('counts only real papers toward the overflow', () => {
    const html = detail([...Array(5).fill(''), ...Array.from({ length: 10 }, (_, i) => `p${i}`)])
    expect(html.match(/bp-rail__paper/g)?.length).toBe(10)
    expect(html).not.toContain('bp-rail__more')
  })
})
