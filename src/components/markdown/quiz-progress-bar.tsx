'use client'

import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { ChevronDown, ChevronUp, Check, X, Minus, Clock, Trophy } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useRealtimeEvents } from '@/hooks/use-realtime-events'
import { useCurrentSite } from '@/contexts/current-site-context'
import { getReverseMappingsForClass } from '@/lib/email-mapping-db'
import { formatMatchAnswer } from '@/lib/match-question'
import { formatOrderAnswer } from '@/lib/order-question'
import { formatClozeAnswer } from '@/lib/cloze-question'

function resolveDisplayName(
  r: { pseudonym: string; displayName: string },
  mappings: Record<string, string>
): string {
  const mapped = r.pseudonym ? mappings[r.pseudonym] : null
  return mapped || r.displayName
}

/**
 * Number Histogram Visualization
 * Shows distribution of single number answers as stacked dots
 */
function NumberHistogram({
  responses,
  minValue,
  maxValue
}: {
  responses: QuizResponseItem[]
  minValue: number
  maxValue: number
}) {
  // Get all submitted number answers
  const numbers = responses
    .filter(r => r.data?.isSubmitted && r.data.numberAnswer !== undefined)
    .map(r => r.data!.numberAnswer!)

  if (numbers.length === 0) {
    return null
  }

  // Create histogram bins (we'll use ~20 bins or step-based)
  const range = maxValue - minValue
  const binCount = Math.min(20, range + 1)
  const binSize = range / binCount

  // Count values per bin
  const bins: number[] = new Array(binCount).fill(0)
  numbers.forEach(num => {
    const binIndex = Math.min(
      Math.floor((num - minValue) / binSize),
      binCount - 1
    )
    bins[binIndex]++
  })

  const maxCount = Math.max(...bins)

  return (
    <div className="px-4 py-3 border-b border-border">
      <div className="text-xs text-muted-foreground mb-2">Distribution</div>
      <div className="relative h-16">
        {/* Histogram bars as stacked dots */}
        <div className="absolute inset-0 flex items-end justify-between gap-px">
          {bins.map((count, i) => (
            <div
              key={i}
              className="flex-1 flex flex-col-reverse items-center gap-0.5"
            >
              {Array.from({ length: count }).map((_, j) => (
                <div
                  key={j}
                  className="w-2 h-2 rounded-full bg-primary"
                  style={{
                    opacity: 0.6 + (0.4 * (j + 1) / maxCount)
                  }}
                />
              ))}
            </div>
          ))}
        </div>
        {/* Baseline */}
        <div className="absolute bottom-0 left-0 right-0 h-px bg-border" />
      </div>
      {/* Scale labels */}
      <div className="flex justify-between text-xs text-muted-foreground mt-1">
        <span>{minValue}</span>
        <span>{maxValue}</span>
      </div>
    </div>
  )
}

/**
 * Range Stacking Visualization
 * Shows all ranges stacked vertically with visual overlap indication
 */
function RangeStackVisualization({
  responses,
  minValue,
  maxValue,
  resolvedEmails
}: {
  responses: QuizResponseItem[]
  minValue: number
  maxValue: number
  resolvedEmails: Record<string, string>
}) {
  // Get all submitted range answers
  const ranges = responses
    .filter(r => r.data?.isSubmitted && r.data.rangeAnswer)
    .map(r => ({
      min: r.data!.rangeAnswer!.min,
      max: r.data!.rangeAnswer!.max,
      displayName: resolveDisplayName(r, resolvedEmails)
    }))

  if (ranges.length === 0) {
    return null
  }

  const totalRange = maxValue - minValue

  // Sort ranges by their start position, then by width
  const sortedRanges = [...ranges].sort((a, b) => {
    if (a.min !== b.min) return a.min - b.min
    return (a.max - a.min) - (b.max - b.min)
  })

  // Calculate height based on number of ranges (max 8 visible rows)
  const rowHeight = 6
  const gap = 2
  const maxRows = Math.min(sortedRanges.length, 8)
  const visualHeight = maxRows * (rowHeight + gap)

  return (
    <div className="px-4 py-3 border-b border-border">
      <div className="text-xs text-muted-foreground mb-2">Range Distribution</div>
      <div className="relative" style={{ height: visualHeight }}>
        {/* Background track */}
        <div className="absolute bottom-0 left-0 right-0 h-px bg-border" />

        {/* Stacked ranges */}
        {sortedRanges.slice(0, maxRows).map((range, i) => {
          const leftPercent = ((range.min - minValue) / totalRange) * 100
          const widthPercent = ((range.max - range.min) / totalRange) * 100

          return (
            <div
              key={i}
              className="absolute bg-primary/70 rounded-sm hover:bg-primary transition-colors"
              style={{
                left: `${leftPercent}%`,
                width: `${Math.max(widthPercent, 1)}%`,
                height: rowHeight,
                bottom: i * (rowHeight + gap)
              }}
              title={`${range.displayName}: ${range.min} – ${range.max}`}
            />
          )
        })}

        {sortedRanges.length > maxRows && (
          <div className="absolute -top-4 right-0 text-xs text-muted-foreground">
            +{sortedRanges.length - maxRows} more
          </div>
        )}
      </div>
      {/* Scale labels */}
      <div className="flex justify-between text-xs text-muted-foreground mt-1">
        <span>{minValue}</span>
        <span>{maxValue}</span>
      </div>
    </div>
  )
}

interface QuizStats {
  correct: number
  partial: number
  wrong: number
  notAnswered: number
  total: number
}

interface QuizResponseItem {
  studentId: string
  pseudonym: string
  displayName: string
  data: {
    selected?: number[]
    textAnswer?: string
    numberAnswer?: number
    rangeAnswer?: { min: number; max: number }
    isSubmitted: boolean
    textRatio?: number
    textScore?: number
    matchAnswer?: Record<string, string>
    matchRatio?: number
    matchScore?: number
    orderAnswer?: number[]
    orderRatio?: number
    orderScore?: number
    clozeAnswer?: Record<string, string>
    clozeRatio?: number
    clozeScore?: number
  } | null
  submittedAt: number | null
  isCorrect?: boolean
  isPartiallyCorrect?: boolean
}

interface QuizProgressBarProps {
  classId: string
  className: string // Class name for display
  pageId: string
  componentId: string
  questionType: 'single' | 'multiple' | 'text' | 'number' | 'range' | 'match' | 'order' | 'cloze'
  correctIndices: number[]
  options?: string[] // Option labels (match: row labels, order: item labels) for displaying the answer
  minValue?: number  // For number/range visualization
  maxValue?: number  // For number/range visualization
  autoCheck?: boolean // Text question has an expected answer, or a classroom match question → show correctness
}

export function QuizProgressBar({
  classId,
  className,
  pageId,
  componentId,
  questionType,
  correctIndices,
  options = [],
  minValue = 0,
  maxValue = 100,
  autoCheck = false
}: QuizProgressBarProps) {
  // Site scoping: answers given on THIS site only (src/lib/site-access.ts).
  const { siteId } = useCurrentSite()
  const [stats, setStats] = useState<QuizStats | null>(null)
  const [responses, setResponses] = useState<QuizResponseItem[]>([])
  const [isExpanded, setIsExpanded] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [resolvedEmails, setResolvedEmails] = useState<Record<string, string>>({})

  useEffect(() => {
    getReverseMappingsForClass(classId)
      .then(setResolvedEmails)
      .catch(() => setResolvedEmails({}))
  }, [classId])

  // Stable string for correctIndices to avoid recreating fetchResponses on each render
  const correctIndicesKey = JSON.stringify(correctIndices)

  // Track fetch request IDs and mounted state
  const fetchIdRef = useRef(0)
  const mountedRef = useRef(true)

  // Fetch quiz responses
  const fetchResponses = useCallback(async () => {
    const fetchId = ++fetchIdRef.current

    if (!mountedRef.current) {
      return
    }

    setIsLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({
        pageId,
        componentId,
        siteId: siteId ?? '',
        correctIndices: correctIndicesKey
      })
      const url = `/api/classes/${classId}/quiz-responses?${params}`
      const res = await fetch(url, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
        }
      })

      if (!mountedRef.current) {
        return
      }

      if (!res.ok) {
        throw new Error('Failed to fetch responses')
      }

      const data = await res.json()

      // Check if this fetch is still the latest
      if (fetchId !== fetchIdRef.current) {
        return
      }

      if (!mountedRef.current) {
        return
      }

      setStats(data.stats)
      setResponses(data.responses)
    } catch (e) {
      console.error('[QuizProgressBar] Fetch failed:', e)
      if (mountedRef.current) {
        setError('Failed to load class responses')
      }
    } finally {
      if (mountedRef.current) {
        setIsLoading(false)
      }
    }
  }, [classId, pageId, componentId, correctIndicesKey, siteId])

  // Subscribe to real-time quiz submission events via SSE
  useRealtimeEvents(
    ['quiz-submission'],
    (event) => {
      // Only refresh if this event is for our class and page/component
      if (
        event.type === 'quiz-submission' &&
        event.classId === classId &&
        event.pageId === pageId &&
        (!event.siteId || event.siteId === siteId) &&
        event.questionId === componentId
      ) {
        fetchResponses()
      }
    },
    { enabled: true }
  )

  // Track mount/unmount
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // Initial fetch when component mounts
  useEffect(() => {
    fetchResponses()
  }, [fetchResponses])

  if (isLoading && !stats) {
    return (
      <div className="mt-4 p-3 bg-muted/30 rounded-lg border border-border animate-pulse">
        <div className="h-4 bg-muted rounded w-1/3" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="mt-4 p-3 bg-destructive/10 text-destructive rounded-lg border border-destructive/20 text-sm">
        {error}
      </div>
    )
  }

  if (!stats) {
    return null
  }

  const answered = stats.total - stats.notAnswered
  const progressPercent = stats.total > 0 ? (answered / stats.total) * 100 : 0

  // Calculate segment widths for the stacked bar
  const correctWidth = stats.total > 0 ? (stats.correct / stats.total) * 100 : 0
  const partialWidth = stats.total > 0 ? (stats.partial / stats.total) * 100 : 0
  const wrongWidth = stats.total > 0 ? (stats.wrong / stats.total) * 100 : 0
  const notAnsweredWidth = stats.total > 0 ? (stats.notAnswered / stats.total) * 100 : 0

  const isChoiceQuestion = questionType === 'single' || questionType === 'multiple'
  // Correctness is meaningful for choice questions and for auto-checked text
  // (predict-output). Number/range and free text have no answer key here, so
  // the bar just shows "answered".
  const isRatioType = questionType === 'text' || questionType === 'match' || questionType === 'order' || questionType === 'cloze'
  // Poll: a choice question without a correct answer. Shows the votes per
  // option instead of right/wrong; the option(s) with the most votes win.
  const isPoll = isChoiceQuestion && correctIndices.length === 0
  const showCorrectness = (isChoiceQuestion && !isPoll) || (isRatioType && autoCheck)
  const votes = options.map((_, i) => responses.filter(r => r.data?.isSubmitted && r.data.selected?.includes(i)).length)
  const maxVotes = Math.max(0, ...votes)

  // Format answer for display
  const formatAnswer = (response: QuizResponseItem) => {
    if (!response.data?.isSubmitted) {
      return <span className="text-muted-foreground italic">Not answered</span>
    }

    if (questionType === 'text') {
      const ratio = response.data.textRatio
      return (
        <span className="text-sm wrap-break-word">
          &ldquo;{response.data.textAnswer}&rdquo;
          {ratio !== undefined && (
            <span className="ml-1.5 whitespace-nowrap tabular-nums text-xs text-muted-foreground">
              ({Math.round(ratio * 100)}%
              {response.data.textScore !== undefined && `, ${response.data.textScore} pts`})
            </span>
          )}
        </span>
      )
    }

    if (questionType === 'number') {
      return <span className="font-mono">{response.data.numberAnswer}</span>
    }

    if (questionType === 'match') {
      const ratio = response.data.matchRatio
      return (
        <span className="text-sm wrap-break-word">
          {formatMatchAnswer(response.data.matchAnswer, options)}
          {ratio !== undefined && (
            <span className="ml-1.5 whitespace-nowrap tabular-nums text-xs text-muted-foreground">
              ({Math.round(ratio * 100)}%
              {response.data.matchScore !== undefined && `, ${response.data.matchScore} pts`})
            </span>
          )}
        </span>
      )
    }

    if (questionType === 'order' || questionType === 'cloze') {
      const d = response.data
      const ratio = questionType === 'order' ? d.orderRatio : d.clozeRatio
      const score = questionType === 'order' ? d.orderScore : d.clozeScore
      return (
        <span className="text-sm wrap-break-word">
          {questionType === 'order' ? formatOrderAnswer(d.orderAnswer, options) : formatClozeAnswer(d.clozeAnswer)}
          {ratio !== undefined && (
            <span className="ml-1.5 whitespace-nowrap tabular-nums text-xs text-muted-foreground">
              ({Math.round(ratio * 100)}%
              {score !== undefined && `, ${score} pts`})
            </span>
          )}
        </span>
      )
    }

    if (questionType === 'range' && response.data.rangeAnswer) {
      return (
        <span className="font-mono">
          {response.data.rangeAnswer.min} – {response.data.rangeAnswer.max}
        </span>
      )
    }

    // Choice questions
    if (response.data.selected && response.data.selected.length > 0) {
      const selectedLabels = response.data.selected
        .sort((a, b) => a - b)
        .map(i => options[i] || `Option ${i + 1}`)
        .join(', ')
      return <span>{selectedLabels}</span>
    }

    return <span className="text-muted-foreground italic">No selection</span>
  }

  // Get status icon for a response
  const getStatusIcon = (response: QuizResponseItem) => {
    if (!response.data?.isSubmitted) {
      return <Clock className="h-4 w-4 text-muted-foreground" />
    }

    // Auto-checked text question: grade by similarity (exact → green,
    // partial → yellow, none → red). Falls back to the plain submitted check
    // for plain text/number questions with no auto-check score.
    const autoRatio =
      questionType === 'text' ? response.data.textRatio
        : questionType === 'match' ? response.data.matchRatio
          : questionType === 'order' ? response.data.orderRatio
            : questionType === 'cloze' ? response.data.clozeRatio
              : undefined
    if (autoRatio !== undefined) {
      const ratio = autoRatio
      if (ratio === 1) return <Check className="h-4 w-4 text-green-500" />
      if (ratio > 0) return <Minus className="h-4 w-4 text-yellow-500" />
      return <X className="h-4 w-4 text-red-500" />
    }

    if (!isChoiceQuestion) {
      // For text/number questions, just show submitted checkmark
      return <Check className="h-4 w-4 text-blue-500" />
    }

    if (isPoll) return <Check className="h-4 w-4 text-blue-500" />
    if (response.isCorrect) {
      return <Check className="h-4 w-4 text-green-500" />
    }
    if (response.isPartiallyCorrect) {
      return <Minus className="h-4 w-4 text-yellow-500" />
    }
    return <X className="h-4 w-4 text-red-500" />
  }

  return (
    <div className="mt-4 rounded-lg border border-border overflow-hidden">
      {/* Progress bar header */}
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full p-3 bg-muted/30 hover:bg-muted/50 transition-colors text-left"
      >
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{className}</span>
            <span>&bull;</span>
            <span>{answered}/{stats.total} answered</span>
            {showCorrectness && stats.correct > 0 && (
              <>
                <span>&bull;</span>
                <span className="text-green-600 dark:text-green-400">{stats.correct} correct</span>
              </>
            )}
            {showCorrectness && stats.partial > 0 && (
              <>
                <span>&bull;</span>
                <span className="text-yellow-600 dark:text-yellow-400">{stats.partial} partial</span>
              </>
            )}
            {showCorrectness && stats.wrong > 0 && (
              <>
                <span>&bull;</span>
                <span className="text-red-600 dark:text-red-400">{stats.wrong} wrong</span>
              </>
            )}
          </div>
          {isExpanded ? (
            <ChevronUp className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          )}
        </div>

        {isPoll && options.length > 0 && (
          <div className="mb-3 space-y-1.5">
            {options.map((label, i) => {
              const win = maxVotes > 0 && votes[i] === maxVotes
              return (
                <div key={i} className="flex items-center gap-2 text-sm">
                  <span className={cn('w-40 shrink-0 truncate', win ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{label}</span>
                  <div className="h-4 flex-1 rounded bg-muted overflow-hidden">
                    <div
                      className={cn('h-full rounded transition-all duration-500', win ? 'bg-amber-500' : 'bg-primary/50')}
                      style={{ width: `${maxVotes ? (votes[i] / maxVotes) * 100 : 0}%` }}
                    />
                  </div>
                  <span className="w-6 text-right tabular-nums">{votes[i]}</span>
                  <Trophy className={cn('h-4 w-4 shrink-0 text-amber-500', !win && 'invisible')} />
                </div>
              )
            })}
          </div>
        )}

        {/* Stacked progress bar */}
        <div className="h-2 bg-muted rounded-full overflow-hidden flex">
          {isPoll && progressPercent > 0 && (
            <div className="bg-blue-500 transition-all duration-300" style={{ width: `${progressPercent}%` }} />
          )}
          {!isPoll && correctWidth > 0 && (
            <div
              className="bg-green-500 transition-all duration-300"
              style={{ width: `${correctWidth}%` }}
            />
          )}
          {!isPoll && partialWidth > 0 && (
            <div
              className="bg-yellow-500 transition-all duration-300"
              style={{ width: `${partialWidth}%` }}
            />
          )}
          {!isPoll && wrongWidth > 0 && (
            <div
              className="bg-red-500 transition-all duration-300"
              style={{ width: `${wrongWidth}%` }}
            />
          )}
          {notAnsweredWidth > 0 && (
            <div
              className="bg-gray-300 dark:bg-gray-600 transition-all duration-300"
              style={{ width: `${notAnsweredWidth}%` }}
            />
          )}
        </div>
      </button>

      {/* Expanded answers panel */}
      {isExpanded && (
        <div className="max-h-96 overflow-y-auto border-t border-border">
          {/* Visualizations for number/range questions */}
          {questionType === 'number' && responses.length > 0 && (
            <NumberHistogram
              responses={responses}
              minValue={minValue}
              maxValue={maxValue}
            />
          )}
          {questionType === 'range' && responses.length > 0 && (
            <RangeStackVisualization
              responses={responses}
              minValue={minValue}
              maxValue={maxValue}
              resolvedEmails={resolvedEmails}
            />
          )}

          {responses.length === 0 ? (
            <div className="p-4 text-center text-muted-foreground text-sm">
              No students in this class
            </div>
          ) : (
            <div className="divide-y divide-border">
              {responses
                .sort((a, b) => {
                  // Sort: answered first, then by correctness
                  const aSubmitted = a.data?.isSubmitted ? 1 : 0
                  const bSubmitted = b.data?.isSubmitted ? 1 : 0
                  if (aSubmitted !== bSubmitted) return bSubmitted - aSubmitted

                  if (isChoiceQuestion && !isPoll) {
                    const aScore = a.isCorrect ? 3 : a.isPartiallyCorrect ? 2 : 1
                    const bScore = b.isCorrect ? 3 : b.isPartiallyCorrect ? 2 : 1
                    return bScore - aScore
                  }
                  return 0
                })
                .map(response => (
                  <div
                    key={response.studentId}
                    className={cn(
                      "flex items-center gap-3 px-4 py-2 text-sm",
                      !response.data?.isSubmitted && "opacity-60"
                    )}
                  >
                    {/* Status icon */}
                    <div className="shrink-0">
                      {getStatusIcon(response)}
                    </div>

                    {/* Student name */}
                    <div className="shrink-0 w-32 truncate font-medium">
                      {resolveDisplayName(response, resolvedEmails)}
                    </div>

                    {/* Answer */}
                    <div className="flex-1 truncate text-muted-foreground">
                      {formatAnswer(response)}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
