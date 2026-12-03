import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, act, fireEvent } from '@testing-library/react'
import { useSyncExternalStore } from 'react'
import { Question } from '@/components/markdown/quiz'
import type { QuizData } from '@/lib/userdata/types'

// Fresh browser (new device, or IndexedDB wiped at hand-in): the local read is
// empty and the sync engine delivers the server answer a moment later. The
// question must show it while the student has not answered, and must not
// replace what the student typed in the meantime.

let snap: { data: QuizData | null } = { data: null }
const listeners = new Set<() => void>()
const deliver = (data: QuizData | null) => { snap = { data }; listeners.forEach((l) => l()) }
const updateData = vi.fn(async () => {})
vi.mock('@/lib/userdata', () => ({
  useSyncedUserData: () => {
    const s = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => snap)
    return { data: s.data, updateData, isLoading: false }
  },
}))

const renderQ = () => render(
  <Question id="q" pageId="page-1" type="text">
    What does the loop print?
  </Question>
)

beforeEach(() => {
  snap = { data: null }
  updateData.mockClear()
})

describe('quiz: server answer arriving after the empty local read', () => {
  it('shows the late server answer when the student has not answered', async () => {
    renderQ()
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('')
    act(() => deliver({ isSubmitted: true, textAnswer: '0 2 4' }))
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('0 2 4')
    // Adopting is not an edit: nothing is written back.
    await act(async () => { await new Promise((r) => setTimeout(r, 1700)) })
    expect(updateData).not.toHaveBeenCalled()
  })

  it('keeps what the student typed before the server answer arrived', () => {
    renderQ()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'mine' } })
    act(() => deliver({ isSubmitted: true, textAnswer: '0 2 4' }))
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('mine')
  })
})
