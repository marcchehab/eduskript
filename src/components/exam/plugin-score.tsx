'use client'

/**
 * Grading for `<plugin points="N">` (components.ts, kind 'plugin').
 *
 * The plugin reports its score with `plugin.publish({ score })`;
 * plugin-container.tsx caps it to 0..N and saves it as a synced UserData record
 * under `plugin-score-<id|src>` (= the gradable componentId). The score comes
 * from the student's browser, so it is untrusted: when a teacher grades a
 * student, this component copies the reported score into a ComponentScore with
 * source "plugin" (check-run route), shown as "reported by plugin". The teacher
 * can override it like any other score (ScoreBadge).
 *
 * Only the score is stored, not the plugin's state: the plugin iframe above
 * still shows the teacher's own state, never the student's.
 */

import { useEffect, useRef } from 'react'
import { useComponentReview } from '@/contexts/exam-review-context'
import { withSite } from '@/lib/site-scope-client'
import { ScoreBadge } from './score-badge'

export const PLUGIN_SCORE_PREFIX = 'plugin-score-'

export interface PluginScoreData {
  score: number
  at: number
}

/** The plugin's score capped to 0..max; null when it is not a finite number. */
export function capPluginScore(score: unknown, max: number): number | null {
  if (typeof score !== 'number' || !Number.isFinite(score)) return null
  return Math.min(Math.max(score, 0), max)
}

export function PluginScore({ componentId, maxPoints }: { componentId: string; maxPoints: number }) {
  const { active, mode, pageId, studentId, loadedStudentId, review, locked, refreshGrades } = useComponentReview(componentId)
  const reported = capPluginScore((review?.answerPayload as PluginScoreData | null)?.score, maxPoints)

  // Copy the reported score once per (student, component) while grading.
  const copiedRef = useRef<string | null>(null)
  useEffect(() => {
    if (mode !== 'grade' || !studentId || loadedStudentId !== studentId || !review || locked) return
    if (reported == null) return
    const existing = review.sources.find((s) => s.source === 'plugin')
    if (existing?.earned === reported && existing.max === maxPoints) return
    const key = `${studentId}:${componentId}`
    if (copiedRef.current === key) return
    copiedRef.current = key
    fetch(withSite(`/api/exams/${pageId}/check-run`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentId, componentId, earned: reported, max: maxPoints, passed: 0, total: 0, source: 'plugin' }),
    })
      .then((r) => { if (r.ok) refreshGrades() })
      .catch(() => {})
  }, [mode, studentId, loadedStudentId, review, locked, reported, maxPoints, componentId, pageId, refreshGrades])

  if (!active || !review) return null
  return (
    <div className="not-prose">
      {mode === 'grade' && (
        <p className="mt-2 text-xs text-muted-foreground">
          {reported == null ? 'The plugin reported no score for this student.' : `Reported by plugin: ${reported} / ${maxPoints} pts`}
        </p>
      )}
      <ScoreBadge componentId={componentId} />
    </div>
  )
}
