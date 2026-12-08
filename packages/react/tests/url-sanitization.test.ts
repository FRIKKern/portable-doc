import { expect, it } from 'vitest'
import { renderPortableDocument } from '../src'
import { fieldBlocks } from '../src/field-blocks'

it.each(['https:', 'https:/example.test/a', 'https://example.test:99999', '/images\\cover.png', '/images/\x00cover.png'])(
  'refuses a malformed address in a link, an action, and an image (%j)',
  (href) => {
    const html = renderPortableDocument([
      { type: 'paragraph', content: [{ type: 'link', href, children: ['Read'] }] },
      { type: 'action', label: 'Open', href },
      { type: 'image', src: href },
    ])
    expect(html).toContain('<a href="#">Read</a>')
    expect(html).toContain('<a href="#" class="bp-button">Open</a>')
    expect(html).not.toContain('<img')
  },
)

it.each(['//example.test/a', '/\\example.test/a', '/\t/example.test/a', '/\r\\example.test/a'])(
  'refuses a network-path reference returned by the URL resolver (%j)',
  (href) => {
    const html = renderPortableDocument([
      { type: 'action', label: 'Open', href: '/doc' },
      { type: 'video', src: '/clip.mp4' },
    ], { resolveUrl: () => href })
    expect(html).toBe('<a href="#" class="bp-button">Open</a>')
  },
)

it('keeps local links, contact links, and valid web addresses', () => {
  const hrefs = ['#top', '?page=2', '../file', '/some path', 'mailto:a@example.test', 'tel:+12025550123', 'HTTPS://example.test/a?x=1&y=2']
  const html = renderPortableDocument(hrefs.map((href) => ({ type: 'action', href, label: 'Open' })))
  expect([...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual([
    ...hrefs.slice(0, -1), 'HTTPS://example.test/a?x=1&amp;y=2',
  ])
})

it('trims leading and trailing ASCII controls and spaces from URLs', () => {
  const href = ' \x00\x1f/gu\tid\ne\r\x1f\x00 '
  const html = renderPortableDocument([{ type: 'action', href, label: 'Open' }])
  expect(html).toBe('<a href="/guide" class="bp-button">Open</a>')
})

it('quickly preserves a long run of spaces inside a URL', () => {
  const href = '/a' + ' '.repeat(100_000) + 'b'
  const start = process.cpuUsage()
  const html = renderPortableDocument([{ type: 'action', href, label: 'Open' }])
  const { user, system } = process.cpuUsage(start)

  expect((user + system) / 1000).toBeLessThan(500)
  expect(html).toBe(`<a href="${href}" class="bp-button">Open</a>`)
})

it('resolves each media address once and writes that same result', () => {
  const seen: string[] = []
  const html = renderPortableDocument([
    { type: 'asciicast', src: '/demo.cast' },
    { type: 'video', src: '/demo.mp4', poster: '/demo.png', captions: [{ lang: 'en', src: '/demo.vtt' }] },
  ], {
    resolveUrl: (href) => {
      const first = !seen.includes(href)
      seen.push(href)
      return first ? `/media${href}` : ''
    },
  })
  expect(seen).toEqual(['/demo.cast', '/demo.mp4', '/demo.png', '/demo.vtt'])
  expect(html).toContain('data-cast-src="/media/demo.cast"')
  expect(html).toContain('src="/media/demo.mp4"')
  expect(html).toContain('poster="/media/demo.png"')
  expect(html).toContain('src="/media/demo.vtt"')
})

it('uses the same resolved source link to decide whether to open a new tab', () => {
  let calls = 0
  const html = renderPortableDocument([{
    type: 'stat', value: 4, label: 'Total', source: 'https://example.test/data',
  }], {
    externalLinks: 'new-tab',
    resolveUrl: () => calls++ === 0 ? 'https://example.test/latest' : '/local',
  })
  expect(calls).toBe(1)
  expect(html).toContain('href="https://example.test/latest" target="_blank" rel="noopener noreferrer"')
})

it.each(['#', '#section', 'mailto:a@example.test', 'tel:+12025550123'])(
  'uses the empty media fallback for an address meant for links (%j)',
  (src) => {
    const html = renderPortableDocument([
      { type: 'image', src },
      { type: 'asciicast', src },
      { type: 'field-image', label: 'Cover', value: JSON.stringify({ url: src }) },
      { type: 'video', src: '/demo.mp4', poster: src, captions: [{ lang: 'en', src }] },
    ], { blocks: fieldBlocks })
    expect(html).toContain('No image')
    expect(html).not.toMatch(/<img|data-cast-src|poster=|<track/)
  },
)

it('does not use image metadata with no URL as a file path', () => {
  const html = renderPortableDocument([
    { type: 'field-image', label: 'Cover', value: '{"url":null}' },
  ], { blocks: fieldBlocks })
  expect(html).toContain('No image')
  expect(html).not.toContain('<img')
})

it('renders video paths from a document beside its assets', () => {
  const html = renderPortableDocument([
    { type: 'video', src: 'demo.mp4#t=3', poster: 'cover.png', captions: [{ lang: 'en', src: 'demo.vtt' }] },
  ])
  expect(html).toContain('src="./demo.mp4#t=3"')
  expect(html).toContain('poster="./cover.png"')
  expect(html).toContain('src="./demo.vtt"')
})

it('gives an unlabeled action link a visible, translated label', () => {
  const html = renderPortableDocument([{ type: 'action', href: '/start', label: '  ' }], {
    strings: { 'Open link': 'Open <page>' },
  })
  expect(html).toContain('>Open &lt;page&gt;</a>')
})
