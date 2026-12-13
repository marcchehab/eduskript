/**
 * Locked lines for the code editor: ```python editor locked="1,4-6"
 *
 * The listed lines of the starter code can't be edited by the student but stay
 * part of the program (Run and Check execute them like any other line).
 *
 * How the locked lines are found in a document: by content, not by line number.
 * Locked lines can't change, so they appear verbatim and in starter order in
 * any document the student produced, including saved code from an earlier
 * visit. We scan the document top to bottom and take the first exact match for
 * each locked starter line in turn (O(lines)).
 *
 * While the student types, the locked ranges are mapped through each edit (so
 * an Enter at the end of the line above moves the lock down with it). Nothing
 * can be inserted at the very start of a locked line; consequence: above a
 * locked line 1 no new line can be added. A programmatic
 * replacement (restore saved code, version restore, reset) carries no
 * userEvent; then the ranges are recomputed by content.
 *
 * Known limitations (accepted, see discussion 2026-12-13):
 * - If the student types an exact copy of a locked line above the original,
 *   the copy gets locked instead of the original. Same text, so harmless.
 * - If the teacher changes a locked line after students saved code, the old
 *   line is no longer found in their saved code and stays unlocked.
 * - Only the editor's first file (the code block's own content) is locked.
 */
import { EditorState, RangeSet, RangeSetBuilder, StateField, type Extension, type Text, type Transaction } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'

/** Parse "1,4-6" into sorted 1-based line numbers. Invalid parts are ignored. */
export function parseLockedLines(attr: string | undefined): number[] {
  if (!attr) return []
  const out = new Set<number>()
  for (const part of attr.split(',')) {
    const m = part.trim().match(/^(\d+)(?:-(\d+))?$/)
    if (!m) continue
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a
    for (let n = Math.min(a, b); n <= Math.max(a, b); n++) if (n >= 1) out.add(n)
  }
  return [...out].sort((x, y) => x - y)
}

/** Texts of the locked starter lines, in order. Line numbers past the end are dropped. */
export function lockedLineTexts(starter: string, lines: number[]): string[] {
  const all = starter.split('\n')
  return lines.filter(n => n <= all.length).map(n => all[n - 1])
}

/**
 * Find the locked lines in `doc` by content (greedy, top to bottom).
 * Returns 1-based line numbers of the matches.
 */
export function matchLockedLines(docLines: string[], texts: string[]): number[] {
  const found: number[] = []
  let j = 0
  for (let i = 0; i < docLines.length && j < texts.length; i++) {
    if (docLines[i] === texts[j]) { found.push(i + 1); j++ }
  }
  return found
}

const lockedMark = Decoration.mark({})
const lockedLineDeco = Decoration.line({ class: 'cm-locked-line' })

// Each locked line is a range [line.from, line.to + 1) — the trailing newline
// included, so joining the next line onto it is blocked too. The last line of
// the document has no newline; its range ends at line.to.
function rangesFor(doc: Text, texts: string[]): RangeSet<Decoration> {
  const lines: string[] = []
  for (let i = 1; i <= doc.lines; i++) lines.push(doc.line(i).text)
  const b = new RangeSetBuilder<Decoration>()
  for (const n of matchLockedLines(lines, texts)) {
    const line = doc.line(n)
    b.add(line.from, Math.min(line.to + 1, doc.length), lockedMark)
  }
  return b.finish()
}

const TYPING_EVENTS = ['input', 'delete', 'move', 'select'] as const
const isTyping = (tr: Transaction) => TYPING_EVENTS.some(e => tr.isUserEvent(e))

/** Does this transaction change text inside (or join onto) a locked line? */
function touchesLocked(tr: Transaction, ranges: RangeSet<Decoration>, docLength: number): boolean {
  let hit = false
  tr.changes.iterChanges((fromA, toA) => {
    if (hit) return
    ranges.between(Math.max(0, fromA - 1), Math.min(docLength, toA + 1), (from, to) => {
      const lastLine = to === docLength && tr.startState.doc.sliceString(to - 1, to) !== '\n'
      if (fromA === toA) {
        // Insertion: blocked anywhere in the line, its start included (typing
        // there would edit the line; Enter there behaved unlike Backspace).
        // Allowed after its newline, i.e. at the start of the next line.
        if (fromA >= from && (fromA < to || (lastLine && fromA === to))) hit = true
      } else if (fromA < to && toA > from) {
        hit = true // deletion overlaps the locked line
      } else if (toA === from) {
        hit = true // deletes the newline before it: would join it onto the previous line
      }
      return hit ? false : undefined
    })
  })
  return hit
}

/**
 * CodeMirror extension that locks the given starter lines.
 * Returns [] when nothing is locked, so callers can always spread it in.
 */
export function lockedLines(texts: string[]): Extension {
  if (texts.length === 0) return []

  const field = StateField.define<RangeSet<Decoration>>({
    create: state => rangesFor(state.doc, texts),
    update(ranges, tr) {
      if (!tr.docChanged) return ranges
      return isTyping(tr) ? ranges.map(tr.changes) : rangesFor(tr.state.doc, texts)
    },
  })

  const lineDecorations = EditorView.decorations.compute([field], state => {
    const b = new RangeSetBuilder<Decoration>()
    const cursor = state.field(field).iter()
    for (; cursor.value; cursor.next()) b.add(state.doc.lineAt(cursor.from).from, state.doc.lineAt(cursor.from).from, lockedLineDeco)
    return b.finish() as DecorationSet
  })

  const filter = EditorState.changeFilter.of(tr => {
    // Only the student's own typing is filtered; programmatic replacements
    // (restore, reset, undo of those) pass and trigger a content re-match.
    if (!isTyping(tr)) return true
    return !touchesLocked(tr, tr.startState.field(field), tr.startState.doc.length)
  })

  const theme = EditorView.theme({
    '.cm-locked-line': {
      backgroundColor: 'color-mix(in srgb, currentColor 10%, transparent)',
      boxShadow: 'inset 3px 0 0 color-mix(in srgb, currentColor 55%, transparent)',
      cursor: 'not-allowed',
    },
  })

  return [field, lineDecorations, filter, theme]
}
