import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// Every chrome word from the strings map reaches the HTML escaped: a
// translation holding < or & is text, never markup.
const render = (block: Record<string, unknown>, strings: Record<string, string>) =>
  renderPortableDocument([block as Block], { strings })

describe('chrome words from strings are escaped', () => {
  it('the roadmap empty state', () => {
    const html = render({ type: 'roadmap', snapshot: [] }, { 'No roadmap items.': '<x>' })
    expect(html).toContain('&lt;x&gt;')
    expect(html).not.toContain('<x>')
  })

  it('the roadmap unplaced note and lane word', () => {
    const strings = { 'No schedule to place these items on.': '<u>', 'not scheduled': 'A&B' }
    const unplaced = render({ type: 'roadmap', snapshot: [{ title: 'T', status: 'done' }] }, strings)
    expect(unplaced).toContain('&lt;u&gt;')
    expect(unplaced).not.toContain('<u>')
    const rows = [{ title: 'A', status: 'done', left: 0, width: 50 }, { title: 'B', status: 'done' }]
    expect(render({ type: 'roadmap', snapshot: rows }, strings)).toContain('<span class="bp-rm__unplaced">A&amp;B</span>')
  })

  it('the paper-link reason label', () => {
    const html = render({ type: 'paper-links', refs: [{ slug: 'p', reason: 'Because.' }] }, { 'Why it matters:': '<w>' })
    expect(html).toContain('<strong>&lt;w&gt;</strong>')
  })

  it('the terminal live badge', () => {
    const html = render({ type: 'terminal', live: true }, { live: '<l>' })
    expect(html).toContain('<span class="bp-term__live">&lt;l&gt;</span>')
  })

  it('the dataviz empty state, with its kind', () => {
    const html = render({ type: 'heatmap', cells: [] }, { '%{kind} — no data': '<e> %{kind}' })
    expect(html).toContain('&lt;e&gt; heatmap')
    expect(html).not.toContain('<e>')
  })

  it('the heatmap legends', () => {
    const strings = { less: '<s>', more: 'M&M' }
    for (const extra of [{}, { mode: 'calendar' }, { values: true }]) {
      const html = render({ type: 'heatmap', cells: [[1, 2], [3, 4]], ...extra }, strings)
      expect(html, JSON.stringify(extra)).toContain('&lt;s&gt;')
      expect(html, JSON.stringify(extra)).toContain('M&amp;M')
      expect(html, JSON.stringify(extra)).not.toContain('<s>')
    }
  })

  it('the gauge-list epic note', () => {
    const key = 'groupBy "epic" is unbacked here — needs the epic resolver'
    const html = render({ type: 'gauge-list', groupBy: 'epic', snapshot: [{ status: 'done' }] }, { [key]: '<g>' })
    expect(html).toContain('<div class="bp-gauge__note">&lt;g&gt;</div>')
  })

  it('the source stamp word, one ref and several', () => {
    const strings = { Source: '<k>', Sources: 'K&K' }
    const one = render({ type: 'stat', value: '1', source: 'paper:p' }, strings)
    expect(one).toContain('<span class="bp-kilde__word">&lt;k&gt;</span>')
    const items = [{ value: '1', source: 'paper:a' }, { value: '2', source: 'paper:b' }]
    expect(render({ type: 'stats', items }, strings)).toContain('<span class="bp-kilde__word">K&amp;K</span>')
  })

  it('the empty equation', () => {
    const html = render({ type: 'equation', tex: '' }, { 'equation — no tex source': '<q>' })
    expect(html).toContain('&lt;q&gt;')
    expect(html).not.toContain('<q>')
  })
})
