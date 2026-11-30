import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// Chrome words from the strings map are text, not markup: a translation holding
// < or & reaches the HTML escaped, like every other translated chrome word.
describe('roadmap and terminal chrome words are escaped', () => {
  it('terminal: the live badge escapes its translation', () => {
    const block = { type: 'terminal', title: 't', live: true, children: [] } as Block
    const html = renderPortableDocument([block], { strings: { live: '<i>på</i>' } })
    expect(html).toContain('&lt;i&gt;på&lt;/i&gt;')
    expect(html).not.toContain('<i>på</i>')
  })

  it('roadmap: the empty line escapes its translation', () => {
    const block = { type: 'roadmap', snapshot: [] } as Block
    const html = renderPortableDocument([block], { strings: { 'No roadmap items.': 'A & <b>B</b>' } })
    expect(html).toContain('A &amp; &lt;b&gt;B&lt;/b&gt;')
    expect(html).not.toContain('<b>B</b>')
  })
})
