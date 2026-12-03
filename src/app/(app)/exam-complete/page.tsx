/**
 * Exam Complete Display Page
 *
 * Shown after the exam session has been ended (cleanup happens in
 * /api/exams/end-session, which redirects here). The "close Safe Exam Browser"
 * text only makes sense inside SEB, so a regular browser (assignment, exam
 * without SEB) is redirected to the student's My Assessments list instead.
 *
 * Note: The quitURL in SEB config should point to /api/exams/end-session,
 * which clears the session and redirects here.
 */

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { isSEBRequest } from '@/lib/seb'

export default async function ExamCompletePage() {
  if (!isSEBRequest(await headers())) redirect('/dashboard/my-exams')

  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="text-center p-8 max-w-md">
        <h1 className="text-2xl font-bold mb-4">Handed in</h1>
        <p className="text-muted-foreground mb-6">
          You can now close Safe Exam Browser.
        </p>
        <p className="text-sm text-muted-foreground">
          SEB should close automatically. If it doesn&apos;t, you may need to wait
          a moment for the quit confirmation dialog to appear.
        </p>
      </div>
    </div>
  )
}
