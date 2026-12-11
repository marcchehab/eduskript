/**
 * Pure logic of `<lock>` / `<key>` (components/markdown/lock.tsx): which
 * puzzles a lock needs, where their saved answers live, and when a saved
 * answer counts as solved.
 *
 * No storage of its own: a lock reads the records the puzzles already save
 * (quiz, Python check, SQL check, Kara level, <key>). The same functions run
 * in the student's browser (lock opens) and in the teacher's browser (class
 * bar, from the raw records of /api/classes/[id]/lock-responses), so the rule
 * "what counts as solved" exists once.
 *
 * A curtain, not a lock: the locked content and the `<key>` answers are in the
 * page payload, and the records can be edited in IndexedDB. Intended.
 */

/** One entry of `requires="a, tatort/b"`. `page` = page slug in the same skript, null = this page. */
export interface LockRef {
  page: string | null
  id: string
}

/** `requires="a, tatort/b"` → refs. Empty entries are dropped. */
export function parseRequires(requires: string | undefined | null): LockRef[] {
  return (requires ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => {
      const slash = s.lastIndexOf('/')
      return slash > 0 ? { page: s.slice(0, slash).trim(), id: s.slice(slash + 1).trim() } : { page: null, id: s.replace(/^\//, '') }
    })
    .filter(r => r.id)
}

/** Stable string for a ref, e.g. "tatort/b" or "b". */
export const refLabel = (r: LockRef) => (r.page ? `${r.page}/${r.id}` : r.id)

/** Where a puzzle type saves: componentId prefix (+ the record is per page). */
const PAGE_ADAPTERS = ['key-', 'quiz-', 'python-check-', 'sql-verification-'] as const

/** Kara levels save one record per skript (src/lib/kara/progress.ts). */
export const KARA_ADAPTER = 'kara-progress'

/** One user-data record a ref may be solved by: (itemId, adapter) as in UserData. */
export interface RecordKey {
  itemId: string
  adapter: string
}

/**
 * Records that can solve `ref`. The id alone does not say which kind of
 * puzzle it is, so every kind is tried; at most one exists in practice.
 * `pageId` null = the ref's page is unknown (wrong slug) → only Kara.
 */
export function candidateKeys(ref: LockRef, pageId: string | null, skriptId: string | null): RecordKey[] {
  const keys: RecordKey[] = pageId ? PAGE_ADAPTERS.map(p => ({ itemId: pageId, adapter: p + ref.id })) : []
  if (skriptId) keys.push({ itemId: skriptId, adapter: KARA_ADAPTER })
  return keys
}

/** `${itemId}|${adapter}`: map key for records. */
export const recordKeyString = (k: RecordKey) => `${k.itemId}|${k.adapter}`

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

/**
 * Whether the saved `data` of record `adapter` solves puzzle `id`.
 *
 *   key-*              — `solved: true` (key.tsx saves it on a correct entry)
 *   quiz-*             — `solved: true` (quiz.tsx, since 2026-12); older
 *                        records: checked and full marks on the auto-check
 *   python-check-*     — `solved: true` (all stages passed, since 2026-12);
 *                        older non-staged records: every test passed
 *   sql-verification-* — `isCorrect`
 *   kara-progress      — at least one star on level `id`
 *
 * Quiz answers are autosaved with their score before the student presses
 * Check, so a score alone must not open a lock (it would reveal the answer).
 */
export function isSolvedRecord(adapter: string, id: string, data: unknown): boolean {
  if (!isObj(data)) return false
  if (adapter === KARA_ADAPTER) {
    const levels = data.levels
    return isObj(levels) && typeof levels[id] === 'number' && (levels[id] as number) > 0
  }
  if (data.solved === true) return true
  if (adapter.startsWith('sql-verification-')) return data.isCorrect === true
  if (adapter.startsWith('quiz-')) {
    if (data.checked !== true) return false
    if (typeof data.choiceScore === 'number') return data.choiceScore > 0
    return ['textRatio', 'sliderRatio', 'matchRatio', 'orderRatio', 'clozeRatio'].some(f => data[f] === 1)
  }
  if (adapter.startsWith('python-check-')) {
    const results = data.lastResults
    return (
      data.solved === undefined &&
      !data.currentStage &&
      Array.isArray(results) &&
      results.length > 0 &&
      results.every(r => isObj(r) && r.passed === true)
    )
  }
  return false
}

/** Whether `ref` is solved, given the records read for its candidate keys. */
export function isRefSolved(
  ref: LockRef,
  pageId: string | null,
  skriptId: string | null,
  records: ReadonlyMap<string, unknown>,
): boolean {
  return candidateKeys(ref, pageId, skriptId).some(k => isSolvedRecord(k.adapter, ref.id, records.get(recordKeyString(k))))
}

/** Page id of a ref: this page, or the page named by slug (null = unknown slug). */
export function refPageId(ref: LockRef, pageId: string | undefined, pageIds: Record<string, string> | undefined): string | null {
  if (!ref.page) return pageId ?? null
  return pageIds?.[ref.page] ?? null
}

/** Every record that can solve one of `refs`, deduplicated. */
export function lockRecordKeys(
  refs: LockRef[],
  pageId: string | undefined,
  skriptId: string | undefined,
  pageIds: Record<string, string> | undefined,
): RecordKey[] {
  const seen = new Map<string, RecordKey>()
  for (const r of refs) {
    for (const k of candidateKeys(r, refPageId(r, pageId, pageIds), skriptId ?? null)) seen.set(recordKeyString(k), k)
  }
  return [...seen.values()]
}

/** Comparison form of a `<key>` entry: case, surrounding/inner whitespace and accents ignored. */
export function normalizeAnswer(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** `answer="Brecheisen | Stemmeisen"` → whether `entry` matches one of them. */
export function keyMatches(answer: string | undefined | null, entry: string): boolean {
  const typed = normalizeAnswer(entry)
  if (!typed) return false
  return (answer ?? '').split('|').some(a => normalizeAnswer(a) === typed && normalizeAnswer(a) !== '')
}
