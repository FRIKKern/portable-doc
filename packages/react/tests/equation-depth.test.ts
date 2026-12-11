import { describe, it, expect } from 'vitest'
import { renderPortableDocument, type Block } from '../src'
import { MAX_DEPTH } from '../src/inline'
import { texToMathMlRow } from '../src/blocks/math'

// The TeX parser recurses once per brace group and per \frac. Past MAX_DEPTH it stops nesting
// and writes the rest of the source as one <mtext>, so a deep tex cannot overflow the stack.
const render = (tex: string) => renderPortableDocument([{ type: 'equation', tex } as Block], {})

describe('an equation nested past the depth limit', () => {
  it('renders 100,000 open braces as a bp-equation div', () => {
    const html = render('{'.repeat(100000))
    expect(html).toContain('<div class="bp-equation">')
    expect(html).toContain(`<mtext>${'{'.repeat(100000 - MAX_DEPTH)}</mtext>`)
  })

  it('renders nested \\frac past the limit with the rest as its raw source', () => {
    const html = render('\\frac{1}'.repeat(MAX_DEPTH + 5) + '{2}')
    expect(html).toContain('<div class="bp-equation">')
    // The 100th \frac is the last one drawn; its numerator group is the first one past the limit.
    expect(html).toContain('<mtext>{1}\\frac{1}')
    expect(html).toContain('{2}</mtext>')
  })

  it('keeps an ordinary equation as it was', () => {
    expect(texToMathMlRow('\\frac{a}{b}^{2}')).toBe(
      '<msup><mrow><mfrac><mrow><mrow><mi>a</mi></mrow></mrow><mrow><mrow><mi>b</mi></mrow></mrow></mfrac></mrow><mrow><mrow><mn>2</mn></mrow></mrow></msup>',
    )
    expect(render('{'.repeat(MAX_DEPTH) + 'x')).not.toContain('<mtext>')
  })

  it('keeps the source after a stray closing brace', () => {
    expect(texToMathMlRow('a}b')).toBe('<mi>a</mi><mo>}</mo><mi>b</mi>')
    expect(render('a}}b')).toContain('<mi>a</mi><mo>}</mo><mo>}</mo><mi>b</mi>')
  })

  it('keeps a closing brace that follows ^, _ or \\frac', () => {
    expect(texToMathMlRow('x^}')).toBe('<mi>x</mi><mo>}</mo>')
    expect(texToMathMlRow('x_}')).toBe('<mi>x</mi><mo>}</mo>')
    expect(texToMathMlRow('{a^}b}')).toBe('<mrow><mi>a</mi></mrow><mi>b</mi><mo>}</mo>')
  })

  it('keeps a supplementary-plane symbol in a single MathML atom', () => {
    expect(texToMathMlRow('𝑥^2')).toBe('<msup><mrow><mi>𝑥</mi></mrow><mrow><mn>2</mn></mrow></msup>')
  })
})
