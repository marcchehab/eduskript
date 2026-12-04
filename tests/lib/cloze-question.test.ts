import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import {
  separateClozeClose,
  clozeResult,
  decodeGapToken,
  expandClozeGaps,
  filledGapCount,
  formatClozeAnswer,
  gapCorrect,
  gapWidth,
  normalizeGapText,
  parseClozeQuestionMarkdown,
  parseGapSpec,
  sanitizeClozeAnswer,
} from '@/lib/cloze-question'
import { compileMarkdown } from '@/lib/markdown-compiler'
import { parseGradableComponents } from '@/lib/scoring/components'
import { scoreFromRatio } from '@/lib/output-comparison'

async function html(md: string): Promise<string> {
  return renderToStaticMarkup((await compileMarkdown(md)) as ReactNode)
}

/** The data-cloze key of the first question in compiled HTML. */
function keyOf(out: string): string[][] {
  const m = out.match(/data-cloze="([^"]*)"/)
  if (!m) throw new Error('no data-cloze in ' + out)
  return JSON.parse(decodeURIComponent(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&')))
}

describe('gap spec + normalization', () => {
  it('splits alternatives on |, trims, drops empties', () => {
    expect(parseGapSpec(' Rome | Roma ||')).toEqual(['Rome', 'Roma'])
    expect(parseGapSpec(' | ')).toEqual([])
  })

  it('normalizes whitespace always, case and all whitespace on request', () => {
    expect(normalizeGapText('  New   York ')).toBe('New York')
    expect(normalizeGapText('x = 3', { ignoreWhitespace: true })).toBe('x=3')
    expect(normalizeGapText('Bern', { ignoreCase: true })).toBe('bern')
    // NFC: a decomposed "ü" equals the composed one.
    expect(normalizeGapText('Zürich')).toBe('Zürich')
  })

  it('gapCorrect: case-sensitive by default, blank never correct', () => {
    expect(gapCorrect('Bern', ['Bern'])).toBe(true)
    expect(gapCorrect('bern', ['Bern'])).toBe(false)
    expect(gapCorrect('bern', ['Bern'], { ignoreCase: true })).toBe(true)
    expect(gapCorrect(' Roma ', ['Rome', 'Roma'])).toBe(true)
    expect(gapCorrect('x=3', ['x = 3'])).toBe(false)
    expect(gapCorrect('x=3', ['x = 3'], { ignoreWhitespace: true })).toBe(true)
    expect(gapCorrect('  ', [''])).toBe(false)
  })

  it('gap width follows the longest answer, clamped to 4..30 ch', () => {
    expect(gapWidth(['a'])).toBe(4)
    expect(gapWidth(['Bern', 'Berne'])).toBe(7)
    expect(gapWidth(['x'.repeat(50)])).toBe(30)
  })
})

describe('clozeResult (partial credit per gap)', () => {
  const key = [['Bern'], ['Rome', 'Roma'], ['Paris']]

  it('counts correct gaps; blank gaps are null', () => {
    const r = clozeResult({ '0': 'Bern', '1': 'Roma', '2': '' }, key)
    expect(r).toEqual({ correct: 2, total: 3, ratio: 2 / 3, gaps: [true, true, null] })
    expect(scoreFromRatio(r.ratio, 3)).toBe(2)
  })

  it('wrong text is false; no answer scores 0; no gaps → ratio 0', () => {
    expect(clozeResult({ '0': 'Zurich' }, key).gaps).toEqual([false, null, null])
    expect(clozeResult(undefined, key).ratio).toBe(0)
    expect(clozeResult({}, []).ratio).toBe(0)
  })

  it('applies the options', () => {
    expect(clozeResult({ '0': 'bern', '1': 'rome', '2': 'PARIS' }, key, { ignoreCase: true }).ratio).toBe(1)
  })

  it('filledGapCount ignores blanks', () => {
    expect(filledGapCount({ '0': 'a', '1': '  ', '2': '' })).toBe(1)
    expect(filledGapCount(null)).toBe(0)
  })
})

describe('sanitize + format', () => {
  it('sanitizeClozeAnswer keeps numeric keys with string values', () => {
    expect(sanitizeClozeAnswer({ '0': 'a', x: 'b', '2': 3, '03': 'c' })).toEqual({ '0': 'a', '3': 'c' })
    expect(sanitizeClozeAnswer(['a'])).toBeNull()
    expect(sanitizeClozeAnswer('a')).toBeNull()
  })

  it('formatClozeAnswer lists gaps, with the key the expected answer of wrong ones', () => {
    expect(formatClozeAnswer({ '1': 'Rom', '0': 'Bern' })).toBe('1: Bern; 2: Rom')
    expect(formatClozeAnswer({ '1': 'Rom', '0': 'Bern' }, [['Bern'], ['Rome', 'Roma'], ['Paris']])).toBe(
      '1: Bern; 2: Rom (expected: Rome); 3: (blank) (expected: Paris)'
    )
    expect(formatClozeAnswer({ '0': 'bern' }, [['Bern']], { ignoreCase: true })).toBe('1: bern')
  })
})

describe('expandClozeGaps (preprocessing)', () => {
  it('replaces gaps inside cloze questions only, line count preserved', () => {
    const md = [
      'Outside {{x}}.',
      '<question id="c" type="cloze">',
      'A {{Bern}} and {{Rome|Roma}}.',
      '</question>',
      '<question id="t" type="text">',
      'Keep {{this}}',
      '</question>',
    ].join('\n')
    const out = expandClozeGaps(md)
    expect(out.split('\n')).toHaveLength(7)
    expect(out).toContain('Outside {{x}}.')
    expect(out).toContain('Keep {{this}}')
    const tokens = [...out.matchAll(/ESGAP((?:[0-9a-f]{2})+)Z/g)].map((m) => decodeGapToken(m[1]))
    expect(tokens).toEqual([['Bern'], ['Rome', 'Roma']])
  })

  it('skips fences and math, but not inline code; never matches <question-steps>', () => {
    const md = [
      '<question-steps>',
      '<question id="c" type="cloze">',
      'Math $x^{{2}}$ and `print({{"hi"}})`',
      '```python',
      'x = {{1}}',
      '```',
      '</question>',
      '</question-steps>',
    ].join('\n')
    const out = expandClozeGaps(md)
    expect(out).toContain('$x^{{2}}$')
    expect(out).toContain('x = {{1}}')
    expect(out).not.toContain('{{"hi"}}')
    expect(parseClozeQuestionMarkdown(md.split('\n').slice(2, 6).join('\n'))).toEqual([['"hi"']])
  })

  it('leaves code examples of cloze questions in fences untouched', () => {
    const md = '```markdown\n<question id="c" type="cloze">\nA {{Bern}}\n</question>\n```'
    expect(expandClozeGaps(md)).toBe(md)
  })

  it('round-trips non-ASCII and markdown-active characters', () => {
    const out = expandClozeGaps('<question type="cloze">\n{{Zürich *a* | b_c_d}}\n</question>')
    const m = out.match(/ESGAP((?:[0-9a-f]{2})+)Z/)!
    expect(decodeGapToken(m[1])).toEqual(['Zürich *a*', 'b_c_d'])
  })
})

describe('separateClozeClose', () => {
  it('adds a blank line before </question> of cloze questions after text, not after answers or in fences', () => {
    expect(separateClozeClose('<question type="cloze">\n- a\n</question>')).toBe('<question type="cloze">\n- a\n\n</question>')
    expect(separateClozeClose('<question type="cloze">\n<answer>x</answer>\n</question>')).toBe('<question type="cloze">\n<answer>x</answer>\n</question>')
    expect(separateClozeClose('<question type="text">\n- a\n</question>')).toBe('<question type="text">\n- a\n</question>')
    const fenced = '```\n<question type="cloze">\nx\n</question>\n```'
    expect(separateClozeClose(fenced)).toBe(fenced)
  })
})

describe('compiled cloze question', () => {
  it('renders one cloze-gap per gap and the key on the question', async () => {
    const out = await html('<question id="c" type="cloze" points="2">\nThe capital is {{Bern}}, of Italy {{Rome|Roma}}.\n</question>')
    expect((out.match(/<cloze-gap/g) || []).length).toBe(2)
    expect(out).toContain('data-gap="0"')
    expect(out).toContain('data-gap="1"')
    expect(keyOf(out)).toEqual([['Bern'], ['Rome', 'Roma']])
    expect(out).not.toContain('ESGAP')
    expect(out).not.toContain('{{')
  })

  it('works in lists, tables, emphasis and over blank lines', async () => {
    const md = [
      '<question id="c2" type="cloze">',
      'First paragraph with **{{bold}}**.',
      '',
      '- item {{a|b}}',
      '- item {{c}}',
      '',
      '| x | y |',
      '|---|---|',
      '| 1 | {{p|q}} |',
      '</question>',
    ].join('\n')
    const out = await html(md)
    expect(keyOf(out)).toEqual([['bold'], ['a', 'b'], ['c'], ['p', 'q']])
    expect((out.match(/<cloze-gap/g) || []).length).toBe(4)
    expect(out).toMatch(/<li[^>]*>item <cloze-gap/)
    expect(out).toMatch(/<td>\s*<cloze-gap data-gap="3"/)
  })

  it('a list or paragraph right before </question> does not swallow the rest of the page', async () => {
    const md = [
      '<question id="l1" type="cloze">',
      'Intro {{a}}.',
      '',
      '- item {{b}}',
      '</question>',
      '',
      '## After',
      '',
      '<question id="l2" type="cloze">',
      'Para one {{c}}.',
      '',
      'Para two {{d}}.',
      '</question>',
      '',
      'Tail text',
    ].join('\n')
    const out = await html(md)
    // Both questions closed: the heading and the tail are not inside a question.
    expect(out).toMatch(/<\/question>[\s\S]*<h2[^>]*>After<\/h2>[\s\S]*<question id="l2"/)
    expect(out).toMatch(/<\/question>[\s\S]*Tail text/)
    expect(out.indexOf('Tail text')).toBeGreaterThan(out.lastIndexOf('</question>'))
    const keys = [...out.matchAll(/data-cloze="([^"]*)"/g)].map((m) => JSON.parse(decodeURIComponent(m[1].replace(/&quot;/g, '"'))))
    expect(keys).toEqual([[['a'], ['b']], [['c'], ['d']]])
  })

  it('without gaps: an empty key', async () => {
    const out = await html('<question id="c3" type="cloze">\nNo gaps.\n</question>')
    expect(keyOf(out)).toEqual([])
  })
})

describe('server-side parse (scoring)', () => {
  it('parseGradableComponents reads the gaps and options of a cloze question', () => {
    const md = '# Task\n<question id="c" type="cloze" points="2" ignore-case="true">\nA {{Bern}} and {{Rome|Roma}}.\n</question>'
    const [c] = parseGradableComponents(md)
    expect(c.componentId).toBe('quiz-c')
    expect(c.questionType).toBe('cloze')
    expect(c.maxPoints).toBe(2)
    expect(c.clozeGaps).toEqual([['Bern'], ['Rome', 'Roma']])
    expect(c.clozeOptions).toEqual({ ignoreCase: true, ignoreWhitespace: false })
  })
})
