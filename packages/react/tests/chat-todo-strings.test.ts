import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// chat-todo's header, progress and empty state are chrome words: they go
// through the strings map, with %{} slots for the numbers.
const todo = {
  type: 'chat-todo',
  todos: [
    { content: 'a', status: 'completed' },
    { content: 'b', status: 'pending' },
  ],
} as unknown as Block
const empty = { type: 'chat-todo', todos: [] } as unknown as Block

describe('chat-todo strings', () => {
  it('shows the translated header', () => {
    const html = renderPortableDocument([todo], { strings: { 'Update todos': 'Oppdater gjøremål' } })
    expect(html).toContain('<span>Oppdater gjøremål</span>')
    expect(html).not.toContain('Update todos')
  })

  it('fills the progress slots in a translation', () => {
    const html = renderPortableDocument([todo], { strings: { '%{done}/%{total} done': '%{done} av %{total} ferdig' } })
    expect(html).toContain('1 av 2 ferdig')
  })

  it('translates the empty state', () => {
    const html = renderPortableDocument([empty], { strings: { '⎿ no items': '⎿ ingen punkter' } })
    expect(html).toContain('⎿ ingen punkter')
  })

  it('renders English without strings', () => {
    const html = renderPortableDocument([todo])
    expect(html).toContain('<span>Update todos</span>')
    expect(html).toContain('1/2 done')
    expect(renderPortableDocument([empty])).toContain('⎿ no items')
  })

  it('leaves out the arrow line for a blank active_form', () => {
    const blank = { type: 'chat-todo', todos: [{ content: 'x', status: 'in_progress', active_form: '  ' }] } as unknown as Block
    expect(renderPortableDocument([blank])).not.toContain('→')
    const set = { type: 'chat-todo', todos: [{ content: 'x', status: 'in_progress', active_form: ' Doing x ' }] } as unknown as Block
    expect(renderPortableDocument([set])).toContain('→ Doing x</div>')
  })
})
