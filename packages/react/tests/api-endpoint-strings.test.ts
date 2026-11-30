import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// The api-endpoint params table's head cells and Yes/No cells are chrome words:
// they go through the strings map. Without a map they render the English bytes.
const block = {
  type: 'api-endpoint',
  method: 'get',
  path: '/items',
  params: [
    { name: 'id', in: 'path', type: 'string', required: true },
    { name: 'q', in: 'query', type: 'string', required: false },
  ],
} as Block

describe('the api-endpoint params table', () => {
  it('shows head and cell translations from strings', () => {
    const html = renderPortableDocument([block], { strings: { Name: 'Navn', Required: 'Påkrevd', Yes: 'Ja', No: 'Nei' } })
    expect(html).toContain('<th>Navn</th><th>In</th><th>Type</th><th>Påkrevd</th>')
    expect(html).toContain('<td>Ja</td>')
    expect(html).toContain('<td>Nei</td>')
    expect(html).not.toContain('<th>Required</th>')
  })

  it('renders the English words without strings', () => {
    const html = renderPortableDocument([block])
    expect(html).toContain('<th>Name</th><th>In</th><th>Type</th><th>Required</th>')
    expect(html).toContain('<td>Yes</td>')
    expect(html).toContain('<td>No</td>')
  })

  it('writes no table when no param is an object', () => {
    for (const params of [[null], ['id'], [null, 'id']]) {
      const html = renderPortableDocument([{ type: 'api-endpoint', method: 'GET', path: '/x', params } as Block])
      expect(html).toContain('<code class="bp-api-endpoint__path">/x</code>')
      expect(html).not.toContain('<table')
    }
  })
})
