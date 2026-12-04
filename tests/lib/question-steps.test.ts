import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { compileMarkdown } from '@/lib/markdown-compiler'
import { stepsProgress, questionStepDone } from '@/lib/question-steps'

describe('stepsProgress', () => {
  it('keep: shows every step up to the current one', () => {
    expect(stepsProgress(3, [true, false], 'keep', null)).toEqual({ current: 1, visible: [true, true, false, false] })
  })

  it('shows the trailing step once every question is done', () => {
    expect(stepsProgress(2, [true, true], 'keep', null)).toEqual({ current: 2, visible: [true, true, true] })
  })

  it('hide: only the current step, plus the step just solved in this visit', () => {
    expect(stepsProgress(3, [true, true], 'hide', null).visible).toEqual([false, false, true, false])
    expect(stepsProgress(3, [true, true], 'hide', 1).visible).toEqual([false, true, true, false])
    // An older solved step does not come back.
    expect(stepsProgress(3, [true, true], 'hide', 0).visible).toEqual([false, false, true, false])
  })

  it('a later done question does not skip an undone earlier one', () => {
    expect(stepsProgress(3, [false, true, true], 'keep', null).current).toBe(0)
  })
})

describe('questionStepDone', () => {
  it('check mode: done when finished', () => {
    expect(questionStepDone('check', { checked: true, isSubmitted: true, correct: false })).toBe(true)
    expect(questionStepDone('check', { checked: false, isSubmitted: true, correct: true })).toBe(false)
  })

  it('instant mode: done when a saved answer is not wrong', () => {
    expect(questionStepDone('instant', { checked: false, isSubmitted: true, correct: true })).toBe(true)
    expect(questionStepDone('instant', { checked: false, isSubmitted: true, correct: null })).toBe(true)
    expect(questionStepDone('instant', { checked: false, isSubmitted: true, correct: false })).toBe(false)
    expect(questionStepDone('instant', { checked: false, isSubmitted: false, correct: true })).toBe(false)
  })

  it('none mode: done when answered; exam and review: always', () => {
    expect(questionStepDone('none', { checked: false, isSubmitted: true, correct: null })).toBe(true)
    expect(questionStepDone('exam', { checked: false, isSubmitted: false, correct: null })).toBe(true)
  })
})

describe('rehypeQuestionSteps (via compileMarkdown)', () => {
  async function html(md: string): Promise<string> {
    return renderToStaticMarkup((await compileMarkdown(md)) as ReactNode)
  }

  it('groups intro content with its question and keeps trailing content apart', async () => {
    const out = await html([
      '<question-steps completed="hide">',
      'Intro to step one.',
      '<question id="a" type="single">',
      'First?',
      '<answer correct="true">Yes</answer>',
      '</question>',
      '<question type="single">',
      'Second?',
      '<answer correct="true">Yes</answer>',
      '</question>',
      'Well done.',
      '</question-steps>',
    ].join('\n'))
    expect(out).toMatch(/<question-steps completed="hide" data-missing-ids="1">/)
    const steps = out.split(/<question-step(?=[ >])/).slice(1)
    expect(steps).toHaveLength(3)
    expect(steps[0]).toContain('Intro to step one.')
    expect(steps[0]).toContain('id="a"')
    expect(steps[1]).toContain('Second?')
    expect(steps[2]).toMatch(/^ data-trailing="true">/)
    expect(steps[2]).toContain('Well done.')
  })

  it('parses markdown in intro text written right after the opening tag', async () => {
    const out = await html('<question-steps>\nFirst **add** the numbers.\n<question id="a" type="single">\nQ?\n<answer correct="true">Y</answer>\n</question>\n</question-steps>')
    expect(out).toContain('<strong>add</strong>')
  })

  it('renders the same with blank lines around the tags', async () => {
    const tight = '<question-steps>\n<question id="a" type="single">\nQ?\n<answer correct="true">Y</answer>\n</question>\n</question-steps>'
    const loose = '<question-steps>\n\n<question id="a" type="single">\nQ?\n<answer correct="true">Y</answer>\n</question>\n\n</question-steps>'
    const strip = (s: string) => s.replace(/ data-source-line-(?:start|end)="[^"]*"/g, '').replace(/>\s+</g, '><')
    expect(strip(await html(tight))).toBe(strip(await html(loose)))
  })
})
