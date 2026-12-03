import { describe, it, expect } from 'vitest'
import { normalizeQuestionType } from '@/lib/question-type'
import { parseGradableComponents } from '@/lib/scoring/components'

describe('normalizeQuestionType', () => {
  it('maps multi → multiple', () => expect(normalizeQuestionType('multi')).toBe('multiple'))
  it('keeps known types', () => expect(normalizeQuestionType('single')).toBe('single'))
  it('defaults missing/unknown to multiple', () => {
    expect(normalizeQuestionType(undefined)).toBe('multiple')
    expect(normalizeQuestionType('bogus')).toBe('multiple')
  })
  it('scorer treats type="multi" as multiple', () => {
    const [c] = parseGradableComponents('<question id="q1" type="multi">\nQ\n<answer correct="true">a</answer>\n<answer>b</answer>\n</question>')
    expect(c.questionType).toBe('multiple')
  })
})

import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { compileMarkdown } from '@/lib/markdown-compiler'

it('renders type="multi" as checkboxes (same as multiple)', async () => {
  const md = (t: string) => `<question id="q1" type="${t}">\nQ\n<answer correct="true">a</answer>\n<answer>b</answer>\n</question>`
  const html = async (t: string) => renderToStaticMarkup((await compileMarkdown(md(t))) as ReactNode).replace(/type="multi(ple)?"/, '')
  expect(await html('multi')).toBe(await html('multiple'))
})
