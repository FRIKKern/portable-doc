import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

describe('sheet merges', () => {
  it('a 1x1 merge at a 2x2 merge’s anchor does not drop the merged cells', () => {
    const html = renderPortableDocument([
      {
        type: 'sheet',
        snapshot: {
          rows: [
            ['a', 'b'],
            ['c', 'd'],
          ],
          merges: [
            [0, 0, 2, 2],
            [0, 0, 1, 1],
          ],
        },
      } as Block,
    ])
    expect(html).toContain('<td colspan="2" rowspan="2" class="bp-sheet__td')
    expect(html.match(/<td/g)).toHaveLength(1)
  })
})
