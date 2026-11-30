import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// A chat-question keeps only non-empty text options as chips, as plain text
// does; a blank or object option writes no empty chip.
const ask = (options: unknown[]) =>
  renderPortableDocument([
    { type: 'chat-question', questions: [{ question: 'Go on?', options }] } as unknown as Block,
  ])
const chips = (html: string) => html.match(/border-radius: 4px;">[^<]*<\/span>/g) ?? []

describe('chat-question options', () => {
  it('renders one chip for a blank, a text and an object option', () => {
    const found = chips(ask(['', 'Yes', {}]))
    expect(found).toHaveLength(1)
    expect(found[0]).toContain('>Yes</span>')
  })

  it('leaves out the chip row when every option is blank', () => {
    const html = ask([''])
    expect(chips(html)).toHaveLength(0)
    expect(html).not.toContain('margin: 2px 0 0 12px;')
    expect(html).toContain('Go on?')
  })
})
