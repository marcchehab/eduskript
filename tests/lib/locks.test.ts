import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { compileMarkdown } from '@/lib/markdown-compiler'
import {
  candidateKeys,
  isRefSolved,
  isSolvedRecord,
  keyMatches,
  lockRecordKeys,
  parseRequires,
  recordKeyString,
} from '@/lib/locks'

describe('parseRequires', () => {
  it('splits on commas and reads page/id', () => {
    expect(parseRequires(' a, tatort/b ,, c ')).toEqual([
      { page: null, id: 'a' },
      { page: 'tatort', id: 'b' },
      { page: null, id: 'c' },
    ])
  })

  it('is empty for missing input', () => {
    expect(parseRequires(undefined)).toEqual([])
  })
})

describe('isSolvedRecord', () => {
  it('key: solved flag', () => {
    expect(isSolvedRecord('key-x', 'x', { solved: true, entry: 'a', solvedAt: 1 })).toBe(true)
    expect(isSolvedRecord('key-x', 'x', null)).toBe(false)
  })

  it('quiz: solved flag, or checked with full marks for older records', () => {
    expect(isSolvedRecord('quiz-q', 'q', { isSubmitted: true, solved: true })).toBe(true)
    expect(isSolvedRecord('quiz-q', 'q', { isSubmitted: true, checked: true, choiceScore: 2 })).toBe(true)
    expect(isSolvedRecord('quiz-q', 'q', { isSubmitted: true, checked: true, textRatio: 1 })).toBe(true)
    expect(isSolvedRecord('quiz-q', 'q', { isSubmitted: true, checked: true, choiceScore: 0 })).toBe(false)
  })

  it('quiz: an autosaved right answer before Check does not count', () => {
    expect(isSolvedRecord('quiz-q', 'q', { isSubmitted: true, choiceScore: 1, attempts: 0, checked: false })).toBe(false)
    expect(isSolvedRecord('quiz-q', 'q', { isSubmitted: true, choiceScore: 1 })).toBe(false)
  })

  it('python check: solved flag; older single-stage records: all tests passed', () => {
    expect(isSolvedRecord('python-check-p', 'p', { solved: true })).toBe(true)
    expect(isSolvedRecord('python-check-p', 'p', { solved: false, lastResults: [{ passed: true }] })).toBe(false)
    expect(isSolvedRecord('python-check-p', 'p', { lastResults: [{ passed: true }, { passed: true }] })).toBe(true)
    expect(isSolvedRecord('python-check-p', 'p', { lastResults: [{ passed: true }], currentStage: 1 })).toBe(false)
    expect(isSolvedRecord('python-check-p', 'p', { lastResults: [] })).toBe(false)
  })

  it('sql: isCorrect', () => {
    expect(isSolvedRecord('sql-verification-s', 's', { isCorrect: true, hasAttempted: true })).toBe(true)
    expect(isSolvedRecord('sql-verification-s', 's', { isCorrect: false })).toBe(false)
  })

  it('kara: at least one star on the level', () => {
    expect(isSolvedRecord('kara-progress', 'w1', { levels: { w1: 2 }, evidence: {} })).toBe(true)
    expect(isSolvedRecord('kara-progress', 'w2', { levels: { w1: 2 }, evidence: {} })).toBe(false)
  })
})

describe('isRefSolved', () => {
  it('finds the solving record among the candidates', () => {
    const ref = { page: null, id: 'dna' }
    const records = new Map<string, unknown>([[recordKeyString({ itemId: 'p1', adapter: 'python-check-dna' }), { solved: true }]])
    expect(isRefSolved(ref, 'p1', 's1', records)).toBe(true)
    expect(isRefSolved(ref, 'p2', 's1', records)).toBe(false)
  })

  it('unknown page: only Kara can solve it', () => {
    expect(candidateKeys({ page: 'x', id: 'a' }, null, 's1')).toEqual([{ itemId: 's1', adapter: 'kara-progress' }])
  })
})

describe('lockRecordKeys', () => {
  it('resolves page slugs and deduplicates', () => {
    const keys = lockRecordKeys(parseRequires('a, tatort/b'), 'p1', 's1', { tatort: 'p9' })
    expect(keys.map(recordKeyString)).toEqual([
      'p1|key-a', 'p1|quiz-a', 'p1|python-check-a', 'p1|sql-verification-a', 's1|kara-progress',
      'p9|key-b', 'p9|quiz-b', 'p9|python-check-b', 'p9|sql-verification-b',
    ])
  })
})

describe('keyMatches', () => {
  it('ignores case, accents and extra spaces; | separates answers', () => {
    expect(keyMatches('Brecheisen | Stemmeisen', '  stemm EISEN ')).toBe(false)
    expect(keyMatches('Brecheisen | Stemmeisen', '  STEMMEISEN ')).toBe(true)
    expect(keyMatches('Café Zürich', 'cafe  zurich')).toBe(true)
    expect(keyMatches('a', '')).toBe(false)
    expect(keyMatches('', 'a')).toBe(false)
  })
})

describe('<lock> / <key> in the pipeline', () => {
  async function html(md: string): Promise<string> {
    return renderToStaticMarkup((await compileMarkdown(md)) as ReactNode)
  }

  it('keeps lock attributes and parses markdown inside', async () => {
    const out = await html('<lock requires="a, tatort/b" hint="Erst lösen.">\n## Verhör\n**fett**\n</lock>')
    expect(out).toMatch(/<lock requires="a, tatort\/b" hint="Erst lösen.">/)
    expect(out).toContain('<strong>fett</strong>')
    expect(out).toMatch(/<h2[^>]*>Verhör<\/h2>/)
  })

  it('keeps key attributes', async () => {
    const out = await html('<key id="tatwaffe" answer="Brecheisen" placeholder="Tatwaffe?" />')
    expect(out).toMatch(/<key id="tatwaffe" answer="Brecheisen" placeholder="Tatwaffe\?"><\/key>/)
  })

  it('<lock page> takes in the whole page', async () => {
    const out = await html('Before.\n\n<lock page requires="x" />\n\n# Title\n\nAfter.')
    // The zero-height paper-top anchor stays in front; everything else is inside.
    expect(out).toMatch(/^(<div data-section-id="paper-top"[^>]*><\/div>)?<lock page="" requires="x">/)
    expect(out.trim().endsWith('</lock>')).toBe(true)
    // Same annotation anchors as without the lock.
    expect(out).toContain('data-section-id="p@top#1"')
    expect(out).toContain('data-section-id="p@h1-@title#1"')
  })
})
