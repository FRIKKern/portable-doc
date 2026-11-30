import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// The approval, question and plan cards' chrome words go through the strings
// map; the authored tool name fills the %{tool} slot.
const approval = { type: 'chat-approval', tool_name: 'Bash', approval_status: 'pending' } as unknown as Block
const denied = { type: 'chat-approval', tool_name: 'Bash', approval_status: 'denied' } as unknown as Block
const odd = { type: 'chat-approval', tool_name: 'Bash', approval_status: 'parked' } as unknown as Block
const question = { type: 'chat-question' } as unknown as Block
const plan = { type: 'chat-plan' } as unknown as Block

describe('chat card strings', () => {
  it('fills the tool slot in a translated approval title', () => {
    const html = renderPortableDocument([approval], { strings: { 'Allow %{tool}?': 'Tillat %{tool}?' } })
    expect(html).toContain('Tillat Bash?')
    expect(html).not.toContain('Allow')
  })

  it('translates status words, the question chrome and the plan title', () => {
    const strings = {
      '⊘ denied': '⊘ avvist',
      pending: 'venter',
      Question: 'Spørsmål',
      '⎿ no question': '⎿ ingen spørsmål',
      'Proposed plan': 'Foreslått plan',
    }
    expect(renderPortableDocument([denied], { strings })).toContain('⊘ avvist')
    const q = renderPortableDocument([question], { strings })
    expect(q).toContain('Spørsmål')
    expect(q).toContain('⎿ ingen spørsmål')
    expect(q).toContain('venter')
    expect(renderPortableDocument([plan], { strings })).toContain('Foreslått plan')
  })

  it('shows an unknown status as authored', () => {
    expect(renderPortableDocument([odd], { strings: { pending: 'venter' } })).toContain('>parked</span>')
  })

  it('renders English without strings', () => {
    expect(renderPortableDocument([approval])).toContain('Allow Bash?')
    expect(renderPortableDocument([denied])).toContain('⊘ denied')
    const q = renderPortableDocument([question])
    expect(q).toContain('>Question</span>')
    expect(q).toContain('⎿ no question')
    expect(renderPortableDocument([plan])).toContain('>Proposed plan</span>')
  })
})
