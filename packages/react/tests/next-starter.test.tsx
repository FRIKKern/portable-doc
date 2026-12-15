import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PortableDoc, renderPage, renderPortableDocument, type PortableDocProps } from '../src'

const starter = { look: 'next-starter' } as const
const blocks = [
  { type: 'heading', level: 1, text: 'Title' },
  { type: 'paragraph', content: ['See ', { type: 'link', href: '/docs', children: ['docs'] }, ' and ', { type: 'code', value: 'x < y' }] },
  { type: 'divider' },
  { type: 'paragraph', content: [] },
  { type: 'callout', title: 'A & B', content: ['Note'] },
  { type: 'table', head: ['A', 'B'], rows: [['1', '2']] },
  { type: 'code', value: 'x < y' },
]
const prose = '<h1>Title</h1><p>See <a href="/docs">docs</a> and <code>x &lt; y</code></p>'
const cells = '<thead><tr><th class="bp-table__th"><span>A</span></th><th class="bp-table__th"><span>B</span></th></tr></thead>' +
  '<tbody><tr><td class="bp-table__td"><span>1</span></td><td class="bp-table__td"><span>2</span></td></tr></tbody>'
const before = prose +
  '<div class="bp-section-divider" style="position:relative;text-align:center;margin:2.4rem 0;border-top:1px solid">' +
  '<span class="bp-section-divider__mark" style="position:relative;top:-0.7rem;display:inline-block;padding:0 0.8rem;font-size:1.1rem">§</span></div>' +
  '<div class="bp-callout bp-callout--info"><strong>A &amp; B</strong> <span>Note</span></div>' +
  `<table role="presentation" class="bp-table">${cells}</table>` +
  '<pre class="bp-codeblock" style="border:0;border-radius:var(--bp-codeblock-radius, 0);padding:var(--bp-codeblock-pad, 0.9rem 1.1rem);' +
  'margin:var(--bp-codeblock-margin, 1.2rem 0);font-family:var(--paper-font-mono, ui-monospace,Menlo,monospace);' +
  'font-size:var(--bp-codeblock-size, 0.9rem);line-height:var(--bp-codeblock-lh, 1.5);overflow-x:auto;white-space:pre">x &lt; y</pre>'
const after = prose +
  '<hr class="bp-section-divider"><p></p>' +
  '<aside class="bp-callout bp-callout--info"><strong>A &amp; B</strong> <span>Note</span></aside>' +
  `<div class="bp-table-scroll"><table class="bp-table">${cells}</table></div>` +
  '<pre class="bp-codeblock"><code>x &lt; y</code></pre>'

describe('next-starter look', () => {
  it('keeps the original bytes when omitted or explicitly default', () => {
    const root = `<div class="bp-paper-surface">${before}</div>`
    expect(renderPortableDocument(blocks)).toBe(before)
    expect(renderPortableDocument(blocks, { look: 'default' })).toBe(before)
    expect(renderToStaticMarkup(<PortableDoc value={blocks} />)).toBe(root)
    expect(renderToStaticMarkup(<PortableDoc value={blocks} look="default" />)).toBe(root)
    expect(renderPage(blocks)).toContain(root)
    expect(renderPage(blocks, { look: 'default' })).toBe(renderPage(blocks))
  })

  it('rejects unknown looks in TypeScript and ignores them at runtime', () => {
    // @ts-expect-error Only the two documented looks are valid.
    const options: Pick<PortableDocProps, 'look'> = { look: 'next-starter extra' }
    expect(renderPortableDocument(blocks, options)).toBe(before)
    expect(renderToStaticMarkup(<PortableDoc value={blocks} {...options} />)).toBe(
      `<div class="bp-paper-surface">${before}</div>`,
    )
    expect(renderPage(blocks, options)).toBe(renderPage(blocks))
  })

  it('uses the starter root only on the component and full page', () => {
    expect(renderPortableDocument(blocks, starter)).toBe(after)
    const root = `<div class="bp-next-starter article">${after}</div>`
    expect(renderToStaticMarkup(<PortableDoc value={blocks} className="article" look="next-starter" />)).toBe(root)
    const page = renderPage(blocks, { ...starter, className: 'article', cssHref: '/next-starter.css' })
    expect(page).toContain(root)
    expect(page).toContain('<link rel="stylesheet" href="/next-starter.css">')
    expect(page).not.toContain('bp-paper-surface')
  })

  it('keeps nested empty paragraphs and the starter warn tone through renderDefault', () => {
    const doc = [{ type: 'section', title: 'A < B', blocks: [
      { type: 'callout', tone: 'warn', slots: { body: [{ type: 'paragraph' }, { type: 'paragraph', content: [' '] }] } },
    ] }]
    expect(renderPortableDocument(doc, {
      ...starter,
      blockOverrides: { callout: (_, ctx, renderDefault) => `<div data-look="${ctx.look}">${renderDefault()}</div>` },
    })).toBe(
      '<section class="bp-section"><h2 class="bp-section__title">A &lt; B</h2>' +
      '<div data-look="next-starter"><aside class="bp-callout bp-callout--warning"><span></span>' +
      '<div class="bp-callout__body"><p></p><p> </p></div></aside></div></section>',
    )
    expect(renderPortableDocument(doc)).not.toContain('<p>')
  })

  it('wraps even a very wide table once and puts host attributes on the scroll container', () => {
    const row = Array.from({ length: 40 }, (_, i) => `Column ${i}`)
    const html = renderPortableDocument([{ type: 'table', rows: [row] }], {
      ...starter, blockAttributes: () => ({ 'aria-label': 'A & B' }),
    })
    expect(html).toBe('<div aria-label="A &amp; B" class="bp-table-scroll"><table class="bp-table"><tbody><tr>' +
      row.map(cell => `<td class="bp-table__td"><span>${cell}</span></td>`).join('') +
      '</tr></tbody></table></div>')
  })

  it('keeps heading ids, link options and code emphasis', () => {
    expect(renderPortableDocument([
      { type: 'heading', text: 'Hello' },
      { type: 'paragraph', content: [{ type: 'text', value: 'Docs', marks: [{ type: 'link', href: 'https://example.org' }] }] },
      { type: 'code', value: '<x>', emphasis: [{ from: 1, tone: 'fixed' }] },
    ], { ...starter, headingIds: true, externalLinks: 'new-tab' })).toBe(
      '<h2 id="hello">Hello</h2><p><a href="https://example.org" target="_blank" rel="noopener noreferrer">Docs</a></p>' +
      '<pre class="bp-codeblock"><code><span class="bp-code-em bp-code-em--fixed">&lt;x&gt;</span></code></pre>',
    )
  })

  it('scopes the column, rule, info tint and scroll behavior to a separate stylesheet', () => {
    const css = readFileSync(new URL('../next-starter.css', import.meta.url), 'utf8')
    expect(css).not.toContain('bp-paper-surface')
    expect(css).not.toContain('p:empty')
    expect(css).toMatch(/\.bp-next-starter, [^{]+\{[^}]*gap: 1rem/)
    expect(css).toMatch(/\.bp-next-starter \.bp-section-divider \{[^}]*border-top: 1px solid/)
    expect(css).toMatch(/\.bp-next-starter \.bp-callout \{[^}]*background: oklch\(97% 0.014 254.604\)/)
    expect(css).toMatch(/\.bp-next-starter \.bp-table-scroll \{[^}]*overflow-x: auto/)
    expect(css).toContain('@media (prefers-color-scheme: dark)')
    expect(readFileSync(new URL('../paper-surface.css', import.meta.url), 'utf8')).not.toContain('bp-next-starter')
  })
})
