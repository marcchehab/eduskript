import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { Question } from '@/components/markdown/quiz'
import { ExamPageContextProvider } from '@/contexts/exam-page-context'
import type { QuizData } from '@/lib/userdata/types'
import type { ComponentReview } from '@/contexts/exam-review-context'
import type { ReactNode } from 'react'
import { compileMarkdown } from '@/lib/markdown-compiler'
import { createMarkdownComponents } from '@/lib/markdown-components'
import { createEmptySkriptFiles } from '@/lib/skript-files'
import { useSession } from 'next-auth/react'
import { initialOrder } from '@/lib/order-question'
import { ClozeGap } from '@/components/markdown/cloze-gap'

// type="order" (order-list.tsx) and type="cloze" (cloze-gap.tsx); scoring in
// lib/order-question.ts and lib/cloze-question.ts.

const stored: { data: QuizData | null } = { data: null }
const updateData = vi.fn()
vi.mock('@/lib/userdata', () => ({
  useSyncedUserData: () => ({ data: stored.data, updateData, isLoading: false }),
}))

const reviewState: {
  mode: 'grade' | 'review'
  review: Partial<ComponentReview> | null
} = { mode: 'review', review: null }
vi.mock('@/contexts/exam-review-context', () => ({
  useComponentReview: () => ({
    active: reviewState.review != null,
    mode: reviewState.mode,
    pageId: 'page-1',
    studentId: reviewState.review ? 's1' : null,
    loadedStudentId: reviewState.review ? 's1' : null,
    review: reviewState.review,
    locked: true,
    rubricLocked: true,
    setOverride: vi.fn(),
    setFeedback: vi.fn(),
    setCriterion: vi.fn(),
    resetCriterion: vi.fn(),
    clearOverride: vi.fn(),
    clearAiScore: vi.fn(),
    refreshGrades: vi.fn(),
  }),
  useExamReview: () => ({ active: false }),
}))

const ITEMS = ['Read', 'Compute', 'Print', 'Exit']

function renderOrder(extra: Record<string, unknown> = {}, data: QuizData | null = null) {
  stored.data = data
  return render(
    <Question id="r" pageId="page-1" type="order" points={3} {...extra}>
      {ITEMS.map((t) => <answer key={t}>{t}</answer>)}
    </Question>
  )
}

/** Item ids in display order. */
const shownOrder = () =>
  Array.from(document.querySelectorAll('[data-order-item]')).map((el) => Number(el.getAttribute('data-order-item')))
const itemEl = (id: number) => document.querySelector(`[data-order-item="${id}"]`) as HTMLElement
const checkButton = () => screen.queryByRole('button', { name: /check answer|check again/i })
const lastSaved = (): QuizData => updateData.mock.calls.at(-1)![0] as QuizData
const flushAutosave = (ms = 2000) => act(() => { vi.advanceTimersByTime(ms) })
const rafNow = () => vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { cb(0); return 0 })

beforeEach(() => {
  updateData.mockClear()
  reviewState.review = null
  reviewState.mode = 'review'
  vi.mocked(useSession).mockReturnValue({ data: null, status: 'unauthenticated' } as ReturnType<typeof useSession>)
})

describe('order question', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('starts with the seeded shuffle (question + user) and saves nothing until moved', () => {
    renderOrder()
    expect(shownOrder()).toEqual(initialOrder(4, 'quiz-r:'))
    flushAutosave()
    expect(updateData).not.toHaveBeenCalled()
    expect(checkButton()).toBeDisabled()
    expect(screen.getByText('Move an item first.')).toBeInTheDocument()
  })

  it('move buttons and keyboard reorder; the full order is saved with ratio + score', () => {
    const raf = rafNow()
    try {
      renderOrder({ feedback: 'none' })
      const start = shownOrder()
      fireEvent.click(screen.getAllByRole('button', { name: 'Move down' })[0])
      flushAutosave()
      const afterButton = [start[1], start[0], start[2], start[3]]
      expect(shownOrder()).toEqual(afterButton)
      expect(lastSaved().orderAnswer).toEqual(afterButton)

      // Keyboard: pick up the last item, move it to the top, drop.
      const last = itemEl(afterButton[3])
      fireEvent.keyDown(last, { key: ' ' })
      fireEvent.keyDown(last, { key: 'ArrowUp' })
      fireEvent.keyDown(itemEl(afterButton[3]), { key: 'ArrowUp' })
      fireEvent.keyDown(itemEl(afterButton[3]), { key: 'ArrowUp' })
      fireEvent.keyDown(itemEl(afterButton[3]), { key: ' ' })
      flushAutosave()
      expect(shownOrder()[0]).toBe(afterButton[3])
      expect(lastSaved().orderAnswer).toEqual(shownOrder())
      expect(typeof lastSaved().orderRatio).toBe('number')
    } finally {
      raf.mockRestore()
    }
  })

  it('pointer drag (mouse) moves an item to the slot under the pointer', () => {
    renderOrder({ feedback: 'none' })
    const start = shownOrder()
    // Items 40 px high, 8 px gap: tops 0, 48, 96, 144.
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const id = this.getAttribute('data-order-item')
      const pos = id != null ? start.indexOf(Number(id)) : -1
      if (pos < 0) return { left: 0, top: 0, right: 300, bottom: 200, width: 300, height: 200, x: 0, y: 0, toJSON() {} } as DOMRect
      return { left: 0, right: 300, top: pos * 48, bottom: pos * 48 + 40, width: 300, height: 40, x: 0, y: pos * 48, toJSON() {} } as DOMRect
    })
    try {
      fireEvent.pointerDown(itemEl(start[0]), { pointerId: 1, button: 0, pointerType: 'mouse', clientX: 10, clientY: 20 })
      fireEvent.pointerMove(window, { pointerId: 1, pointerType: 'mouse', clientX: 10, clientY: 125 })
      fireEvent.pointerUp(window, { pointerId: 1, pointerType: 'mouse', clientX: 10, clientY: 125 })
      flushAutosave()
      // Centre 20 + 105 = 125: past the centres of positions 1 and 2 (68, 116).
      expect(lastSaved().orderAnswer).toEqual([start[1], start[2], start[0], start[3]])
    } finally {
      spy.mockRestore()
    }
  })

  it('touch on the item text does not start a drag (page can scroll); the grip does', () => {
    renderOrder({ feedback: 'none' })
    const start = shownOrder()
    fireEvent.pointerDown(itemEl(start[0]), { pointerId: 1, button: 0, pointerType: 'touch', clientX: 10, clientY: 20 })
    fireEvent.pointerMove(window, { pointerId: 1, pointerType: 'touch', clientX: 10, clientY: 300 })
    fireEvent.pointerUp(window, { pointerId: 1, pointerType: 'touch', clientX: 10, clientY: 300 })
    flushAutosave()
    expect(updateData).not.toHaveBeenCalled()
    const grip = itemEl(start[0]).querySelector('[data-order-handle]') as HTMLElement
    expect(grip.className).toContain('touch-none')
  })

  it('check: marks misplaced items, final check reveals the correct order', () => {
    // Stored: last item moved to the front → one item out of place.
    renderOrder({ attempts: 2 }, { isSubmitted: true, orderAnswer: [3, 0, 1, 2] })
    fireEvent.click(checkButton()!)
    expect(lastSaved()).toMatchObject({ attempts: 1, checked: false, orderScore: 2 })
    expect(screen.getAllByLabelText('Out of place')).toHaveLength(1)
    expect(screen.getAllByLabelText('In order')).toHaveLength(3)
    expect(screen.getByText('1 item out of place')).toBeInTheDocument()
    expect(document.querySelector('[data-order-key]')).toBeNull()
    fireEvent.click(checkButton()!)
    expect(lastSaved()).toMatchObject({ attempts: 2, checked: true })
    expect(document.querySelector('[data-order-key]')).not.toBeNull()
    expect(screen.getByText('2 / 3 pts')).toBeInTheDocument()
  })

  it('a correct order finishes the question', () => {
    renderOrder({}, { isSubmitted: true, orderAnswer: [0, 1, 2, 3] })
    fireEvent.click(checkButton()!)
    expect(lastSaved()).toMatchObject({ checked: true, orderRatio: 1, orderScore: 3 })
    expect(screen.getByText('Correct order')).toBeInTheDocument()
  })

  it('exam page: autosaves silently, no Check, no marks', () => {
    stored.data = null
    render(
      <ExamPageContextProvider>
        <Question id="r" pageId="page-1" type="order" points={3}>
          {ITEMS.map((t) => <answer key={t}>{t}</answer>)}
        </Question>
      </ExamPageContextProvider>
    )
    fireEvent.click(screen.getAllByRole('button', { name: 'Move up' })[1])
    flushAutosave()
    expect(lastSaved()).toMatchObject({ isSubmitted: true })
    expect(lastSaved().orderAnswer).toHaveLength(4)
    expect(checkButton()).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Out of place')).not.toBeInTheDocument()
  })
})

function renderCloze(extra: Record<string, unknown> = {}, data: QuizData | null = null) {
  stored.data = data
  return render(
    <Question id="c" pageId="page-1" type="cloze" points={2} clozeKey={[['Bern'], ['Rome', 'Roma']]} {...extra}>
      <question-prompt>
        The capital is <ClozeGap data-gap="0" />, of Italy <ClozeGap data-gap="1" />.
      </question-prompt>
    </Question>
  )
}
const gap = (i: number) => document.querySelector(`input[data-cloze-gap="${i}"]`) as HTMLInputElement

describe('cloze question', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('renders an input per gap inside the text, sized by the answers', () => {
    renderCloze()
    expect(gap(0)).toBeInTheDocument()
    expect(gap(1)).toBeInTheDocument()
    expect(gap(0).style.width).toBe('7ch')
    expect(screen.getByText(/The capital is/)).toBeInTheDocument()
  })

  it('typing autosaves the gaps with ratio and partial score; Check needs every gap', () => {
    renderCloze({ attempts: 2 })
    fireEvent.change(gap(0), { target: { value: 'Bern' } })
    flushAutosave()
    expect(lastSaved()).toMatchObject({ clozeAnswer: { '0': 'Bern' }, clozeRatio: 0.5, clozeScore: 1 })
    expect(checkButton()).toBeDisabled()
    expect(screen.getByText('Fill in every gap first.')).toBeInTheDocument()
    fireEvent.change(gap(1), { target: { value: 'Paris' } })
    fireEvent.click(checkButton()!)
    expect(lastSaved()).toMatchObject({ attempts: 1, checked: false })
    expect(screen.getByLabelText('Correct')).toBeInTheDocument()
    expect(screen.getByLabelText('Incorrect')).toBeInTheDocument()
    // Attempt left: the key stays hidden.
    expect(document.querySelector('[data-cloze-key]')).toBeNull()
    fireEvent.click(checkButton()!)
    expect(lastSaved()).toMatchObject({ attempts: 2, checked: true })
    expect(document.querySelector('[data-cloze-key="1"]')?.textContent).toBe('Rome')
    expect(screen.getByText('1 of 2 gaps correct')).toBeInTheDocument()
    expect(gap(0)).toBeDisabled()
  })

  it('alternatives and ignore-case', () => {
    renderCloze({ ignoreCase: true }, { isSubmitted: true, clozeAnswer: { '0': 'bern', '1': ' roma ' } })
    fireEvent.click(checkButton()!)
    expect(lastSaved()).toMatchObject({ checked: true, clozeRatio: 1, clozeScore: 2 })
  })

  it('emptying the last gap persists the empty answer', () => {
    renderCloze({ feedback: 'none' }, { isSubmitted: true, clozeAnswer: { '0': 'Bern' } })
    fireEvent.change(gap(0), { target: { value: '' } })
    flushAutosave()
    expect(lastSaved()).toMatchObject({ isSubmitted: false, clozeAnswer: {} })
  })

  it('exam page: no Check, no marks', () => {
    stored.data = null
    render(
      <ExamPageContextProvider>
        <Question id="c" pageId="page-1" type="cloze" clozeKey={[['Bern']]}>
          <question-prompt>Capital: <ClozeGap data-gap="0" /></question-prompt>
        </Question>
      </ExamPageContextProvider>
    )
    fireEvent.change(gap(0), { target: { value: 'Zurich' } })
    flushAutosave()
    expect(lastSaved()).toMatchObject({ isSubmitted: true, clozeAnswer: { '0': 'Zurich' } })
    expect(checkButton()).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Incorrect')).not.toBeInTheDocument()
  })
})

describe('exam grading (teacher device auto-score)', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)
    reviewState.mode = 'grade'
  })
  afterEach(() => vi.unstubAllGlobals())

  const review = (questionType: string, answerPayload: QuizData) =>
    ({
      componentId: `quiz-${questionType === 'order' ? 'r' : 'c'}`,
      kind: 'quiz',
      questionType,
      max: 3,
      earned: 0,
      autoEarned: 0,
      aiEarned: null,
      effectiveSource: null,
      overridden: false,
      feedback: null,
      answered: true,
      answerPayload,
      sources: [],
      rubric: null,
    }) as Partial<ComponentReview>

  it('order: re-derives the score, ignores the client-stored one', async () => {
    reviewState.review = review('order', { isSubmitted: true, orderAnswer: [3, 0, 1, 2], orderScore: 3 })
    renderOrder()
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ componentId: 'quiz-r', earned: 2, max: 3 })
    expect(document.querySelector('[data-order-key]')).not.toBeNull()
  })

  it('cloze: correct gaps / gaps', async () => {
    reviewState.review = review('cloze', { isSubmitted: true, clozeAnswer: { '0': 'Bern', '1': 'x' }, clozeScore: 2 })
    renderCloze()
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ componentId: 'quiz-c', earned: 1, max: 2 })
    expect(document.querySelector('[data-cloze-key="1"]')?.textContent).toBe('Rome')
  })
})

describe('through the markdown pipeline', () => {
  it('cloze: gaps become inputs, math in the text renders', async () => {
    const components = createMarkdownComponents(createEmptySkriptFiles(), { pageId: 'p1' })
    stored.data = null
    const md = [
      '<question id="lt" type="cloze" points="2">',
      'Für $x^2$ gilt: die Ableitung ist {{2x|2*x}} und **fett** {{ok}}.',
      '</question>',
    ].join('\n')
    const tree = (await compileMarkdown(md, { components })) as ReactNode
    const { container } = render(<>{tree}</>)
    expect(container.querySelectorAll('input[data-cloze-gap]')).toHaveLength(2)
    expect(container.querySelector('.katex')).not.toBeNull()
    expect(container.textContent).not.toContain('{{')
  })

  it('order: every <answer> is an item', async () => {
    const components = createMarkdownComponents(createEmptySkriptFiles(), { pageId: 'p1' })
    stored.data = null
    const md = ['<question id="ro" type="order">', 'Order these', '<answer>A</answer>', '', '<answer>$b$</answer>', '<answer>C</answer>', '</question>'].join('\n')
    const tree = (await compileMarkdown(md, { components })) as ReactNode
    const { container } = render(<>{tree}</>)
    expect(container.querySelectorAll('[data-order-item]')).toHaveLength(3)
    expect(container.querySelector('[data-order-item] .katex')).not.toBeNull()
  })

  it('static rendering (no page) shows the order and the gap answers', async () => {
    const components = createMarkdownComponents(createEmptySkriptFiles(), {})
    const md = '<question id="s" type="cloze">\nCapital {{Bern|Berne}}\n</question>\n\n<question id="o" type="order">\n<answer>One</answer>\n<answer>Two</answer>\n</question>'
    const tree = (await compileMarkdown(md, { components })) as ReactNode
    const { container } = render(<>{tree}</>)
    expect(container.textContent).toContain('Bern / Berne')
    expect(container.querySelectorAll('ol li')).toHaveLength(2)
  })
})
