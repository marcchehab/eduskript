import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { QuestionGizmo } from '@/components/markdown/question-gizmo'

const SOURCE = [
  'Intro',
  '<question type="single">',
  'Pick one',
  '<answer correct="true">Red</answer>',
  '<answer>Blue</answer>',
  '</question>',
].join('\n')

function setup(props: { type?: string; feedback?: string; attempts?: string; hasId?: boolean } = {}) {
  let content = SOURCE
  const rewrite = vi.fn((fn: (c: string) => string | null) => {
    const next = fn(content)
    if (next !== null) content = next
  })
  render(
    <QuestionGizmo line={2} type={props.type ?? 'single'} feedback={props.feedback} attempts={props.attempts} hasId={props.hasId ?? false} rewrite={rewrite}>
      <answer correct="true">Red</answer>
      <answer>Blue</answer>
    </QuestionGizmo>
  )
  return { rewrite, content: () => content }
}

describe('QuestionGizmo', () => {
  it('shows the type and which answers are correct', () => {
    setup()
    expect(screen.getByLabelText('Question type')).toHaveValue('single')
    expect(screen.getByRole('button', { name: 'Red' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Blue' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('single choice: marking another answer moves the correct mark', () => {
    const { content } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Blue' }))
    expect(content()).toContain('<answer>Red</answer>')
    expect(content()).toContain('<answer correct="true">Blue</answer>')
  })

  it('switches the type in the source', () => {
    const { content } = setup()
    fireEvent.change(screen.getByLabelText('Question type'), { target: { value: 'multiple' } })
    expect(content()).toContain('<question type="multiple">')
  })

  it('sets feedback and attempts, removing the attribute for the default', () => {
    const { content } = setup({ feedback: 'instant' })
    fireEvent.change(screen.getByLabelText('Feedback'), { target: { value: '' } })
    expect(content()).toContain('<question type="single">\n')
    // Attempts only apply to the Check button.
    expect(screen.queryByLabelText('Attempts')).not.toBeInTheDocument()
  })

  it('sets attempts in check mode', () => {
    const { content } = setup()
    fireEvent.change(screen.getByLabelText('Attempts'), { target: { value: 'unlimited' } })
    expect(content()).toContain('<question type="single" attempts="unlimited">')
  })

  it('adds an answer and an id', () => {
    const { content } = setup()
    fireEvent.click(screen.getByRole('button', { name: /Answer/ }))
    expect(content()).toContain('<answer>Blue</answer>\n<answer>New answer</answer>')
    fireEvent.click(screen.getByRole('button', { name: 'Add id' }))
    expect(content()).toMatch(/<question type="single" id="[a-z0-9]+">/)
  })

  it('order: lists the items in correct order, adds an item, switches to order/cloze', () => {
    let content = SOURCE
    const rewrite = vi.fn((fn: (c: string) => string | null) => {
      const next = fn(content)
      if (next !== null) content = next
    })
    render(
      <QuestionGizmo line={2} type="order" hasId rewrite={rewrite}>
        <answer>Red</answer>
        <answer>Blue</answer>
      </QuestionGizmo>
    )
    const bar = document.querySelector('[data-gizmo-order]')!
    expect(bar.textContent).toContain('1.Red')
    expect(bar.textContent).toContain('2.Blue')
    fireEvent.click(screen.getByRole('button', { name: /Item/ }))
    expect(content).toContain('<answer>Blue</answer>\n<answer>New item</answer>')
    fireEvent.change(screen.getByLabelText('Question type'), { target: { value: 'cloze' } })
    expect(content).toContain('<question type="cloze">')
  })

  it('cloze: gap count, hint without gaps, ignore-case toggle', () => {
    let content = '<question type="cloze">\nA {{b}}\n</question>'
    const rewrite = vi.fn((fn: (c: string) => string | null) => {
      const next = fn(content)
      if (next !== null) content = next
    })
    const { rerender } = render(<QuestionGizmo line={1} type="cloze" hasId clozeGapCount={2} rewrite={rewrite}>{null}</QuestionGizmo>)
    expect(screen.getByText('2 gaps')).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Ignore case'))
    expect(content).toBe('<question type="cloze" ignore-case="true">\nA {{b}}\n</question>')
    rerender(<QuestionGizmo line={1} type="cloze" hasId clozeGapCount={0} ignoreCase rewrite={rewrite}>{null}</QuestionGizmo>)
    expect(screen.getByText(/No gaps yet/)).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Ignore case'))
    expect(content).toBe('<question type="cloze">\nA {{b}}\n</question>')
  })
})
