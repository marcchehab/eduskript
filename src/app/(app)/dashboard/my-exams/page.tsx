'use client'

/**
 * Student "Assignments & Exams" (route stays /dashboard/my-exams) — lists
 * assessments (assignments + exams) the student has handed in and their state,
 * plus an "Open" section: assigned to their classes, lobby/open, not handed in.
 * A returned exam links to the feedback view. Refreshes live on the
 * `exam-returned` / `exam-taken-back` SSE events so a grade appears the moment the
 * teacher returns it and hides again if they take it back to correct it.
 */

import { useCallback, useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import Link from 'next/link'
import { ClipboardCheck, ChevronRight } from 'lucide-react'
import { useRealtimeEvents } from '@/hooks/use-realtime-events'

interface ExamRow {
  pageId: string
  /** Site the exam was taken on (site scoping). */
  siteId: string | null
  title: string
  /** Teacher's choice on the page (examSettings.kind). */
  kind: 'assignment' | 'exam'
  submittedAt: string
  returnedAt: string | null
  status: 'submitted' | 'returned'
  examUrl: string | null
  /** Set only for returned exams. */
  grade: number | null
  totalEarned: number | null
  totalMax: number | null
}

interface OpenRow {
  pageId: string
  siteId: string
  title: string
  kind: 'assignment' | 'exam'
  /** lobby = waiting room until the teacher opens it. */
  state: 'lobby' | 'open'
  examUrl: string
}

const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export default function MyExamsPage() {
  const { status } = useSession()
  const [exams, setExams] = useState<ExamRow[] | null>(null)
  const [open, setOpen] = useState<OpenRow[]>([])

  const load = useCallback(() => {
    fetch('/api/student/my-exams')
      .then((r) => (r.ok ? r.json() : { exams: [], open: [] }))
      .then((j) => {
        setExams(j.exams ?? [])
        setOpen(j.open ?? [])
      })
      .catch(() => setExams([]))
  }, [])

  useEffect(() => {
    if (status === 'authenticated') load()
  }, [status, load])

  useRealtimeEvents(['exam-returned', 'exam-taken-back'], load, { enabled: status === 'authenticated' })

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <ClipboardCheck className="w-6 h-6" /> Assignments &amp; Exams
        </h1>
        <p className="text-muted-foreground">Open ones you can work on now; handed-in ones show your feedback once returned.</p>
      </div>

      {open.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Open</h2>
          <ul className="space-y-2">
            {open.map((o) => (
              <li key={`${o.pageId}:${o.siteId}`}>
                <Link href={o.examUrl} className="block hover:opacity-90">
                  <div className="flex items-center justify-between gap-4 rounded-lg border p-4 bg-card">
                    <div>
                      <div className="font-medium">{o.title}</div>
                      <div className="text-xs text-muted-foreground">
                        {o.kind === 'assignment' ? 'Assignment' : 'Exam'} · {o.state === 'open' ? 'Open now' : 'Waiting for your teacher to start'}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-muted-foreground" />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {open.length > 0 && <h2 className="text-lg font-semibold">Handed in</h2>}

      {exams === null ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : exams.length === 0 ? (
        <p className="text-muted-foreground">You haven’t handed in anything yet.</p>
      ) : (
        <ul className="space-y-2">
          {exams.map((e) => {
            const inner = (
              <div className="flex items-center justify-between gap-4 rounded-lg border p-4 bg-card">
                <div>
                  <div className="font-medium">{e.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {e.kind === 'assignment' ? 'Assignment' : 'Exam'} · Handed in {fmtDate(e.submittedAt)}
                    {e.returnedAt && ` · returned ${fmtDate(e.returnedAt)}`}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {e.status === 'returned' && e.grade !== null && (
                    <div className="text-right tabular-nums">
                      <div className="text-lg font-bold leading-tight">Grade {fmtNum(e.grade)}</div>
                      {e.totalEarned !== null && e.totalMax !== null && (
                        <div className="text-xs text-muted-foreground">
                          {fmtNum(e.totalEarned)} / {fmtNum(e.totalMax)} points
                        </div>
                      )}
                    </div>
                  )}
                  {e.status === 'returned' ? (
                    <span className="rounded px-2 py-0.5 text-xs bg-green-500/15 text-green-700 dark:text-green-400">
                      Returned
                    </span>
                  ) : (
                    <span className="rounded px-2 py-0.5 text-xs bg-amber-500/15 text-amber-700 dark:text-amber-400">
                      Awaiting correction
                    </span>
                  )}
                  {e.status === 'returned' && <ChevronRight className="w-4 h-4 text-muted-foreground" />}
                </div>
              </div>
            )
            // Returned → open the actual exam read-only (review mode), where
            // the student sees their answers + per-question scores. Fall back to
            // the dashboard score summary if the exam URL can't be resolved.
            const href = e.examUrl ?? `/dashboard/my-exams/${e.pageId}?siteId=${encodeURIComponent(e.siteId ?? '')}`
            return (
              <li key={`${e.pageId}:${e.siteId ?? ""}`}>
                {e.status === 'returned' ? (
                  <Link href={href} className="block hover:opacity-90">
                    {inner}
                  </Link>
                ) : (
                  inner
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
