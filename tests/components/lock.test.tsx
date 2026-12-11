import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { Lock, KeyInput } from '@/components/markdown/lock'

// In-memory stand-in for the IndexedDB user-data store: records by
// `${pageId}|${componentId}`, plus subscribers like userDataService.subscribe.
const store = new Map<string, unknown>()
const listeners = new Map<string, Set<(d: unknown) => void>>()
const save = (pageId: string, componentId: string, data: unknown) => {
  const k = `${pageId}|${componentId}`
  store.set(k, data)
  listeners.get(k)?.forEach(cb => cb(data))
}
const updateData = vi.fn()

vi.mock('@/lib/userdata', () => ({
  userDataService: {
    get: async (pageId: string, componentId: string) => {
      const data = store.get(`${pageId}|${componentId}`)
      return data === undefined ? null : { data }
    },
    subscribe: (pageId: string, componentId: string, cb: (d: unknown) => void) => {
      const k = `${pageId}|${componentId}`
      if (!listeners.has(k)) listeners.set(k, new Set())
      listeners.get(k)!.add(cb)
      return () => listeners.get(k)?.delete(cb)
    },
  },
  useSyncedUserData: (pageId: string, componentId: string) => ({
    data: (store.get(`${pageId}|${componentId}`) as unknown) ?? null,
    updateData,
    isLoading: false,
  }),
}))
vi.mock('@/lib/userdata/provider', () => ({ useUserDataContext: () => ({ isDbReady: true }) }))

beforeEach(() => {
  store.clear()
  listeners.clear()
  updateData.mockReset()
})

describe('<lock>', () => {
  it('hides the content until every required puzzle is solved', async () => {
    render(
      <Lock requires="a, b" hint="Find both." pageId="p1" skriptId="s1">
        <p>Secret</p>
      </Lock>,
    )
    expect(screen.getByText('Secret').closest('[hidden]')).not.toBeNull()
    expect(screen.getByText('Find both.')).toBeTruthy()

    await act(async () => save('p1', 'key-a', { solved: true, entry: 'x', solvedAt: 1 }))
    expect(screen.getByText('Secret').closest('[hidden]')).not.toBeNull()

    await act(async () => save('p1', 'quiz-b', { isSubmitted: true, checked: true, solved: true }))
    await waitFor(() => expect(screen.getByText('Secret').closest('[hidden]')).toBeNull())
    expect(screen.queryByText('Find both.')).toBeNull()
  })

  it('opens from records saved earlier, on another page and in Kara progress', async () => {
    store.set('p9|python-check-dna', { solved: true })
    store.set('s1|kara-progress', { levels: { w1: 1 }, evidence: {} })
    render(
      <Lock requires="tatort/dna, w1" pageId="p1" skriptId="s1" pageIds={{ tatort: 'p9' }}>
        <p>Secret</p>
      </Lock>,
    )
    await waitFor(() => expect(screen.getByText('Secret').closest('[hidden]')).toBeNull())
  })

  it('stays locked for an unknown page slug', async () => {
    store.set('p9|key-a', { solved: true })
    render(
      <Lock requires="nope/a" pageId="p1" skriptId="s1" pageIds={{ tatort: 'p9' }}>
        <p>Secret</p>
      </Lock>,
    )
    await act(async () => {})
    expect(screen.getByText('Secret').closest('[hidden]')).not.toBeNull()
  })

  it('is open in the editor preview', () => {
    render(
      <Lock requires="a" pageId="p1" editor>
        <p>Secret</p>
      </Lock>,
    )
    expect(screen.getByText('Secret').closest('[hidden]')).toBeNull()
    expect(screen.getByText(/Locked for students until solved: a/)).toBeTruthy()
  })
})

describe('<key>', () => {
  it('saves only a matching entry', () => {
    render(<KeyInput id="tatwaffe" answer="Brecheisen | Stemmeisen" pageId="p1" />)
    const input = screen.getByPlaceholderText('Code word')
    fireEvent.change(input, { target: { value: 'Hammer' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check' }))
    expect(screen.getByText('Not right. Try again.')).toBeTruthy()
    expect(updateData).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: ' stemmeisen ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check' }))
    expect(updateData).toHaveBeenCalledWith(
      expect.objectContaining({ solved: true, entry: 'stemmeisen' }),
      { immediate: true },
    )
  })

  it('shows a solved key as done', () => {
    store.set('p1|key-tatwaffe', { solved: true, entry: 'Brecheisen', solvedAt: 1 })
    render(<KeyInput id="tatwaffe" answer="Brecheisen" pageId="p1" />)
    expect((screen.getByDisplayValue('Brecheisen') as HTMLInputElement).disabled).toBe(true)
    expect(screen.getByText('Correct')).toBeTruthy()
  })
})
