import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// chat-thinking's label is a chrome word: it goes through the strings map,
// with a %{n} slot for the token count.
const counted = { type: 'chat-thinking', tokens: 12 } as unknown as Block
const bare = { type: 'chat-thinking' } as unknown as Block

describe('chat-thinking strings', () => {
  it('fills the token slot in a translation', () => {
    const html = renderPortableDocument([counted], { strings: { 'thought for ~%{n} tokens': 'tenkte i ~%{n} tokens' } })
    expect(html).toContain('tenkte i ~12 tokens')
    expect(html).not.toContain('thought for')
  })

  it('translates the bare word', () => {
    const html = renderPortableDocument([bare], { strings: { thought: 'tenkte' } })
    expect(html).toContain('</span> tenkte</div>')
  })

  it('renders English without strings', () => {
    expect(renderPortableDocument([counted])).toContain('thought for ~12 tokens')
    expect(renderPortableDocument([bare])).toContain('</span> thought</div>')
  })
})
