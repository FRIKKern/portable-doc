import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'
import { fieldBlocks } from '../src/field-blocks'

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

  it('renders a translated notice in a deeply nested list item and keeps its siblings', () => {
    const list = deep(5000, (inner) => ({ type: 'list', items: [{ text: 'item', children: [inner] }] }), {
      type: 'paragraph',
      text: 'leaf',
    })
    const html = renderPortableDocument([list as Block, { type: 'paragraph', text: 'next' }], { strings })
    expect(html.match(/<li>/g)).toHaveLength(100)
    expect(html).toContain('<p>&lt;d&gt;</p>')
    expect(html).toMatch(/<p>next<\/p>$/)
  })

  it('only cuts the part of a composite field past the value depth limit', () => {
    const html = renderPortableDocument([{
      type: 'composite',
      fields: [{ name: 'notes' }],
      value: { notes: ['first', deep(5000, (value) => ({ a: value }), 'leaf'), 'last'] },
    }], { strings, blocks: fieldBlocks })
    expect(html).toContain('first, a: ')
    expect(html).toContain('&lt;d&gt;, last')
    expect(html).not.toContain('leaf')
  })
})
