import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// The fold line under a long diff ('… +N more lines') is a chrome word: it goes
// through the strings map, so one key translates the diff block and chat-tool-diff.
// Without a map it renders the English bytes it always did.
const KEY = '… +%{n} more lines'
const lines = Array.from({ length: 25 }, (_, i) => `line ${i + 1}`)
const diff = { type: 'diff', diff: lines.map((l) => `+${l}`).join('\n') } as Block
const toolDiff = { type: 'chat-tool-diff', input: { file_path: 'a.txt', content: lines.join('\n') } } as Block

describe('the diff fold line', () => {
  for (const [name, block] of [['diff', diff], ['chat-tool-diff', toolDiff]] as const) {
    it(`${name}: shows the translation from strings`, () => {
      const html = renderPortableDocument([block], { strings: { [KEY]: '… +%{n} linjer til' } })
      expect(html).toContain('>… +5 linjer til</div>')
      expect(html).not.toContain('more lines')
    })

    it(`${name}: renders the English line without strings`, () => {
      expect(renderPortableDocument([block])).toContain('>… +5 more lines</div>')
    })
  }
})
