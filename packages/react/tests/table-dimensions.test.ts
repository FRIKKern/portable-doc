import { expect, it } from 'vitest'
import { renderPortableDocument } from '../src'

it('uses the table size limit for keyed rows with text labels', () => {
  const html = renderPortableDocument([{
    type: 'table',
    columns: [{ key: 'one', text: 'First' }, { key: 'two', text: 'Second' }],
    rows: Array.from({ length: 5001 }, () => ({ one: 'a', two: 'b' })),
  }], { strings: { 'Table too large to show': '<large>' } })
  expect(html).toBe('<span>&lt;large&gt;</span>')
})

it('uses the width of the span origin row in a ragged table', () => {
  const html = renderPortableDocument([{
    type: 'table',
    rows: [['a'], ['b', 'c', 'd']],
    spans: [{ row: 1, col: 1, colspan: 20, rowspan: 20 }],
  }])
  expect(html).toContain('<td class="bp-table__td" colspan="2"><span>c</span></td>')
  expect(html).not.toContain('<span>d</span>')
})

it.each([['ragged', ['a']], ['rectangular', ['a', 'x', 'y', 'z']]])(
  'keeps cells outside the first span when %s table spans share an origin',
  (_, firstRow) => {
    const html = renderPortableDocument([{
      type: 'table',
      rows: [firstRow, ['b', 'c', 'd', 'e']],
      spans: [{ row: 1, col: 1, colspan: 2 }, { row: 1, col: 1, colspan: 3 }],
    }])
    expect(html).toContain('<td class="bp-table__td" colspan="2"><span>c</span></td><td class="bp-table__td"><span>e</span></td>')
    expect(html).not.toContain('<span>d</span>')
  },
)

it.each([[1, 2], [2, 1]])('keeps the first of two overlapping table spans (%i, %i)', (first, second) => {
  const html = renderPortableDocument([{
    type: 'table',
    rows: [['a'], ['b', 'c', 'd', 'e']],
    spans: [{ row: 1, col: first, colspan: 2 }, { row: 1, col: second, colspan: 2 }],
  }])
  const [merged, visible] = first === 1 ? ['c', 'e'] : ['d', 'c']
  expect(html).toContain(`<td class="bp-table__td" colspan="2"><span>${merged}</span></td>`)
  expect(html).toContain(`<td class="bp-table__td"><span>${visible}</span></td>`)
  expect(html.match(/colspan=/g)).toHaveLength(1)
})

it('clips a sheet merge to the available rows and columns', () => {
  const html = renderPortableDocument([{
    type: 'sheet',
    snapshot: { rows: [['a', 'b'], ['c', 'd']], merges: [[0, 0, 8, 9]] },
  }])
  expect(html).toContain('colspan="2" rowspan="2"')
  expect(html.match(/<td/g)).toHaveLength(1)
})

it('uses default grid tracks and no child span for imprecise integers', () => {
  const html = renderPortableDocument([{
    type: 'section',
    layout: { mode: 'grid', tracks: '9007199254740993' },
    blocks: [{ type: 'paragraph', text: 'A', span: Number.MAX_VALUE, order: -2 }],
  }])
  expect(html).toContain('--bp-tracks:2')
  expect(html).toContain('style="order:-2"')
  expect(html).not.toContain('grid-column')
})
