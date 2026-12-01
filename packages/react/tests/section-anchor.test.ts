import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// `section` names a heading by its id, else by the anchor headingIds writes (`install`,
// `#install`, `install-2` for a repeat), else by its block path, as the text writers do.
const h = (text: string, extra: Record<string, unknown> = {}) => ({ type: 'heading', level: 2, text, ...extra }) as Block
const p = (value: string) => ({ type: 'paragraph', content: [{ type: 'text', value }] }) as Block
const doc: Block[] = [
  h('Guide', { level: 1 }), p('guide text'),
  h('Install'), p('first install'),
  h('Install'), p('second install'),
  h('Use', { id: 'use' }), p('use text'),
]
const render = (section: string, d: Block[] = doc) => renderPortableDocument(d, { section })

describe('section option by anchor or block path', () => {
  it('renders an id-less heading by its anchor, with or without #, and by /blocks/<n>', () => {
    const want = renderPortableDocument(doc.slice(2, 4))
    expect(want).toContain('first install')
    expect(want).not.toContain('second install')
    expect(render('install')).toBe(want)
    expect(render('#install')).toBe(want)
    expect(render('/blocks/2')).toBe(want)
  })

  it('answers -2 for a repeated heading', () => {
    expect(render('install-2')).toBe(renderPortableDocument(doc.slice(4, 6)))
    expect(render('/blocks/4')).toBe(renderPortableDocument(doc.slice(4, 6)))
  })

  it('lets an id win over another heading anchor', () => {
    const d = [h('Install'), p('by slug'), h('Setup', { id: 'install' }), p('by id')]
    expect(render('install', d)).toBe(renderPortableDocument(d.slice(2)))
    expect(render('#install', d)).toBe(renderPortableDocument(d.slice(0, 2)))
  })

  it('counts a nested heading before it, as headingIds does', () => {
    const callout = { type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Note' }], slots: { body: [h('Setup')] } } as Block
    const d = [callout, h('Setup'), p('top setup')]
    const ids = [...renderPortableDocument(d, { headingIds: true }).matchAll(/<h[1-6] id="([^"]*)"/g)].map((m) => m[1])
    expect(ids).toEqual(['setup', 'setup-2'])
    const want = renderPortableDocument(d.slice(1))
    expect(want).toContain('top setup')
    expect(render('#setup-2', d)).toBe(want)
    expect(render('setup-2', d)).toBe(want)
    expect(render('#setup', d)).toBe('')
  })

  it('renders nothing for a key that names no heading', () => {
    expect(render('nope')).toBe('')
    expect(render('/blocks/1')).toBe('')
    expect(render('/blocks/99')).toBe('')
  })
})
