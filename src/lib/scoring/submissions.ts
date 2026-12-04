/**
 * Read students' submitted answers for one gradable component, as plain text for
 * AI scoring (and rubric generation). Server-side; teacher-of-student auth is the
 * caller's responsibility.
 *
 * - python / sql: the SUBMITTED code — the handin checkpoint of the linked
 *   editor (`code-editor-<id>`), falling back to the latest live UserData.
 *   Mirrors the read in api/exams/[pageId]/check-inputs.
 * - plugin: "Reported score: N" from the plugin-score record.
 * - assess: always empty. The answer is an image (strokes/photo), which this
 *   text-only rubric scorer can't read, so teacher-side AI scoring skips it;
 *   the AI suggestion for `<assess points ai>` comes from the student's own
 *   feedback request (api/ai/feedback).
 * - quiz text: the free-text answer (QuizData.textAnswer).
 * - quiz match: "1: <row label> → <chosen target>; 2: …" (labels from the page
 *   markdown via GradableComponent.matchRows).
 * - quiz order: "<item> → <item> → …" in the student's order (orderItems).
 * - quiz cloze: "1: <typed> (expected: …); 2: …" (clozeGaps + clozeOptions).
 * - quiz single/multiple/number/range: a compact textual rendering of the stored
 *   answer (these are auto-scored by the check source; AI scoring is mainly for
 *   code + free text, but we surface something rather than nothing).
 *
 * Related: [[components]], [[aggregate]].
 */

import { prisma } from '@/lib/prisma'
import type { GradableComponent } from './components'
import type { QuizData } from '@/lib/userdata/types'
import { formatMatchAnswer } from '@/lib/match-question'
import { formatOrderAnswer } from '@/lib/order-question'
import { formatClozeAnswer } from '@/lib/cloze-question'

export interface ComponentSubmission {
  studentId: string
  /** The answer as text for the LLM. Empty string when nothing was submitted. */
  text: string
  empty: boolean
}

interface CodeFile { name?: string; content?: string }
interface CodeEditorPayload { files?: CodeFile[]; activeFileIndex?: number }

function codeText(raw: unknown): string {
  const p = (raw ?? {}) as CodeEditorPayload
  const files = Array.isArray(p.files) ? p.files : []
  if (files.length === 0) return ''
  // Concatenate all files (main first), labelled, so multi-file solutions are
  // legible to the model.
  const idx = typeof p.activeFileIndex === 'number' ? p.activeFileIndex : 0
  const ordered = [files[idx], ...files.filter((_, i) => i !== idx)].filter(Boolean) as CodeFile[]
  if (ordered.length === 1) return ordered[0].content ?? ''
  return ordered.map((f) => `# ${f.name ?? 'file.py'}\n${f.content ?? ''}`).join('\n\n')
}

function quizText(raw: unknown, component?: GradableComponent): string {
  const d = (raw ?? {}) as QuizData
  if (d.matchAnswer && Object.keys(d.matchAnswer).length) {
    return formatMatchAnswer(d.matchAnswer, component?.matchRows?.map((r) => r.label))
  }
  if (Array.isArray(d.orderAnswer) && d.orderAnswer.length) {
    return formatOrderAnswer(d.orderAnswer, component?.orderItems)
  }
  if (d.clozeAnswer && Object.keys(d.clozeAnswer).length) {
    return formatClozeAnswer(d.clozeAnswer, component?.clozeGaps, component?.clozeOptions)
  }
  if (typeof d.textAnswer === 'string' && d.textAnswer.trim()) return d.textAnswer
  if (Array.isArray(d.selected) && d.selected.length) return `Selected options: ${d.selected.join(', ')}`
  if (typeof d.numberAnswer === 'number') return `Answer: ${d.numberAnswer}`
  if (d.rangeAnswer) return `Range: ${d.rangeAnswer.min}–${d.rangeAnswer.max}`
  return ''
}

function pluginText(raw: unknown): string {
  const score = (raw as { score?: unknown } | null)?.score
  return typeof score === 'number' ? `Reported score: ${score}` : ''
}

/**
 * Site scoping: `studentSites` maps each student to the site whose answers
 * count (src/lib/scoring/site-scope.ts); rows of other sites are ignored.
 */
export async function readComponentSubmissions(
  pageId: string,
  component: GradableComponent,
  studentIds: string[],
  studentSites: Map<string, string>,
): Promise<Map<string, ComponentSubmission>> {
  const result = new Map<string, ComponentSubmission>()
  if (studentIds.length === 0) return result
  const siteIds = [...new Set(studentSites.values())]
  const mine = (userId: string, siteId: string) => studentSites.get(userId) === siteId
  const put = (studentId: string, text: string) =>
    result.set(studentId, { studentId, text, empty: text.trim() === '' })

  if (component.kind === 'python' || component.kind === 'sql') {
    const editorId = 'code-editor-' + component.componentId.replace(/^(python-check|sql)-/, '')
    const [checkpoints, liveRows] = await Promise.all([
      prisma.userDataCheckpoint.findMany({
        where: { userId: { in: studentIds }, pageId, componentId: editorId, kind: 'handin', siteId: { in: siteIds } },
        orderBy: { createdAt: 'desc' },
        select: { userId: true, siteId: true, payload: true },
      }),
      prisma.userData.findMany({
        where: { userId: { in: studentIds }, itemId: pageId, adapter: editorId, targetType: null, siteId: { in: siteIds } },
        select: { userId: true, siteId: true, data: true },
      }),
    ])
    // Latest handin per student on THEIR site (rows are newest-first).
    const handin = new Map<string, unknown>()
    for (const c of checkpoints) {
      if (mine(c.userId, c.siteId) && !handin.has(c.userId)) handin.set(c.userId, c.payload)
    }
    const live = new Map(liveRows.filter((r) => mine(r.userId, r.siteId)).map((r) => [r.userId, r.data]))
    for (const sid of studentIds) put(sid, codeText(handin.get(sid) ?? live.get(sid) ?? null))
    return result
  }

  if (component.kind === 'assess') {
    for (const sid of studentIds) put(sid, '')
    return result
  }

  // quiz / plugin: answers live under adapter === componentId
  const rows = await prisma.userData.findMany({
    where: { userId: { in: studentIds }, itemId: pageId, adapter: component.componentId, targetType: null, siteId: { in: siteIds } },
    select: { userId: true, siteId: true, data: true },
  })
  const byStudent = new Map(rows.filter((r) => mine(r.userId, r.siteId)).map((r) => [r.userId, r.data]))
  for (const sid of studentIds) {
    const raw = byStudent.get(sid) ?? null
    put(sid, component.kind === 'plugin' ? pluginText(raw) : quizText(raw, component))
  }
  return result
}
