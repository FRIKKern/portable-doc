import { describe, it, expect } from 'vitest'
import { renderBlock } from '../src/blocks/registry'
import { makeCtx, EN } from '../src/blocks/chrome'
import type { Block } from '../src'

// The unknown and invalid block placeholders read their words through the
// strings map; the authored type fills the %{type} slot, escaped.
const unknown = { type: 'mystery<b>' } as unknown as Block

describe('unknown block strings', () => {
  it('translates the unsupported placeholder and escapes the type', () => {
    const ctx = makeCtx({ 'Unsupported block: %{type}': 'Ukjent blokk: %{type}' })
    const html = renderBlock(unknown, ctx)
    expect(html).toBe('<div class="bp-unknown-block">Ukjent blokk: mystery&lt;b&gt;</div>')
  })

  it('translates the invalid placeholder', () => {
    const ctx = makeCtx({ 'invalid block': 'ugyldig blokk' })
    expect(renderBlock(null as unknown as Block, ctx)).toBe('<div class="bp-unknown-block">ugyldig blokk</div>')
  })

  it('renders English without strings', () => {
    expect(renderBlock(unknown, EN)).toBe('<div class="bp-unknown-block">Unsupported block: mystery&lt;b&gt;</div>')
    expect(renderBlock(null as unknown as Block, EN)).toBe('<div class="bp-unknown-block">invalid block</div>')
  })
})
