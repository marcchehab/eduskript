'use client'

import { Children, createContext, isValidElement, useCallback, useContext, useMemo, useState, type ReactElement, type ReactNode } from 'react'
import { Check, Footprints, TriangleAlert } from 'lucide-react'
import { useIsExamPage } from '@/contexts/exam-page-context'
import { useExamReview } from '@/contexts/exam-review-context'
import { useTeacherClass } from '@/contexts/teacher-class-context'
import { usePrintState } from '@/lib/print/print-mode'
import { stepsProgress, type CompletedMode } from '@/lib/question-steps'

/**
 * What a question inside a step needs from the wrapper: report whether it is
 * done. `null` outside `<question-steps>`.
 */
export interface QuestionStepContextValue {
  /**
   * `key`: the question's componentId, so a step with several questions is done
   * only when all are. `fresh`: the student made it done just now (not restored
   * from a saved answer).
   */
  report: (key: string, done: boolean, fresh: boolean) => void
}

const QuestionStepContext = createContext<QuestionStepContextValue | null>(null)

/** The enclosing step, or null outside `<question-steps>` (quiz.tsx). */
export function useQuestionStep(): QuestionStepContextValue | null {
  return useContext(QuestionStepContext)
}

/** Holds one step's report function, so the context value stays stable per index. */
function StepScope({ index, report, children }: { index: number; report: (index: number, key: string, done: boolean, fresh: boolean) => void; children: ReactNode }) {
  const value = useMemo(() => ({ report: (key: string, done: boolean, fresh: boolean) => report(index, key, done, fresh) }), [index, report])
  return <QuestionStepContext.Provider value={value}>{children}</QuestionStepContext.Provider>
}

interface QuestionStepsProps {
  children?: ReactNode
  completed?: string
  'data-missing-ids'?: string
  dataMissingIds?: string
  /** Editor preview (markdown-components passes it): show every step, with an explanation. */
  editor?: boolean
}

/**
 * `<question-steps completed="keep|hide">` — the next question appears once
 * the current one is done (bettermarks-style). The children are already
 * grouped into `<question-step>` elements by rehypeQuestionSteps; each holds
 * one question plus the content before it, a `data-trailing` step holds what
 * follows the last question.
 *
 * Progress is not stored here: every question reports "done" from its own saved
 * answer (quiz.tsx, see questionStepDone), so it survives a reload with no new
 * storage. All steps stay mounted (later ones `hidden`), so each question can
 * load its answer and report; the answer keys are in the page payload anyway,
 * so not mounting them would hide nothing.
 *
 * Everything is shown at once, with no gating, in: the editor preview,
 * assignment/exam pages (no instant feedback there, so "correct" is unknown to
 * the student — a note tells teachers), the graded review, print, and for a
 * teacher who pressed "Show all steps".
 */
export function QuestionSteps({ children, completed, editor = false, ...rest }: QuestionStepsProps) {
  const mode: CompletedMode = completed === 'hide' ? 'hide' : 'keep'
  const missingIds = Number(rest['data-missing-ids'] ?? rest.dataMissingIds ?? 0) || 0
  const isExamPage = useIsExamPage()
  const { active: reviewing } = useExamReview()
  const { isTeacher } = useTeacherClass()
  const { active: printing } = usePrintState()
  const [teacherShowAll, setTeacherShowAll] = useState(false)

  const steps = Children.toArray(children).filter(
    (c): c is ReactElement<Record<string, unknown> & { children?: ReactNode }> => isValidElement(c),
  )
  const isTrailing = (el: ReactElement<Record<string, unknown>>) =>
    el.props['data-trailing'] !== undefined || el.props.dataTrailing !== undefined
  const questionCount = steps.filter((s) => !isTrailing(s)).length

  // reports[i][key]: question `key` of step i reported done. A step is done
  // when every question in it that reported is done (a step can hold more than
  // one, e.g. one nested in a callout before the step's own question).
  // Monotonic within a visit: an instant-feedback question changed back to a
  // wrong answer does not hide later steps again.
  // justSolved: the step solved by an action in this visit (not restored from a
  // saved answer); it stays visible in hide mode so its feedback can be read.
  const [reports, setReports] = useState<Record<number, Record<string, boolean>>>({})
  const [justSolved, setJustSolved] = useState<number | null>(null)
  const report = useCallback((index: number, key: string, isDone: boolean, fresh: boolean) => {
    setReports((prev) => {
      const step = prev[index] ?? {}
      if (step[key] === true || (key in step && step[key] === isDone)) return prev
      return { ...prev, [index]: { ...step, [key]: isDone } }
    })
    if (isDone && fresh) setJustSolved(index)
  }, [])
  const done = Array.from({ length: questionCount }, (_, i) => {
    const step = reports[i]
    return !!step && Object.keys(step).length > 0 && Object.values(step).every(Boolean)
  })

  const showAll = editor || isExamPage || reviewing || printing || teacherShowAll
  const { current, visible } = stepsProgress(questionCount, done, mode, justSolved)

  const header = (() => {
    if (editor) {
      return (
        <span>
          Step-by-step: {questionCount} {questionCount === 1 ? 'question' : 'questions'}. Students see the next one once the current one is done
          {mode === 'hide' ? '; done questions disappear' : ''}. All steps are shown here. On assignments and exams all steps are always shown.
        </span>
      )
    }
    if (isExamPage) {
      return isTeacher ? <span>Step-by-step is off on assignments and exams: there is no feedback during the attempt, so all steps are shown at once.</span> : null
    }
    if (showAll && !teacherShowAll) return null
    return current >= questionCount ? (
      <span className="inline-flex items-center gap-1 text-green-700 dark:text-green-400">
        <Check className="h-3.5 w-3.5" /> All {questionCount} steps done
      </span>
    ) : (
      <span>Step {current + 1} of {questionCount}</span>
    )
  })()

  return (
    <section className="question-steps my-4" data-question-steps={mode}>
      {header && (
        <div className="not-prose flex flex-wrap items-center gap-2 font-sans text-xs! text-muted-foreground">
          <Footprints className="h-3.5 w-3.5 shrink-0" />
          {header}
          {!editor && !isExamPage && isTeacher && !reviewing && (
            <button
              type="button"
              onClick={() => setTeacherShowAll((v) => !v)}
              className="ml-auto rounded border border-border px-1.5 py-0.5 hover:bg-accent"
              title="Teachers only. Students always see one step at a time."
            >
              {teacherShowAll ? 'One step at a time' : 'Show all steps'}
            </button>
          )}
        </div>
      )}
      {editor && missingIds > 0 && (
        <div className="not-prose mt-1 flex items-center gap-1 font-sans text-xs! text-amber-600 dark:text-amber-400">
          <TriangleAlert className="h-3.5 w-3.5 shrink-0" />
          {missingIds} {missingIds === 1 ? 'question has' : 'questions have'} no id. They share one stored answer, so step progress is not saved reliably. Add an id to each question.
        </div>
      )}
      {steps.map((step, i) => {
        // Trailing content belongs after the last question: index questionCount.
        const index = isTrailing(step) ? questionCount : i
        return (
          <StepScope key={i} index={index} report={report}>
            <div hidden={!showAll && !visible[index]} data-question-step={index}>
              {step.props.children}
            </div>
          </StepScope>
        )
      })}
    </section>
  )
}
