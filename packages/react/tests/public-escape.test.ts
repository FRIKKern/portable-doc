import { describe, it, expect } from 'vitest'
import { escapeHtml, escapeAttr, renderPortableDocument, type CoreBlockRenderer, type RenderCtx } from '../src'

// The docs tell host callbacks (inline objects, wikilinks, block overrides) to escape
// author data; the main entry hands them the same escaper the renderer uses.
describe('the main entry exports the escaper and the render context type', () => {
  it('escapeHtml and escapeAttr escape the five HTML-significant chars', () => {
    expect(escapeHtml('<')).toBe('&lt;')
    expect(escapeAttr(`a&"'>`)).toBe('a&amp;&quot;&#39;&gt;')
  })

  it('a block override can name its ctx as RenderCtx and escape with escapeHtml', () => {
    const image: CoreBlockRenderer = (block, ctx: RenderCtx) =>
      `<figure data-name="${escapeAttr(block.alt)}">${escapeHtml(ctx.t('Image'))}</figure>`
    const html = renderPortableDocument([{ type: 'image', id: 'img1', src: '/tea.png', alt: '"<b>' }], {
      blockOverrides: { image },
    })
    expect(html).toContain('<figure data-name="&quot;&lt;b&gt;">Image</figure>')
  })
})
