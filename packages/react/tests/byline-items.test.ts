import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

const byline = (items: unknown[]) =>
  renderPortableDocument([{ type: 'byline', items } as Block], {})

describe('a byline with blank items', () => {
  it('leaves out blank and non-string items', () => {
    expect(byline(['Jane', '', null, 'Kim'])).toContain('>Jane · Kim</p>')
  })

  it('keeps every filled item', () => {
    expect(byline(['Jane', 'Kim'])).toContain('>Jane · Kim</p>')
  })
})
