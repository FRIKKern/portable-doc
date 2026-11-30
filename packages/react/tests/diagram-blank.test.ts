import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

const diagram = (extra: Record<string, unknown>) =>
  renderPortableDocument([{ type: 'diagram', ...extra } as Block], {})

describe('a diagram with a blank source', () => {
  it('renders nothing when there is no caption', () => {
    expect(diagram({ source: '  ' })).toBe('')
  })

  it('keeps the caption and writes no mermaid block', () => {
    const out = diagram({ source: '  ', caption: 'Fig' })
    expect(out).toContain('Fig')
    expect(out).not.toContain('mermaid')
  })

  it('still writes the mermaid block for a real source', () => {
    expect(diagram({ source: 'graph TD; A-->B' })).toContain('<pre class="mermaid">')
  })
})
