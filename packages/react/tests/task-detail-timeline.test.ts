import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// A timeline step that is not an object is left out, as plain text does.
const detail = (timeline: unknown[]) =>
  renderPortableDocument([{ type: 'task-detail', title: 'T', timeline } as unknown as Block])

const count = (html: string, cls: string) => html.split(`class="${cls}"`).length - 1

describe('task-detail timeline', () => {
  it('leaves out a step that is not an object', () => {
    const html = detail([null, { label: 'Built', status: 'done' }])
    expect(count(html, 'bp-tl__seg')).toBe(1)
    expect(count(html, 'bp-tl__arr')).toBe(0)
    expect(html).toContain('Built')
  })

  it('leaves out the timeline row when no step is an object', () => {
    const html = detail([null, 'x', 3])
    expect(html).not.toContain('bp-tdetail__timeline')
  })
})
