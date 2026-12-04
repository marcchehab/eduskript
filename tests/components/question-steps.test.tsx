import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createElement, StrictMode, type ReactNode } from 'react'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { Question } from '@/components/markdown/quiz'
import { QuestionSteps } from '@/components/markdown/question-steps'
import { ExamPageContextProvider } from '@/contexts/exam-page-context'
import type { QuizData } from '@/lib/userdata/types'

// Stored answers per componentId, standing in for the IndexedDB provider.
const stored: Record<string, QuizData | null> = {}
vi.mock('@/lib/userdata', () => ({
  useSyncedUserData: (_pageId: string, componentId: string) => ({
    data: stored[componentId] ?? null,
    updateData: vi.fn(),
    isLoading: false,
  }),
}))

// What rehypeQuestionSteps produces: one <question-step> per question.
const step = (children: ReactNode, trailing = false) =>
  createElement('question-step', trailing ? { 'data-trailing': 'true' } : {}, children)

function renderSteps(props: { completed?: string; editor?: boolean } = {}, wrap?: (n: ReactNode) => ReactNode) {
  const ui = () => {
    const tree = (
    <QuestionSteps {...props}>
      {step(<>
        <p>Intro one</p>
        <Question id="a" pageId="p" type="single">
          <answer correct="true">A-right</answer>
          <answer>A-wrong</answer>
        </Question>
      </>)}
      {step(
        <Question id="b" pageId="p" type="single">
          <answer correct="true">B-right</answer>
          <answer>B-wrong</answer>
        </Question>
      )}
      {step(<p>All done text</p>, true)}
    </QuestionSteps>
    )
    return <>{wrap ? wrap(tree) : tree}</>
  }
  const r = render(ui())
  return { ...r, rerenderSteps: () => r.rerender(ui()) }
}

const stepOf = (text: string) => screen.getByText(text).closest('[data-question-step]') as HTMLElement
const check = () => act(() => { fireEvent.click(screen.getAllByRole('button', { name: /check answer|check again/i }).find((b) => !b.closest('[hidden]'))!) })

beforeEach(() => {
  for (const k of Object.keys(stored)) delete stored[k]
})

describe('<question-steps>', () => {
  it('shows only the first step until it is answered correctly', () => {
    renderSteps()
    expect(stepOf('A-right').hidden).toBe(false)
    expect(stepOf('Intro one').hidden).toBe(false)
    expect(stepOf('B-right').hidden).toBe(true)
    expect(stepOf('All done text').hidden).toBe(true)
    expect(screen.getByText('Step 1 of 2')).toBeInTheDocument()
  })

  it('a wrong check keeps the next step hidden and allows another try (unlimited attempts)', () => {
    renderSteps()
    fireEvent.click(screen.getByText('A-wrong'))
    check()
    expect(stepOf('B-right').hidden).toBe(true)
    expect(screen.getByRole('button', { name: /check again/i })).toBeInTheDocument()
  })

  it('a correct check reveals the next step; the last one reveals the trailing content', () => {
    renderSteps()
    fireEvent.click(screen.getByText('A-right'))
    check()
    expect(stepOf('B-right').hidden).toBe(false)
    expect(stepOf('A-right').hidden).toBe(false) // keep is the default
    fireEvent.click(screen.getByText('B-right'))
    check()
    expect(stepOf('All done text').hidden).toBe(false)
    expect(screen.getByText(/All 2 steps done/)).toBeInTheDocument()
  })

  it('restores progress from the saved answers (reload)', () => {
    stored['quiz-a'] = { isSubmitted: true, selected: [0], attempts: 1, checked: true }
    renderSteps()
    expect(stepOf('B-right').hidden).toBe(false)
    expect(screen.getByText('Step 2 of 2')).toBeInTheDocument()
  })

  it('completed="hide": done steps disappear after a reload, a step just solved stays', () => {
    stored['quiz-a'] = { isSubmitted: true, selected: [0], attempts: 1, checked: true }
    renderSteps({ completed: 'hide' })
    expect(stepOf('A-right').hidden).toBe(true)
    expect(stepOf('B-right').hidden).toBe(false)
    fireEvent.click(screen.getByText('B-right'))
    check()
    expect(stepOf('B-right').hidden).toBe(false)
    expect(stepOf('All done text').hidden).toBe(false)
  })

  it('completed="hide": a saved answer that arrives after mount counts as restored, not just solved', () => {
    const { rerenderSteps } = renderSteps({ completed: 'hide' })
    expect(stepOf('A-right').hidden).toBe(false)
    stored['quiz-a'] = { isSubmitted: true, selected: [0], attempts: 1, checked: true }
    rerenderSteps()
    expect(stepOf('A-right').hidden).toBe(true)
    expect(stepOf('B-right').hidden).toBe(false)
  })

  it('completed="hide": a restored step stays hidden under StrictMode (effects run twice)', () => {
    stored['quiz-a'] = { isSubmitted: true, selected: [0], attempts: 1, checked: true }
    renderSteps({ completed: 'hide' }, (n) => <StrictMode>{n}</StrictMode>)
    expect(stepOf('A-right').hidden).toBe(true)
  })

  it('shows every step on assignment/exam pages', () => {
    renderSteps({}, (n) => <ExamPageContextProvider>{n}</ExamPageContextProvider>)
    expect(stepOf('B-right').hidden).toBe(false)
    expect(stepOf('All done text').hidden).toBe(false)
  })

  it('shows every step in the editor preview, with an explanation', () => {
    renderSteps({ editor: true })
    expect(stepOf('B-right').hidden).toBe(false)
    expect(screen.getByText(/Students see the next one once the current one is done/)).toBeInTheDocument()
  })
})
