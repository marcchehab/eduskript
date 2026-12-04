'use client'

import type { ReactNode } from 'react'
import { CircleCheck, Circle, CircleQuestionMark, Plus, Square, SquareCheck } from 'lucide-react'
import { answerSummary } from './quiz'
import { normalizeQuestionType, type QuestionType } from '@/lib/question-type'
import { addAnswer, setAnswerCorrect, setQuestionAttr } from '@/lib/quiz-source'

/** Applies a rewrite to the current page source (markdown-renderer.client.tsx). */
export type SourceRewrite = (rewrite: (content: string) => string | null) => void

const TYPE_LABELS: Record<QuestionType, string> = {
  single: 'Single choice',
  multiple: 'Multiple choice',
  text: 'Text',
  number: 'Number slider',
  range: 'Range slider',
  match: 'Matching',
}

// Same format as generateBlockId (dashboard/markdown-completions.ts); not
// imported, so this module does not pull CodeMirror into page bundles.
const newQuestionId = () => Math.random().toString(36).slice(2, 7)

const ATTEMPT_CHOICES = ['2', '3', '5', 'unlimited']

interface QuestionGizmoProps {
  /** 1-based source line of the `<question>` tag (data-source-line-start). */
  line: number
  /** Raw attributes as rendered. */
  type: unknown
  feedback?: string
  attempts?: string
  hasId: boolean
  /** The question's rendered children; the answers are read from them. */
  children: ReactNode
  rewrite: SourceRewrite
}

/**
 * Editor-only bar above a `<question>` card: shows and sets the question type,
 * the feedback mode and attempts, which answers are correct (single/multiple),
 * and adds an answer. Every change rewrites only the affected tags in the page
 * source (lib/quiz-source.ts). Rendered only when the client renderer passes
 * onSourceRewrite, i.e. in the dashboard editor preview — never for students.
 *
 * Read side comes from the rendered props, write side from the source; if the
 * two disagree (stale preview) the rewrite finds no tag and does nothing.
 */
export function QuestionGizmo({ line, type: rawType, feedback, attempts, hasId, children, rewrite }: QuestionGizmoProps) {
  const type = normalizeQuestionType(rawType)
  const isChoice = type === 'single' || type === 'multiple'
  const answers = isChoice ? answerSummary(children) : []
  const correctCount = answers.filter((a) => a.correct).length
  const feedbackValue = feedback === 'instant' || feedback === 'none' ? feedback : ''
  const attemptsValue = attempts ?? ''
  const attemptOptions = attemptsValue && !ATTEMPT_CHOICES.includes(attemptsValue) && attemptsValue !== '1'
    ? [attemptsValue, ...ATTEMPT_CHOICES]
    : ATTEMPT_CHOICES

  const setAttr = (attr: string, value: string | null) => rewrite((c) => setQuestionAttr(c, line, attr, value))

  const toggle = (index: number) => {
    const wasCorrect = answers[index].correct
    rewrite((c) => setAnswerCorrect(c, line, index, !wasCorrect, type === 'single'))
  }

  const select = 'rounded border border-border bg-background px-1 py-0.5 text-xs'

  return (
    <div
      className="not-prose mt-4 -mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-dashed border-border px-2 py-1.5 text-xs text-muted-foreground"
      data-question-gizmo=""
    >
      <CircleQuestionMark className="h-3.5 w-3.5 shrink-0" />
      <select aria-label="Question type" value={type} onChange={(e) => setAttr('type', e.target.value)} className={select}>
        {(Object.keys(TYPE_LABELS) as QuestionType[]).map((t) => (
          <option key={t} value={t}>{TYPE_LABELS[t]}</option>
        ))}
      </select>
      <select
        aria-label="Feedback"
        title="When students see right/wrong. Ignored on assignments and exams."
        value={feedbackValue}
        onChange={(e) => setAttr('feedback', e.target.value || null)}
        className={select}
      >
        <option value="">Check button</option>
        <option value="instant">Instant feedback</option>
        <option value="none">No feedback</option>
      </select>
      {feedbackValue === '' && (
        <select
          aria-label="Attempts"
          value={attemptsValue === '1' ? '' : attemptsValue}
          onChange={(e) => setAttr('attempts', e.target.value || null)}
          className={select}
        >
          <option value="">1 attempt</option>
          {attemptOptions.map((a) => (
            <option key={a} value={a}>{a === 'unlimited' ? 'Unlimited attempts' : `${a} attempts`}</option>
          ))}
        </select>
      )}
      {!hasId && (
        <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
          No id: answers are not stored separately.
          <button
            type="button"
            onClick={() => setAttr('id', newQuestionId())}
            className="rounded border border-border px-1.5 py-0.5 text-foreground hover:bg-accent"
          >
            Add id
          </button>
        </span>
      )}
      {isChoice && (
        <div className="flex w-full flex-wrap items-center gap-1">
          {answers.map((a, i) => {
            const Icon = type === 'single'
              ? (a.correct ? CircleCheck : Circle)
              : (a.correct ? SquareCheck : Square)
            return (
              <button
                key={i}
                type="button"
                onClick={() => toggle(i)}
                aria-pressed={a.correct}
                title={a.correct ? 'Correct. Click to unmark.' : 'Click to mark as correct'}
                className={
                  'inline-flex max-w-[14rem] items-center gap-1 rounded border px-1.5 py-0.5 hover:bg-accent ' +
                  (a.correct ? 'border-green-600/60 text-green-700 dark:text-green-400' : 'border-border text-foreground')
                }
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{a.label || `Answer ${i + 1}`}</span>
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => rewrite((c) => addAnswer(c, line))}
            className="inline-flex items-center gap-1 rounded border border-dashed border-border px-1.5 py-0.5 hover:bg-accent"
          >
            <Plus className="h-3 w-3" /> Answer
          </button>
          {correctCount === 0 && answers.length > 0 && (
            <span className="text-amber-600 dark:text-amber-400">No correct answer marked: Check only locks the question.</span>
          )}
          {type === 'single' && correctCount > 1 && (
            <span className="text-amber-600 dark:text-amber-400">Single choice with {correctCount} correct answers: students can pick only one.</span>
          )}
        </div>
      )}
    </div>
  )
}
