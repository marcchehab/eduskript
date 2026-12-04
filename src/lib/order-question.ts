/**
 * Ordering questions (`<question type="order">`, "Reihenfolge"): pure helpers
 * shared by the quiz widget (components/markdown/quiz.tsx + order-list.tsx),
 * the server-side page parser (lib/scoring/components.ts), answer rendering for
 * teachers (lib/scoring/submissions.ts, quiz-progress-bar, survey export) and
 * the survey-responses route.
 *
 * Authoring: the author writes the items in the CORRECT order, one `<answer>`
 * per item:
 *
 *   <question id="r" type="order" points="3">
 *   Bring the steps into the right order.
 *   <answer>Read the input</answer>
 *   <answer>Compute</answer>
 *   <answer>Print the result</answer>
 *   </question>
 *
 * - Items are indexed densely (0..N-1) in authored order, like choice options
 *   (every `<answer>` element counts). Reordering or inserting items after
 *   students answered changes what their stored indices point at.
 * - Students first see the items shuffled (seeded with question id + user id,
 *   stable across reloads, never the correct order when N > 1).
 * - Stored answer: `QuizData.orderAnswer` = item indices in the student's
 *   order. Absent until the student moves something (an untouched shuffle is
 *   not an answer).
 * - Score: an item is "in order" when it belongs to the longest run of items
 *   that are already in correct relative order (longest increasing
 *   subsequence, LIS). The other items are the ones that have to be moved.
 *   ratio = (LIS − 1) / (N − 1): every item that has to be moved costs
 *   points / (N − 1); a fully reversed list scores 0, one misplaced item scores
 *   (N − 2) / (N − 1). N = 1: ratio 1. Points = scoreFromRatio(ratio, points).
 */

import { shuffleTargets } from '@/lib/match-question'

/** Stored answer: item indices (authored order = 0..N-1) in the student's order. */
export type OrderAnswer = number[]

const MAX_ITEMS = 200

/**
 * The shuffled start order for `n` items: seeded Fisher–Yates (match-question's
 * shuffleTargets), rotated by one if it came out as the correct order, so the
 * student never starts with a solved list. O(n).
 */
export function initialOrder(n: number, seed: string): OrderAnswer {
  const ids = Array.from({ length: n }, (_, i) => i)
  const shuffled = shuffleTargets(ids, seed)
  if (n > 1 && shuffled.every((v, i) => v === i)) return [...shuffled.slice(1), shuffled[0]]
  return shuffled
}

/**
 * Make a stored order fit `n` items: drops out-of-range and duplicate indices,
 * appends missing ones at the end (in authored order). Lets an answer survive
 * the author adding or removing items without crashing; the meaning of the
 * indices can still shift (see the module comment). O(n).
 */
export function normalizeOrder(answer: readonly number[] | null | undefined, n: number): OrderAnswer {
  const seen = new Set<number>()
  const out: number[] = []
  for (const v of answer ?? []) {
    if (Number.isInteger(v) && v >= 0 && v < n && !seen.has(v)) {
      seen.add(v)
      out.push(v)
    }
  }
  for (let i = 0; i < n; i++) if (!seen.has(i)) out.push(i)
  return out
}

/** Move the entry at position `from` to position `to` (both clamped). */
export function moveItem(order: readonly number[], from: number, to: number): OrderAnswer {
  const out = [...order]
  if (from < 0 || from >= out.length) return out
  const [item] = out.splice(from, 1)
  out.splice(Math.max(0, Math.min(to, out.length)), 0, item)
  return out
}

/**
 * Positions (in `order`) of one longest increasing subsequence. O(n²) DP,
 * fine for quiz-sized lists. Ties: the earliest-ending, leftmost chain, so the
 * result is deterministic.
 */
function lisPositions(order: readonly number[]): Set<number> {
  const n = order.length
  if (n === 0) return new Set()
  const len = new Array<number>(n).fill(1)
  const prev = new Array<number>(n).fill(-1)
  let best = 0
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) {
      if (order[j] < order[i] && len[j] + 1 > len[i]) {
        len[i] = len[j] + 1
        prev[i] = j
      }
    }
    if (len[i] > len[best]) best = i
  }
  const out = new Set<number>()
  for (let i = best; i >= 0; i = prev[i]) out.add(i)
  return out
}

export interface OrderResult {
  /** Items in the longest correctly ordered run (LIS length). */
  inOrder: number
  /** Items that have to be moved (total − inOrder). */
  misplaced: number
  total: number
  /** (inOrder − 1) / (total − 1); 1 for a single item; 0 without an answer. */
  ratio: number
  /** Per display position: true = part of the ordered run, false = has to move. */
  positions: boolean[]
}

/**
 * Score a stored order against `n` items. A missing answer scores 0 (the
 * untouched shuffle is not an answer). The answer is normalized first
 * (normalizeOrder), so `positions` always has `n` entries.
 */
export function orderResult(answer: readonly number[] | null | undefined, n: number): OrderResult {
  if (!answer || n === 0) {
    return { inOrder: 0, misplaced: n, total: n, ratio: 0, positions: new Array(n).fill(false) }
  }
  const order = normalizeOrder(answer, n)
  const lis = lisPositions(order)
  const inOrder = lis.size
  const ratio = n === 1 ? 1 : (inOrder - 1) / (n - 1)
  return { inOrder, misplaced: n - inOrder, total: n, ratio, positions: order.map((_, p) => lis.has(p)) }
}

/**
 * Validate an untrusted answer (survey POST): an array of distinct
 * non-negative integers. Null when the shape is wrong.
 */
export function sanitizeOrderAnswer(value: unknown): OrderAnswer | null {
  if (!Array.isArray(value) || value.length > MAX_ITEMS) return null
  const seen = new Set<number>()
  for (const v of value) {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v >= MAX_ITEMS || seen.has(v)) return null
    seen.add(v)
  }
  return value as number[]
}

/**
 * One-line text rendering for teachers / LLMs / CSV: "B → A → C" with labels,
 * "2 → 1 → 3" (1-based item numbers) without.
 */
export function formatOrderAnswer(answer: readonly number[] | null | undefined, itemLabels?: string[]): string {
  if (!answer || answer.length === 0) return ''
  return answer.map((i) => itemLabels?.[i] || String(i + 1)).join(' → ')
}

/**
 * Raw markdown labels of the items, from the question body (the text between
 * `<question …>` and `</question>`). Regex-based like parseMatchQuestionMarkdown:
 * assumes `<answer>` tags are not nested and contain no literal `</answer>`.
 * Every `<answer>` counts (dense indexing, same as quiz.tsx).
 */
export function parseOrderQuestionMarkdown(body: string): string[] {
  const items: string[] = []
  const re = /<answer\b[^>]*?(?:\/>|>([\s\S]*?)<\/answer>)/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(body)) !== null) items.push((m[1] ?? '').trim())
  return items
}
