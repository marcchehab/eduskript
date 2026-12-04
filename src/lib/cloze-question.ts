/**
 * Cloze questions (`<question type="cloze">`, "Lückentext"): pure helpers
 * shared by the markdown preprocessing (lib/markdown-compiler.ts), the rehype
 * pass that turns gaps into elements (lib/rehype-plugins/cloze-gaps.ts), the
 * quiz widget (components/markdown/quiz.tsx + cloze-gap.tsx), the server-side
 * page parser (lib/scoring/components.ts), teacher answer rendering and the
 * survey-responses route.
 *
 * Authoring: the running text is the question body; every `{{…}}` is a gap,
 * `|` separates accepted answers:
 *
 *   <question id="c" type="cloze" points="2">
 *   The capital of Switzerland is {{Bern}}, of Italy {{Rome|Roma}}.
 *   </question>
 *
 * - Gaps are indexed densely (0..N-1) in document order. Adding a gap before
 *   existing ones after students answered shifts their stored answers.
 * - Comparison (normalizeGapText): Unicode NFC, trimmed, inner whitespace runs
 *   collapsed to one space. Case-sensitive unless the question has
 *   `ignore-case="true"`; `ignore-whitespace="true"` drops all whitespace
 *   ("x=3" equals "x = 3"). Same attribute names as the text auto-check.
 * - Stored answer: `QuizData.clozeAnswer = { "<gap index>": "<typed text>" }`.
 * - Score: points × (correct gaps / gaps), rounded to 0.1 (scoreFromRatio).
 *
 * How a gap gets from the source to an input field:
 *   1. expandClozeGaps (string pass, line-count preserving) replaces each
 *      `{{…}}` inside a cloze question with an inert token `ESGAP<hex>Z`
 *      (hex = UTF-8 of the raw spec). Letters and digits only, so markdown
 *      parsing (emphasis, tables, `|`) cannot alter the answers.
 *   2. rehypeClozeGaps turns each token into `<cloze-gap data-gap="i">` and
 *      stores all accepted answers on the question as `data-cloze` (JSON).
 *
 * Known limits: gaps are not converted inside ``` fences or `$…$` math (they
 * stay literal `{{…}}`); they ARE converted in inline code. An answer cannot
 * contain `|`, `{`, `}` or a line break. The accepted answers are in the page
 * HTML (like `correct="true"` of choice questions): the check runs in the
 * browser.
 */

/** Stored answer: gap index (as string) → typed text. */
export type ClozeAnswer = Record<string, string>

export interface ClozeOptions {
  ignoreCase?: boolean
  ignoreWhitespace?: boolean
}

const FENCE_RE = /^[ \t]*(```|~~~)/
// One scanner for question tags, math spans (skipped) and gaps. `<question`
// must not match `<question-steps>`.
const SCAN_RE = /(<question(?=[\s>/])(?:[^>"']|"[^"]*"|'[^']*')*>)|(<\/question\s*>)|(\$\$[^\n]*?\$\$|\$[^$\n]+?\$)|\{\{([^{}\n]+)\}\}/gi

/** Accepted answers of a gap spec ("Rome| Roma " → ["Rome", "Roma"]). */
export function parseGapSpec(spec: string): string[] {
  return spec.split('|').map((s) => s.trim()).filter((s) => s !== '')
}

function isClozeTag(tag: string): boolean {
  const m = tag.match(/\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i)
  return ((m?.[1] ?? m?.[2] ?? m?.[3]) ?? '').trim().toLowerCase() === 'cloze'
}

/**
 * Walk the lines of `markdown`, calling `onGap(spec)` for every gap that lies
 * inside a cloze question (or anywhere, when `inCloze` starts true — the
 * question body alone), outside fences and math. `onGap` returns the
 * replacement text or undefined to keep the gap literal. Returns the rewritten
 * markdown. Line count is preserved. O(length).
 */
function scanGaps(markdown: string, inCloze: boolean, onGap: (spec: string) => string | undefined): string {
  let inFence = false
  let cloze = inCloze
  return markdown
    .split('\n')
    .map((line) => {
      if (FENCE_RE.test(line)) {
        inFence = !inFence
        return line
      }
      if (inFence) return line
      return line.replace(SCAN_RE, (m, open: string | undefined, close: string | undefined, math: string | undefined, gap: string | undefined) => {
        if (open) {
          cloze = isClozeTag(open)
          return m
        }
        if (close) {
          cloze = inCloze
          return m
        }
        if (math || gap === undefined || !cloze) return m
        if (parseGapSpec(gap).length === 0) return m
        return onGap(gap) ?? m
      })
    })
    .join('\n')
}

function toHex(s: string): string {
  return Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, '0')).join('')
}

function fromHex(hex: string): string {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return new TextDecoder().decode(bytes)
}

/** Matches one gap token produced by expandClozeGaps; group 1 = hex spec. */
export const CLOZE_TOKEN_RE = /ESGAP((?:[0-9a-f]{2})+)Z/g

/** Decode a token's hex back into the accepted answers. */
export function decodeGapToken(hex: string): string[] {
  try {
    return parseGapSpec(fromHex(hex))
  } catch {
    return []
  }
}

/**
 * Preprocessing step (markdown-compiler.ts preprocessMarkdown): replace the
 * gaps of every cloze question with inert tokens. Line-count preserving.
 */
export function expandClozeGaps(markdown: string): string {
  if (!markdown.includes('{{')) return markdown
  return scanGaps(markdown, false, (spec) => `ESGAP${toHex(spec)}Z`)
}

/**
 * Preprocessing step after normalizeQuestionSpacing: put a blank line before
 * the `</question>` of a cloze question when the line above is markdown text
 * (not an `</answer>`). Without it the closing tag is parsed as inline HTML
 * inside the last paragraph or list item, the HTML parser ignores an end tag
 * there, and the question swallows the rest of the page. Only inserts blank
 * lines, which preprocessMarkdown's lineMap supports. Fences are skipped.
 */
export function separateClozeClose(markdown: string): string {
  if (!/type\s*=\s*["']?cloze/i.test(markdown)) return markdown
  const out: string[] = []
  let inFence = false
  let cloze = false
  for (const line of markdown.split('\n')) {
    if (FENCE_RE.test(line)) inFence = !inFence
    if (!inFence) {
      const open = line.match(/<question(?=[\s>/])(?:[^>"']|"[^"]*"|'[^']*')*>/i)
      if (open) cloze = isClozeTag(open[0])
      if (cloze && /^[ \t]*<\/question\s*>/i.test(line)) {
        const prev = out[out.length - 1]
        if (prev !== undefined && prev.trim() !== '' && !/<\/answer\s*>\s*$/i.test(prev) && !open) out.push('')
        cloze = false
      }
    }
    out.push(line)
  }
  return out.join('\n')
}

/**
 * Accepted answers per gap from a cloze question's raw markdown body (the
 * text between `<question …>` and `</question>`), in gap order. Same scanner
 * as expandClozeGaps, so indices agree with the rendered gaps.
 */
export function parseClozeQuestionMarkdown(body: string): string[][] {
  const gaps: string[][] = []
  scanGaps(body, true, (spec) => {
    gaps.push(parseGapSpec(spec))
    return undefined
  })
  return gaps
}

/** Normalize typed or accepted text for comparison (see module comment). */
export function normalizeGapText(s: string, opts: ClozeOptions = {}): string {
  let out = s.normalize('NFC').trim().replace(/\s+/g, ' ')
  if (opts.ignoreWhitespace) out = out.replace(/\s/g, '')
  if (opts.ignoreCase) out = out.toLowerCase()
  return out
}

/** True when `typed` equals one of the accepted answers after normalization. */
export function gapCorrect(typed: string, accepted: string[], opts: ClozeOptions = {}): boolean {
  const t = normalizeGapText(typed, opts)
  if (t === '') return false
  return accepted.some((a) => normalizeGapText(a, opts) === t)
}

export interface ClozeResult {
  correct: number
  total: number
  /** correct / total; 0 when there are no gaps. */
  ratio: number
  /** Per gap: true/false, or null when the gap is empty. */
  gaps: Array<boolean | null>
}

/** Compare a stored answer with the key (key[i] = accepted answers of gap i). O(gaps × alternatives). */
export function clozeResult(answer: ClozeAnswer | null | undefined, key: string[][], opts: ClozeOptions = {}): ClozeResult {
  const gaps = key.map((accepted, i) => {
    const typed = answer?.[String(i)] ?? ''
    if (typed.trim() === '') return null
    return gapCorrect(typed, accepted, opts)
  })
  const correct = gaps.filter((g) => g === true).length
  const total = key.length
  return { correct, total, ratio: total > 0 ? correct / total : 0, gaps }
}

/** Number of gaps with non-blank text. */
export function filledGapCount(answer: ClozeAnswer | null | undefined): number {
  if (!answer) return 0
  return Object.values(answer).filter((v) => typeof v === 'string' && v.trim() !== '').length
}

const MAX_GAPS = 200
const MAX_GAP_LENGTH = 500

/**
 * Validate an untrusted answer (survey POST): an object of non-negative integer
 * keys → strings. Drops invalid entries; null when the shape is wrong.
 */
export function sanitizeClozeAnswer(value: unknown): ClozeAnswer | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const out: ClozeAnswer = {}
  let n = 0
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (!/^\d{1,4}$/.test(k)) continue
    if (typeof v !== 'string' || v.length > MAX_GAP_LENGTH) continue
    if (++n > MAX_GAPS) break
    out[String(Number(k))] = v
  }
  return out
}

/**
 * One-line text rendering for teachers / LLMs / CSV: "1: Bern; 2: (blank)".
 * With `key`, every gap is listed (blank ones too) and wrong ones get the
 * expected answer: "2: Rom (expected: Rome)".
 */
export function formatClozeAnswer(answer: ClozeAnswer | null | undefined, key?: string[][], opts: ClozeOptions = {}): string {
  if (!answer && !key) return ''
  const indices = new Set<number>(Object.keys(answer ?? {}).map(Number).filter(Number.isInteger))
  key?.forEach((_, i) => indices.add(i))
  return [...indices]
    .sort((a, b) => a - b)
    .map((i) => {
      const typed = answer?.[String(i)]?.trim() || '(blank)'
      const accepted = key?.[i]
      const wrong = accepted && accepted.length > 0 && !gapCorrect(answer?.[String(i)] ?? '', accepted, opts)
      return `${i + 1}: ${typed}${wrong ? ` (expected: ${accepted[0]})` : ''}`
    })
    .join('; ')
}

/** Input width (in `ch`) for a gap: longest accepted answer + 2, between 4 and 30. */
export function gapWidth(accepted: string[]): number {
  const longest = accepted.reduce((m, a) => Math.max(m, [...a].length), 0)
  return Math.min(30, Math.max(4, longest + 2))
}
