'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, LockOpen, Lock as LockIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useRealtimeEvents } from '@/hooks/use-realtime-events'
import { useCurrentSite } from '@/contexts/current-site-context'
import { isRefSolved, lockRecordKeys, refLabel, refPageId, type LockRef } from '@/lib/locks'

interface StudentRecords {
  studentId: string
  displayName: string
  records: Record<string, unknown>
}

/**
 * Class bar above a <lock> for a teacher with a class selected: who has it
 * open (every required puzzle solved), and per student which puzzles are
 * solved. Fetches the raw records (/api/classes/[id]/lock-responses) and
 * applies the students' rule (src/lib/locks.ts) here, so there is one rule.
 * Same layout as SolutionProgressBar (solution-progress-bar.tsx).
 *
 * Live: refetches on `student-work-update` for any page or skript whose
 * records the lock reads (the sync route publishes one per synced item).
 */
export function LockProgressBar({ classId, className, pageId, skriptId, refs, pageIds }: {
  classId: string
  className: string
  pageId: string
  skriptId?: string
  refs: LockRef[]
  pageIds?: Record<string, string>
}) {
  const { siteId } = useCurrentSite()
  const [students, setStudents] = useState<StudentRecords[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isExpanded, setIsExpanded] = useState(false)
  const fetchIdRef = useRef(0)

  const keys = useMemo(() => lockRecordKeys(refs, pageId, skriptId, pageIds), [refs, pageId, skriptId, pageIds])
  const itemIds = useMemo(() => new Set(keys.map(k => k.itemId)), [keys])
  const keysParam = useMemo(() => JSON.stringify(keys.map(k => [k.itemId, k.adapter])), [keys])

  const fetchResponses = useCallback(async () => {
    const fetchId = ++fetchIdRef.current
    try {
      const params = new URLSearchParams({ pageId, siteId: siteId ?? '', keys: keysParam })
      const res = await fetch(`/api/classes/${classId}/lock-responses?${params}`, { cache: 'no-store' })
      if (fetchId !== fetchIdRef.current) return
      if (!res.ok) throw new Error()
      const data = await res.json()
      if (fetchId !== fetchIdRef.current) return
      setStudents(data.students)
      setError(null)
    } catch {
      if (fetchId === fetchIdRef.current) setError('Failed to load class progress')
    }
  }, [classId, pageId, siteId, keysParam])

  useRealtimeEvents(
    ['student-work-update'],
    event => {
      if (
        event.type === 'student-work-update' &&
        event.classId === classId &&
        itemIds.has(event.pageId) &&
        (!event.siteId || event.siteId === siteId)
      ) {
        void fetchResponses()
      }
    },
    { enabled: true },
  )

  useEffect(() => {
    void fetchResponses()
  }, [fetchResponses])

  if (error) {
    return <div className="not-prose mb-2 rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>
  }
  if (!students) {
    return <div className="not-prose mb-2 h-10 animate-pulse rounded-lg border border-border bg-muted/30" />
  }

  const rows = students.map(s => {
    const records = new Map(Object.entries(s.records))
    const solved = refs.map(r => isRefSolved(r, refPageId(r, pageId, pageIds), skriptId ?? null, records))
    return { ...s, solved, open: solved.every(Boolean), count: solved.filter(Boolean).length }
  })
  const open = rows.filter(r => r.open).length
  const total = rows.length
  const pct = total > 0 ? (open / total) * 100 : 0

  return (
    <div className="not-prose mb-2 overflow-hidden rounded-lg border border-border font-sans">
      <button onClick={() => setIsExpanded(v => !v)} className="w-full bg-muted/30 p-3 text-left transition-colors hover:bg-muted/50">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{className}</span>
            <span>&bull;</span>
            <span className="text-green-600 dark:text-green-400">{open} unlocked</span>
            <span>&bull;</span>
            <span>{total - open} locked</span>
          </div>
          {isExpanded ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
        </div>
        <div className="flex h-2 overflow-hidden rounded-full bg-muted">
          {open > 0 && <div className="bg-green-500 transition-all duration-300" style={{ width: `${pct}%` }} />}
        </div>
      </button>
      {isExpanded && (
        <div className="max-h-64 divide-y divide-border overflow-y-auto border-t border-border">
          {rows.length === 0 ? (
            <div className="p-4 text-center text-sm text-muted-foreground">No students in this class</div>
          ) : (
            rows
              .sort((a, b) => b.count - a.count || a.displayName.localeCompare(b.displayName))
              .map(r => (
                <div key={r.studentId} className={cn('flex items-center gap-3 px-4 py-2 text-sm', !r.open && r.count === 0 && 'opacity-60')}>
                  {r.open ? <LockOpen className="h-4 w-4 shrink-0 text-green-500" /> : <LockIcon className="h-4 w-4 shrink-0 text-muted-foreground" />}
                  <div className="w-32 shrink-0 truncate font-medium">{r.displayName}</div>
                  <div className="flex flex-1 flex-wrap gap-1 text-xs">
                    {refs.map((ref, i) => (
                      <span
                        key={refLabel(ref)}
                        className={cn(
                          'rounded border px-1.5 py-0.5',
                          r.solved[i] ? 'border-green-500/40 bg-green-500/10 text-green-700 dark:text-green-400' : 'text-muted-foreground',
                        )}
                      >
                        {refLabel(ref)}
                      </span>
                    ))}
                  </div>
                </div>
              ))
          )}
        </div>
      )}
    </div>
  )
}
