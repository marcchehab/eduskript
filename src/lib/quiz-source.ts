/**
 * Source rewrites for the editor's quiz gizmo (components/markdown/question-gizmo.tsx):
 * switch a `<question>`'s type / feedback / attempts, mark answers correct, add an
 * answer. Every function edits only the tags it is about and returns the new page
 * content, or null when the question is not found (stale preview → no-op).
 *
 * The question is addressed by its 1-based source line (data-source-line-start on
 * the rendered card): the first lowercase `<question …>` tag that starts on that
 * line, outside ``` fences. Answers are addressed by their dense index — the nth
 * `<answer>` tag between the opening tag and `</question>`, the same counting as
 * the rendered options (quiz.tsx isAnswerElement), so index i in the preview is
 * index i here.
 *
 * Known limits: string scan, not a parse. A `<question>` inside an HTML comment
 * is matched; an `<answer>` written inside an ```expected fence of the same
 * question is skipped (fence check), but one inside an inline code span is
 * counted. A nested `<question>` is not supported (it is not valid quiz markup
 * anyway). O(n) in content length per call.
 */

import { fencedRanges } from '@/lib/markdown-fences'

// `<question` not followed by `-` (so `<question-steps>` is not a question).
// Attribute values may contain `>`.
const QUESTION_OPEN = /<question(?=[\s>/])(?:[^>"']|"[^"]*"|'[^']*')*>/gi
const ANSWER_OPEN = /<answer(?=[\s>/])(?:[^>"']|"[^"]*"|'[^']*')*>/gi
const QUESTION_CLOSE = /<\/question\s*>/i

interface QuestionBlock {
  /** Offset of `<question`. */
  start: number
  /** The opening tag text. */
  open: string
  /** Offset of `</question>`. */
  closeStart: number
  /** Opening `<answer …>` tags, in order, with their offsets. */
  answers: Array<{ start: number; text: string }>
}

const inRanges = (pos: number, ranges: Array<[number, number]>) => ranges.some(([s, e]) => pos >= s && pos <= e)

function lineStartOffset(content: string, line: number): number | null {
  if (line < 1) return null
  let offset = 0
  for (let l = 1; l < line; l++) {
    const nl = content.indexOf('\n', offset)
    if (nl === -1) return null
    offset = nl + 1
  }
  return offset
}

/** The `<question>` block whose opening tag starts on `line`, or null. */
export function findQuestionBlock(content: string, line: number): QuestionBlock | null {
  const lineStart = lineStartOffset(content, line)
  if (lineStart === null) return null
  const nl = content.indexOf('\n', lineStart)
  const lineEnd = nl === -1 ? content.length : nl
  const fences = fencedRanges(content)

  QUESTION_OPEN.lastIndex = lineStart
  let match: RegExpExecArray | null
  while ((match = QUESTION_OPEN.exec(content)) && match.index <= lineEnd) {
    if (inRanges(match.index, fences)) continue
    const openEnd = match.index + match[0].length
    const closeRel = content.slice(openEnd).search(QUESTION_CLOSE)
    if (closeRel === -1) return null
    const closeStart = openEnd + closeRel
    const answers: QuestionBlock['answers'] = []
    ANSWER_OPEN.lastIndex = openEnd
    let a: RegExpExecArray | null
    while ((a = ANSWER_OPEN.exec(content)) && a.index < closeStart) {
      if (!inRanges(a.index, fences)) answers.push({ start: a.index, text: a[0] })
    }
    return { start: match.index, open: match[0], closeStart, answers }
  }
  return null
}

/**
 * Set (value string) or remove (null) one attribute of a tag's opening text.
 * Handles quoted and bare attributes (`<answer correct>`). `value` must not
 * contain `"`; callers pass fixed values.
 */
export function setAttr(tag: string, attr: string, value: string | null): string {
  // Walk the attributes token by token, so text inside another attribute's
  // value (feedback="is correct") is never taken for the attribute itself.
  const name = tag.match(/^<[\w-]+/)?.[0] ?? ''
  const ATTR = /\s+([^\s=>/"']+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?/y
  let pos = name.length
  ATTR.lastIndex = pos
  let stripped = name
  let m: RegExpExecArray | null
  while ((m = ATTR.exec(tag))) {
    if (m[1].toLowerCase() !== attr.toLowerCase()) stripped += m[0]
    pos = ATTR.lastIndex
  }
  stripped += tag.slice(pos)
  if (value === null) return stripped
  return stripped.replace(/\s*(\/?>)$/, (_, end: string) => ` ${attr}="${value}"${end === '/>' ? ' />' : '>'}`)
}

function replaceAt(content: string, start: number, oldText: string, newText: string): string {
  return content.slice(0, start) + newText + content.slice(start + oldText.length)
}

/** Set or remove an attribute on the question's opening tag. */
export function setQuestionAttr(content: string, line: number, attr: string, value: string | null): string | null {
  const block = findQuestionBlock(content, line)
  if (!block) return null
  return replaceAt(content, block.start, block.open, setAttr(block.open, attr, value))
}

/**
 * Mark answer `index` correct or not. `exclusive` (single choice) also clears
 * every other answer when marking one correct. Writes `correct="true"` (the
 * documented form) and drops the legacy `is="correct"`. Null when the question
 * or the answer is not found.
 */
export function setAnswerCorrect(content: string, line: number, index: number, correct: boolean, exclusive = false): string | null {
  const block = findQuestionBlock(content, line)
  if (!block || index < 0 || index >= block.answers.length) return null
  // Rewrite from the last answer backwards so earlier offsets stay valid.
  let next = content
  for (let i = block.answers.length - 1; i >= 0; i--) {
    const a = block.answers[i]
    let want: boolean | undefined
    if (i === index) want = correct
    else if (exclusive && correct) want = false
    if (want === undefined) continue
    const rewritten = setAttr(setAttr(a.text, 'is', null), 'correct', want ? 'true' : null)
    if (rewritten !== a.text) next = replaceAt(next, a.start, a.text, rewritten)
  }
  return next
}

/**
 * Add `<answer>label</answer>` as the last answer: on its own line after the
 * line of the last answer's closing tag (same indentation as that answer), or
 * on a new line before `</question>` when the question has no answers yet.
 */
export function addAnswer(content: string, line: number, label = 'New answer'): string | null {
  const block = findQuestionBlock(content, line)
  if (!block) return null
  const tag = `<answer>${label}</answer>`
  const last = block.answers[block.answers.length - 1]
  if (!last) {
    const lineStart = content.lastIndexOf('\n', block.closeStart - 1) + 1
    const before = content.slice(lineStart, block.closeStart)
    // `</question>` on its own line: insert a line above it; else break before it.
    if (before.trim() === '') return content.slice(0, lineStart) + before + tag + '\n' + content.slice(lineStart)
    return content.slice(0, block.closeStart) + '\n' + tag + '\n' + content.slice(block.closeStart)
  }
  const closeRel = content.slice(last.start, block.closeStart).search(/<\/answer\s*>/i)
  const afterAnswer = closeRel === -1 ? last.start + last.text.length : last.start + closeRel
  const eol = content.indexOf('\n', afterAnswer)
  const lastLineStart = content.lastIndexOf('\n', last.start - 1) + 1
  const indent = content.slice(lastLineStart, last.start).match(/^[ \t]*/)?.[0] ?? ''
  // The closing </question> sits on the same line as the last answer: break before it.
  if (eol === -1 || eol > block.closeStart) {
    return content.slice(0, block.closeStart) + '\n' + indent + tag + '\n' + content.slice(block.closeStart)
  }
  return content.slice(0, eol) + '\n' + indent + tag + content.slice(eol)
}
