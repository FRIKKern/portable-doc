import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// gauge-list's groupBy "epic" note is a chrome word like its siblings
// ('(none)', 'Total'): it goes through the strings map. Without a map it
// renders the English bytes it always did.
const KEY = 'groupBy "epic" is unbacked here — needs the epic resolver'
const gauge = { type: 'gauge-list', groupBy: 'epic', snapshot: [{ status: 'done' }] } as Block

describe('the gauge-list epic note', () => {
  it('shows the translation from strings', () => {
    const html = renderPortableDocument([gauge], { strings: { [KEY]: 'groupBy "epic" mangler her' } })
    expect(html).toContain('<div class="bp-gauge__note">groupBy &quot;epic&quot; mangler her</div>')
    expect(html).not.toContain('needs the epic resolver')
  })

  it('renders the English note without strings', () => {
    expect(renderPortableDocument([gauge])).toContain(`<div class="bp-gauge__note">${KEY.replaceAll('"', '&quot;')}</div>`)
  })
})
