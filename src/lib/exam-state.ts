/**
 * Exam lifecycle state — the single source of truth for exam assignment + timing.
 *
 * An ExamState row's existence == "assigned" (the exam is on that class's radar);
 * its `state` controls entry. No applicable row == hidden.
 *   - class row:   studentId = null  → applies to the whole class
 *   - student row: studentId set     → overrides the class row for that one student
 *
 * Effective state for a student = student override ?? class row ?? hidden.
 * Replaces the old PageUnlock(class) + separate ExamState split. Individual
 * makeups/accommodations are now per-student rows instead of PageUnlock(studentId).
 */

import { prisma } from '@/lib/prisma'
import type { Prisma } from '@prisma/client'

export type ExamLifecycleState = 'hidden' | 'closed' | 'lobby' | 'open'

export const EXAM_STATES: ExamLifecycleState[] = ['hidden', 'closed', 'lobby', 'open']

// open > lobby > closed > hidden — used to pick the most permissive when a
// student is in several unlocked classes for the same page (so class iteration
// order can't change what they see).
const RANK: Record<ExamLifecycleState, number> = { hidden: 0, closed: 1, lobby: 2, open: 3 }

export function normalize(state: string): ExamLifecycleState {
  return (EXAM_STATES as string[]).includes(state) ? (state as ExamLifecycleState) : 'hidden'
}

export interface ExamStateResolution {
  state: ExamLifecycleState
  /**
   * The class whose row produced `state` — i.e. the `exam:<pageId>:<classId>`
   * SSE channel that carries changes to it (see the exam waiting room). Null
   * when the state is 'hidden' (no row at all).
   */
  classId: string | null
  /**
   * True when a per-student override produced `state`. The waiting room needs
   * this to ignore class-level events, which don't apply to an overridden
   * student (acting on them would bounce the student between views).
   */
  isStudentOverride: boolean
}

/**
 * The effective exam state for a single student on a page, plus which row it
 * came from. Per-student override wins; otherwise the most-open class-level row
 * across their class memberships; otherwise hidden.
 *
 * Limitation: for a student in several classes with rows on the same page, only
 * the winning class's id is returned, so a live update on one of the *other*
 * classes' rows isn't streamed. The waiting room's poll + manual refresh cover
 * that case.
 *
 * Site scoping: only rows assigned ON `siteId` count — an exam assigned to the
 * student's class on site A is hidden on site B (src/lib/site-access.ts).
 */
export async function resolveExamStateDetail(
  pageId: string,
  studentId: string,
  siteId: string,
): Promise<ExamStateResolution> {
  // 1) Per-student override (any class) wins outright.
  const studentRow = await prisma.examState.findFirst({
    where: { pageId, studentId, siteId },
    select: { state: true, classId: true },
  })
  if (studentRow) {
    return { state: normalize(studentRow.state), classId: studentRow.classId, isStudentOverride: true }
  }

  // 2) Else the class-level row(s) for the student's class memberships.
  const classRows = await prisma.examState.findMany({
    where: {
      pageId,
      studentId: null,
      siteId,
      class: { memberships: { some: { studentId } } },
    },
    select: { state: true, classId: true },
  })
  if (classRows.length === 0) return { state: 'hidden', classId: null, isStudentOverride: false }

  const best = classRows.reduce((a, b) =>
    RANK[normalize(b.state)] > RANK[normalize(a.state)] ? b : a,
  )
  return { state: normalize(best.state), classId: best.classId, isStudentOverride: false }
}

/** State only — see resolveExamStateDetail. */
export async function resolveExamState(pageId: string, studentId: string, siteId: string): Promise<ExamLifecycleState> {
  return (await resolveExamStateDetail(pageId, studentId, siteId)).state
}

/**
 * Class-level `where` for "this class has activity on the page" — an ExamState
 * row (any state, class- or student-level) OR a member who submitted. Use to
 * authorize teacher access to a class's exam data without depending on the exam
 * still being assigned, so grading/scoring/snapshots survive setting it back to
 * hidden. Spread alongside other class filters, e.g.
 * `class: { teacherId, ...examClassActivityWhere(pageId) }`.
 * With `siteIds`, only activity on those sites counts (site scoping).
 */
export function examClassActivityWhere(pageId: string, siteIds?: string[]): Prisma.ClassWhereInput {
  const site = siteIds ? { siteId: { in: siteIds } } : {}
  return {
    OR: [
      { examStates: { some: { pageId, ...site } } },
      { memberships: { some: { student: { examSubmissions: { some: { pageId, ...site } } } } } },
    ],
  }
}

export interface OpenExamAssignment {
  pageId: string
  siteId: string
  state: 'lobby' | 'open'
  title: string
  examSettings: unknown
}

interface AssignmentRow {
  pageId: string
  siteId: string
  studentId: string | null
  state: string
  page: { title: string; examSettings: unknown }
}

/**
 * Pure part of listOpenExamsForStudent: applies the same precedence as
 * resolveExamStateDetail per (page, site) — student override wins, else the
 * most-open class row — then keeps lobby/open and drops pairs already handed in
 * (`submitted` holds pageSiteKey-style `${pageId}\0${siteId}` keys). Legacy rows
 * with siteId '' are dropped: they resolve to no /exam URL. O(rows).
 */
export function pickOpenExams(rows: AssignmentRow[], submitted: Set<string>): OpenExamAssignment[] {
  const byKey = new Map<string, { override: AssignmentRow | null; best: AssignmentRow | null }>()
  for (const r of rows) {
    if (!r.siteId) continue
    const key = `${r.pageId}\u0000${r.siteId}`
    const e = byKey.get(key) ?? { override: null, best: null }
    if (r.studentId) e.override = r
    else if (!e.best || RANK[normalize(r.state)] > RANK[normalize(e.best.state)]) e.best = r
    byKey.set(key, e)
  }
  const out: OpenExamAssignment[] = []
  for (const [key, e] of byKey) {
    const row = e.override ?? e.best
    if (!row || submitted.has(key)) continue
    const state = normalize(row.state)
    if (state !== 'lobby' && state !== 'open') continue
    out.push({ pageId: row.pageId, siteId: row.siteId, state, title: row.page.title, examSettings: row.page.examSettings })
  }
  return out
}

/**
 * Assessments currently in lobby/open for a student (per site) that they have
 * not handed in. One query for the student's override rows + their classes'
 * class-level rows; only published assessment pages (pageType 'exam') in
 * published skripts (the /exam route 404s or redirects otherwise). Does not check that the skript is still placed on the site —
 * an unplaced one still lists but its link 404s.
 */
export async function listOpenExamsForStudent(
  studentId: string,
  submitted: Set<string>,
): Promise<OpenExamAssignment[]> {
  // No state filter: a closed/hidden student override must still mask an open
  // class row, so every applicable row is needed for the precedence.
  const rows = await prisma.examState.findMany({
    where: {
      // pageType: a page switched back to a normal page keeps its ExamState rows.
      page: { pageType: 'exam', isPublished: true, skript: { isPublished: true } },
      OR: [
        { studentId },
        { studentId: null, class: { memberships: { some: { studentId } } } },
      ],
    },
    select: { pageId: true, siteId: true, studentId: true, state: true, page: { select: { title: true, examSettings: true } } },
  })
  return pickOpenExams(rows, submitted)
}
