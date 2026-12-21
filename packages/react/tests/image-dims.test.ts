import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

const img = (extra: Record<string, unknown>) =>
  renderPortableDocument([{ type: 'image', src: 'https://example.com/a.png', alt: 'A', ...extra } as Block], {})

describe('an image width or height with no text', () => {
  it('is left out, never written as an empty attribute', () => {
    const out = img({ width: '', height: NaN })
    expect(out).toContain('<img')
    expect(out).not.toContain('width=')
    expect(out).not.toContain('height=')
  })

  it('leaves out a blank string', () => {
    expect(img({ width: '   ' })).not.toContain('width=')
  })

  it('leaves out a width or height that is not a string or a number', () => {
    const out = img({ width: true, height: {} })
    expect(out).toContain('<img')
    expect(out).not.toContain('width=')
    expect(out).not.toContain('height=')
  })

  it('keeps a numeric or digit-string width', () => {
    const out = img({ width: 640, height: '480' })
    expect(out).toContain(' width="640"')
    expect(out).toContain(' height="480"')
  })

  it.each([-1, '-5', 'Infinity', 'NaN', '50%', 1.5, '640px', Number.MAX_VALUE, '9'.repeat(400)])(
    'leaves out invalid pixel dimensions (%j)',
    (value) => {
      const out = img({ width: value, height: value })
      expect(out).toContain('<img')
      expect(out).not.toMatch(/ (?:width|height)=/)
    },
  )
})

describe('an image whose address is refused', () => {
  it('writes no img element', () => {
    expect(img({ src: '//other.example/x.png' })).toBe('')
    expect(img({ src: 'javascript:x' })).toBe('')
  })
})
