/**
 * User Data Service Types
 *
 * Defines the data structures for local user data persistence
 * with future support for remote sync.
 */

import type { FeedbackMark } from '@/lib/ai/feedback-marks'

/**
 * Primary key for user data records
 */
export interface UserDataKey {
  pageId: string      // Database ID of the page
  componentId: string // Component identifier (e.g., "code-editor-0", "annotations")
}

/**
 * User data record stored in IndexedDB
 * Note: targetType/targetId use empty strings (not null) for IndexedDB compound key compatibility
 */
export interface UserDataRecord<T = any> {
  userId: string          // Owning user — 'anonymous' for not-logged-in writes. Part of the IndexedDB compound primary key so multiple users on one browser are isolated without wiping.
  siteId: string          // Site the data belongs to (site scoping, src/lib/site-access.ts). '' = no site context (local-only), '__legacy__' = pre-site-scoping row awaiting adoption. Part of the primary key.
  pageId: string          // Database ID of the page
  componentId: string     // Component identifier
  data: T                 // Component-specific data
  createdAt: string       // ISO timestamp of creation
  updatedAt: number       // Unix timestamp of last update
  savedToRemote: boolean  // Whether synced to remote (future use)
  version: number         // Version for optimistic concurrency control
  // Targeting for broadcasts (empty string for personal data)
  // Uses '' instead of null because IndexedDB compound keys don't support null
  targetType: 'class' | 'student' | 'page' | ''
  targetId: string  // '' for personal data, classId/studentId/pageId for broadcasts
  // When true, the sync engine never pushes this record to the server.
  // Used for student-uploaded binaries (images, CSVs) that should stay on-device.
  // Future use: flip to false on teacher-graded exam files for sync-back.
  localOnly?: boolean
}

/**
 * Annotation-specific data structure
 */
export interface AnnotationData {
  canvasData: string                      // JSON stringified stroke data
  headingOffsets: Record<string, number>  // Section positioning
  pageVersion: string                     // Content hash for version tracking
  paddingLeft?: number                    // Paper left padding when saved (for horizontal repositioning)
}

/**
 * Code editor-specific data structure
 */
export interface CodeEditorData {
  files: PythonFile[]       // Array of Python files
  activeFileIndex: number   // Currently active file
  fontSize?: number         // Editor font size
  lineWrapping?: boolean    // Enable line wrapping in editor
  editorWidth?: number      // Split percentage
  canvasTransform?: {       // Turtle canvas transform
    x: number
    y: number
    scale: number
  }
}

/**
 * SQL exercise verification result — latest attempt wins.
 * Students can re-run as many times as they want.
 */
export interface SqlVerificationData {
  isCorrect: boolean    // result of the last run
  hasAttempted: boolean // true once they ran at least one verification
}

/**
 * Python check exercise result — tracks per-assertion pass/fail,
 * submission count, and points earned.
 */
export interface PythonCheckData {
  checksUsed: number
  maxChecks: number | null
  points: number
  earnedPoints: number
  lastResults: PythonCheckResult[]
  lastCheckedAt: number
  /** All stages passed (single-stage: all tests). Read by <lock> (src/lib/locks.ts). Absent before 2026-12. */
  solved?: boolean
  /** For staged checks: highest stage index the student has cleared so far.
   *  Absent/0 for single-stage (legacy) exercises. */
  currentStage?: number
}

export interface PythonCheckResult {
  index: number
  passed: boolean
  label: string
  error?: string
}

/**
 * Quiz question-specific data structure
 */
export interface QuizData {
  selected?: number[]    // Selected option indices (for single/multiple choice)
  textAnswer?: string    // Free text answer
  numberAnswer?: number  // Numeric answer (for slider/number input)
  rangeAnswer?: { min: number; max: number }  // Range answer (for range slider)
  isSubmitted: boolean   // Whether the question has been submitted
  // Auto-checked free-text (predict-the-output) results, set on submit:
  textRatio?: number     // Similarity to expected output, 0–1 (1 = exact)
  textScore?: number     // Earned partial-credit points (ratio × points, 0.1 step)
  // Single/multiple-choice auto-score, set on submit when the question has
  // correct answers defined: maxPoints if the selected set exactly matches the
  // correct set, else 0. Computed client-side (correct indices use the same
  // sparse Children.toArray indexing as `selected`), so the grading engine can
  // read it without re-deriving correctness server-side. Absent in surveys.
  choiceScore?: number
  // Slider auto-check (number/range questions with an `expected` target), same
  // shape as the text pair above: ratio 0–1 and the partial-credit points it
  // buys. Absent when the author set no target, and in surveys.
  sliderRatio?: number
  sliderScore?: number
  // Matching question (type="match"): row index (as string) → chosen target.
  // See lib/match-question.ts. matchRatio/matchScore are the client-computed
  // correct-rows ratio and partial-credit points (live teacher view only; exam
  // grading re-derives them on the teacher's device). Absent in surveys.
  matchAnswer?: Record<string, string>
  matchRatio?: number
  matchScore?: number
  // Ordering question (type="order"): item indices (authored order 0..N-1) in
  // the student's order; absent until the student moved something. See
  // lib/order-question.ts. Ratio/score: client-computed, like match.
  orderAnswer?: number[]
  orderRatio?: number
  orderScore?: number
  // Cloze question (type="cloze"): gap index (as string) → typed text. See
  // lib/cloze-question.ts. Ratio/score: client-computed, like match.
  clozeAnswer?: Record<string, string>
  clozeRatio?: number
  clozeScore?: number
  // Check mode (feedback="check", the non-exam default): how many times the
  // student pressed Check, and whether the question is finished — correct, or
  // attempts exhausted — which reveals the answer key and locks the inputs.
  // Absent on exam pages, in surveys, and in instant/none feedback modes.
  attempts?: number
  checked?: boolean
  // Finished and right (check mode: Checked + correct; instant mode: answer
  // saved and correct). A question without an answer key counts as solved once
  // finished. Read by <lock> (src/lib/locks.ts). Absent in records saved before
  // 2026-12, on exam pages and in surveys.
  solved?: boolean
}

/**
 * <assess> / <ai-feedback>: the student's answer image and the last completed
 * AI answer for one tag (componentId `ai-feedback-<id>` /
 * `ai-feedback-idx<n>`). Latest save overwrites. The image is saved when sent
 * (before the AI answers), when attached without AI, and on hand-in (strokes).
 */
export interface AIFeedbackData {
  feedback: string       // Markdown answer as streamed, without the ```marks block; '' = no AI answer (yet)
  image: string | null   // JPEG data URL of what was sent, max 1200 px (null if thumbnailing failed)
  marks?: FeedbackMark[] // Located marks on `image` (absent in feedback saved before 2026-10-21)
  savedAt: number        // Unix ms
  collapsed?: boolean    // Student folded the feedback box; absent = open
  imageSource?: 'strokes' | 'upload' // How `image` was made; absent before 2026-12-03 (sent images)
  attempts?: number      // Sends used for `<assess attempts>` (AI feedback received, or attached without ai); absent = 0
}

/**
 * Stroke telemetry sample (collected every Nth stroke)
 */
export interface StrokeTelemetry {
  timestamp: number         // Unix timestamp of stroke completion
  pointCount: number        // Total points in stroke
  totalLengthPx: number     // Total stroke length in pixels
  durationMs: number        // Total stroke duration in milliseconds
  lengthPerPoint: number    // Average distance between points (px)
  durationPerPoint: number  // Time between points (ms) = ~sampling interval
  sectionId: string         // Which heading section the stroke belongs to
  mode: 'draw' | 'erase'
}

/**
 * Annotation telemetry data structure
 */
export interface TelemetryData {
  samples: StrokeTelemetry[]  // Sampled stroke telemetry
  totalStrokeCount: number    // All strokes (not just sampled)
  sessionCount: number        // Drawing sessions
  firstSampleAt: number       // Unix timestamp of first sample
}

export interface PythonFile {
  name: string
  content: string
}

/**
 * Global import files available across Python editors.
 * Stored via useSyncedUserData with two scopes:
 * - Skript-scoped: keyed by skriptId, shared across editors in one skript
 * - Global: keyed by '__global__', shared across all skripts
 */
export interface GlobalImportsData {
  files: PythonFile[]
}

/**
 * Binary file (e.g. uploaded image, CSV, sqlite) attached to a Python editor.
 * Stored via useSyncedUserData with localOnly=true so the sync engine never
 * pushes the bytes to the server. Three scope componentIds:
 *   - `code-editor-{editorId}-binaries` — only this editor
 *   - `binaries:skript:{skriptId}`      — all Python editors in this skript
 *   - `binaries:global`                 — all Python editors anywhere
 */
export interface BinaryFile {
  name: string         // Filename as written into Pyodide's FS, e.g. "photo.jpg"
  bytes: Blob          // Raw file content (Dexie stores Blobs natively)
  sizeBytes: number    // Convenience copy of bytes.size for sorting / size checks
  addedAt: number      // Unix timestamp
  source: 'student'    // Future: 'teacher' for exam-graded files synced back for marking
}

export interface BinaryFileData {
  files: BinaryFile[]
}


/**
 * Options for saving user data
 */
export interface SaveOptions {
  debounce?: number  // Milliseconds to debounce saves (default: 1000)
  immediate?: boolean // Skip debounce and save immediately
}

/**
 * Hook return value
 */
export interface UseUserDataResult<T> {
  data: T | null
  updateData: (data: T, options?: SaveOptions) => Promise<void>
  deleteData: () => Promise<void>
  isLoading: boolean
  isSynced: boolean
  lastUpdated: number | null
}

/**
 * Version history record
 */
/**
 * Type of trigger that produced a version row. Used for per-kind labeling
 * in the history UI ("auto1", "manual2", "check3", "run4"). Legacy rows
 * without `kind` are derived from `isManualSave` at read time.
 */
export type VersionKind = 'auto' | 'manual' | 'check' | 'run'

export interface UserDataVersion {
  id?: number                    // Auto-increment primary key
  userId: string                 // Owning user — part of the [userId+pageId+componentId] secondary index so histories are isolated per user
  siteId?: string                // Site scoping (see UserDataRecord.siteId). Optional only for rows written before Dexie v2; the v2 upgrade stamps them '__legacy__'.
  pageId: string                 // Foreign key to main record
  componentId: string            // Foreign key to main record
  versionNumber: number          // Sequential version number
  dataHash: string               // SHA-256 hash of data for deduplication
  blobId: string                 // Reference to versionBlobs table
  createdAt: number              // Unix timestamp
  label?: string                 // Optional user label ("checkpoint", "before clear")
  sizeBytes: number              // Uncompressed size for metrics
  isManualSave?: boolean         // Legacy: true if manually saved. New code should use `kind` instead.
  kind?: VersionKind             // 'auto' | 'manual' | 'check' | 'run' — drives default labeling in the UI
  // Set after a successful checkpoint POST to /api/user-data/checkpoints.
  // Presence of this id is the "synced" badge in the version-history UI.
  // Stays undefined for purely local rows (autosaves, manual saves that
  // failed to POST, manual saves while on the 402-gated free tier).
  serverCheckpointId?: string
  // Transient: set on the value returned from createVersion when the call
  // was deduped against an existing row. Never persisted to IndexedDB
  // because Dexie ignores fields not declared in the schema. Callers use
  // it to decide whether to fire side effects (e.g. server checkpoint POST).
  isDuplicate?: boolean
}

/**
 * Deduplicated version blob storage
 */
export interface VersionBlob {
  blobId: string                 // SHA-256 hash (primary key)
  data: Blob                     // gzip compressed data
  refCount: number               // How many versions reference this
  createdAt: number              // For cleanup
}

/**
 * Options for creating a version
 */
export interface CreateVersionOptions extends SaveOptions {
  label?: string                 // Optional label for this version
  isManualSave?: boolean         // Legacy. Equivalent to kind: 'manual'.
  kind?: VersionKind             // Preferred over isManualSave for new code.
}

/**
 * Version history summary for UI
 */
export interface VersionSummary {
  id?: number                    // IndexedDB auto-increment id — stable unique key for React lists
  versionNumber: number
  createdAt: number
  label?: string
  sizeBytes: number
  canRestore: boolean
  isManualSave?: boolean
  kind: VersionKind              // Always set in summaries (derived from `kind` or `isManualSave` for legacy rows)
  // True when this version has a corresponding row in the server-side
  // user_data_checkpoints table. Currently only manual saves can be synced.
  synced?: boolean
}
