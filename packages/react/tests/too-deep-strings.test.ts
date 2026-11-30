import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// The too-deep notice is read through the strings map, for a cut block
// (capDepth) and a cut inline run (withTooDeepNotice), and drawn escaped.
const strings = { 'Nested too deep to show': '<d>' }

const deep = (n: number, wrap: (inner: unknown) => unknown, leaf: unknown): unknown => {
  let node = leaf
  for (let i = 0; i < n; i++) node = wrap(node)
  return node
}

describe('too-deep notice strings', () => {
  it('translates and escapes the notice for a 101-deep callout', () => {
    const doc = deep(101, (inner) => ({ type: 'callout', text: 'c', slots: { body: [inner] } }), {
      type: 'paragraph',
      text: 'leaf',
    })
    const html = renderPortableDocument([doc as Block], { strings })
    expect(html).toContain('&lt;d&gt;')
    expect(html).not.toContain('<d>')
    expect(html).not.toContain('Nested too deep to show')
  })

  it('translates and escapes the notice for a 101-deep strong run', () => {
    const run = deep(101, (inner) => ({ type: 'strong', children: [inner] }), { type: 'text', value: 'w' })
    const html = renderPortableDocument([{ type: 'paragraph', content: [run] } as unknown as Block], { strings })
    expect(html).toContain('w &lt;d&gt;')
    expect(html).not.toContain('<d>')
    expect(html).not.toContain('Nested too deep to show')
  })
})
