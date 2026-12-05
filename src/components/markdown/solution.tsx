'use client'

import { useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, ChevronRight, EyeOff, GraduationCap } from 'lucide-react'
import { useIsExamPage } from '@/contexts/exam-page-context'
import { usePrintState } from '@/lib/print/print-mode'
import { isEmptyContent, useRegisterSolution } from '@/lib/print/solutions'
import { useCanEditPage } from '@/lib/print/can-edit'
import { useSyncedUserData } from '@/lib/userdata'
import { useStudentSnapshot } from '@/contexts/student-snapshot-context'
import { useTeacherClass } from '@/contexts/teacher-class-context'
import { SolutionProgressBar, type SolutionProgress } from './solution-progress-bar'

/**
 * Whether a <solution> is visible on this page: always, except on exam pages,
 * where only people who can edit the page see it. The print view appends a
 * solution in solution mode 'online' when it is visible online, always in
 * 'all' and never in 'none' (the teacher picks the mode in the print bar).
 * The teacher copy prints every solution, in place (`inPlace`).
 *
 * Teacher solutions (`teacher`) only reach authors at all (lib/teacher-content.ts),
 * so they are visible whenever rendered; in print they count as hidden online
 * (mode 'all' or the teacher copy only).
 */
export function useSolutionVisibility(pageId?: string, teacher = false): { online: boolean; inPrint: boolean; inPlace: boolean } {
  const isExam = useIsExamPage()
  const canEdit = useCanEditPage(pageId, isExam && !teacher)
  const { solutions, teacher: teacherCopy, active } = usePrintState()
  const online = teacher || !isExam || canEdit
  const inPrint = teacherCopy || solutions === 'all' || (solutions === 'online' && online && !teacher)
  return { online, inPrint, inPlace: active && teacherCopy }
}

/** "Teachers only" badge of teacher solutions (online and in the teacher copy). */
export function TeacherOnlyBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-amber-600/40 bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
      <GraduationCap className="h-3 w-3" />
      Teachers only
    </span>
  )
}

/** "Title (at the end)", the line that replaces a solution while printing. */
export function SolutionPrintLine({ label }: { label: string | null }) {
  return (
    <span className="flex items-center gap-2 text-sm text-green-700">
      <CheckCircle2 className="h-4 w-4 shrink-0" />
      <span className="font-medium">{label ?? 'Solution'}</span>
      <span className="text-muted-foreground">(at the end)</span>
    </span>
  )
}

/**
 * `<solution title="…">markdown</solution>`: collapsed online, moved to the
 * end in the print view. A simpler replacement for `> [!solution]-` callouts,
 * which behave the same way in print.
 *
 * In print the collapsed box stays (same height as online, so strokes below it
 * stay on their text) and its label points to the solution at the end. The
 * box keeps with the block before it (data-print-keep, print-view.tsx).
 *
 * Annotations: the open state is not persisted, so every load starts
 * collapsed. heading-section-ids.ts inserts a `solution@…#n-end` sentinel right
 * after this box, so strokes drawn below it follow its bottom edge whether it
 * is open or not. The box itself has no anchor (markdown-components.tsx does
 * not pass data-section-id): strokes drawn ON an opened solution are anchored
 * above it and, once it is collapsed again (reload, print), land on whatever
 * follows.
 */
export function Solution({ title, pageId, teacher = false, solutionId, children }: { title?: string; pageId?: string; teacher?: boolean; solutionId?: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false)
  // "Done" checkbox (student progress, shown to the teacher as a class bar
  // above the solution). Opening ticks it automatically; once the student
  // clicks the checkbox (`manual`), opening no longer changes anything.
  // Needs the id from heading-section-ids.ts; teacher solutions have none.
  const componentId = solutionId && !teacher ? `solution-${solutionId}` : ''
  const { data: progress, updateData: saveProgress } = useSyncedUserData<SolutionProgress>(
    pageId && componentId ? pageId : '',
    componentId,
    null
  )
  const { isViewing: isViewingSnapshot } = useStudentSnapshot(componentId)
  const { siteClass: selectedClass, isTeacher } = useTeacherClass()
  const tracked = !!(pageId && componentId) && !isViewingSnapshot
  const done = progress?.done === true
  const toggleOpen = () => {
    const opening = !open
    setOpen(opening)
    if (!opening || !tracked) return
    if (!progress?.manual) {
      if (!done || !progress?.opened) void saveProgress({ done: true, opened: true, manual: false })
    } else if (!progress.opened) {
      void saveProgress({ ...progress, opened: true })
    }
  }
  // A manual tick counts as opened (teacher bar: done), an untick keeps it.
  const toggleDone = () => {
    void saveProgress({ done: !done, opened: !done || !!progress?.opened, manual: true })
  }
  const { active } = usePrintState()
  const visibility = useSolutionVisibility(pageId, teacher)
  const anchor = useRef<HTMLDivElement>(null)
  const empty = isEmptyContent(children)
  const n = useRegisterSolution(active && visibility.inPrint && !visibility.inPlace && !empty, anchor, children, title)
  // The title alone: an English prefix before a German title read badly (QA). Same as in print.
  const label = title || 'Solution'

  if (active) {
    if (!visibility.inPrint || empty) return null
    // Teacher copy: the whole solution right below its task.
    if (visibility.inPlace) {
      return (
        <div className="my-4 rounded-lg border border-green-600/30 px-4 py-2">
          <div className="flex items-center gap-2 text-sm font-medium text-green-700">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{label}</span>
            {teacher && <TeacherOnlyBadge />}
          </div>
          <div>{children}</div>
        </div>
      )
    }
    return (
      <div ref={anchor} data-print-keep="" className="my-4 rounded-lg border border-green-600/30 px-4 py-2">
        <SolutionPrintLine label={n} />
      </div>
    )
  }
  if (!visibility.online) return null

  return (
    <>
      {tracked && isTeacher && selectedClass && (
        <SolutionProgressBar
          classId={selectedClass.id}
          className={selectedClass.name}
          pageId={pageId!}
          componentId={componentId}
        />
      )}
      <div className="my-4 rounded-lg border border-green-600/30 bg-green-500/5">
        <div className="flex items-center">
          <button
            type="button"
            onClick={toggleOpen}
            aria-expanded={open}
            className="flex flex-1 items-center gap-2 px-4 py-2 text-left text-sm font-medium text-green-700 dark:text-green-400"
          >
            <ChevronRight className={`h-4 w-4 transition-transform ${open ? 'rotate-90' : ''}`} />
            <CheckCircle2 className="h-4 w-4" />
            <span>{label}</span>
            {teacher && <TeacherOnlyBadge />}
          </button>
          {tracked && (
            <label className="flex cursor-pointer items-center gap-1.5 px-4 py-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={done}
                onChange={toggleDone}
                className="h-4 w-4 cursor-pointer accent-green-600"
              />
              Done
            </label>
          )}
        </div>
        {open && <div className="border-t border-green-600/20 px-4 py-2">{children}</div>}
      </div>
    </>
  )
}

/**
 * Editor preview of `<solution hidden>`: the content is never rendered (see
 * markdown-components.tsx); this marker shows where the block is. Print: none.
 */
export function HiddenSolutionMarker({ title }: { title?: string }) {
  return (
    <div className="print-hide not-prose my-4 flex items-center gap-2 rounded-lg border border-dashed border-green-600/40 px-4 py-2 text-sm text-muted-foreground">
      <EyeOff className="h-4 w-4 shrink-0" />
      <span>
        {title ? `Hidden solution: ${title}` : 'Hidden solution'} <span className="text-xs">(for AI feedback only, students don&apos;t see it)</span>
      </span>
    </div>
  )
}
