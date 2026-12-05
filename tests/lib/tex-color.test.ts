import { describe, it, expect } from 'vitest'
import katex from 'katex'
import { colorTexRange, instrumentTex } from '@/lib/tex-color'
import { applyTextColor } from '@/lib/text-color-source'

/** Color the first occurrence of `part` in `tex`. */
function color(tex: string, part: string, c: string | null = 'green') {
  const s = tex.indexOf(part)
  const r = colorTexRange(tex, s, s + part.length, c)
  return r && r.tex
}

const renders = (tex: string) => expect(() => katex.renderToString(tex, { throwOnError: true })).not.toThrow()

describe('colorTexRange', () => {
  it('colors a base without its script', () => {
    expect(color('a^2 + b^2 = c^2', 'c')).toBe('a^2 + b^2 = \\textcolor{green}{c}^2')
    renders('a^2 + b^2 = \\textcolor{green}{c}^2')
  })

  it('braces a bare script argument', () => {
    const tex = 'a^2 + b^2 = c^2'
    const s = tex.lastIndexOf('2')
    const r = colorTexRange(tex, s, s + 1, 'red')!
    expect(r.tex).toBe('a^2 + b^2 = c^{\\textcolor{red}{2}}')
    expect(r.tex.slice(r.selStart, r.selEnd)).toBe('2')
    renders(r.tex)
  })

  it('widens a selection starting in a script to its base', () => {
    const tex = 'a^2 + b'
    const r = colorTexRange(tex, 1, tex.length, 'red')!
    expect(r.tex).toBe('\\textcolor{red}{a^2 + b}')
  })

  it('goes into command arguments', () => {
    expect(color('\\frac{a}{b}', 'b')).toBe('\\frac{a}{\\textcolor{green}{b}}')
    expect(color('\\sqrt{x+1}', 'x')).toBe('\\sqrt{\\textcolor{green}{x}+1}')
    renders('\\frac{a}{\\textcolor{green}{b}}')
  })

  it('keeps commands whole', () => {
    expect(color('\\alpha + \\beta', 'lph')).toBe('\\textcolor{green}{\\alpha} + \\beta')
  })

  it('recolors instead of nesting', () => {
    expect(color('a + \\textcolor{red}{b} + c', 'b')).toBe('a + \\textcolor{green}{b} + c')
    expect(color('a + \\textcolor{red}{b} + c', 'b', null)).toBe('a + b + c')
    expect(color('a + \\textcolor{red}{b} + c', '\\textcolor{red}{b} + c')).toBe('a + \\textcolor{green}{b + c}')
  })

  it('refuses ranges that cut \\left…\\right or alignment', () => {
    expect(color('\\left( a + b \\right)', '\\left( a')).toBeNull()
    expect(color('a & b \\\\ c & d', 'a & b')).toBeNull()
    // Inside the pair is fine.
    expect(color('\\left( a + b \\right)', 'a')).toBe('\\left( \\textcolor{green}{a} + b \\right)')
  })

  it('returns null for malformed TeX', () => {
    expect(color('a + {b', 'a')).toBeNull()
  })
})

describe('applyTextColor on part of a formula', () => {
  it('colors part of an inline formula', () => {
    const doc = 'Pythagoras: $a^2 + b^2 = c^2$.'
    const s = doc.indexOf('c^2')
    const e = applyTextColor(doc, s, s + 1, 'green')!
    const out = doc.slice(0, e.changes.from) + e.changes.insert + doc.slice(e.changes.to)
    expect(out).toBe('Pythagoras: $a^2 + b^2 = \\textcolor{green}{c}^2$.')
  })

  it('still colors the whole formula when all of it is selected', () => {
    const doc = 'x $a + b$ y'
    const e = applyTextColor(doc, doc.indexOf('a'), doc.indexOf('b') + 1, 'red')!
    const out = doc.slice(0, e.changes.from) + e.changes.insert + doc.slice(e.changes.to)
    expect(out).toBe('x $\\textcolor{red}{a + b}$ y')
  })

  it('colors part of a display formula', () => {
    const doc = '$$\nx = \\frac{1}{2}\n$$\n'
    const s = doc.indexOf('2')
    const e = applyTextColor(doc, s, s + 1, 'blue')!
    const out = doc.slice(0, e.changes.from) + e.changes.insert + doc.slice(e.changes.to)
    expect(out).toBe('$$\nx = \\frac{1}{\\textcolor{blue}{2}}\n$$\n')
  })

  it('falls back to the whole formula when the part cannot be cut out', () => {
    const doc = 'x $\\left( a \\right)$ y'
    const s = doc.indexOf('\\left')
    const e = applyTextColor(doc, s, doc.indexOf('a') + 1, 'red')!
    const out = doc.slice(0, e.changes.from) + e.changes.insert + doc.slice(e.changes.to)
    expect(out).toBe('x $\\textcolor{red}{\\left( a \\right)}$ y')
  })
})

describe('instrumentTex', () => {
  const tokensOf = (tex: string, wrap = true) => {
    const inst = instrumentTex(tex, wrap)!
    return inst.tokens.map(([s, e]) => tex.slice(s, e))
  }

  it('wraps leaf tokens and renders the same glyphs', () => {
    for (const tex of ['a^2 + b^2 = c^2', '\\frac{a}{b} \\cdot \\alpha_{i}', '\\sqrt[3]{x}', '\\textcolor{red}{x} + y', '\\left( a \\right)', 'x_1^2']) {
      const inst = instrumentTex(tex)!
      const plain = katex.renderToString(tex)
      const wrapped = katex.renderToString(inst.tex, { trust: (c) => c.command === '\\htmlClass', strict: 'ignore' })
      const glyphs = (html: string) => html.replace(/<span class="katex-mathml">[\s\S]*?<\/math><\/span>/, '').replace(/<[^>]+>/g, '').replace(/[\s\u200b]/g, '')
      expect(glyphs(wrapped)).toBe(glyphs(plain))
    }
  })

  it('maps tokens back to the source', () => {
    expect(tokensOf('a^2 + c')).toEqual(['a', '2', '+', 'c'])
    expect(tokensOf('\\frac{a}{b}')).toEqual(['a', 'b'])
    expect(tokensOf('\\alpha + b', false)).toEqual(['+', 'b'])
    expect(tokensOf('\\textcolor{red}{x}')).toEqual(['x'])
  })
})

describe('selectionIsMathOnly', () => {
  it('is true inside formulas only', async () => {
    const { selectionIsMathOnly } = await import('@/lib/text-color-source')
    const doc = 'Text $a + b$ more'
    expect(selectionIsMathOnly(doc, doc.indexOf('a'), doc.indexOf('b') + 1)).toBe(true)
    expect(selectionIsMathOnly(doc, doc.indexOf('Text'), doc.indexOf('b') + 1)).toBe(false)
  })
})
