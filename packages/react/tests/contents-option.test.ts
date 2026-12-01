import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'

// `contents` writes a nav of links to the headings before the blocks, nested by level, each
// link landing on the id its heading carries.
const h = (text: string, level: number) => ({ type: 'heading', level, text }) as Block
const p = (value: string) => ({ type: 'paragraph', content: [{ type: 'text', value }] }) as Block
const doc: Block[] = [h('Intro', 1), p('intro text'), h('Setup', 2), p('setup text'), h('Mac', 3), p('mac text')]

const navOf = (html: string) => html.match(/^<nav class="bp-contents"[^>]*>([\s\S]*?)<\/nav>/)?.[1]
const hrefs = (nav: string) => [...nav.matchAll(/href="#([^"]*)"/g)].map((m) => m[1])

describe('contents option', () => {
  it('writes a nav before the first block, linking each heading, nested by level', () => {
    const html = renderPortableDocument(doc, { contents: true })
    const nav = navOf(html)
    expect(nav).toBe(
      '<ol class="bp-contents__list"><li><a href="#intro">Intro</a>' +
        '<ol class="bp-contents__list"><li><a href="#setup">Setup</a>' +
        '<ol class="bp-contents__list"><li><a href="#mac">Mac</a></li></ol>' +
        '</li></ol></li></ol>',
    )
    const ids = [...html.matchAll(/<h[1-6] id="([^"]*)"/g)].map((m) => m[1])
    expect(ids).toEqual(['intro', 'setup', 'mac'])
    expect(hrefs(nav as string)).toEqual(ids)
    expect(html.indexOf('</nav>')).toBeLessThan(html.indexOf('<h1'))
  })

  it('stops at h2 with depth 2', () => {
    const nav = navOf(renderPortableDocument(doc, { contents: { depth: 2 } })) as string
    expect(hrefs(nav)).toEqual(['intro', 'setup'])
  })

  it('writes no nav for a doc without headings', () => {
    const html = renderPortableDocument([p('only text')], { contents: true })
    expect(html).not.toContain('<nav')
    expect(html).toBe(renderPortableDocument([p('only text')]))
  })

  it('keeps sibling headings in one list and takes its label from strings', () => {
    const html = renderPortableDocument([h('A', 2), h('B', 2), h('A', 2)], {
      contents: true,
      strings: { Contents: 'Innhold' },
    })
    expect(html).toContain('<nav class="bp-contents" aria-label="Innhold">')
    expect(navOf(html)).toBe(
      '<ol class="bp-contents__list"><li><a href="#a">A</a></li><li><a href="#b">B</a></li>' +
        '<li><a href="#a-2">A</a></li></ol>',
    )
  })

  it('writes no nav and no heading ids without the option', () => {
    const html = renderPortableDocument(doc)
    expect(html).not.toContain('<nav')
    expect(html).not.toContain(' id="')
  })
})
