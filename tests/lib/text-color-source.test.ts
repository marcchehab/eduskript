import { describe, it, expect } from 'vitest'
import katex from 'katex'
import {
  applyTextColor, recolorTex, safeInlineRange, sourceCharMap, sourceDisplayMathAt, MATH_CHAR,
} from '@/lib/text-color-source'
import { TEXT_COLOR_SWATCHES } from '@/lib/color-palette'

/** Apply a color to the first occurrence of `sel` (or the `[…]` markers) and return the new doc. */
function color(doc: string, sel: string, c: string | null, nth = 0): string | null {
  let from = -1
  for (let i = 0; i <= nth; i++) from = doc.indexOf(sel, from + 1)
  if (from < 0) throw new Error(`"${sel}" not in doc`)
  const edit = applyTextColor(doc, from, from + sel.length, c)
  if (!edit) return null
  const { from: f, to, insert } = edit.changes
  return doc.slice(0, f) + insert + doc.slice(to)
}

const R = '<span class="es-color-red">'
const B = '<span class="es-color-blue">'

describe('applyTextColor: plain text', () => {
  it('wraps a word in the ribbon syntax', () => {
    expect(color('Hello world', 'world', 'red')).toBe(`Hello ${R}world</span>`)
  })

  it('trims whitespace at the selection edges', () => {
    expect(color('Hello world now', ' world ', 'red')).toBe(`Hello ${R}world</span> now`)
  })

  it('returns the colored text as the new selection', () => {
    const doc = 'Hello world'
    const edit = applyTextColor(doc, 6, 11, 'red')!
    const next = doc.slice(0, edit.changes.from) + edit.changes.insert
    expect(next.slice(edit.selection.anchor, edit.selection.head)).toBe('world')
  })

  it('works in headings, list items, table cells and callouts', () => {
    expect(color('## A title', 'title', 'red')).toBe(`## A ${R}title</span>`)
    expect(color('- one\n- two words', 'two', 'red')).toBe(`- one\n- ${R}two</span> words`)
    expect(color('| a | b c |\n|---|---|\n| d | e |', 'c', 'red')).toBe(`| a | b ${R}c</span> |\n|---|---|\n| d | e |`)
    expect(color('> [!note] Title\n> Some text', 'Some', 'blue')).toBe(`> [!note] Title\n> ${B}Some</span> text`)
  })

  it('refuses selections across blocks', () => {
    const doc = 'First para\n\nSecond para'
    expect(applyTextColor(doc, 6, 18, 'red')).toBeNull()
  })

  it('refuses selections in code blocks and raw HTML blocks', () => {
    expect(color('```\ncode here\n```', 'here', 'red')).toBeNull()
    expect(color('<div>\nraw html\n</div>', 'html', 'red')).toBeNull()
  })

  it('colors text inside container tags without blank lines (renderer normalization)', () => {
    const doc = '<center>\nsome text\n</center>'
    expect(color(doc, 'text', 'red')).toBe(`<center>\nsome ${R}text</span>\n</center>`)
  })
})

describe('applyTextColor: markdown boundaries', () => {
  it('colors inside bold when the selection is inside', () => {
    expect(color('a **bold text** b', 'bold', 'red')).toBe(`a **${R}bold</span> text** b`)
  })

  it('takes the whole bold when its whole content is selected', () => {
    expect(color('a **bold** b', 'bold', 'red')).toBe(`a ${R}**bold**</span> b`)
  })

  it('expands a boundary inside bold to the whole bold', () => {
    expect(color('a **bold** b', 'old** b', 'red')).toBe(`a ${R}**bold** b</span>`)
  })

  it('expands into links and inline code', () => {
    expect(color('see [the link](u) now', 'link](u) now', 'red')).toBe(`see ${R}[the link](u) now</span>`)
    expect(color('run `foo()` now', 'oo', 'red')).toBe(`run ${R}\`foo()\`</span> now`)
  })

  it('does not split an escape', () => {
    // selection starts right after the backslash of \*
    const doc = 'a \\*star\\* b'
    const from = doc.indexOf('*')
    const edit = applyTextColor(doc, from, doc.indexOf(' b'), 'red')!
    expect(doc.slice(0, edit.changes.from) + edit.changes.insert + doc.slice(edit.changes.to)).toBe(`a ${R}\\*star\\*</span> b`)
  })
})

describe('applyTextColor: recoloring replaces instead of nesting', () => {
  it('recolors a whole span', () => {
    expect(color(`x ${R}word</span> y`, 'word', 'blue')).toBe(`x ${B}word</span> y`)
  })

  it('recolors when the tags are part of the selection', () => {
    expect(color(`x ${R}word</span> y`, `${R}word</span>`, 'blue')).toBe(`x ${B}word</span> y`)
  })

  it('splits a span when the middle is recolored', () => {
    expect(color(`${R}abc def ghi</span>`, 'def', 'blue')).toBe(`${R}abc </span>${B}def</span>${R} ghi</span>`)
  })

  it('handles a selection overlapping a span edge', () => {
    expect(color(`one ${R}two three</span> four`, 'three</span> four', 'blue')).toBe(`one ${R}two </span>${B}three four</span>`)
  })

  it('removes inner spans when coloring around them', () => {
    expect(color(`a ${R}b</span> c`, `a ${R}b</span> c`, 'blue')).toBe(`${B}a b c</span>`)
  })

  it('removes spans inside selected bold', () => {
    expect(color(`x **a ${R}b</span>** y`, `**a ${R}b</span>**`, 'blue')).toBe(`x ${B}**a b**</span> y`)
  })

  it('recognizes the custom-picker style form', () => {
    expect(color('x <span style="color: #123456">w</span> y', 'w', 'red')).toBe(`x ${R}w</span> y`)
  })

  it('leaves other spans alone (highlight)', () => {
    expect(color('<span class="es-bg-yellow">x z</span>', 'x', 'red')).toBe(`<span class="es-bg-yellow">${R}x</span> z</span>`)
  })

  it('remove color unwraps and splits', () => {
    expect(color(`x ${R}word</span> y`, 'word', null)).toBe('x word y')
    expect(color(`${R}abc def</span>`, 'def', null)).toBe(`${R}abc </span>def`)
    expect(color('plain', 'plain', null)).toBeNull()
  })

  it('applying the same color twice is a no-op', () => {
    expect(color(`x ${R}word</span> y`, 'word', 'red')).toBeNull()
  })
})

describe('applyTextColor: LaTeX', () => {
  it('colors the selected part of an inline formula, a script with its base', () => {
    expect(color('a $x^2 + y$ b', '2 +', 'red')).toBe('a $\\textcolor{red}{x^2 +} y$ b')
  })

  it('recolors and removes', () => {
    expect(color('a $\\textcolor{red}{x}$ b', 'x', 'blue')).toBe('a $\\textcolor{blue}{x}$ b')
    expect(color('a $\\textcolor{red}{x}$ b', 'x', null)).toBe('a $x$ b')
  })

  it('colors several formulas selected together', () => {
    expect(color('$a$ and $b$', '$a$', 'red')).toBe('$\\textcolor{red}{a}$ and $b$')
    expect(color('$a$ $b$', '$a$ $b$', 'red')).toBe('$\\textcolor{red}{a}$ $\\textcolor{red}{b}$')
  })

  it('wraps a formula mixed with text in the span and drops its \\textcolor', () => {
    expect(color('so $\\textcolor{blue}{x}$ is', 'so $\\textcolor{blue}{x}$ is', 'red')).toBe(`${R}so $x$ is</span>`)
  })

  it('colors display math', () => {
    const doc = 'Text\n\n$$\na = b \\\\\nc = d\n$$\n\nMore'
    expect(color(doc, '= b', 'green')).toBe('Text\n\n$$\na \\textcolor{green}{= b} \\\\\nc = d\n$$\n\nMore')
    expect(color(doc, 'b \\\\\nc', 'green')).toBe('Text\n\n$$\n\\textcolor{green}{a = b \\\\\nc = d}\n$$\n\nMore')
    expect(color(color(doc, '= b', 'green')!, '= b', null)).toBe(doc)
  })

  it('colors display math inside a callout', () => {
    const doc = '> [!note] T\n> $$\n> E = mc^2\n> $$'
    expect(color(doc, 'mc', 'red')).toBe('> [!note] T\n> $$\n> E = \\textcolor{red}{mc}^2\n> $$')
    expect(color(doc, 'E = mc^2', 'red')).toBe('> [!note] T\n> $$\n> \\textcolor{red}{E = mc^2}\n> $$')
  })

  it('KaTeX renders every palette color and display-math wraps', () => {
    for (const { name } of TEXT_COLOR_SWATCHES) {
      expect(() => katex.renderToString(recolorTex('x^2', name), { throwOnError: true })).not.toThrow()
    }
    const tex = recolorTex('a = b \\\\\nc = d', 'red')
    expect(() => katex.renderToString(tex, { throwOnError: true, displayMode: true })).not.toThrow()
    const aligned = recolorTex('\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}', 'red')
    expect(() => katex.renderToString(aligned, { throwOnError: true, displayMode: true })).not.toThrow()
  })
})

describe('recolorTex', () => {
  it('keeps surrounding whitespace and ignores partial wrappers', () => {
    expect(recolorTex(' x ', 'red')).toBe(' \\textcolor{red}{x} ')
    expect(recolorTex('\\textcolor{red}{a} + b', 'blue')).toBe('\\textcolor{blue}{\\textcolor{red}{a} + b}')
  })
})

describe('safeInlineRange', () => {
  it('snaps out of bold and refuses across blocks', () => {
    const doc = 'a **bold** b'
    expect(safeInlineRange(doc, doc.indexOf('old'), doc.length)).toEqual({ from: 2, to: doc.length })
    expect(safeInlineRange('a\n\nb', 0, 4)).toBeNull()
  })
})

describe('sourceCharMap', () => {
  it('maps visible characters to source offsets', () => {
    const doc = 'intro\n\nA **b** $x$ `c`'
    const map = sourceCharMap(doc, 3)!
    expect(map.chars).toBe(`Ab${MATH_CHAR}c`)
    expect(doc.slice(map.starts[1], map.ends[1])).toBe('b')
    expect(doc.slice(map.starts[2], map.ends[2])).toBe('$x$')
  })

  it('skips escapes and color spans', () => {
    const doc = `a\\*b ${R}c</span>`
    const map = sourceCharMap(doc, 1)!
    expect(map.chars).toBe('a*bc')
    expect(doc.slice(map.starts[1], map.ends[1])).toBe('*')
    expect(doc.slice(map.starts[3], map.ends[3])).toBe('c')
  })

  it('maps paragraphs continued inside a blockquote (`> ` prefixes)', () => {
    const doc = '> [!note] Title\n> Body text'
    const map = sourceCharMap(doc, 1)!
    expect(map.chars).toBe('[!note]TitleBodytext')
    expect(doc.slice(map.starts[12], map.ends[15])).toBe('Body')
  })

  it('finds list items and headings by line', () => {
    expect(sourceCharMap('# H1\n\n- one\n- two', 4)!.chars).toBe('two')
    expect(sourceCharMap('# Title', 1)!.chars).toBe('Title')
  })
})

describe('sourceDisplayMathAt', () => {
  it('finds the formula on a line', () => {
    const doc = 'x\n\n$$\na\n$$'
    const r = sourceDisplayMathAt(doc, 3)!
    expect(doc.slice(r.from, r.to)).toBe('$$\na\n$$')
  })
})
