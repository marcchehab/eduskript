/**
 * Shared "apply student snapshots as a hand-in" path, used by both the live
 * hand-in route (POST /api/exams/[pageId]/hand-in) and the offline recovery
 * route (POST /api/exams/recover) so the two stay byte-identical in what
 * they write to the DB.
 *
 * The transaction is all-or-nothing: if any checkpoint insert fails, the
 * ExamSubmission row is rolled back too. Idempotent on (pageId, studentId)
 * via the existing unique constraint — a second call returns the existing
 * submission and only adds new (label-distinguished) checkpoints.
 *
 * Site scoping: everything is written under `siteId` — the submission, its
 * audit event, the checkpoints and recovered quiz answers belong to the site
 * the exam was taken on (src/lib/site-access.ts).
 */

import type { Prisma } from '@prisma/client'
import type { prisma } from '@/lib/prisma'

/**
 * The transactional client type as seen by callbacks of our *extended* Prisma
 * client (the one re-exported from `@/lib/prisma` with the metrics extension).
 * `Prisma.TransactionClient` from `@prisma/client` doesn't match because the
 * extension changes the generated callback signature; inferring it from the
 * extended `$transaction`'s callback parameter is the documented Prisma 7
 * pattern.
 */
type ExtendedTransactionClient =
  Parameters<Parameters<typeof prisma.$transaction>[0]>[0]

/** Snapshots written back to live userData on hand-in (see applyHandinSnapshots). */
const LIVE_PREFIXES = ['quiz-', 'plugin-score-', 'ai-feedback-']

export interface HandinSnapshot {
  componentId: string
  payload: unknown
}

export interface ApplyHandinResult {
  submissionId: string
  submittedAt: Date
  alreadyExisted: boolean
  checkpointsInserted: number
}

/**
 * Insert (or no-op on duplicate) the ExamSubmission and write all snapshot
 * checkpoints. Callers wrap this in their own request handler — auth, session
 * validation, and SSE emission live in the route, not here.
 *
 * @param tx — a Prisma transactional client. Pass the result of
 *   `prisma.$transaction(async (tx) => …)`; do not call this with the
 *   top-level client, since the unique-violation handling assumes a
 *   single-transaction view.
 * @param label — appended to each checkpoint so the teacher can tell live
 *   hand-ins apart from offline recovery (default null = live hand-in).
 */
export async function applyHandinSnapshots(
  tx: ExtendedTransactionClient,
  args: {
    pageId: string
    studentId: string
    /** Site the exam was taken on. */
    siteId: string
    snapshots: HandinSnapshot[]
    label?: string | null
    /** How this submission was created — see ExamSubmission.source. Default "student". */
    source?: string
  },
): Promise<ApplyHandinResult> {
  const { pageId, studentId, siteId, snapshots, label, source } = args

  let alreadyExisted = false
  let submission = await tx.examSubmission.findUnique({
    where: { pageId_studentId_siteId: { pageId, studentId, siteId } },
  })
  if (submission) {
    alreadyExisted = true
  } else {
    // The page version handed in (src/lib/scoring/exam-version.ts): the
    // latest version, if it holds the live content.
    const [page, latest] = await Promise.all([
      tx.page.findUnique({ where: { id: pageId }, select: { content: true } }),
      tx.pageVersion.findFirst({ where: { pageId }, orderBy: { version: 'desc' }, select: { version: true, content: true } }),
    ])
    const pageVersion = page && latest && latest.content === page.content ? latest.version : null
    submission = await tx.examSubmission.create({
      data: { pageId, studentId, siteId, source: source ?? 'student', pageVersion },
    })
    // Audit log lives inside the same tx so a rolled-back submission
    // doesn't leave a spurious "submitted" event behind.
    await tx.examAuditLog.create({
      data: { pageId, studentId, siteId, event: 'submitted' },
    })
  }

  let checkpointsInserted = 0
  if (snapshots.length > 0) {
    const result = await tx.userDataCheckpoint.createMany({
      data: snapshots.map((s) => ({
        userId: studentId,
        pageId,
        siteId,
        componentId: s.componentId,
        kind: 'handin',
        payload: s.payload as Prisma.InputJsonValue,
        label: label ?? 'exam hand-in',
      })),
    })
    checkpointsInserted = result.count

    // Quiz answers, plugin-reported scores and <assess> answers (ai-feedback-*)
    // are graded from LIVE userData (not handin checkpoints — those are read
    // only for code editors). So when a backup carries such snapshots (offline recovery; the
    // live hand-in only sends code editors), write them back into userData so a
    // recovered attempt grades exactly like a synced one. Skipped for
    // code-editor-*/other components, which grade off the checkpoint.
    for (const s of snapshots) {
      if (!LIVE_PREFIXES.some((p) => s.componentId.startsWith(p))) continue
      const existing = await tx.userData.findFirst({
        where: { userId: studentId, siteId, adapter: s.componentId, itemId: pageId, targetType: null, targetId: null },
        select: { id: true, version: true },
      })
      if (existing) {
        await tx.userData.update({
          where: { id: existing.id },
          data: { data: s.payload as Prisma.InputJsonValue, version: existing.version + 1 },
        })
      } else {
        await tx.userData.create({
          data: { userId: studentId, siteId, adapter: s.componentId, itemId: pageId, data: s.payload as Prisma.InputJsonValue },
        })
      }
    }
  }

  return {
    submissionId: submission.id,
    submittedAt: submission.submittedAt,
    alreadyExisted,
    checkpointsInserted,
  }
}
