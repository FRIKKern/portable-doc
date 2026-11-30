import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// task-detail's labels are chrome words from the strings map: a translation
// with < or & reaches the HTML escaped, never as markup.
const task = {
  type: 'task-detail',
  title: 'T',
  created: '2026-01-02',
  blocks: 2,
  papers: ['p'],
  children: [{ title: 'c', status: 'done' }],
} as unknown as Block

describe('task-detail strings', () => {
  it('escapes a translated label', () => {
    const html = renderPortableDocument([task], { strings: { Dependencies: 'A & <b>' } })
    expect(html).toContain('A &amp; &lt;b&gt;')
    expect(html).not.toContain('<b>')
  })

  it('escapes the stamp, rail and empty state', () => {
    const strings = {
      'created %{when}': '<i>%{when}</i>',
      'Papers': 'P&P',
      'Children': '<u>',
      'No matching tasks.': '<x>',
    }
    const html = renderPortableDocument([task], { strings })
    expect(html).toContain('&lt;i&gt;2026-01-02&lt;/i&gt;')
    expect(html).toContain('P&amp;P')
    expect(html).toContain('&lt;u&gt; · 1/1 done')
    const empty = renderPortableDocument([{ type: 'task-detail' } as unknown as Block], { strings })
    expect(empty).toContain('&lt;x&gt;')
    expect(empty).not.toContain('<x>')
  })
})
