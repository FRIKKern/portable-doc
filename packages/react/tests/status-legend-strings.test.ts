import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// A role's meaning in the status legend goes through the strings map, and its
// translation is escaped like the role's name: markup in it shows as text.
const legend = { type: 'status-legend' } as Block

describe('the status-legend meaning', () => {
  it('escapes a translated meaning', () => {
    const html = renderPortableDocument([legend], { strings: { complete: 'a <b> & c' } })
    expect(html).toContain('<span class="bp-legend__d">a &lt;b&gt; &amp; c</span>')
    expect(html).not.toContain('a <b>')
  })

  it('renders the English meaning without strings', () => {
    expect(renderPortableDocument([legend])).toContain('<span class="bp-legend__d">complete</span>')
  })
})
