import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

const render = (type: string, extra: Record<string, unknown>) =>
  renderPortableDocument([{ type, ...extra } as Block], {})

describe('a blank role paragraph renders nothing, as a blank paragraph does', () => {
  for (const type of ['eyebrow', 'ingress', 'pullquote']) {
    it(`${type} with whitespace text renders ''`, () => {
      expect(render(type, { text: '  ' })).toBe('')
    })

    it(`${type} with a whitespace content run renders ''`, () => {
      expect(render(type, { content: [{ type: 'text', value: '  ' }] })).toBe('')
    })

    it(`${type} with real text keeps its role paragraph`, () => {
      expect(render(type, { text: 'Hello' })).toContain(`bp-role-${type}`)
    })
  }
})
