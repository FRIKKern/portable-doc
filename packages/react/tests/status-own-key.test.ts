import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

const tasks = (status: string) =>
  renderPortableDocument([{ type: 'tasks', snapshot: [{ title: 'A', status }] } as Block], {})

describe('a status named like an object method', () => {
  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])('%s reads as unknown', (status) => {
    const out = tasks(status)
    expect(out).toContain('bp-trow--unknown')
    expect(out).not.toContain('native code')
    expect(out).not.toContain('bp-trow--function')
  })
})
