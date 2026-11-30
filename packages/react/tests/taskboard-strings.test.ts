import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// Taskboard chrome words and the DRAFT stamp come from the strings map: a
// translation with < or & reaches the HTML escaped, never as markup.
const rows = [{ title: 'T', status: 'ready', draft: true }]

describe('taskboard strings', () => {
  it('escapes the empty state', () => {
    const strings = { 'No tasks yet.': 'Ingen <oppgaver>' }
    for (const type of ['tasks', 'task-board']) {
      const html = renderPortableDocument([{ type, snapshot: [] } as unknown as Block], { strings })
      expect(html).toContain('Ingen &lt;oppgaver&gt;')
      expect(html).not.toContain('<oppgaver>')
    }
  })

  it('escapes the momentum words and the DRAFT stamp', () => {
    const strings = { 'in flight': '<f>', ready: 'R&R', done: '<d>', DRAFT: '<u>' }
    const html = renderPortableDocument([{ type: 'tasks', snapshot: rows } as unknown as Block], { strings })
    expect(html).toContain('&lt;f&gt;')
    expect(html).toContain('R&amp;R')
    expect(html).toContain('&lt;d&gt;')
    expect(html).toContain('<span class="bp-draft">&lt;u&gt;</span>')
    expect(html).not.toMatch(/<[fdu]>/)
  })

  it('escapes a board column label', () => {
    const strings = { ready: '<r>' }
    const html = renderPortableDocument([{ type: 'task-board', snapshot: rows } as unknown as Block], { strings })
    expect(html).toContain('<span class="bp-board__label">&lt;r&gt;</span>')
    expect(html).not.toContain('<r>')
  })
})
