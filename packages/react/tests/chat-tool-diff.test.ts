import { expect, it } from 'vitest'
import { renderPortableDocument } from '../src'

const changeCounts = (html: string) => html.match(/[+−]\d+(?=<\/span>)/g)

it('renders oversized identical edits as context with zero changes', () => {
  const same = 'unchanged\n'.repeat(2001)
  const html = renderPortableDocument([{
    type: 'chat-tool-diff',
    input: { file_path: 'sample.txt', old_string: same, new_string: same },
  }])

  expect(changeCounts(html)).toEqual(['+0', '−0'])
  expect(html.match(/>&nbsp;&nbsp;unchanged<\/div>/g)).toHaveLength(2001)
})

it('keeps comparison budget for changed hunks after an identical hunk', () => {
  const same = 'unchanged\n'.repeat(2000)
  const html = renderPortableDocument([{
    type: 'chat-tool-diff',
    input: {
      file_path: 'sample.txt',
      edits: [
        { old_string: same, new_string: same },
        { old_string: 'old\ncontext', new_string: 'new\ncontext' },
      ],
    },
  }])

  expect(changeCounts(html)).toEqual(['+1', '−1'])
  const rows = Array.from(html.matchAll(/>(- old|\+ new|&nbsp;&nbsp;(?:unchanged|context))<\/div>/g), (match) => match[1])
  expect(rows).toHaveLength(2003)
  expect(rows.slice(2000)).toEqual(['- old', '+ new', '&nbsp;&nbsp;context'])
})
