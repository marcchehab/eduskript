import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { useState } from 'react'

// In-memory stand-in for the synced user-data store: survives unmount, so a
// remount behaves like a page reload that reads IndexedDB again.
const store = new Map<string, unknown>()

vi.mock('@/lib/userdata', () => ({
  userDataService: {
    get: vi.fn(async () => ({ data: { canvasData: '[]' } })),
  },
  useSyncedUserData: <T,>(pageId: string, componentId: string, initial: T | null) => {
    const key = `${pageId}:${componentId}`
    const [data, setData] = useState<T | null>(
      pageId ? ((store.get(key) as T | undefined) ?? initial) : initial
    )
    return {
      data,
      updateData: async (next: T) => {
        store.set(key, next)
        setData(next)
      },
      isLoading: false,
      isSynced: true,
    }
  },
}))

vi.mock('@/hooks/use-stroke-animation', () => ({ parseStrokes: () => [] }))

const renderPng = vi.fn<() => { dataUrl: string } | null>()
vi.mock('@/lib/annotations/render-strokes-to-png', () => ({
  renderStrokesToPng: () => renderPng(),
}))

import { AIFeedback } from '@/components/markdown/ai-feedback'
import { ASSESS_CAPTURE_EVENT, type AssessCaptureDetail } from '@/lib/assess-capture'

function sseResponse(text: string): Response {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(
        new TextEncoder().encode(`data: ${JSON.stringify({ type: 'content', content: text })}\n\n`)
      )
      controller.close()
    },
  })
  return new Response(body, { status: 200 })
}

function renderOnPaper() {
  return render(
    <div id="paper">
      <AIFeedback pageId="page-1" feedbackId="a1" />
    </div>
  )
}

describe('<ai-feedback>', () => {
  beforeEach(() => {
    store.clear()
    renderPng.mockReset()
    vi.restoreAllMocks()
  })

  it('shows the last feedback again after a reload', async () => {
    renderPng.mockReturnValue({ dataUrl: 'data:image/png;base64,AAAA' })
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(sseResponse('Gut gemacht, **x = 2** stimmt.'))

    const first = renderOnPaper()
    fireEvent.click(screen.getByRole('button', { name: /get ai feedback/i }))
    await screen.findByText(/Gut gemacht/)
    await waitFor(() => expect(store.size).toBe(1))
    first.unmount()

    renderOnPaper()
    expect(await screen.findByText(/Gut gemacht/)).toBeInTheDocument()
  })

  it('collapses received feedback and stays collapsed after a reload', async () => {
    renderPng.mockReturnValue({ dataUrl: 'data:image/png;base64,AAAA' })
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(sseResponse('Gut gemacht.'))

    const first = renderOnPaper()
    fireEvent.click(screen.getByRole('button', { name: /get ai feedback/i }))
    await screen.findByText(/Gut gemacht/)
    await waitFor(() => expect(store.size).toBe(1))

    fireEvent.click(screen.getByRole('button', { name: /^ai feedback$/i }))
    expect(screen.queryByText(/Gut gemacht/)).not.toBeInTheDocument()
    first.unmount()

    renderOnPaper()
    const header = await screen.findByRole('button', { name: /^ai feedback$/i })
    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(/Gut gemacht/)).not.toBeInTheDocument()

    fireEvent.click(header)
    expect(screen.getByText(/Gut gemacht/)).toBeInTheDocument()
  })

  it('clears the "nothing written" error once the student draws', async () => {
    renderPng.mockReturnValue(null)
    renderOnPaper()

    fireEvent.click(screen.getByRole('button', { name: /get ai feedback/i }))
    expect(await screen.findByText(/Nothing written in this section yet/)).toBeInTheDocument()

    act(() => {
      window.dispatchEvent(new Event('eduskript:annotations-changed'))
    })
    expect(screen.queryByText(/Nothing written in this section yet/)).not.toBeInTheDocument()
  })

  it('keeps the sent image as the answer when the AI request fails', async () => {
    renderPng.mockReturnValue({ dataUrl: 'data:image/png;base64,AAAA' })
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: 'AI down' }), { status: 503 }))

    renderOnPaper()
    fireEvent.click(screen.getByRole('button', { name: /get ai feedback/i }))
    expect(await screen.findByText(/AI down/)).toBeInTheDocument()
    expect(store.get('page-1:ai-feedback-a1')).toMatchObject({ feedback: '', imageSource: 'strokes' })
  })

  it('without ai: no AI button; hand-in saves the section strokes', async () => {
    renderPng.mockReturnValue({ dataUrl: 'data:image/png;base64,AAAA' })
    render(
      <div id="paper">
        <AIFeedback pageId="page-1" feedbackId="a2" ai={false} />
      </div>
    )
    expect(screen.queryByRole('button', { name: /get ai feedback/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /take a picture of your answer/i })).toBeInTheDocument()

    const detail: AssessCaptureDetail = { waitFor: [] }
    await act(async () => {
      window.dispatchEvent(new CustomEvent(ASSESS_CAPTURE_EVENT, { detail }))
      await Promise.all(detail.waitFor)
    })
    expect(detail.waitFor).toHaveLength(1)
    expect(store.get('page-1:ai-feedback-a2')).toMatchObject({ feedback: '', imageSource: 'strokes' })
  })

  it('hand-in keeps an attached photo instead of the strokes', async () => {
    store.set('page-1:ai-feedback-a3', { feedback: '', image: 'data:image/jpeg;base64,PHOTO', savedAt: 1, imageSource: 'upload' })
    renderPng.mockReturnValue({ dataUrl: 'data:image/png;base64,AAAA' })
    render(
      <div id="paper">
        <AIFeedback pageId="page-1" feedbackId="a3" ai={false} />
      </div>
    )
    const detail: AssessCaptureDetail = { waitFor: [] }
    await act(async () => {
      window.dispatchEvent(new CustomEvent(ASSESS_CAPTURE_EVENT, { detail }))
      await Promise.all(detail.waitFor)
    })
    expect(store.get('page-1:ai-feedback-a3')).toMatchObject({ image: 'data:image/jpeg;base64,PHOTO', imageSource: 'upload' })
  })

  it('hand-in keeps a received AI feedback (and the image it was given)', async () => {
    const before = { feedback: 'Gut gemacht.', image: 'data:image/jpeg;base64,SENT', marks: [], savedAt: 1, imageSource: 'strokes' }
    store.set('page-1:ai-feedback-a4', before)
    renderPng.mockReturnValue({ dataUrl: 'data:image/png;base64,AAAA' })
    render(
      <div id="paper">
        <AIFeedback pageId="page-1" feedbackId="a4" />
      </div>
    )
    const detail: AssessCaptureDetail = { waitFor: [] }
    await act(async () => {
      window.dispatchEvent(new CustomEvent(ASSESS_CAPTURE_EVENT, { detail }))
      await Promise.all(detail.waitFor)
    })
    expect(store.get('page-1:ai-feedback-a4')).toEqual(before)
  })
})
