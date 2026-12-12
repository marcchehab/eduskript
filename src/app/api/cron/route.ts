/**
 * Unified cron endpoint — runs all scheduled tasks in sequence.
 * Called daily at 03:00 UTC by the eduskript-cron systemd timer on the VPS
 * (scripts/ops/run-cron.sh, installed by scripts/ops/install-ops.sh).
 *
 * Auth: Bearer token must match CRON_SECRET env var.
 *
 * Tasks:
 * - Expire trials and cancelled subscriptions past their end date
 * - Send trial lifecycle mails (day-3 tips, ending soon)
 * - Reset demo user content from demo-content/ files
 * - Prune old metric_points and db_activity_hours rows
 * - Delete unclaimed anonymous skript imports past retention (7 days)
 * - Delete archived exams (ExamRecord) past their retention (5 years)
 * - Delete video rows whose browser upload never finished (> 7 h in "waiting")
 */

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { resetDemoUser } from '@/lib/seed-demo-content'
import { chargeTransaction } from '@/lib/payrexx'
import { revalidateUserSites } from '@/lib/billing-revalidate'
import { PATH_METRIC_PREFIX } from '@/lib/metrics/buffer'
import { sendDueTrialEmails } from '@/lib/trial-emails'
import { deleteExpiredImports } from '@/lib/script-import/service'
import { purgeExpiredExamRecords } from '@/lib/exam-records'
import { deleteAbandonedVideoUploads } from '@/lib/video-jobs.server'


export async function POST(request: NextRequest) {
  const authHeader = request.headers.get('authorization')
  const expected = process.env.CRON_SECRET

  if (!expected || authHeader !== `Bearer ${expected}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const results: Record<string, unknown> = {}

  // --- Task 0: Charge due subscription renewals ---
  // Billing model: tokenization — we run the renewal schedule, not Payrexx
  // (src/app/api/subscriptions/route.ts). A renewal is due once the paid
  // period has run out and auto-renewal was not stopped (cancelledAt null).
  // The new period starts at the old period end, so a late cron run charges
  // late but never shifts the billing anniversary. On failure the
  // subscription goes past_due (access retained, UI asks for a new payment
  // method) — a transient Payrexx outage causes that too, since a declined
  // card and an API error are not distinguishable here; leaving it active
  // instead would retry a dead card daily forever without anyone noticing.
  try {
    const now = new Date()
    const due = await prisma.subscription.findMany({
      where: {
        status: 'active',
        cancelledAt: null,
        payrexxSubId: { not: null },
        currentPeriodEnd: { lt: now },
      },
      include: { plan: true },
    })

    let charged = 0
    let failed = 0
    for (const sub of due) {
      try {
        const charge = await chargeTransaction(Number(sub.payrexxSubId), {
          amount: sub.plan.priceChf,
          purpose: `${sub.plan.name} Subscription renewal (${sub.plan.interval})`,
          referenceId: sub.id,
        })
        if (charge.status !== 'confirmed') {
          throw new Error(`charge status ${charge.status}`)
        }
        const periodEnd = new Date(sub.currentPeriodEnd!)
        if (sub.plan.interval === 'monthly') {
          periodEnd.setMonth(periodEnd.getMonth() + 1)
        } else {
          periodEnd.setFullYear(periodEnd.getFullYear() + 1)
        }
        await prisma.subscription.update({
          where: { id: sub.id },
          data: { currentPeriodStart: sub.currentPeriodEnd!, currentPeriodEnd: periodEnd },
        })
        charged++
      } catch (error) {
        console.error(`[cron] renewal charge failed for ${sub.id}:`, error)
        await prisma.subscription.update({
          where: { id: sub.id },
          data: { status: 'past_due' },
        })
        failed++
      }
    }
    results.renewals = { charged, failed }
  } catch (error) {
    console.error('[cron] renewals error:', error)
    results.renewals = 'error'
  }

  // --- Task 1: Expire trials and cancelled subscriptions ---
  try {
    const now = new Date()
    const expired = await prisma.subscription.findMany({
      where: {
        currentPeriodEnd: { lt: now },
        OR: [
          { status: 'trialing' },
          { status: 'active', cancelledAt: { not: null } },
        ],
      },
      select: { id: true, userId: true },
    })

    if (expired.length > 0) {
      await prisma.subscription.updateMany({
        where: { id: { in: expired.map(s => s.id) } },
        data: { status: 'cancelled', cancelledAt: now },
      })

      const userIds = [...new Set(expired.map(s => s.userId))]
      await prisma.user.updateMany({
        where: { id: { in: userIds } },
        data: { billingPlan: 'free' },
      })

      // Public pages cache billingPlan (paid gates, supporter badge)
      for (const userId of userIds) {
        await revalidateUserSites(userId)
      }

      results.expiredSubscriptions = expired.length
    } else {
      results.expiredSubscriptions = 0
    }
  } catch (error) {
    console.error('[cron] expire-subscriptions error:', error)
    results.expiredSubscriptions = 'error'
  }

  // --- Task 1b: Trial lifecycle mails ---
  try {
    results.trialEmails = await sendDueTrialEmails()
  } catch (error) {
    console.error('[cron] trial-emails error:', error)
    results.trialEmails = 'error'
  }

  // --- Task 2: Reset demo user content ---
  // Deletes the demo user and rebuilds it, so anything a visitor created
  // during the day goes with it. See resetDemoUser().
  try {
    const result = await resetDemoUser(prisma)
    results.demoReset = { pageCount: result.pageCount }
  } catch (error) {
    console.error('[cron] reset-demo error:', error)
    results.demoReset = 'error'
  }

  // --- Task 3: Prune old metric_points rows ---
  // Two retentions, because the table holds two different things:
  //
  // `path:` rows are one per distinct URL per day (vulnerability scanners
  // included) and the only reader — the cache warmer — looks back 7 days, so
  // 10 days is already slack. The real metrics are three names at ~72 rows a
  // day and /api/metrics/history accepts up to 365 days, so they keep a year.
  //
  // Runs here because this job already has the database awake; a job of its own
  // would cost an extra wake window on an instance that bills awake-time.
  try {
    const now = Date.now()
    const pathCutoff = new Date(now - 10 * 86400000)
    const metricCutoff = new Date(now - 365 * 86400000)

    const [prunedPaths, prunedMetrics, prunedActivity] = await Promise.all([
      prisma.metricPoint.deleteMany({
        where: { name: { startsWith: PATH_METRIC_PREFIX }, timestamp: { lt: pathCutoff } },
      }),
      prisma.metricPoint.deleteMany({
        where: { NOT: { name: { startsWith: PATH_METRIC_PREFIX } }, timestamp: { lt: metricCutoff } },
      }),
      // 24 rows a day, so a year is under 9k rows; same retention as the
      // metrics it sits beside.
      prisma.dbActivityHour.deleteMany({ where: { hour: { lt: metricCutoff } } }),
    ])

    results.prunedMetricPoints = {
      paths: prunedPaths.count,
      metrics: prunedMetrics.count,
      activityHours: prunedActivity.count,
    }
  } catch (error) {
    console.error('[cron] prune-metrics error:', error)
    results.prunedMetricPoints = 'error'
  }

  // --- Task 4: Delete unclaimed anonymous skript imports after 7 days ---
  try {
    results.deletedScriptImports = await deleteExpiredImports()
  } catch (error) {
    console.error('[cron] script-import cleanup error:', error)
    results.deletedScriptImports = 'error'
  }

  // --- Task 5: Delete archived exams past their retention (src/lib/exam-records.ts) ---
  try {
    results.deletedExamRecords = await purgeExpiredExamRecords()
  } catch (error) {
    console.error('[cron] exam-record cleanup error:', error)
    results.deletedExamRecords = 'error'
  }

  // --- Task 6: Delete abandoned video uploads (src/lib/video-jobs.server.ts) ---
  try {
    results.deletedAbandonedVideoUploads = await deleteAbandonedVideoUploads()
  } catch (error) {
    console.error('[cron] abandoned video uploads error:', error)
    results.deletedAbandonedVideoUploads = 'error'
  }

  return NextResponse.json({ success: true, results })
}
