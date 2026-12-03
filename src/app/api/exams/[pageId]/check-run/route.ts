/**
 * Persist a score computed on the teacher's device, as a ComponentScore:
 * - source "check" (default): python asserts, quiz answer key or SQL solution
 *   re-run against the student's answer — the authoritative auto score.
 * - source "plugin": the score a `<plugin points>` reported from the student's
 *   browser, copied over unchanged (capped to max by the caller) — untrusted,
 *   shown as "reported by plugin" so the teacher checks it.
 * The highest-priority source with points still wins overall — an override or
 * AI score can outrank either.
 *
 * PUT /api/exams/[pageId]/check-run   (manager of the attempt's site; optional body.siteId)
 * body: { studentId, componentId, earned, max, passed, total, source? }
 */

import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getExamScope, resolveStudentSite } from '@/lib/scoring/site-scope'
import { isStudentReturned, returnedLockResponse } from '@/lib/scoring/return-state'
import { SCORE_PRIORITY } from '@/lib/scoring/score-component'

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ pageId: string }> },
) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const { pageId } = await params
    const body = await request.json().catch(() => ({}))
    const { studentId, componentId } = body as { studentId?: string; componentId?: string }
    if (!studentId || !componentId) {
      return NextResponse.json({ error: 'studentId and componentId required' }, { status: 400 })
    }
    // Site scoping: caller must manage the site of the student's attempt.
    const scope = await getExamScope(session.user.id, pageId)
    const siteId = scope ? await resolveStudentSite(scope, pageId, studentId, typeof body.siteId === 'string' ? body.siteId : request.nextUrl.searchParams.get('siteId')) : null
    if (!siteId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    // Don't let a check re-run mutate a returned exam's frozen scores.
    if (await isStudentReturned(pageId, studentId, siteId)) return returnedLockResponse('student')

    const source = body.source === 'plugin' ? 'plugin' : 'check'
    const earned = Number(body.earned)
    const max = Number(body.max)
    const passed = Number(body.passed)
    const total = Number(body.total)
    if ([earned, max, passed, total].some((n) => !Number.isFinite(n))) {
      return NextResponse.json({ error: 'earned/max/passed/total must be numbers' }, { status: 400 })
    }

    const data = {
      priority: SCORE_PRIORITY[source],
      earned,
      max,
      meta: { passed, total },
      createdBy: session.user.id,
    }
    const run = await prisma.componentScore.upsert({
      where: {
        pageId_studentId_componentId_source_siteId: { pageId, studentId, componentId, source, siteId },
      },
      create: { pageId, studentId, siteId, componentId, source, ...data },
      update: data,
    })
    return NextResponse.json({ run })
  } catch (error) {
    console.error('[check-run] PUT failed:', error)
    return NextResponse.json({ error: 'Failed to save check run' }, { status: 500 })
  }
}
