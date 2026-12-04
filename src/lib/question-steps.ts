/**
 * Pure logic of `<question-steps>` (components/markdown/question-steps.tsx):
 * which steps are visible, and when a question counts as done.
 */

export type CompletedMode = 'keep' | 'hide'

/**
 * `current`: index of the first question not done (= `count` when all are).
 * `visible[i]` for i in 0..count; index `count` is the trailing content after
 * the last question, visible once every question is done.
 *
 * keep: every step up to and including the current one.
 * hide: only the current step, plus `justSolved` when it is the step right
 * before the current one (solved in this visit, so the student can still read
 * its feedback). After a reload only the current step shows.
 */
export function stepsProgress(
  count: number,
  done: boolean[],
  mode: CompletedMode,
  justSolved: number | null,
): { current: number; visible: boolean[] } {
  let current = 0
  while (current < count && done[current]) current++
  const visible = Array.from({ length: count + 1 }, (_, i) => {
    if (i === current) return true
    if (i > current) return false
    return mode === 'keep' || (i === justSolved && i === current - 1)
  })
  return { current, visible }
}

/**
 * Whether a question inside `<question-steps>` is done, from its saved state.
 *
 *   check   — finished: correct, ungradable (no key, a Check just locks it), or
 *             the author-set attempts used up (key revealed). Inside steps the
 *             attempts default to unlimited, so without `attempts` only a
 *             correct answer finishes it.
 *   instant — an answer is saved and it is not wrong (null = no key = done).
 *   none    — an answer is saved; there is nothing to grade.
 *   exam / review — steps are not gated there; always done.
 */
export function questionStepDone(
  mode: 'review' | 'exam' | 'check' | 'instant' | 'none',
  state: { checked: boolean; isSubmitted: boolean; correct: boolean | null },
): boolean {
  switch (mode) {
    case 'check': return state.checked
    case 'instant': return state.isSubmitted && state.correct !== false
    case 'none': return state.isSubmitted
    default: return true
  }
}
