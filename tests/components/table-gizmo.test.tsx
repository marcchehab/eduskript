import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { TableGizmo, EditableCell } from '@/components/markdown/table-gizmo'

// jsdom has no ResizeObserver (the column-border handles use it).
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })

const SOURCE = ['Intro', '', '| Name | Age |', '| --- | --- |', '| Ann | 12 |', '| Bob | 7 |'].join('\n')

function setup() {
  let content = SOURCE
  const rewrite = vi.fn((fn: (c: string) => string | null) => {
    const next = fn(content)
    if (next !== null) content = next
  })
  const td = (text: string) => <EditableCell tag="td">{text}</EditableCell>
  const th = (text: string) => <EditableCell tag="th">{text}</EditableCell>
  render(
    <TableGizmo line={3} rewrite={rewrite} getSource={() => content}>
      <thead><tr>{th('Name')}{th('Age')}</tr></thead>
      <tbody><tr>{td('Ann')}{td('12')}</tr><tr>{td('Bob')}{td('7')}</tr></tbody>
    </TableGizmo>
  )
  return { content: () => content }
}

const textarea = () => screen.getByLabelText('Cell text (markdown)') as HTMLTextAreaElement

/** A click: the cell opens on mouse-up (mouse-down alone may start a text selection). */
function press(el: HTMLElement) {
  fireEvent.mouseDown(el, { button: 0 })
  act(() => { fireEvent.mouseUp(el) })
}

describe('TableGizmo', () => {
  it('does not open the cell when the press ended in a text selection', () => {
    setup()
    const cell = screen.getByText('Ann')
    fireEvent.mouseDown(cell, { button: 0 })
    const range = document.createRange()
    range.selectNodeContents(cell)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
    act(() => { fireEvent.mouseUp(cell) })
    expect(screen.queryByLabelText('Cell text (markdown)')).toBeNull()
    window.getSelection()!.removeAllRanges()
  })

  it('opens a cell for editing on click and shows the bar', () => {
    setup()
    press(screen.getByText('Ann'))
    expect(textarea().value).toBe('Ann')
    expect(screen.getByRole('button', { name: 'Insert row below' })).toBeInTheDocument()
  })

  it('Tab commits only the edited cell and moves on', () => {
    const { content } = setup()
    press(screen.getByText('Ann'))
    fireEvent.change(textarea(), { target: { value: 'Anna|B' } })
    fireEvent.keyDown(textarea(), { key: 'Tab' })
    expect(content()).toBe(SOURCE.replace('| Ann |', '| Anna\\|B |'))
    expect(textarea().value).toBe('12')
  })

  it('Tab in the last cell adds a row', () => {
    const { content } = setup()
    press(screen.getByText('7'))
    fireEvent.keyDown(textarea(), { key: 'Tab' })
    expect(content()).toBe(SOURCE + '\n| | |')
  })

  it('Escape discards the draft', () => {
    const { content } = setup()
    press(screen.getByText('Bob'))
    fireEvent.change(textarea(), { target: { value: 'Eve' } })
    fireEvent.keyDown(textarea(), { key: 'Escape' })
    expect(content()).toBe(SOURCE)
    expect(screen.queryByLabelText('Cell text (markdown)')).toBeNull()
  })

  it('a bar operation commits the draft in the same write', () => {
    const { content } = setup()
    press(screen.getByText('Bob'))
    fireEvent.change(textarea(), { target: { value: 'Eve' } })
    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Insert row above' })) })
    expect(content()).toBe(['Intro', '', '| Name | Age |', '| --- | --- |', '| Ann | 12 |', '| | |', '| Eve | 7 |'].join('\n'))
  })
})
