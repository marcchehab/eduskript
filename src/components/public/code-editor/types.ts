// TypeScript types for Code Editor (Python, JavaScript, SQL)

export enum RunState {
  STOPPED = 'stopped',
  RUNNING = 'running',
  PAUSED = 'paused',
}

export enum OutputLevel {
  OUTPUT = 'output',
  ERROR = 'error',
  WARNING = 'warning',
}

export interface SqlResultSet {
  columns: string[]
  values: any[][]
}

export interface OutputEntry {
  message: string
  level: OutputLevel
  timestamp: number
  isHtml?: boolean // For rendering matplotlib plots and rich output
  sqlResults?: SqlResultSet[] // For SQL query results
  truncationNotice?: boolean // "Output truncated" hint, see output-cap.ts
}

export interface PythonFile {
  name: string
  content: string
}

export interface PythonEditorConfig {
  files: PythonFile[]
  activeFileIndex: number
  showTurtle: boolean
  showOutput: boolean
}

// Skulpt type declarations
declare global {
  interface Window {
    Sk: any
  }
}

export interface SkulptError {
  tp$name: string
  toString(): string
}

export interface SkulptConfig {
  output?: (text: string) => void
  inputfun?: (prompt: string) => Promise<string>
  inputfunTakesPrompt?: boolean
  read?: (filename: string) => string
  __future__?: any
  python3?: boolean
  execLimit?: number
  /** ms between optional Sk.yield suspensions (lets the browser repaint) */
  yieldLimit?: number
}

// Python check types

export interface PythonCheckResult {
  index: number
  passed: boolean
  label: string    // assertion message or auto-generated
  error?: string   // error details on failure
}

export interface PythonCheckData {
  checksUsed: number
  maxChecks: number | null
  points: number
  earnedPoints: number
  lastResults: PythonCheckResult[]
  lastCheckedAt: number
  /** All stages passed (single-stage: all tests). Read by <lock> (src/lib/locks.ts). Absent before 2026-12. */
  solved?: boolean
}
