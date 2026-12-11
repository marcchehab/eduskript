"use client"

import { mathText } from '@/components/markdown/math-html'
import { useState, useEffect, useRef, useId, ReactNode, ReactElement, Children, isValidElement } from 'react'
import { useSyncedUserData } from '@/lib/userdata'
import { useOptionalSyncStatus } from '@/lib/userdata/provider'
import type { QuizData } from '@/lib/userdata/types'
import { cn } from '@/lib/utils'
import { Check, X, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTeacherClass } from '@/contexts/teacher-class-context'
import { QuizProgressBar } from './quiz-progress-bar'
import { useSurvey, type SurveyContextValue, type SurveyAnswerType } from './survey-provider'
import { useInSurveyRegion } from './survey'
import { useCoupledVideo, useGate, parseTimecode } from './coupled-video-context'
import { compareOutput, scoreFromRatio } from '@/lib/output-comparison'
import {
  defaultWindow,
  numberRatio,
  parseExpectedNumber,
  parseExpectedRange,
  rangeRatio,
} from '@/lib/slider-scoring'
import { useIsExamPage } from '@/contexts/exam-page-context'
import { useStageLocked } from './stage-flow'
import { useComponentReview } from '@/contexts/exam-review-context'
import { ScoreBadge } from '@/components/exam/score-badge'
import { reportScore } from '@/lib/plugin-share'
import { postCheckpoint } from '@/lib/userdata/checkpoints'
import { TextAnswerHistory } from './text-answer-history'
import { withSite } from '@/lib/site-scope-client'
import { usePrintState } from '@/lib/print/print-mode'
import { useRegisterSolution } from '@/lib/print/solutions'
import { matchResult, matchTargets, answeredRowCount, shuffleTargets, type MatchAnswer } from '@/lib/match-question'
import { MatchBoard } from './match-board'
import { initialOrder, moveItem, normalizeOrder, orderResult } from '@/lib/order-question'
import { OrderList } from './order-list'
import { clozeResult, filledGapCount, type ClozeAnswer } from '@/lib/cloze-question'
import { ClozeContext, type ClozeContextValue } from './cloze-gap'
import { useQuestionStep } from './question-steps'
import { questionStepDone } from '@/lib/question-steps'
import { useSession } from 'next-auth/react'

type QuestionType = 'single' | 'multiple' | 'text' | 'number' | 'range' | 'match' | 'order' | 'cloze'

interface QuestionProps {
  children: ReactNode
  type?: QuestionType
  id: string
  pageId: string
  /** Legacy alias: `showFeedback="true"` = feedback="instant", "false" = "none". */
  showFeedback?: boolean
  // When and how correctness is revealed on a NON-exam page:
  //   check   — Check button; feedback hidden until pressed, inputs lock when
  //             the question is finished (correct, or attempts used up). Default.
  //   instant — correctness shown on every change (the old showFeedback="true").
  //   none    — silent autosave, no correctness at all (polls, exit tickets).
  // Exam pages ignore this: silent autosave, hand-in via stage/exam submit,
  // feedback on the returned exam. Surveys are always silent.
  feedback?: 'check' | 'instant' | 'none'
  // Check mode only: how many Check presses before the question locks.
  // Infinity = unlimited. A correct answer always finishes the question.
  attempts?: number
  minValue?: number
  maxValue?: number
  step?: number
  // Optional labels for the two ends of a `number` slider. Rendered beneath
  // the track, left = min end, right = max end.
  minLabel?: string
  maxLabel?: string
  // Coupled-video gate timecode ("90" | "1:30" | "1:02:03"). When set and the
  // page has a coupled video, a correct answer resumes the paused video.
  // Only meaningful for single/multiple questions. Classroom mode only.
  gateAt?: string
  // Free-text auto-check (predict-the-output). When `expected` is set on a
  // `type="text"` question, the typed answer is graded against it: a similarity
  // ratio gives partial credit (× `points`, default 1, rounded to 0.1) and an
  // exact match counts as fully correct (green + gate). `ignoreCase` /
  // `ignoreWhitespace` relax the comparison.
  expected?: string
  // Slider auto-check (type="number" | "range"): `expected` is a value ("-1")
  // or an interval ("-1..1"). `tolerance` is the distance that still counts as
  // fully correct (number only, default half a step); `window` is the distance
  // beyond it over which the score fades to zero (default a quarter of the
  // slider span). Range questions score by interval overlap and use neither.
  tolerance?: number
  window?: number
  points?: number
  ignoreCase?: boolean
  ignoreWhitespace?: boolean
  // type="cloze": accepted answers per gap, from the question's data-cloze
  // attribute (rehypeClozeGaps, lib/cloze-question.ts).
  clozeKey?: string[][]
  // Editor preview cursor-sync: original source lines of the <question> block.
  // Applied to the card root so clicking inside it maps to / highlights the
  // markdown. Threaded down via {...rest} to QuestionInner.
  sourceLineStart?: string
  sourceLineEnd?: string
}

interface OptionProps {
  children: ReactNode
  feedback?: string
  correct?: string
  /** Legacy spelling of correct: is="correct". Ignored when `correct` is set. */
  is?: string
  /** Slider feedback band: shown when the auto-check ratio reaches this value. */
  from?: string
  /** type="match": this row's correct target (lib/match-question.ts). */
  match?: string
}

// Parse the `correct` attribute. A bare `<answer correct>` reaches us as '' (the
// editor templates inserted that form until 2026-10, and the docs still use it),
// so '' counts as correct. 'correct' matches what remarkQuiz accepts for <Option>.
// is="correct" is the legacy spelling, as for <Option>. Anything else, including
// correct="false", is not correct.
const isCorrect = ({ correct, is }: Pick<OptionProps, 'correct' | 'is'>): boolean =>
  correct !== undefined
    ? correct === '' || correct === 'true' || correct === 'correct'
    : is === 'correct'

// The question prompt reads as the heading of the card: foreground text at the
// page's own font size (same as the options, which inherit it), not the muted
// small type used for helper text.
const PROMPT_CLASS = 'font-medium text-foreground'

// Write-in line printed instead of the slider value on a blank worksheet.
const PRINT_BLANK = '________'

// True for the `<answer>` children the option indices are built from. Everything
// else a <question> can contain — the <question-prompt> wrapper, whitespace text
// nodes, an ```expected block — must NOT be counted, or the dense 0..N-1 indices
// stop matching stored answers.
function isAnswerElement(child: ReactNode): child is ReactElement<OptionProps> {
  if (!child || typeof child !== 'object' || !('props' in child)) return false
  const el = child as ReactElement<OptionProps>
  if (!el.props) return false
  return typeof el.type === 'string' ? el.type === 'answer' : true
}

/**
 * Split an answer's children into its label and its rendered feedback.
 *
 * rehypeQuizFeedback parses the `feedback="…"` attribute into an
 * <answer-feedback> child, which is how markdown and $math$ in a hint get
 * rendered at all (an attribute never reaches the pipeline). Falls back to the
 * raw attribute string when that plugin didn't run.
 */
function splitAnswerContent(
  props: OptionProps
): { label: ReactNode; feedback: ReactNode } {
  const parts = Children.toArray(props.children)
  const node = parts.find(
    (c): c is ReactElement<{ children?: ReactNode }> =>
      !!c && typeof c === 'object' && 'type' in c && (c as ReactElement).type === 'answer-feedback'
  )
  return {
    label: node ? parts.filter((c) => c !== node) : parts,
    feedback: node ? node.props.children : props.feedback ?? null,
  }
}

/**
 * Feedback bands for slider questions: `<answer from="0.7" feedback="…">`.
 *
 * Sorted by threshold descending, first match wins; a band without `from` is
 * the catch-all. Bands only pick the wording — the score comes from the ratio,
 * exactly like the text auto-check.
 */
function extractFeedbackBands(children: ReactNode): Array<{ from: number; feedback: ReactNode }> {
  const bands: Array<{ from: number; feedback: ReactNode }> = []
  Children.forEach(children, (child) => {
    if (!isAnswerElement(child)) return
    const props = child.props as OptionProps & { from?: string }
    const { feedback } = splitAnswerContent(props)
    if (!feedback) return
    const parsed = props.from !== undefined ? Number(props.from) : NaN
    bands.push({ from: Number.isFinite(parsed) ? parsed : -Infinity, feedback })
  })
  return bands.sort((a, b) => b.from - a.from)
}

// Pull the prompt out of a question's children: the <question-prompt> element
// rehypeMarkdownChildren produces (markdown, so math renders), falling back to
// bare text children for content compiled without that plugin.
function extractPrompt(children: ReactNode): ReactNode {
  const parts = Children.toArray(children)
  const wrapper = parts.find(
    (c): c is ReactElement<{ children?: ReactNode }> =>
      !!c && typeof c === 'object' && 'type' in c && (c as ReactElement).type === 'question-prompt'
  )
  if (wrapper) return wrapper.props.children ?? null
  const text = parts.filter((c) => typeof c === 'string').join('').trim()
  return text || null
}

// True when a label has something to show: non-blank text or any element
// (math, image, code). An empty `<answer match="X"></answer>` is a
// distractor target, not a row.
function hasLabelContent(label: ReactNode): boolean {
  return Children.toArray(label).some((c) =>
    typeof c === 'string' ? c.trim() !== '' : typeof c === 'number' || isValidElement(c)
  )
}

interface MatchRowInfo {
  label: ReactNode
  feedback: ReactNode
  /** Correct target, trimmed. */
  match: string
  /** Plain text of the label, for the teacher view. */
  text: string
}

/**
 * Rows and targets of a type="match" question. Rows: `<answer>`s with a
 * non-empty `match` and content, densely indexed in authored order (the stored
 * `matchAnswer` keys). Targets: every distinct `match` value incl.
 * distractor-only answers, natural-sorted as the canonical list; the board
 * displays them shuffled (shuffleTargets, lib/match-question.ts).
 */
function extractMatchInfo(children: ReactNode): { rows: MatchRowInfo[]; targets: string[] } {
  const rows: MatchRowInfo[] = []
  const all: string[] = []
  Children.forEach(children, (child) => {
    if (!isAnswerElement(child)) return
    const match = child.props.match?.trim()
    if (!match) return
    all.push(match)
    const { label, feedback } = splitAnswerContent(child.props)
    if (!hasLabelContent(label)) return
    rows.push({ label, feedback, match, text: extractTextFromChildren(label).trim() })
  })
  return { rows, targets: matchTargets(all) }
}

/**
 * Items of a type="order" question: every `<answer>` in authored (= correct)
 * order, densely indexed like choice options (lib/order-question.ts).
 */
function extractOrderItems(children: ReactNode): Array<{ label: ReactNode; text: string }> {
  return Children.toArray(children).filter(isAnswerElement).map((el) => {
    const { label } = splitAnswerContent(el.props)
    return { label, text: extractTextFromChildren(label).trim() }
  })
}

// Idle delay before an edited answer is autosaved. Text gets a longer window
// because it's typed continuously — for text the primary save is the textarea's
// blur (focus loss), and this idle value is just a safety net for a long pause
// without blurring. Choice/number/range are discrete (one click/drag), so a
// short delay keeps the "Saved" chip + live teacher view snappy.
const AUTOSAVE_TEXT_MS = 1500
const AUTOSAVE_DISCRETE_MS = 400

// Inner component that renders after data is loaded.
//
// Every answer autosaves on change (debounced), like the code editor.
// `isSubmitted` means "a non-empty answer has been saved" — it gates the
// instant-mode feedback and the "Saved" indicator and counts the question as
// answered. Check mode adds a Check button on top of the autosave (see
// handleCheck): correctness stays hidden until pressed. surveyMode hides
// feedback; the page-level SurveyProvider's "Send" button remains the
// batch-submit path, fed by per-question autosaves.
function QuestionInner({
  children,
  type = 'multiple',
  showFeedback: showFeedbackProp,
  feedback: feedbackProp,
  attempts: attemptsProp,
  minValue = 0,
  maxValue = 100,
  step = 1,
  minLabel,
  maxLabel,
  expected,
  tolerance,
  // `window` is the browser global, so the prop is aliased here.
  window: window_,
  points,
  ignoreCase,
  ignoreWhitespace,
  clozeKey,
  initialData,
  updateData,
  surveyMode = false,
  componentId,
  reviewMode = false,
  onAutosaveCheckpoint,
  shuffleSeed,
  sourceLineStart,
  sourceLineEnd,
}: Omit<QuestionProps, 'id' | 'pageId'> & {
  initialData: QuizData | null
  updateData: (data: QuizData, options?: { immediate?: boolean }) => Promise<void>
  surveyMode?: boolean
  /** Runtime componentId, for the in-exam grade badge. */
  componentId?: string
  /** Read-only graded view (teacher grading or student reviewing a returned
   *  exam): reveal correctness, disable inputs, show the grade badge. */
  reviewMode?: boolean
  /** Called after a text answer autosaves so the parent can snapshot it as a
   *  checkpoint (exam answer-history timeline). Text questions only. */
  onAutosaveCheckpoint?: (data: QuizData) => void
  /** type="match": question part of the target-shuffle seed (`quiz-<id>`). */
  shuffleSeed?: string
}) {
  const isExamPage = useIsExamPage()
  // Feedback mode. Review/grade always reveals; surveys and exam attempts never
  // do. Outside those, the author's `feedback` attribute wins, then the legacy
  // `showFeedback` boolean (true → instant, false → none), then the default:
  // check mode. Exam pages force silent autosave so a Check button can never
  // leak the key mid-exam, whatever the author wrote.
  const mode: 'review' | 'exam' | 'check' | 'instant' | 'none' = reviewMode
    ? 'review'
    : surveyMode
      ? 'none'
      : isExamPage
        ? 'exam'
        : feedbackProp ?? (showFeedbackProp === undefined ? 'check' : showFeedbackProp ? 'instant' : 'none')
  const checkMode = mode === 'check'
  // Inside <question-steps> the next step waits for a correct answer, so
  // attempts default to unlimited there (one wrong Check would otherwise
  // finish the question with the key revealed). An explicit attempts wins.
  const questionStep = useQuestionStep()
  const attemptsMax = checkMode ? Math.max(1, attemptsProp ?? (questionStep ? Infinity : 1)) : 1
  // A question in a handed-in (past) exam stage is fully read-only, regardless
  // of submit state — folded into the gates + disabled props below.
  // Review mode (graded read-only view) locks the widget just like a handed-in
  // stage: no edits, no submit button.
  const stageLocked = useStageLocked() || reviewMode

  // Free-text auto-check: grade the typed output against `expected`. Off in
  // survey mode (surveys have no right/wrong).
  const autoCheck = !surveyMode && type === 'text' && expected != null
  const compareOpts = { ignoreCase, ignoreWhitespace }
  const maxPoints = points ?? 1
  // Slider auto-check: same idea as the text one — `expected` (a value for
  // `number`, an interval for `range`) yields a ratio that buys partial credit
  // and picks a feedback band.
  const sliderCheck = !surveyMode && (type === 'number' || type === 'range') && expected != null
  // Initialize state from saved data
  const [selected, setSelected] = useState<number[]>(initialData?.selected ?? [])
  const [textAnswer, setTextAnswer] = useState(initialData?.textAnswer ?? '')
  const [numberAnswer, setNumberAnswer] = useState(initialData?.numberAnswer ?? minValue)
  const [rangeAnswer, setRangeAnswer] = useState<{ min: number; max: number }>(
    initialData?.rangeAnswer ?? { min: minValue, max: maxValue }
  )
  const [matchAnswer, setMatchAnswer] = useState<MatchAnswer>(initialData?.matchAnswer ?? {})
  // Order: null until the student moves something (the shuffled start order
  // is not an answer). Cloze: gap index → typed text.
  const [orderAnswer, setOrderAnswer] = useState<number[] | null>(initialData?.orderAnswer ?? null)
  const [clozeAnswer, setClozeAnswer] = useState<ClozeAnswer>(initialData?.clozeAnswer ?? {})
  const [isSubmitted, setIsSubmitted] = useState(initialData?.isSubmitted ?? false)
  // Check mode: presses so far, and whether the question is finished (locked +
  // key revealed). `lastCheckedSig` is the answer that was last checked, so a
  // partial (non-final) result clears as soon as the student changes something.
  // Seeded from the stored answer on mount: the autosaved answer IS the last
  // checked one unless the student edited after checking and then reloaded —
  // in that case the partial marks show on an unchecked answer, which is
  // harmless (nothing more is revealed than the earlier check already did).
  const [attemptsUsed, setAttemptsUsed] = useState(initialData?.attempts ?? 0)
  const [checked, setChecked] = useState(initialData?.checked ?? false)
  const [lastCheckedSig, setLastCheckedSig] = useState<string | null>(null)
  // Inputs freeze once a check-mode question is finished, in addition to the
  // stage/review locks.
  const locked = stageLocked || (checkMode && checked)

  // Print view: a printout is a blank worksheet, so the card renders as if
  // unanswered — nothing selected, empty text, sliders at their initial
  // position, no marks/feedback/attempt counters. Render-only: the state and
  // the stored record are untouched (no setState, so no autosave), and leaving
  // print view shows the answer again. Not in review mode: a graded exam
  // printed from the review view is a record of that student's answers.
  const { active: printing, solutions: solutionMode } = usePrintState()
  const blank = printing && !reviewMode
  const shownSelected = blank ? [] : selected
  const shownText = blank ? '' : textAnswer
  const shownNumber = blank ? minValue : numberAnswer
  const shownRange = blank ? { min: minValue, max: maxValue } : rangeAnswer
  const shownMatch: MatchAnswer = blank ? {} : matchAnswer
  const shownCloze: ClozeAnswer = blank ? {} : clozeAnswer
  // The handlers also ignore input while blank, so touching the printed card
  // cannot overwrite the stored answer. `lockedLook`: the disabled look, off on
  // the blank card.
  const lockedLook = locked && !blank

  // initialData can change after mount: review mode swaps in the reviewed
  // student's answer (async fetch), and in a fresh browser (new device, or
  // IndexedDB wiped at hand-in) the sync engine delivers the server answer
  // after the empty local read. useState only reads its initializer once, so
  // re-sync local state. Outside review mode only while the student has not
  // changed anything since the last applied value: their input wins.
  // `appliedSigRef`: the answer fields last taken from initialData.
  const answerFieldsSig = (d: Pick<QuizData, 'selected' | 'textAnswer' | 'numberAnswer' | 'rangeAnswer' | 'matchAnswer' | 'orderAnswer' | 'clozeAnswer'> | null | undefined) =>
    JSON.stringify([
      d?.selected ?? [],
      d?.textAnswer ?? '',
      d?.numberAnswer ?? minValue,
      d?.rangeAnswer ?? { min: minValue, max: maxValue },
      d?.matchAnswer ?? {},
      d?.orderAnswer ?? null,
      d?.clozeAnswer ?? {},
    ])
  const appliedSigRef = useRef(answerFieldsSig(initialData))
  // <question-steps>: true while the state comes from stored data (mount, or
  // late data adopted below) rather than from the student acting now. Read
  // and cleared by the step report further down.
  const stepRestoredRef = useRef(true)
  useEffect(() => {
    const incoming = answerFieldsSig(initialData)
    if (!reviewMode) {
      const current = answerFieldsSig({ selected, textAnswer, numberAnswer, rangeAnswer, matchAnswer, orderAnswer: orderAnswer ?? undefined, clozeAnswer })
      if (current !== appliedSigRef.current || incoming === current) return
      // Re-seed the autosave baseline from the adopted answer instead of
      // saving it straight back (see the mount branch of the autosave effect).
      mountedRef.current = false
    }
    appliedSigRef.current = incoming
    setSelected(initialData?.selected ?? [])
    setTextAnswer(initialData?.textAnswer ?? '')
    setNumberAnswer(initialData?.numberAnswer ?? minValue)
    setRangeAnswer(initialData?.rangeAnswer ?? { min: minValue, max: maxValue })
    setMatchAnswer(initialData?.matchAnswer ?? {})
    setOrderAnswer(initialData?.orderAnswer ?? null)
    setClozeAnswer(initialData?.clozeAnswer ?? {})
    setIsSubmitted(initialData?.isSubmitted ?? false)
    setAttemptsUsed(initialData?.attempts ?? 0)
    setChecked(initialData?.checked ?? false)
    stepRestoredRef.current = true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialData, reviewMode])


  // Input handlers only mutate local state; persistence is the autosave effect
  // below. Edits are allowed any time the widget isn't frozen (handed-in stage
  // or graded review).
  const handleSelect = (index: number) => {
    if (locked || blank) return

    if (type === 'single') {
      setSelected([index])
    } else {
      setSelected(prev =>
        prev.includes(index)
          ? prev.filter(i => i !== index)
          : [...prev, index]
      )
    }
  }

  // Keyboard handling for the choice options, following the WAI-ARIA radio
  // group / checkbox patterns: Space/Enter select (single) or toggle (multiple);
  // in a radio group the arrow keys move focus to the previous/next option
  // (wrapping) and select it. When locked, arrows still move focus but nothing
  // changes. Siblings are found via the DOM (role="radio" in the same group),
  // not refs — the option list is small, so the O(n) query per keypress is fine.
  const optionIdBase = useId()
  const handleOptionKeyDown = (e: React.KeyboardEvent<HTMLDivElement>, index: number) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      handleSelect(index)
      return
    }
    if (type !== 'single') return
    const delta =
      e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1
        : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1
          : 0
    if (!delta) return
    e.preventDefault()
    const radios = Array.from(
      e.currentTarget.parentElement?.querySelectorAll<HTMLElement>(':scope > [role="radio"]') ?? []
    )
    if (radios.length === 0) return
    const next = (index + delta + radios.length) % radios.length
    radios[next]?.focus()
    handleSelect(next)
  }

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (locked || blank) return
    setTextAnswer(e.target.value)
  }

  const handleNumberChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (locked || blank) return
    setNumberAnswer(Number(e.target.value))
  }

  const handleRangeMinChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (locked || blank) return
    const newMin = Number(e.target.value)
    setRangeAnswer(prev => ({
      min: Math.min(newMin, prev.max),
      max: prev.max
    }))
  }

  const handleRangeMaxChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (locked || blank) return
    const newMax = Number(e.target.value)
    setRangeAnswer(prev => ({
      min: prev.min,
      max: Math.max(newMax, prev.min)
    }))
  }

  const handleMatchChange = (row: number, target: string) => {
    if (locked || blank) return
    setMatchAnswer((prev) => {
      const next = { ...prev }
      if (target) next[String(row)] = target
      else delete next[String(row)]
      return next
    })
  }

  const handleClozeChange = (gap: number, text: string) => {
    if (locked || blank) return
    setClozeAnswer((prev) => {
      const next = { ...prev }
      if (text !== '') next[String(gap)] = text
      else delete next[String(gap)]
      return next
    })
  }

  // Matching question: rows/targets from the <answer match> children and the
  // live result against the key. Null result in surveys (no right/wrong) or
  // when the question has no rows.
  const matchInfo = type === 'match' ? extractMatchInfo(children) : null
  const matchRows = matchInfo?.rows ?? []
  const matchRes =
    type === 'match' && !surveyMode && matchRows.length > 0
      ? matchResult(matchAnswer, matchRows.map((r) => r.match))
      : null
  const matchAnswered = type === 'match' ? answeredRowCount(matchAnswer) : 0
  // Display order of the targets: shuffled, seeded with question + user so it
  // is stable across reloads but differs between students. In grade mode the
  // graded student's id, so the teacher sees that student's order. While the
  // session loads the user part is unknown; the board stays invisible then
  // instead of visibly reordering once it arrives.
  const { review: gradeReview, studentId: reviewStudentId } = useComponentReview(componentId ?? '')
  const { data: session, status: sessionStatus } = useSession()
  const shuffleUser = reviewStudentId ?? session?.user?.id ?? ''
  const shownTargets = matchInfo
    ? shuffleTargets(matchInfo.targets, `${shuffleSeed ?? ''}:${shuffleUser}`)
    : []

  // Ordering question: items in authored order; the student's order, or the
  // seeded shuffle (same seed as the match targets) while untouched.
  const orderItems = type === 'order' ? extractOrderItems(children) : []
  const displayedOrder =
    type === 'order'
      ? orderAnswer && !blank
        ? normalizeOrder(orderAnswer, orderItems.length)
        : initialOrder(orderItems.length, `${shuffleSeed ?? ''}:${shuffleUser}`)
      : []
  const orderRes = type === 'order' && !surveyMode && orderItems.length > 0 ? orderResult(orderAnswer, orderItems.length) : null
  const handleOrderMove = (from: number, to: number) => {
    if (locked || blank) return
    setOrderAnswer(moveItem(displayedOrder, from, to))
  }

  // Cloze: key from the data-cloze attribute; result per gap.
  const clozeGaps = type === 'cloze' ? clozeKey ?? [] : []
  const clozeRes = type === 'cloze' && !surveyMode && clozeGaps.length > 0 ? clozeResult(clozeAnswer, clozeGaps, compareOpts) : null
  const clozeFilled = type === 'cloze' ? filledGapCount(clozeAnswer) : 0

  const isEmptyAnswer =
    ((type === 'single' || type === 'multiple') && selected.length === 0) ||
    (type === 'text' && !textAnswer.trim()) ||
    (type === 'number' && numberAnswer === undefined) ||
    (type === 'range' && rangeAnswer === undefined) ||
    (type === 'match' && matchAnswered === 0) ||
    (type === 'order' && orderAnswer === null) ||
    (type === 'cloze' && clozeFilled === 0)
  // Check is only offered once every row has a target (every gap is filled),
  // so a stray click does not burn an attempt on a half-filled answer.
  // Autosave still runs on any non-empty answer.
  const checkBlocked =
    isEmptyAnswer ||
    (type === 'match' && matchAnswered < matchRows.length) ||
    (type === 'cloze' && clozeFilled < clozeGaps.length)

  // Slider auto-check: how close is the current answer to the author's target?
  // 1 = spot on, 0 = nothing to award. Null when the author set no `expected`,
  // which is the old behaviour (teacher grades the slider by hand).
  const sliderRatio = !sliderCheck
    ? null
    : type === 'number'
      ? (() => {
          const target = parseExpectedNumber(expected as string)
          if (target == null) return null
          return numberRatio(numberAnswer, {
            expected: target,
            tolerance: tolerance ?? Math.abs(step) / 2,
            window: window_ ?? defaultWindow(minValue, maxValue),
          })
        })()
      : (() => {
          const target = parseExpectedRange(expected as string)
          if (target == null) return null
          return rangeRatio(rangeAnswer, target)
        })()

  // Assemble a QuizData record from current widget state. Lifted out of the old
  // handleSubmit so autosave and the dedup baseline share one shape. The
  // text/choice auto-scores computed here are for LIVE teacher preview only —
  // authoritative grading re-derives them on the teacher's device (see
  // score-component.ts / exam-review-context). Choice indices are dense
  // element-only positions (0,1,2,…) — see extractOptionsInfo.
  const buildQuizData = (submitted: boolean): QuizData => {
    let textFields: Partial<QuizData> = {}
    if (type === 'text') {
      textFields = { textAnswer }
      if (autoCheck) {
        const r = compareOutput(textAnswer, expected as string, compareOpts)
        textFields.textRatio = r.ratio
        textFields.textScore = scoreFromRatio(r.ratio, maxPoints)
      }
    }

    let choiceFields: Partial<QuizData> = {}
    if ((type === 'single' || type === 'multiple') && !surveyMode) {
      const { correctIndices } = extractOptionsInfo(children, type)
      if (correctIndices.length > 0) {
        const sel = [...selected].sort((a, b) => a - b)
        const cor = [...correctIndices].sort((a, b) => a - b)
        const exact = sel.length === cor.length && sel.every((v, i) => v === cor[i])
        choiceFields.choiceScore = exact ? maxPoints : 0
      }
    }

    let sliderFields: Partial<QuizData> = {}
    if (sliderCheck && sliderRatio != null) {
      sliderFields = { sliderRatio, sliderScore: scoreFromRatio(sliderRatio, maxPoints) }
    }

    let matchFields: Partial<QuizData> = {}
    if (type === 'match') {
      matchFields = { matchAnswer }
      if (matchRes) {
        matchFields.matchRatio = matchRes.ratio
        matchFields.matchScore = scoreFromRatio(matchRes.ratio, maxPoints)
      }
    }

    let orderFields: Partial<QuizData> = {}
    if (type === 'order' && orderAnswer) {
      orderFields = { orderAnswer }
      if (orderRes) {
        orderFields.orderRatio = orderRes.ratio
        orderFields.orderScore = scoreFromRatio(orderRes.ratio, maxPoints)
      }
    }

    let clozeFields: Partial<QuizData> = {}
    if (type === 'cloze') {
      clozeFields = { clozeAnswer }
      if (clozeRes) {
        clozeFields.clozeRatio = clozeRes.ratio
        clozeFields.clozeScore = scoreFromRatio(clozeRes.ratio, maxPoints)
      }
    }

    return {
      isSubmitted: submitted,
      ...(checkMode ? { attempts: attemptsUsed, checked, solved: checked && currentCorrect !== false } : {}),
      // <lock> reads `solved` (src/lib/locks.ts). Instant feedback: the saved
      // answer is the result. Check mode sets it on Check (handleCheck).
      ...(mode === 'instant' && submitted ? { solved: currentCorrect !== false } : {}),
      ...(type === 'single' || type === 'multiple' ? { selected } : {}),
      ...choiceFields,
      ...textFields,
      ...sliderFields,
      ...matchFields,
      ...orderFields,
      ...clozeFields,
      ...(type === 'number' ? { numberAnswer } : {}),
      ...(type === 'range' ? { rangeAnswer } : {})
    }
  }

  // Autosave-on-change. Commits the current answer (deduped by content) to
  // IndexedDB and syncs it. The 400ms debounce below already coalesces typing
  // and slider drags into one commit, so we sync `immediate: true` (like the
  // old Submit did) — the sync engine's debounced path drops items when a sync
  // is already in flight, which would silently strand answers until hand-in.
  // Skipped while reviewing/locked or empty.
  const lastSavedSigRef = useRef<string | null>(null)
  const mountedRef = useRef(false)
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // "Saving…" indicator. `saveState` covers the debounce window and the local
  // IndexedDB write; 'queued' then waits for the sync engine to drain. The
  // engine status is global, so a queued save shows "Saving…" until *all*
  // pending items are pushed (not just this question's) — slightly
  // pessimistic, never claims "Saved" too early. Offline: stays queued and
  // shows "Saved on this device" instead of spinning forever.
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'queued'>('idle')
  const syncStatus = useOptionalSyncStatus()
  const syncBusy = !!syncStatus && (syncStatus.pending > 0 || syncStatus.syncing)
  const online = syncStatus?.online ?? true
  useEffect(() => {
    if (saveState === 'queued' && !syncBusy && online) setSaveState('idle')
  }, [saveState, syncBusy, online])

  const commitAutosave = () => {
    // Match/cloze: removing the last connection (emptying the last gap) must persist too, or the old
    // connections come back on reload. Saved as an unsubmitted empty answer.
    const clearedMatch = (type === 'match' || type === 'cloze') && isEmptyAnswer && lastSavedSigRef.current !== null
    if (reviewMode || locked || (isEmptyAnswer && !clearedMatch)) return
    const data = buildQuizData(!clearedMatch)
    const sig = JSON.stringify(data)
    if (sig === lastSavedSigRef.current) {
      setSaveState(prev => (prev === 'saving' ? 'idle' : prev))
      return
    }
    lastSavedSigRef.current = sig
    if (!isSubmitted && !clearedMatch) setIsSubmitted(true)
    setSaveState('saving')
    updateData(data, { immediate: true }).then(
      () => setSaveState('queued'),
      () => setSaveState('idle'),
    )
    // Snapshot text answers (exam pages only) so the teacher gets an answer
    // history. Deduped by the signature check above. Survey passes no callback.
    if (type === 'text' && isExamPage) onAutosaveCheckpoint?.(data)
    if (!checkMode) reportForLeaderboard(data)
  }

  useEffect(() => {
    // First run = mount: seed the dedup baseline from hydrated data (so an
    // unchanged returning answer doesn't re-save) and never save on mount.
    if (!mountedRef.current) {
      mountedRef.current = true
      lastSavedSigRef.current =
        reviewMode || stageLocked || isEmptyAnswer ? null : JSON.stringify(buildQuizData(true))
      return
    }
    const delay = type === 'text' || type === 'cloze' ? AUTOSAVE_TEXT_MS : AUTOSAVE_DISCRETE_MS
    if (isSubmitted && !reviewMode && !stageLocked) setSaveState('saving')
    const t = setTimeout(commitAutosave, delay)
    autosaveTimerRef.current = t
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, textAnswer, numberAnswer, rangeAnswer, matchAnswer, orderAnswer, clozeAnswer, reviewMode, stageLocked])

  // Live auto-check result for the text feedback panel (recomputed from the
  // current answer; matches the persisted score when the answer is unedited).
  const textResult = autoCheck ? compareOutput(textAnswer, expected as string, compareOpts) : null

  // Returned/graded exam: once the teacher set points by hand, the auto-check
  // score below is no longer the result. Keep the box (the diff is still useful)
  // but say it was overridden instead of showing its stale points; the grade
  // badge underneath shows the teacher's points.
  const autoCheckOverridden = mode === 'review' && gradeReview?.overridden === true
  // With an override, the card's colour and Correct/Partially/Incorrect label
  // follow the teacher's points (0 = incorrect, full = correct, else partial),
  // not the stale auto-check result. null = no override, use the auto-check.
  const overrideRatio =
    autoCheckOverridden && gradeReview
      ? (gradeReview.max > 0 ? gradeReview.earned / gradeReview.max : 0)
      : null
  // "Partially correct" only when the shown percentage is above 0 — a result
  // that rounds to 0% reads "Incorrect".
  const textExact = overrideRatio != null ? overrideRatio >= 1 : !!textResult?.exact
  const textPartial = overrideRatio != null
    ? overrideRatio > 0 && overrideRatio < 1
    : textResult != null && Math.round(textResult.ratio * 100) > 0
  const sliderVerdict = overrideRatio ?? sliderRatio ?? 0

  // The author's target, formatted for the reveal line in the slider panel.
  const sliderTarget: string | null = !sliderCheck
    ? null
    : type === 'number'
      ? (() => { const t = parseExpectedNumber(expected as string); return t == null ? null : String(t) })()
      : (() => { const t = parseExpectedRange(expected as string); return t == null ? null : `${t.min} – ${t.max}` })()

  // Slider feedback: the band whose threshold the current ratio clears.
  const sliderBand =
    sliderRatio == null
      ? null
      : extractFeedbackBands(children).find((band) => sliderRatio >= band.from) ?? null

  // The question prompt written inside the tag. rehypeMarkdownChildren re-parses
  // it and wraps it in <question-prompt>, so it arrives as markdown (math, bold,
  // links) rather than literal text. Plain strings are the fallback for content
  // that never went through that plugin. Empty when the author put the question
  // text in surrounding markdown instead.
  const prompt = extractPrompt(children)

  // Signature of the current answer, for "did the student change anything
  // since the last Check?".
  const answerSig = JSON.stringify(
    type === 'single' || type === 'multiple'
      ? [...selected].sort((a, b) => a - b)
      : type === 'text'
        ? textAnswer
        : type === 'number'
          ? numberAnswer
          : type === 'match'
            ? Object.entries(matchAnswer).sort(([a], [b]) => Number(a) - Number(b))
            : type === 'cloze'
              ? Object.entries(clozeAnswer).sort(([a], [b]) => Number(a) - Number(b))
              : type === 'order'
                ? orderAnswer
                : rangeAnswer
  )

  // Is the current answer correct? null = nothing to grade against (choice
  // question without a `correct` answer, text/slider without `expected`); a
  // Check then just locks the question. Choice = exact set match; text = exact
  // output; slider = inside the tolerance.
  const currentCorrect: boolean | null = (() => {
    if (type === 'single' || type === 'multiple') {
      const { correctIndices } = extractOptionsInfo(children, type)
      if (correctIndices.length === 0) return null
      const sel = [...selected].sort((a, b) => a - b)
      const cor = [...correctIndices].sort((a, b) => a - b)
      return sel.length === cor.length && sel.every((v, i) => v === cor[i])
    }
    if (type === 'text') return textResult ? textResult.exact : null
    if (type === 'match') return matchRes ? matchRes.ratio >= 1 : null
    if (type === 'order') return orderRes ? orderRes.ratio >= 1 : null
    if (type === 'cloze') return clozeRes ? clozeRes.ratio >= 1 : null
    return sliderRatio == null ? null : sliderRatio >= 1
  })()

  // <question-steps>: report to the wrapper whether this question is done, from
  // the same state that survives a reload (checked / isSubmitted + the answer),
  // so step progress needs no storage of its own. Keyed by componentId so a
  // remount reports under the same key. `fresh`: done because of an action in
  // this visit, not restored (the wrapper keeps such a step visible in hide mode).
  const stepDone = questionStepDone(mode, { checked, isSubmitted, correct: currentCorrect })
  const stepKey = componentId ?? optionIdBase
  // Fresh = a false→true transition not caused by adopting stored data. The
  // last-reported value (not a mount flag) makes this safe under StrictMode's
  // double effect run. Known limit: late stored data that does not change
  // stepDone leaves the restored flag set until the next transition, so the
  // student's own solve right after counts as restored (the step just hides).
  const stepLastDoneRef = useRef<boolean | null>(null)
  useEffect(() => {
    const fresh = stepDone && stepLastDoneRef.current === false && !stepRestoredRef.current
    if (stepLastDoneRef.current !== stepDone) {
      stepRestoredRef.current = false
      stepLastDoneRef.current = stepDone
    }
    questionStep?.report(stepKey, stepDone, fresh)
  }, [questionStep, stepKey, stepDone])

  // Check mode: the student pressed Check. Count the attempt, finish the
  // question when the answer is correct, ungradable, or this was the last
  // attempt; otherwise show a partial result and let them try again. Persisted
  // immediately (not through the debounced autosave) so a reload right after
  // the click can't lose the lock.
  const reportForLeaderboard = (data: QuizData) => {
    const earned = data.choiceScore ?? data.textScore ?? data.sliderScore ?? data.matchScore ?? data.orderScore ?? data.clozeScore
    if (points != null && earned != null && componentId && !isExamPage) reportScore({ componentId, earned })
  }

  const handleCheck = () => {
    if (!checkMode || locked || checkBlocked) return
    // A pending autosave closes over the unchecked state and would overwrite
    // the record saved below, reopening the question after a reload.
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current)
    const used = attemptsUsed + 1
    const final = currentCorrect !== false || used >= attemptsMax
    setAttemptsUsed(used)
    setChecked(final)
    setLastCheckedSig(answerSig)
    if (!isSubmitted) setIsSubmitted(true)
    const data: QuizData = { ...buildQuizData(true), attempts: used, checked: final, solved: final && currentCorrect !== false }
    lastSavedSigRef.current = JSON.stringify(data)
    void updateData(data, { immediate: true })
    if (final) reportForLeaderboard(data)
  }

  // What the student may see right now.
  //   revealed — the full key: correct answers marked, expected-output diff.
  //   partial  — only their own selections marked right/wrong (plus the
  //              per-answer feedback text); the key itself stays hidden so the
  //              remaining attempts mean something.
  const partialReveal =
    checkMode && !checked && attemptsUsed > 0 && (lastCheckedSig === null || lastCheckedSig === answerSig)
  const revealed =
    !blank && (mode === 'review' || (mode === 'instant' && isSubmitted) || (checkMode && checked))
  const showResult = revealed || (!blank && partialReveal)
  const attemptsLeft = attemptsMax - attemptsUsed

  // Shared by both slider types: the graded hint under the track. Same gating as
  // every other kind of feedback — only after an answer exists and only when the
  // author opted in (or in the graded review view).
  const sliderPanel =
    sliderRatio == null || !showResult ? null : (
      <div
        className={cn(
          'rounded-lg border p-3 text-sm',
          sliderVerdict >= 1
            ? 'border-green-500/40 bg-green-500/10'
            : sliderVerdict > 0
              ? 'border-amber-500/40 bg-amber-500/10'
              : 'border-red-500/40 bg-red-500/10'
        )}
      >
        <div className="flex items-center gap-1.5 font-medium">
          {sliderVerdict >= 1 ? (
            <>
              <Check className="w-4 h-4 text-green-500" />
              <span className="text-green-600 dark:text-green-400">Correct</span>
            </>
          ) : (
            <>
              <X className={cn('w-4 h-4', sliderVerdict > 0 ? 'text-amber-500' : 'text-red-500')} />
              <span
                className={
                  sliderVerdict > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-red-600 dark:text-red-400'
                }
              >
                {sliderVerdict > 0 ? 'Partially correct' : 'Incorrect'}
              </span>
            </>
          )}
          <span className="ml-auto tabular-nums text-muted-foreground">
            {autoCheckOverridden
              ? 'Auto-check · overridden by teacher'
              : `${scoreFromRatio(sliderRatio, maxPoints)} / ${maxPoints} pts · ${Math.round(sliderRatio * 100)}%`}
          </span>
        </div>
        {sliderBand && <div className="mt-2">{sliderBand.feedback}</div>}
        {/* The key, once the question is finished (attempts used up, or the
            graded review) and the answer was not correct. Hidden on partial
            results so remaining attempts still mean something. */}
        {revealed && sliderRatio < 1 && sliderTarget && (
          <div className="mt-2 text-sm">
            Correct answer: <span className="font-semibold">{sliderTarget}</span>
          </div>
        )}
      </div>
    )

  // Cloze: the text the gaps live in. Normally the <question-prompt> wrapper;
  // without one (content compiled outside rehypeMarkdownChildren) every
  // non-answer child.
  const clozeBody: ReactNode =
    type !== 'cloze'
      ? null
      : (prompt ?? Children.toArray(children).filter((c) => !(isValidElement(c) && c.type === 'answer')))
  const clozeContext: ClozeContextValue = {
    key: clozeGaps,
    value: (gap) => shownCloze[String(gap)] ?? '',
    onChange: handleClozeChange,
    onBlur: commitAutosave,
    disabled: locked || blank,
    lockedLook,
    result: (gap) => {
      if (!showResult || !clozeRes) return undefined
      const r = clozeRes.gaps[gap]
      // Like match rows: a blank gap counts as wrong once the key is out
      // (not in instant mode, where the answer is still being worked on).
      if (r === null) return revealed && mode !== 'instant' ? null : undefined
      return r
    },
    revealKey: revealed,
    idBase: optionIdBase,
  }

  // Print view: the answer key goes to the solutions at the end when feedback
  // would reveal it online (not with feedback="none", exams or surveys), always
  // in solution mode 'all' (except surveys), never in 'none'. The key renders
  // the answers' own nodes, so math and formatting survive.
  const printRef = useRef<HTMLDivElement>(null)
  const printKey: ReactNode = (() => {
    if (type === 'single' || type === 'multiple') {
      const correct = Children.toArray(children).filter(isAnswerElement).filter((el) => isCorrect(el.props))
      if (correct.length === 0) return null
      return (
        <ul className="m-0">
          {correct.map((el, i) => <li key={i} className="my-0">{splitAnswerContent(el.props).label}</li>)}
        </ul>
      )
    }
    if (type === 'text') return expected != null ? String(expected) : null
    if (type === 'match') {
      if (matchRows.length === 0) return null
      return (
        <ul className="m-0">
          {matchRows.map((r, i) => <li key={i} className="my-0">{r.label} → {r.match}</li>)}
        </ul>
      )
    }
    if (type === 'order') {
      if (orderItems.length === 0) return null
      return (
        <ol className="m-0">
          {orderItems.map((item, i) => <li key={i} className="my-0">{item.label}</li>)}
        </ol>
      )
    }
    if (type === 'cloze') {
      if (clozeGaps.length === 0) return null
      return (
        <ol className="m-0">
          {clozeGaps.map((accepted, i) => <li key={i} className="my-0">{accepted.join(' / ')}</li>)}
        </ol>
      )
    }
    return sliderTarget ?? null
  })()
  const keyVisible = mode === 'check' || mode === 'instant' || mode === 'review'
  const keyInPrint = solutionMode === 'all' ? !surveyMode : solutionMode === 'online' && keyVisible
  const printN = useRegisterSolution(
    printing && printKey != null && keyInPrint,
    printRef,
    printKey != null ? <div className="font-medium">{printKey}</div> : null,
    undefined,
    prompt ?? 'Question',
  )
  // Rows that only make sense online (Check button, "Saved") stay in the
  // layout but invisible while printing, so the card keeps its online height
  // and strokes below it stay on their text.
  const printInvisible = printing ? 'invisible' : ''
  // The blank card is usually shorter than the answered one online (no
  // feedback panels). Record the online height and mark the printed card with
  // it, so strokes anchored below move by the difference (stroke-shift.ts),
  // as PrintFallback does. Opened directly with ?print the card never laid out
  // online, so that correction is missing there.
  const [onlineHeight, setOnlineHeight] = useState<number | null>(null)
  useEffect(() => {
    const el = printRef.current
    if (printing || !el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setOnlineHeight(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [printing])

  return (
    <div ref={printRef} className="relative space-y-4 border rounded-lg p-4 shadow-xs bg-card my-4" data-source-line-start={sourceLineStart} data-source-line-end={sourceLineEnd} data-print-online-height={printing && onlineHeight != null ? onlineHeight : undefined}>
      {/* Absolute in the bottom padding: adds no height (see printInvisible).
          First child: space-y-* margins key on the last child. */}
      {printing && printN != null && (
        <div className="absolute bottom-0.5 right-4 m-0! text-xs text-green-700">{printN} <span className="text-muted-foreground">(at the end)</span></div>
      )}
      {/* Single/Multiple Choice */}
      {(type === 'single' || type === 'multiple') && (
        <div className="space-y-2">
          {prompt && <div id={`${optionIdBase}-prompt`} className={PROMPT_CLASS}>{prompt}</div>}
          <div
            role={type === 'single' ? 'radiogroup' : 'group'}
            aria-labelledby={prompt ? `${optionIdBase}-prompt` : undefined}
            className="space-y-2"
          >
          {/* Filter to <answer> children first so `index` is the dense 0..N-1
              option position that matches extractOptionsInfo / stored
              `selected`. Skips the prompt element and inter-answer whitespace. */}
          {Children.toArray(children)
            .filter(isAnswerElement)
            .map((element, index) => {
            const optionProps = element.props
            const { label, feedback } = splitAnswerContent(optionProps)
            const isSelected = shownSelected.includes(index)
            const optionIsCorrect = isCorrect(optionProps)

            return (
              <div
                key={index}
                role={type === 'single' ? 'radio' : 'checkbox'}
                aria-checked={isSelected}
                aria-disabled={locked || undefined}
                aria-labelledby={`${optionIdBase}-opt-${index}`}
                // Roving tabindex for the radio group: only the selected option
                // (or the first, if none) is in the tab order. Checkboxes: all.
                tabIndex={type === 'single' ? (index === (shownSelected[0] ?? 0) ? 0 : -1) : 0}
                onClick={() => handleSelect(index)}
                onKeyDown={(e) => handleOptionKeyDown(e, index)}
                className={cn(
                  'p-4 border rounded-lg transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                  lockedLook ? 'cursor-default' : 'cursor-pointer hover:bg-accent/50',
                  isSelected && !showResult && 'border-primary bg-primary/5',
                  showResult && isSelected && optionIsCorrect && 'border-green-600 dark:border-green-500 bg-green-500/10',
                  showResult && isSelected && !optionIsCorrect && 'border-red-600 dark:border-red-500 bg-red-500/10',
                  // The unselected correct answer is part of the key: full reveal only.
                  revealed && !isSelected && optionIsCorrect && 'border-green-600/50 dark:border-green-500/50'
                )}
              >
                <div className="flex items-start gap-3">
                  {/* Radio/Checkbox indicator */}
                  <div className="mt-0.5">
                    {type === 'single' ? (
                      <div className={cn(
                        'w-4 h-4 rounded-full border-2 flex items-center justify-center',
                        isSelected ? 'border-primary' : 'border-muted-foreground/40'
                      )}>
                        {isSelected && <div className="w-2 h-2 rounded-full bg-primary" />}
                      </div>
                    ) : (
                      <div className={cn(
                        'w-4 h-4 rounded border-2 flex items-center justify-center',
                        isSelected ? 'border-primary bg-primary' : 'border-muted-foreground/40'
                      )}>
                        {isSelected && <Check className="w-3 h-3 text-primary-foreground" />}
                      </div>
                    )}
                  </div>

                  {/* Option content */}
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      {/* Wrap: a multi-node label (text + <code>/<strong>) would otherwise become separate flex items and wrap into columns */}
                      <div id={`${optionIdBase}-opt-${index}`} className="min-w-0">{label}</div>
                      {showResult && isSelected && (
                        optionIsCorrect
                          ? <Check className="w-4 h-4 text-green-600 dark:text-green-400" />
                          : <X className="w-4 h-4 text-red-600 dark:text-red-400" />
                      )}
                    </div>

                    {/* Feedback: own selections after a check; with the full key
                        (revealed) also the unselected options, so a "why not" written
                        for a wrong option is read even by those who left it out. */}
                    {showResult && feedback && isSelected && (
                      <div className="mt-2 p-2 rounded text-sm bg-muted/50">
                        <span className={optionIsCorrect ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}>
                          {optionIsCorrect ? '✓ ' : '✗ '}
                        </span>
                        {feedback}
                      </div>
                    )}
                    {revealed && feedback && !isSelected && (
                      <div className="mt-2 p-2 rounded text-sm bg-muted/30 text-muted-foreground">
                        {feedback}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
          </div>
        </div>
      )}

      {/* Text Question */}
      {type === 'text' && (
        <div className="space-y-2">
          {/* Prompt above the textarea — reads as a question label */}
          <div className={PROMPT_CLASS}>
            {prompt}
          </div>
          <textarea
            value={shownText}
            onChange={handleTextChange}
            onBlur={commitAutosave}
            disabled={locked}
            className={cn(
              'w-full p-3 border rounded-lg min-h-[120px] bg-background resize-y',
              lockedLook && 'opacity-70 cursor-not-allowed'
            )}
            placeholder="Enter your answer..."
          />

          {/* Auto-check feedback: partial-credit score + a line diff showing
              where the prediction differs from the expected output. */}
          {autoCheck && showResult && textResult && (
            <div
              className={cn(
                'rounded-lg border p-3 text-sm',
                textExact
                  ? 'border-green-500/40 bg-green-500/10'
                  : textPartial
                    ? 'border-amber-500/40 bg-amber-500/10'
                    : 'border-red-500/40 bg-red-500/10'
              )}
            >
              <div className="flex items-center gap-1.5 font-medium">
                {textExact ? (
                  <>
                    <Check className="w-4 h-4 text-green-500" />
                    <span className="text-green-600 dark:text-green-400">Correct</span>
                  </>
                ) : (
                  <>
                    <X className={cn('w-4 h-4', textPartial ? 'text-amber-500' : 'text-red-500')} />
                    <span
                      className={
                        textPartial
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-red-600 dark:text-red-400'
                      }
                    >
                      {textPartial ? 'Partially correct' : 'Incorrect'}
                    </span>
                  </>
                )}
                <span className="ml-auto tabular-nums text-muted-foreground">
                  {autoCheckOverridden
                    ? 'Auto-check · overridden by teacher'
                    : `${scoreFromRatio(textResult.ratio, maxPoints)} / ${maxPoints} pts · ${Math.round(textResult.ratio * 100)}%`}
                </span>
              </div>
              {/* The diff prints the expected output, i.e. the key: full reveal only. */}
              {!textResult.exact && revealed && (
                <div className="mt-2 overflow-x-auto rounded bg-background/60 p-2 font-mono text-xs leading-relaxed whitespace-pre">
                  {textResult.diff.map((row, i) => (
                    <div
                      key={i}
                      className={cn(
                        row.type === 'expected' && 'bg-green-500/10 text-green-700 dark:text-green-400',
                        row.type === 'student' && 'bg-red-500/10 text-red-700 line-through dark:text-red-400',
                        row.type === 'equal' && 'text-muted-foreground'
                      )}
                    >
                      <span className="select-none opacity-60">
                        {row.type === 'expected' ? '+ ' : row.type === 'student' ? '− ' : '  '}
                      </span>
                      {row.value || ' '}
                    </div>
                  ))}
                  <div className="mt-1.5 select-none text-[10px] text-muted-foreground">
                    <span className="text-green-700 dark:text-green-400">+ expected</span>
                    {'   '}
                    <span className="text-red-700 dark:text-red-400">&minus; your answer</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Number/Slider Question */}
      {type === 'number' && (
        <div className="space-y-4">
          {/* Prompt above the track — a question you read after answering it
              reads backwards. */}
          {prompt && <div className={PROMPT_CLASS}>{prompt}</div>}
          <div className="flex flex-col gap-2">
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>{minValue}</span>
              <span>{maxValue}</span>
            </div>
            <input
              type="range"
              min={minValue}
              max={maxValue}
              step={step}
              value={shownNumber}
              onChange={handleNumberChange}
              disabled={locked}
              className={cn(
                'w-full',
                lockedLook && 'opacity-70 cursor-not-allowed'
              )}
            />
            {/* Optional end labels — sit directly under the track, one at
                each extreme. */}
            {(minLabel || maxLabel) && (
              <div className="flex justify-between gap-4 text-xs text-muted-foreground">
                <span className="text-left">{minLabel}</span>
                <span className="text-right">{maxLabel}</span>
              </div>
            )}
            {/* Current value beneath the track, in the button colour, so a
                fresh slider does not read as a pre-filled "0" above it. */}
            <div className="text-center text-sm font-semibold text-primary">
              Your answer: {blank ? PRINT_BLANK : shownNumber}
            </div>
          </div>
          {sliderPanel}
        </div>
      )}

      {/* Range Slider Question */}
      {type === 'range' && (
        <div className="space-y-4">
          {prompt && <div className={PROMPT_CLASS}>{prompt}</div>}
          <div className="flex flex-col gap-2">
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>{minValue}</span>
              <span>{maxValue}</span>
            </div>
            {/* Dual range slider track - touch compatible via clip-path */}
            <div className="relative h-8 touch-none">
              {/* Background track */}
              <div className="absolute top-1/2 left-0 right-0 h-2 -translate-y-1/2 bg-muted rounded-full" />
              {/* Selected range highlight */}
              <div
                className="absolute top-1/2 h-2 -translate-y-1/2 bg-primary rounded-full pointer-events-none"
                style={{
                  left: `${((shownRange.min - minValue) / (maxValue - minValue)) * 100}%`,
                  right: `${100 - ((shownRange.max - minValue) / (maxValue - minValue)) * 100}%`
                }}
              />
              {/* Min slider - clipped to left half (up to midpoint between thumbs) */}
              <input
                type="range"
                min={minValue}
                max={maxValue}
                step={step}
                value={shownRange.min}
                onChange={handleRangeMinChange}
                disabled={locked}
                className={cn(
                  'absolute inset-0 w-full h-full appearance-none bg-transparent cursor-pointer',
                  '[&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:h-5',
                  '[&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary',
                  '[&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-background',
                  '[&::-webkit-slider-thumb]:shadow-md [&::-webkit-slider-thumb]:cursor-pointer',
                  '[&::-moz-range-thumb]:appearance-none [&::-moz-range-thumb]:w-5 [&::-moz-range-thumb]:h-5',
                  '[&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-primary',
                  '[&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-background',
                  '[&::-moz-range-thumb]:shadow-md [&::-moz-range-thumb]:cursor-pointer [&::-moz-range-thumb]:border-0',
                  '[&::-moz-range-track]:bg-transparent',
                  lockedLook && 'opacity-70 cursor-not-allowed'
                )}
                style={{
                  clipPath: `inset(0 ${100 - ((shownRange.min + shownRange.max) / 2 - minValue) / (maxValue - minValue) * 100}% 0 0)`
                }}
              />
              {/* Max slider - clipped to right half (from midpoint between thumbs) */}
              <input
                type="range"
                min={minValue}
                max={maxValue}
                step={step}
                value={shownRange.max}
                onChange={handleRangeMaxChange}
                disabled={locked}
                className={cn(
                  'absolute inset-0 w-full h-full appearance-none bg-transparent cursor-pointer',
                  '[&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:h-5',
                  '[&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary',
                  '[&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-background',
                  '[&::-webkit-slider-thumb]:shadow-md [&::-webkit-slider-thumb]:cursor-pointer',
                  '[&::-moz-range-thumb]:appearance-none [&::-moz-range-thumb]:w-5 [&::-moz-range-thumb]:h-5',
                  '[&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-primary',
                  '[&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-background',
                  '[&::-moz-range-thumb]:shadow-md [&::-moz-range-thumb]:cursor-pointer [&::-moz-range-thumb]:border-0',
                  '[&::-moz-range-track]:bg-transparent',
                  lockedLook && 'opacity-70 cursor-not-allowed'
                )}
                style={{
                  clipPath: `inset(0 0 0 ${((shownRange.min + shownRange.max) / 2 - minValue) / (maxValue - minValue) * 100}%)`
                }}
              />
            </div>
            <div className="text-center text-sm font-semibold text-primary">
              Your answer: {blank ? <>{PRINT_BLANK} – {PRINT_BLANK}</> : <>{shownRange.min} – {shownRange.max}</>}
            </div>
          </div>
          {sliderPanel}
        </div>
      )}

      {/* Matching question: rows (left) connected to shuffled targets (right)
          on a two-column board with drawn lines (match-board.tsx). Feedback:
          rows/lines coloured, on full reveal the key as a dashed line plus
          "Correct match" text. */}
      {type === 'match' && (
        <div className="space-y-3">
          {prompt && <div id={`${optionIdBase}-prompt`} className={PROMPT_CLASS}>{prompt}</div>}
          <div className={cn(sessionStatus === 'loading' && 'invisible')}>
            <MatchBoard
              idBase={optionIdBase}
              labelledBy={prompt ? `${optionIdBase}-prompt` : undefined}
              targets={shownTargets}
              answer={shownMatch}
              disabled={locked || blank}
              onConnect={handleMatchChange}
              onDisconnect={(row) => handleMatchChange(row, '')}
              rows={matchRows.map((row, index) => {
                const rowResult = showResult && matchRes ? matchRes.rows[index] : undefined
                // A blank row counts as wrong once the key is out (not in
                // instant mode, where a half-filled answer is still being
                // worked on). Partial results only mark answered rows.
                const keyShown =
                  revealed && !!matchRes && (rowResult === false || (rowResult === null && mode !== 'instant'))
                const result =
                  rowResult === null ? (revealed && mode !== 'instant' ? null : undefined) : rowResult
                return {
                  label: row.label,
                  result,
                  keyTarget: keyShown ? row.match : undefined,
                  extra: (
                    <>
                      {keyShown && (
                        <div className="mt-1.5 text-xs sm:text-sm">
                          Correct match: <span className="font-semibold">{row.match}</span>
                        </div>
                      )}
                      {/* Row feedback: once that row was answered and checked,
                          or on full reveal. */}
                      {showResult && matchRes && row.feedback && (rowResult != null || revealed) && (
                        <div className="mt-1.5 rounded bg-muted/50 p-1.5 text-xs sm:text-sm">{row.feedback}</div>
                      )}
                    </>
                  ),
                }
              })}
            />
          </div>
          {showResult && matchRes && (
            <div
              className={cn(
                'flex items-center gap-1.5 rounded-lg border p-3 text-sm font-medium',
                (overrideRatio ?? matchRes.ratio) >= 1
                  ? 'border-green-500/40 bg-green-500/10 text-green-600 dark:text-green-400'
                  : (overrideRatio != null ? overrideRatio > 0 : matchRes.correct > 0)
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                      : 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400'
              )}
            >
              <span>{matchRes.correct} of {matchRes.total} {matchRes.total === 1 ? 'row' : 'rows'} correct</span>
              <span className="ml-auto tabular-nums text-muted-foreground">
                {autoCheckOverridden
                  ? 'Auto-check · overridden by teacher'
                  : `${scoreFromRatio(matchRes.ratio, maxPoints)} / ${maxPoints} pts`}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Ordering question: sortable list (order-list.tsx), shuffled start
          order. Feedback: items outside the longest correctly ordered run are
          marked red ("has to move"); on full reveal the correct order is
          listed below. */}
      {type === 'order' && (
        <div className="space-y-3">
          {prompt && <div id={`${optionIdBase}-prompt`} className={PROMPT_CLASS}>{prompt}</div>}
          <div className={cn(sessionStatus === 'loading' && 'invisible')}>
            <OrderList
              labelledBy={prompt ? `${optionIdBase}-prompt` : undefined}
              disabled={locked || blank}
              printBlank={blank}
              onMove={handleOrderMove}
              items={displayedOrder.map((id, position) => ({
                id,
                label: orderItems[id]?.label,
                text: orderItems[id]?.text ?? '',
                // Marks only for a checked answer the student actually made.
                result: showResult && orderRes && orderAnswer ? orderRes.positions[position] : undefined,
              }))}
            />
          </div>
          {showResult && orderRes && (
            <div
              className={cn(
                'rounded-lg border p-3 text-sm',
                (overrideRatio ?? orderRes.ratio) >= 1
                  ? 'border-green-500/40 bg-green-500/10'
                  : (overrideRatio != null ? overrideRatio > 0 : orderRes.ratio > 0)
                      ? 'border-amber-500/40 bg-amber-500/10'
                      : 'border-red-500/40 bg-red-500/10'
              )}
            >
              <div className="flex items-center gap-1.5 font-medium">
                <span
                  className={
                    (overrideRatio ?? orderRes.ratio) >= 1
                      ? 'text-green-600 dark:text-green-400'
                      : (overrideRatio != null ? overrideRatio > 0 : orderRes.ratio > 0)
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-red-600 dark:text-red-400'
                  }
                >
                  {!orderAnswer
                    ? 'Not answered'
                    : orderRes.misplaced === 0
                      ? 'Correct order'
                      : `${orderRes.misplaced} ${orderRes.misplaced === 1 ? 'item' : 'items'} out of place`}
                </span>
                <span className="ml-auto tabular-nums text-muted-foreground">
                  {autoCheckOverridden
                    ? 'Auto-check · overridden by teacher'
                    : `${scoreFromRatio(orderRes.ratio, maxPoints)} / ${maxPoints} pts`}
                </span>
              </div>
              {revealed && orderRes.ratio < 1 && (
                <div className="mt-2">
                  <div>Correct order:</div>
                  <ol className="my-1 list-decimal pl-6" data-order-key="">
                    {orderItems.map((item, i) => <li key={i} className="my-0">{item.label}</li>)}
                  </ol>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Cloze: the running text with an input per gap (cloze-gap.tsx reads
          ClozeContext). Feedback: gaps coloured; on full reveal the expected
          answer next to every wrong or blank gap. */}
      {type === 'cloze' && (
        <div className="space-y-3">
          <ClozeContext.Provider value={clozeContext}>
            <div className="leading-loose [&>p]:my-2" data-cloze-text="">{clozeBody}</div>
          </ClozeContext.Provider>
          {showResult && clozeRes && (
            <div
              className={cn(
                'flex items-center gap-1.5 rounded-lg border p-3 text-sm font-medium',
                (overrideRatio ?? clozeRes.ratio) >= 1
                  ? 'border-green-500/40 bg-green-500/10 text-green-600 dark:text-green-400'
                  : (overrideRatio != null ? overrideRatio > 0 : clozeRes.correct > 0)
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                      : 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400'
              )}
            >
              <span>{clozeRes.correct} of {clozeRes.total} {clozeRes.total === 1 ? 'gap' : 'gaps'} correct</span>
              <span className="ml-auto tabular-nums text-muted-foreground">
                {autoCheckOverridden
                  ? 'Auto-check · overridden by teacher'
                  : `${scoreFromRatio(clozeRes.ratio, maxPoints)} / ${maxPoints} pts`}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Check mode footer: the Check button while the question is open, a
          verdict line once a check happened. Locked questions show nothing —
          the marked answers speak for themselves. */}
      {checkMode && !stageLocked && !checked && (
        <div className={cn('flex items-center justify-end gap-3 pt-2', printInvisible)}>
          {partialReveal && (
            <span className="text-sm text-red-600 dark:text-red-400">
              {attemptsMax === Infinity
                ? 'Not correct yet.'
                : `Not correct yet. ${attemptsLeft} ${attemptsLeft === 1 ? 'attempt' : 'attempts'} left.`}
            </span>
          )}
          {/* Disabled button alone gave no clue why (QA: students thought it was broken). */}
          {checkBlocked && !partialReveal && (
            <span className="text-sm text-muted-foreground">
              {type === 'single' || type === 'multiple'
                ? 'Select an answer first.'
                : type === 'text'
                  ? 'Type an answer first.'
                  : type === 'match'
                    ? 'Connect every row first.'
                    : type === 'order'
                      ? 'Move an item first.'
                      : type === 'cloze'
                        ? 'Fill in every gap first.'
                        : 'Set a value first.'}
            </span>
          )}
          <Button size="sm" onClick={handleCheck} disabled={checkBlocked}>
            {attemptsUsed === 0
              ? 'Check answer'
              : attemptsMax === Infinity
                ? 'Check again'
                : `Check again (${attemptsUsed + 1} of ${attemptsMax})`}
          </Button>
        </div>
      )}
      {checkMode && checked && currentCorrect === false && (
        <div className={cn('flex items-center justify-end pt-2 text-sm text-muted-foreground', printInvisible)}>
          {attemptsMax === 1 ? 'Checked.' : `Checked after ${attemptsUsed} ${attemptsUsed === 1 ? 'attempt' : 'attempts'}.`}
        </div>
      )}

      {/* Autosave indicator — answers persist on change; no explicit submit.
          Hidden in check mode (the button is the affordance there), in review
          (read-only), in survey mode (the page-level Send is the submit
          affordance there), and until the first non-empty answer. */}
      {isSubmitted && !checkMode && !reviewMode && !stageLocked && !surveyMode && (
        <div className={cn('flex items-center justify-end pt-2', printInvisible)}>
          <div className="text-sm text-muted-foreground flex items-center gap-1.5" aria-live="polite">
            {saveState === 'saving' || (saveState === 'queued' && online) ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving…</span>
              </>
            ) : saveState === 'queued' ? (
              <>
                <Check className="w-4 h-4 text-amber-500" />
                <span>Saved on this device</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4 text-green-500" />
                <span>Saved</span>
              </>
            )}
          </div>
        </div>
      )}

      {/* In-exam grade badge (teacher grading / student returned review). */}
      {componentId && <ScoreBadge componentId={componentId} />}
    </div>
  )
}

// Recursively walk a ReactNode and concatenate its text content. Needed
// because option content can be more than a bare string (e.g. inline HTML
// like <br>, or rehype-raw splitting "foo&amp;bar" into multiple nodes).
function extractTextFromChildren(node: ReactNode): string {
  if (node == null || node === false || node === true) return ''
  if (typeof node === 'string') return node
  if (typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractTextFromChildren).join('')
  if (typeof node === 'object' && 'props' in node) {
    const tex = mathText(node.props)
    if (tex !== undefined) return tex
    return extractTextFromChildren((node as ReactElement<{ children?: ReactNode }>).props.children)
  }
  return ''
}

// Build the option-label and correct-index arrays the teacher view consumes.
//
// Indices are DENSE element-only positions (0,1,2,…): we count only the
// `<answer>` element children, skipping the <question-prompt> wrapper and any
// whitespace text nodes between answers. The rendering UI (the Children.toArray
// map above) and `handleSelect` share isAnswerElement so stored
// `selected`, `correctIndices`, and `options[i]` in quiz-progress-bar all align.
function extractOptionsInfo(children: ReactNode, type: QuestionType) {
  const correctIndices: number[] = []
  const optionLabels: string[] = []

  if (type === 'single' || type === 'multiple') {
    let i = 0
    Children.forEach(children, (child) => {
      if (isAnswerElement(child)) {
        const element = child
        if (isCorrect(element.props)) {
          correctIndices.push(i)
        }
        const text = extractTextFromChildren(element.props.children).trim()
        optionLabels[i] = text || `Option ${i + 1}`
        i++
      }
    })
  } else if (type === 'match') {
    // Row labels (row index = stored matchAnswer key) for the teacher view.
    extractMatchInfo(children).rows.forEach((r, i) => {
      optionLabels[i] = r.text || `Row ${i + 1}`
    })
  } else if (type === 'order') {
    // Item labels (index = stored orderAnswer entry) for the teacher view.
    extractOrderItems(children).forEach((item, i) => {
      optionLabels[i] = item.text || `Item ${i + 1}`
    })
  }

  return { correctIndices, optionLabels }
}

/**
 * Label text and correct flag of every `<answer>`, in dense index order (the
 * same order as the rendered options and quiz-source.ts). For the editor's quiz
 * gizmo (question-gizmo.tsx).
 */
export function answerSummary(children: ReactNode): Array<{ label: string; correct: boolean }> {
  return Children.toArray(children).filter(isAnswerElement).map((el) => ({
    label: extractTextFromChildren(splitAnswerContent(el.props).label).trim(),
    correct: isCorrect(el.props),
  }))
}

// Router: branch on whether we're inside a <Survey> region. Both predicates
// must hold — the page-level SurveyProvider is mounted whenever ANY <survey>
// tag exists on the page, so its presence alone would wrongly survey-mode a
// demo/info question that happens to live on a page with a survey but outside
// any <survey> block. useInSurveyRegion() comes from the <Survey> wrapper and
// is only true for actual descendants.
function Question(props: QuestionProps) {
  const survey = useSurvey()
  const inSurveyRegion = useInSurveyRegion()
  if (survey && inSurveyRegion) {
    return <SurveyQuestion {...props} survey={survey} />
  }
  return <SyncedQuestion {...props} />
}

// Survey-mode variant. Uses the same useSyncedUserData path as classroom
// questions (with localOnly:true so it never syncs to server) — refresh
// persists per-question Save state for both anonymous visitors (userId
// 'anonymous') and logged-in authors (their userId). The page-level
// SurveyProvider holds an in-memory mirror via registerAnswer so the Send
// button knows which answers exist and can POST them as one batch.
//
// When the viewer is the page author, the existing QuizProgressBar is
// rendered below using the implicit class id resolved by the provider —
// author sees per-question response visibility without picking a class
// from the toolbar (implicit classes are hidden from there).
function SurveyQuestion({
  children,
  id,
  pageId,
  type = 'multiple',
  survey,
  ...rest
}: QuestionProps & { survey: SurveyContextValue }) {
  const componentId = `quiz-${id}`
  const { correctIndices, optionLabels } = extractOptionsInfo(children, type)

  // Same hook path as classroom Question, just with localOnly so the
  // sync engine never pushes this record to the server. Per-question
  // refresh persistence is therefore handled by the shared IndexedDB
  // layer, not parallel localStorage.
  const { data, updateData, isLoading } = useSyncedUserData<QuizData>(
    pageId,
    componentId,
    null,
    { localOnly: true }
  )

  // Adapter: extract the answer value from a QuizData record so the provider
  // can compute the dirty/clean signature without caring about widget shape.
  const valueFromQuizData = (qd: QuizData): unknown => {
    if (type === 'single' || type === 'multiple') return qd.selected
    if (type === 'text') return qd.textAnswer
    if (type === 'number') return qd.numberAnswer
    if (type === 'range') return qd.rangeAnswer
    if (type === 'match') return qd.matchAnswer
    if (type === 'order') return qd.orderAnswer
    if (type === 'cloze') return qd.clozeAnswer
    return null
  }

  // Wrap updateData so every per-question Save also notifies the provider's
  // in-memory mirror (Send button's counter + POST payload depends on it).
  const updateDataAndNotify = async (qd: QuizData, opts?: { immediate?: boolean }) => {
    await updateData(qd, opts)
    survey.registerAnswer(id, type as SurveyAnswerType, valueFromQuizData(qd))
  }

  // Hydration sync: when useSyncedUserData finishes loading, register the
  // restored value with the provider exactly once. Without this, the Send
  // button's counter and POST payload would be empty after refresh even
  // though the questions visibly show their persisted state.
  const hydratedRef = useRef(false)
  useEffect(() => {
    if (isLoading) return
    if (hydratedRef.current) return
    hydratedRef.current = true
    if (data?.isSubmitted) {
      survey.registerAnswer(id, type as SurveyAnswerType, valueFromQuizData(data))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, data])

  if (isLoading) {
    return (
      <div className="border rounded-lg p-4 animate-pulse">
        <div className="h-4 bg-muted rounded w-3/4 mb-4" />
        <div className="space-y-2">
          <div className="h-12 bg-muted rounded" />
          <div className="h-12 bg-muted rounded" />
        </div>
      </div>
    )
  }

  return (
    <>
      <QuestionInner
        {...rest}
        type={type}
        initialData={data}
        updateData={updateDataAndNotify}
        surveyMode={true}
        shuffleSeed={componentId}
      >
        {children}
      </QuestionInner>

      {survey.isAuthor && survey.implicitClassId && survey.responseCount > 0 && (
        <QuizProgressBar
          classId={survey.implicitClassId}
          className="Responses"
          pageId={pageId}
          componentId={componentId}
          questionType={type}
          correctIndices={correctIndices}
          options={optionLabels}
          minValue={rest.minValue}
          maxValue={rest.maxValue}
        />
      )}
    </>
  )
}

// Classroom-mode (default) variant. Syncs answers per-user via the existing
// userdata hook and renders the teacher's progress-bar view when applicable.
function SyncedQuestion({
  children,
  id,
  pageId,
  type = 'multiple',
  gateAt,
  ...rest
}: QuestionProps) {
  const componentId = `quiz-${id}`
  const { data, updateData, isLoading } = useSyncedUserData<QuizData>(
    pageId,
    componentId,
    null
  )

  // Get teacher class context for progress bar
  const { siteClass: selectedClass, isTeacher } = useTeacherClass()

  // In-exam graded view: teacher grading this student (show their answer +
  // editable score) or student reviewing their returned exam (read-only).
  // Must run before the isLoading early return (rules of hooks).
  const { active: reviewActive, mode: reviewModeType, review, studentId: reviewStudentId, loadedStudentId: reviewLoadedStudentId, refreshGrades } =
    useComponentReview(componentId)

  // Extract correct indices and option labels for the progress bar
  const { correctIndices, optionLabels } = extractOptionsInfo(children, type)

  // Coupled-video gate: register this question's mark, and on a fully-correct
  // submission resume the paused video. No-op when there's no coupled video.
  const coupledVideo = useCoupledVideo()
  useGate(componentId, gateAt != null ? parseTimecode(gateAt) : undefined)

  const isAnswerCorrect = (qd: QuizData | null | undefined): boolean => {
    if (!qd?.isSubmitted) return false
    // Auto-checked text question: only a fully exact answer (ratio 1) counts as
    // correct for green/gate; partial credit does not open a coupled-video gate.
    if (type === 'text') return (qd.textRatio ?? -1) === 1
    if (type === 'match') {
      const key = extractMatchInfo(children).rows.map((r) => r.match)
      return key.length > 0 && matchResult(qd.matchAnswer, key).ratio === 1
    }
    if (type === 'order') {
      const n = extractOrderItems(children).length
      return n > 0 && orderResult(qd.orderAnswer, n).ratio === 1
    }
    if (type === 'cloze') {
      const key = rest.clozeKey ?? []
      return key.length > 0 && clozeResult(qd.clozeAnswer, key, { ignoreCase: rest.ignoreCase, ignoreWhitespace: rest.ignoreWhitespace }).ratio === 1
    }
    if (type !== 'single' && type !== 'multiple') return false
    const sel = [...(qd.selected ?? [])].sort((a, b) => a - b)
    const correct = [...correctIndices].sort((a, b) => a - b)
    return correct.length > 0 && sel.length === correct.length && sel.every((v, i) => v === correct[i])
  }

  const updateDataAndGate = async (qd: QuizData, opts?: { immediate?: boolean }) => {
    await updateData(qd, opts)
    if (coupledVideo && isAnswerCorrect(qd)) coupledVideo.markPassed(componentId)
  }

  // Hydration: if the answer was already submitted correctly in a prior
  // session, re-mark the gate once on load so a coupled video that pauses at
  // this mark resumes (gate state is per-mount; persistence is per answer).
  const gateHydratedRef = useRef(false)
  useEffect(() => {
    if (isLoading || gateHydratedRef.current) return
    gateHydratedRef.current = true
    if (coupledVideo && isAnswerCorrect(data)) coupledVideo.markPassed(componentId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, data, coupledVideo])

  // Authoritative auto-grade, computed on the TEACHER's device (grade mode).
  // Re-derives this question's score from the student's RAW answer + this
  // question's answer key (rendered here = trusted) and persists it as the
  // component's check score (ComponentScore source="check") — the same authoritative store python checks use.
  // The client-stored choiceScore/textScore is never trusted for the grade.
  // Match questions score points × correct rows / rows, cloze × correct gaps /
  // gaps, order by the longest correctly ordered run (lib/order-question.ts).
  // Free text without an `expected` key and number/range yield no auto score
  // (teacher grades them manually via an override). Runs once per (student,
  // component); refreshGrades reloads the totals after.
  const autoGradedRef = useRef<string | null>(null)
  useEffect(() => {
    if (reviewModeType !== 'grade' || !reviewStudentId) return
    // Only act when the loaded review data is for THIS student. On a student
    // switch, reviewStudentId updates before the async /review reload lands, so
    // answerPayload briefly belongs to the previous student — grading it here
    // would write one student's correctness onto another's check-run.
    if (reviewLoadedStudentId !== reviewStudentId) return
    const payload = review?.answerPayload as QuizData | undefined
    if (!payload) return

    let earned: number | null = null
    if (type === 'single' || type === 'multiple') {
      if (correctIndices.length > 0) {
        const sel = [...(payload.selected ?? [])].sort((a, b) => a - b)
        const cor = [...correctIndices].sort((a, b) => a - b)
        const exact = sel.length === cor.length && sel.every((v, i) => v === cor[i])
        earned = exact ? (rest.points ?? 1) : 0
      }
    } else if (type === 'text' && rest.expected != null) {
      const r = compareOutput(payload.textAnswer ?? '', rest.expected, {
        ignoreCase: rest.ignoreCase,
        ignoreWhitespace: rest.ignoreWhitespace,
      })
      earned = scoreFromRatio(r.ratio, rest.points ?? 1)
    } else if (type === 'number' && rest.expected != null) {
      // Re-derived here on the TEACHER's device, like the text case — the
      // client-stored sliderScore is never trusted for the grade.
      const target = parseExpectedNumber(rest.expected)
      const min = rest.minValue ?? 0
      const max = rest.maxValue ?? 100
      if (target != null && payload.numberAnswer != null) {
        const ratio = numberRatio(payload.numberAnswer, {
          expected: target,
          tolerance: rest.tolerance ?? Math.abs(rest.step ?? 1) / 2,
          window: rest.window ?? defaultWindow(min, max),
        })
        earned = scoreFromRatio(ratio, rest.points ?? 1)
      }
    } else if (type === 'range' && rest.expected != null) {
      const target = parseExpectedRange(rest.expected)
      if (target != null && payload.rangeAnswer) {
        earned = scoreFromRatio(rangeRatio(payload.rangeAnswer, target), rest.points ?? 1)
      }
    } else if (type === 'match') {
      // Partial credit: points × correct rows / rows. Key = this question's
      // rendered <answer match> rows; the client-stored matchScore is not trusted.
      const key = extractMatchInfo(children).rows.map((r) => r.match)
      if (key.length > 0) {
        earned = scoreFromRatio(matchResult(payload.matchAnswer, key).ratio, rest.points ?? 1)
      }
    } else if (type === 'order') {
      // (LIS − 1) / (N − 1) of the stored order (lib/order-question.ts); no
      // stored order (never moved) scores 0. Client-stored orderScore not trusted.
      const n = extractOrderItems(children).length
      if (n > 0) earned = scoreFromRatio(orderResult(payload.orderAnswer, n).ratio, rest.points ?? 1)
    } else if (type === 'cloze') {
      // Correct gaps / gaps against the rendered data-cloze key.
      const key = rest.clozeKey ?? []
      if (key.length > 0) {
        const r = clozeResult(payload.clozeAnswer, key, { ignoreCase: rest.ignoreCase, ignoreWhitespace: rest.ignoreWhitespace })
        earned = scoreFromRatio(r.ratio, rest.points ?? 1)
      }
    }
    if (earned == null) return

    const key = `${reviewStudentId}:${componentId}`
    if (autoGradedRef.current === key) return
    autoGradedRef.current = key
    fetch(withSite(`/api/exams/${pageId}/check-run`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        studentId: reviewStudentId,
        componentId,
        earned,
        max: rest.points ?? 1,
        passed: 0,
        total: 0,
      }),
    })
      .then((r) => { if (r.ok) refreshGrades() })
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewModeType, reviewStudentId, reviewLoadedStudentId, componentId, review?.answerPayload, pageId])

  if (isLoading) {
    return (
      <div className="border rounded-lg p-4 animate-pulse">
        <div className="h-4 bg-muted rounded w-3/4 mb-4" />
        <div className="space-y-2">
          <div className="h-12 bg-muted rounded" />
          <div className="h-12 bg-muted rounded" />
        </div>
      </div>
    )
  }

  // Grade mode: the displayed answer MUST be the selected student's (from the
  // review context). While `review` is null — loading, or a just-switched student
  // whose data hasn't landed — show the skeleton; never fall back to `data` (the
  // teacher's own IndexedDB answer) or a stale student's payload.
  if (reviewActive && reviewModeType === 'grade' && !review) {
    return (
      <div className="border rounded-lg p-4 animate-pulse">
        <div className="h-4 bg-muted rounded w-3/4 mb-4" />
        <div className="space-y-2">
          <div className="h-12 bg-muted rounded" />
          <div className="h-12 bg-muted rounded" />
        </div>
      </div>
    )
  }

  // Grade mode: ALWAYS the selected student's submitted answer — never the
  // teacher's own `data`. `review` is non-null here (the skeleton above guards the
  // loading gap). A null answerPayload means this student left the question blank,
  // so render EMPTY; previously it fell back to `data`, leaking the teacher's own
  // (or a stale) answer under a student who submitted nothing.
  const effectiveData =
    reviewActive && reviewModeType === 'grade'
      ? ((review?.answerPayload as QuizData | null) ?? null)
      : data

  return (
    <>
      <QuestionInner
        {...rest}
        type={type}
        initialData={effectiveData}
        updateData={updateDataAndGate}
        componentId={componentId}
        reviewMode={reviewActive}
        shuffleSeed={componentId}
        onAutosaveCheckpoint={(qd) => {
          void postCheckpoint({ pageId, componentId, kind: 'autosave', payload: qd })
        }}
      >
        {children}
      </QuestionInner>

      {/* Teacher answer-history timeline — grade mode + text only (the
          snapshots route is teacher-only, so never in student review mode). */}
      {reviewActive && reviewModeType === 'grade' && type === 'text' && reviewStudentId && (
        <TextAnswerHistory pageId={pageId} studentId={reviewStudentId} componentId={componentId} />
      )}

      {/* Teacher progress bar - only visible when teacher has selected a class */}
      {isTeacher && selectedClass && !reviewActive && (
        <QuizProgressBar
          classId={selectedClass.id}
          className={selectedClass.name}
          pageId={pageId}
          componentId={componentId}
          questionType={type}
          correctIndices={correctIndices}
          options={optionLabels}
          minValue={rest.minValue}
          maxValue={rest.maxValue}
          autoCheck={(type === 'text' && rest.expected != null) || type === 'match' || type === 'order' || type === 'cloze'}
        />
      )}
    </>
  )
}

function Option({ children }: OptionProps) {
  // This component is just a container for props (correct / feedback / from).
  // The actual rendering happens in Question.
  return <>{children}</>
}

// Attach Option as static property
Question.Option = Option

/**
 * Non-interactive rendering of a question, for contexts without a page to
 * store answers against (AI Edit change preview, dashboard previews without
 * page context). Shows the prompt, the options with the correct ones marked,
 * or a placeholder for the free answer types. No state, no autosave.
 */
function StaticQuestion({
  children,
  type = 'single',
  minValue,
  maxValue,
  expected,
  clozeKey,
}: {
  children: ReactNode
  type?: QuestionProps['type']
  minValue?: number
  maxValue?: number
  expected?: string
  clozeKey?: string[][]
}) {
  const prompt = extractPrompt(children)
  const staticCloze: ClozeContextValue = {
    key: clozeKey ?? [],
    value: () => '',
    onChange: () => {},
    onBlur: () => {},
    disabled: true,
    lockedLook: false,
    result: () => undefined,
    revealKey: false,
    staticKey: true,
    idBase: 'static',
  }
  const options = Children.toArray(children).filter(isAnswerElement)
  const range = minValue !== undefined && maxValue !== undefined ? ` (${minValue} to ${maxValue})` : ''
  return (
    <div className="space-y-3 border rounded-lg p-4 shadow-xs bg-card my-4" aria-disabled="true">
      {prompt && type !== 'cloze' && <div className={PROMPT_CLASS}>{prompt}</div>}
      {type === 'cloze' && (
        <ClozeContext.Provider value={staticCloze}>
          <div className="leading-loose">{prompt}</div>
        </ClozeContext.Provider>
      )}
      {type === 'order' && (
        <ol className="list-decimal space-y-1 pl-6">
          {options.map((el, i) => <li key={i}>{splitAnswerContent(el.props).label}</li>)}
        </ol>
      )}
      {(type === 'single' || type === 'multiple') && (
        <ul className="space-y-2">
          {options.map((el, index) => {
            const { label } = splitAnswerContent(el.props)
            const correct = isCorrect(el.props)
            return (
              <li
                key={index}
                className={cn(
                  'flex items-start gap-3 p-3 border rounded-lg',
                  correct && 'border-green-600/50 dark:border-green-500/50'
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 w-4 h-4 shrink-0 border-2 border-muted-foreground/40',
                    type === 'single' ? 'rounded-full' : 'rounded'
                  )}
                />
                <span className="flex-1">{label}</span>
                {correct && (
                  <span className="flex items-center gap-1 text-xs text-green-700 dark:text-green-400">
                    <Check className="w-3.5 h-3.5" />
                    correct
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {type === 'match' && (() => {
        const { rows, targets } = extractMatchInfo(children)
        const used = new Set(rows.map((r) => r.match))
        const distractors = targets.filter((t) => !used.has(t))
        return (
          <>
            <ul className="space-y-2">
              {rows.map((r, i) => (
                <li key={i} className="flex flex-col gap-1 p-3 border rounded-lg sm:flex-row sm:items-center sm:gap-4">
                  <span className="flex-1 min-w-0">{r.label}</span>
                  <span className="flex items-center gap-1 text-xs text-green-700 dark:text-green-400">
                    <Check className="w-3.5 h-3.5" />
                    {r.match}
                  </span>
                </li>
              ))}
            </ul>
            {distractors.length > 0 && (
              <div className="text-xs text-muted-foreground">Distractors: {distractors.join(', ')}</div>
            )}
          </>
        )
      })()}
      {type === 'text' && (
        <div className="rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground">
          Text answer{expected ? ' · auto-checked' : ''}
        </div>
      )}
      {(type === 'number' || type === 'range') && (
        <div className="rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground">
          {type === 'number' ? 'Number slider' : 'Range slider'}
          {range}
          {expected ? ` · expected ${expected}` : ''}
        </div>
      )}
      <div className="text-xs text-muted-foreground">Preview — students answer this on the page.</div>
    </div>
  )
}

export { Question, Option, StaticQuestion }
