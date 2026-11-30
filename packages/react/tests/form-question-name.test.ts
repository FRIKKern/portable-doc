import { describe, it, expect } from 'vitest'
import { renderPortableDocument } from '../src'

const names = (html: string) => [...html.matchAll(/<input [^>]*name="([^"]*)"/g)].map((m) => m[1])

// Radios with an empty name are not a group: the reader could check them all.
describe('a form question with no id', () => {
  it('two id-less single questions get two distinct non-empty names', () => {
    const html = renderPortableDocument([
      {
        type: 'form',
        questions: [
          { prompt: 'One?', type: 'single', options: ['a', 'b'] },
          { id: '', prompt: 'Two?', type: 'yesno' },
        ],
      },
    ])
    const got = names(html)
    expect(got).toHaveLength(4)
    expect(got).not.toContain('')
    expect(got[0]).toBe(got[1])
    expect(got[2]).toBe(got[3])
    expect(got[0]).not.toBe(got[2])
  })

  it('a question with an id keeps it as the name', () => {
    const html = renderPortableDocument([
      { type: 'form', questions: [{ id: 'q1', prompt: 'Ready?', type: 'yesno' }] },
    ])
    expect(names(html)).toEqual(['q1', 'q1'])
  })

  it('two forms with id-less questions keep their radio groups apart', () => {
    const one = { type: 'form', questions: [{ prompt: 'Ready?', type: 'yesno' }] }
    const html = renderPortableDocument([one, { ...one }])
    const got = names(html)
    expect(got).toHaveLength(4)
    expect(got[0]).toBe(got[1])
    expect(got[2]).toBe(got[3])
    expect(got[0]).not.toBe(got[2])
  })
})
