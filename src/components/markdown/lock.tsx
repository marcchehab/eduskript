'use client'

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Check, KeyRound, Lock as LockIcon, LockOpen } from 'lucide-react'
import { cn } from '@/lib/utils'
import { userDataService, useSyncedUserData } from '@/lib/userdata'
import { useUserDataContext } from '@/lib/userdata/provider'
import { useIsExamPage } from '@/contexts/exam-page-context'
import { useExamReview } from '@/contexts/exam-review-context'
import { useTeacherClass } from '@/contexts/teacher-class-context'
import { usePrintState } from '@/lib/print/print-mode'
import {
  isRefSolved,
  keyMatches,
  lockRecordKeys,
  parseRequires,
  recordKeyString,
  refLabel,
  refPageId,
  type RecordKey,
} from '@/lib/locks'
import { LockProgressBar } from './lock-progress-bar'

/**
 * Live map of the given records of the current student (IndexedDB, synced).
 * Re-reads on every local save and remote sync of one of them
 * (userDataService.subscribe), so a lock opens the moment its puzzle is solved,
 * also when the puzzle is on another page and synced from another device.
 */
function useRecords(keys: RecordKey[]): Map<string, unknown> {
  const { isDbReady } = useUserDataContext()
  const [records, setRecords] = useState<Map<string, unknown>>(() => new Map())
  const signature = keys.map(recordKeyString).join(',')

  useEffect(() => {
    // Read only once the DB is ready: before that the logged-in user is not set
    // and the read would hit the anonymous store (same as evidence-board.tsx).
    if (!isDbReady || keys.length === 0) return
    let alive = true
    const set = (k: RecordKey, data: unknown) => {
      if (!alive) return
      setRecords(prev => {
        const next = new Map(prev)
        next.set(recordKeyString(k), data)
        return next
      })
    }
    for (const k of keys) {
      void userDataService.get(k.itemId, k.adapter).then(r => { if (r) set(k, r.data) })
    }
    const unsubscribes = keys.map(k => userDataService.subscribe(k.itemId, k.adapter, data => set(k, data)))
    return () => {
      alive = false
      unsubscribes.forEach(u => u())
    }
    // keys is rebuilt every render; `signature` is its identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, isDbReady])

  return records
}

interface LockProps {
  children?: ReactNode
  requires?: string
  hint?: string
  page?: string
  pageId?: string
  skriptId?: string
  /** Page slug → id of the skript's pages (server renderer, for `slug/id` refs). */
  pageIds?: Record<string, string>
  /** Editor preview: always open, with a note. */
  editor?: boolean
}

/**
 * `<lock requires="a, tatort/b" hint="…">…</lock>`: the content shows once
 * every required puzzle is solved (src/lib/locks.ts says what solved means).
 * `<lock page requires="…" />` locks the whole page (rehypeLockPage moves the
 * page into it).
 *
 * A curtain, not a lock: the content stays in the DOM (`hidden`), like
 * <question-steps>. Open for everyone in the editor preview, on assignment and
 * exam pages (no feedback there), in the graded review and in print; teachers
 * can open it with a button and see a class bar.
 *
 * Refs to another page need that page's id (`pageIds`, server renderer only):
 * in the client renderer they stay locked. An unknown slug stays locked and is
 * named in the editor note.
 */
export function Lock({ children, requires, hint, page, pageId, skriptId, pageIds, editor = false }: LockProps) {
  const refs = useMemo(() => parseRequires(requires), [requires])
  const keys = useMemo(() => lockRecordKeys(refs, pageId, skriptId, pageIds), [refs, pageId, skriptId, pageIds])
  const records = useRecords(keys)
  const isExamPage = useIsExamPage()
  const { active: reviewing } = useExamReview()
  const { active: printing } = usePrintState()
  const { isTeacher, siteClass } = useTeacherClass()
  const [teacherOpen, setTeacherOpen] = useState(false)

  const solved = refs.map(r => isRefSolved(r, refPageId(r, pageId, pageIds), skriptId ?? null, records))
  const unlocked = refs.length === 0 || solved.every(Boolean)
  const showAll = editor || isExamPage || reviewing || printing || teacherOpen
  const isPageLock = page !== undefined
  const unknownPages = refs.filter(r => r.page && !pageIds?.[r.page]).map(refLabel)

  return (
    <div className="lock my-4" data-lock={unlocked ? 'open' : 'closed'}>
      {editor && (
        <div className="not-prose mb-1 flex flex-wrap items-center gap-1 font-sans text-xs! text-muted-foreground">
          <LockIcon className="h-3.5 w-3.5 shrink-0" />
          <span>
            {isPageLock ? 'Page locked' : 'Locked'} for students until solved: {refs.map(refLabel).join(', ') || 'nothing (requires is empty)'}.
            {unknownPages.length > 0 && ' References to other pages resolve only on the published page.'}
          </span>
        </div>
      )}
      {!editor && isTeacher && !reviewing && !printing && siteClass && pageId && (
        <LockProgressBar
          classId={siteClass.id}
          className={siteClass.name}
          pageId={pageId}
          skriptId={skriptId}
          refs={refs}
          pageIds={pageIds}
        />
      )}
      {!editor && !unlocked && !showAll && (
        <div className="not-prose flex items-start gap-3 rounded-lg border border-dashed border-border bg-muted/30 p-4 font-sans text-sm text-muted-foreground">
          <LockIcon className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="font-medium text-foreground">{isPageLock ? 'This page is locked' : 'Locked'}</div>
            <div>{hint || 'Solve the puzzles to unlock this.'}</div>
          </div>
          {isTeacher && (
            <button
              type="button"
              onClick={() => setTeacherOpen(true)}
              className="shrink-0 rounded border border-border px-1.5 py-0.5 text-xs hover:bg-accent"
              title="Teachers only. Students see the content once they solved the puzzles."
            >
              Show content
            </button>
          )}
        </div>
      )}
      {!editor && !unlocked && teacherOpen && (
        <div className="not-prose mb-1 flex items-center gap-1 font-sans text-xs! text-muted-foreground">
          <LockOpen className="h-3.5 w-3.5 shrink-0" /> Shown to you as a teacher; still locked for students who have not solved it.
          <button type="button" onClick={() => setTeacherOpen(false)} className="ml-auto rounded border border-border px-1.5 py-0.5 hover:bg-accent">
            Hide again
          </button>
        </div>
      )}
      <div hidden={!unlocked && !showAll}>{children}</div>
    </div>
  )
}

/** Saved under `key-<id>` (per page). */
export interface KeyData {
  solved: boolean
  /** What the student typed when it was right. */
  entry: string
  solvedAt: number
}

/**
 * `<key id="tatwaffe" answer="Brecheisen | Stemmeisen" />`: a code-word field,
 * a puzzle for <lock>. Accepted: any of the `|`-separated answers, ignoring
 * case, accents and extra spaces. Wrong entries are not saved.
 */
export function KeyInput({ id, answer, placeholder, label, pageId, editor = false }: {
  id?: string
  answer?: string
  placeholder?: string
  label?: string
  pageId?: string
  editor?: boolean
}) {
  const componentId = id ? `key-${id}` : ''
  const { data, updateData } = useSyncedUserData<KeyData | null>(pageId && componentId ? pageId : '', componentId, null)
  const [entry, setEntry] = useState('')
  const [wrong, setWrong] = useState(false)
  const solved = data?.solved === true

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (solved || !entry.trim()) return
    if (keyMatches(answer, entry)) {
      setWrong(false)
      void updateData({ solved: true, entry: entry.trim(), solvedAt: Date.now() }, { immediate: true })
    } else {
      setWrong(true)
    }
  }

  return (
    <form onSubmit={submit} className="not-prose my-3 font-sans" data-interactive="true">
      {editor && (!id || !answer) && (
        <div className="mb-1 text-xs text-amber-600 dark:text-amber-400">
          {!id ? 'This key has no id, so no lock can require it.' : 'This key has no answer, so it can never be solved.'}
        </div>
      )}
      {label && <label htmlFor={componentId || undefined} className="mb-1 block text-sm font-medium">{label}</label>}
      <div className="flex items-center gap-2">
        <KeyRound className="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          id={componentId || undefined}
          value={solved ? data!.entry : entry}
          onChange={e => { setEntry(e.target.value); setWrong(false) }}
          disabled={solved}
          placeholder={placeholder ?? 'Code word'}
          autoComplete="off"
          spellCheck={false}
          className={cn(
            'min-w-0 flex-1 rounded-md border bg-background px-3 py-1.5 text-sm',
            solved && 'border-green-500/60 bg-green-500/10',
            wrong && 'border-destructive',
          )}
        />
        {solved ? (
          <span className="inline-flex items-center gap-1 text-sm text-green-700 dark:text-green-400">
            <Check className="h-4 w-4" /> Correct
          </span>
        ) : (
          <button type="submit" className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent">Check</button>
        )}
      </div>
      {wrong && <div className="mt-1 text-xs text-destructive">Not right. Try again.</div>}
    </form>
  )
}
