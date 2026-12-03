// Must be the first import: in-memory IndexedDB for the userDataService singleton.
import 'fake-indexeddb/auto'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, waitFor, act } from '@testing-library/react'
import { useSyncExternalStore } from 'react'
import type { CodeEditorData } from '@/lib/userdata/types'

// Fresh browser (hand-in wiped IndexedDB, or a new device): the editor's local
// read finds nothing and the restore settles on the starter. The sync engine
// delivers the server row a moment later. The editor must adopt it while the
// student has not typed, and must not write the starter over it.

// External store so the memo'd CodeEditor re-renders when the "hook" changes.
const store: { data: CodeEditorData | null; isLoading: boolean } = { data: null, isLoading: true }
let snap = { ...store }
const listeners = new Set<() => void>()
function setStore(patch: Partial<typeof store>) {
  Object.assign(store, patch)
  snap = { ...store }
  listeners.forEach((l) => l())
}
const saves: CodeEditorData[] = []
const savePersistentData = vi.fn(async (d: CodeEditorData) => { saves.push(d) })
vi.mock('@/lib/userdata/hooks', () => ({
  useUserData: () => {
    const s = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => snap)
    return { data: s.data, updateData: savePersistentData, isLoading: s.isLoading }
  },
  useCreateVersion: () => vi.fn(async () => ({})),
  useVersionHistory: () => ({ versions: [], isLoading: false, refresh: vi.fn() }),
  useRestoreVersion: () => ({ restore: vi.fn(), isRestoring: false }),
  useDeleteVersion: () => ({ deleteVersion: vi.fn(), isDeleting: false }),
  useUpdateVersionLabel: () => vi.fn(),
  useOrphanedComponentIds: () => ({ orphans: [], refresh: vi.fn() }),
  useReassignVersionHistory: () => vi.fn(),
}))
vi.mock('@/lib/userdata/provider', () => ({
  useSyncedUserData: () => ({ data: null, updateData: vi.fn(), isLoading: false, isSynced: true }),
  useUserDataContext: () => ({ isAuthenticated: true, isDbReady: true }),
}))
vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { id: 'u1' } }, status: 'authenticated' }),
}))
vi.mock('@/contexts/current-site-context', () => ({ useCurrentSite: () => ({ siteId: 'site-a' }) }))

vi.mock('@/lib/pyodide-worker.client', () => ({ warmPyodideWorker: vi.fn() }))

import { EditorView } from '@codemirror/view'
import { CodeEditor } from '@/components/public/code-editor'

const STARTER = 'pass\n'
const SERVER: CodeEditorData = { files: [{ name: 'main.py', content: 'print(42)\n' }], activeFileIndex: 0 }

function editorText(container: HTMLElement) {
  return container.querySelector('.cm-content')?.textContent ?? ''
}

beforeEach(() => {
  setStore({ data: null, isLoading: true })
  saves.length = 0
  savePersistentData.mockClear()
})

describe('code editor: server data arriving after the local restore', () => {
  it('adopts the late server code when the student has not typed', async () => {
    const { container } = render(<CodeEditor id="a5" pageId="p1" language="python" initialCode={STARTER} exam />)
    // Local read done: nothing in IndexedDB.
    act(() => setStore({ isLoading: false }))
    await waitFor(() => expect(editorText(container)).toContain('pass'))
    // Starter must not be auto-persisted (it would beat the server row).
    expect(saves.some((d) => d.files?.[0]?.content === STARTER)).toBe(false)

    // The sync engine delivers the server row.
    act(() => setStore({ data: SERVER }))
    await waitFor(() => expect(editorText(container)).toContain('print(42)'))
  })

  it('keeps what the student typed before the server row arrived', async () => {
    const { container } = render(<CodeEditor id="a5" pageId="p1" language="python" initialCode={STARTER} exam />)
    act(() => setStore({ isLoading: false }))
    await waitFor(() => expect(editorText(container)).toContain('pass'))
    const view = EditorView.findFromDOM(container.querySelector('.cm-editor') as HTMLElement)!
    act(() => { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'x = 1\n' } }) })

    act(() => setStore({ data: SERVER }))
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    expect(editorText(container)).toContain('x = 1')
    expect(editorText(container)).not.toContain('print(42)')
  })
})
