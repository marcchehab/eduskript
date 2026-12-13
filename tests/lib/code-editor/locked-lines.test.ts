import { describe, it, expect } from 'vitest'
import { EditorState, type TransactionSpec } from '@codemirror/state'
import { parseLockedLines, lockedLineTexts, matchLockedLines, lockedLines } from '@/lib/code-editor/locked-lines'

const make = (doc: string, starter: string, lines: number[]) =>
  EditorState.create({ doc, extensions: lockedLines(lockedLineTexts(starter, lines)) })

/** Apply a user edit; returns the new doc (unchanged if the filter blocked it). */
function type(state: EditorState, spec: TransactionSpec, userEvent = 'input.type'): EditorState {
  return state.update({ ...spec, userEvent }).state
}

describe('parseLockedLines', () => {
  it('parses single lines and ranges', () => {
    expect(parseLockedLines('1,4-6')).toEqual([1, 4, 5, 6])
    expect(parseLockedLines(' 3 , x, 2-1 ')).toEqual([1, 2, 3])
    expect(parseLockedLines(undefined)).toEqual([])
  })
})

describe('matchLockedLines', () => {
  it('finds locked lines by content in order', () => {
    expect(matchLockedLines(['a', 'neu', 'velo', 'b'], ['velo'])).toEqual([3])
    expect(matchLockedLines(['x', 'y'], ['velo'])).toEqual([])
  })
})

describe('lockedLines extension', () => {
  const starter = 'hallo\nvelo\nfertig'

  it('blocks typing inside a locked line', () => {
    const s = make(starter, starter, [2])
    expect(type(s, { changes: { from: 8, insert: 'X' } }).doc.toString()).toBe(starter) // inside "velo"
    expect(type(s, { changes: { from: 10, insert: 'X' } }).doc.toString()).toBe(starter) // end of "velo"
    expect(type(s, { changes: { from: 6, insert: '\n' } }).doc.toString()).toBe(starter) // Enter at start of "velo"
  })

  it('allows Enter at the end of the line above and moves the lock down', () => {
    const s = make(starter, starter, [2])
    const s2 = type(s, { changes: { from: 5, insert: '\n' } })
    expect(s2.doc.toString()).toBe('hallo\n\nvelo\nfertig')
    // the new empty line 2 is editable, "velo" (now line 3) is still locked
    const s3 = type(s2, { changes: { from: 6, insert: 'neu' } })
    expect(s3.doc.toString()).toBe('hallo\nneu\nvelo\nfertig')
    expect(type(s3, { changes: { from: 11, insert: 'X' } }).doc.toString()).toBe('hallo\nneu\nvelo\nfertig')
  })

  it('blocks joining lines onto or from the locked line', () => {
    const s = make(starter, starter, [2])
    expect(type(s, { changes: { from: 5, to: 6 } }, 'delete.backward').doc.toString()).toBe(starter) // backspace at start of velo
    expect(type(s, { changes: { from: 10, to: 11 } }, 'delete.backward').doc.toString()).toBe(starter) // backspace at start of fertig
  })

  it('leaves other lines editable', () => {
    const s = make(starter, starter, [2])
    expect(type(s, { changes: { from: 11, to: 17, insert: 'ende' } }).doc.toString()).toBe('hallo\nvelo\nende')
  })

  it('locks the last line (no trailing newline) including its end', () => {
    const s = make(starter, starter, [3])
    expect(type(s, { changes: { from: 17, insert: '!' } }).doc.toString()).toBe(starter)
  })

  it('finds the lock in saved code and after a programmatic replace', () => {
    const saved = 'neu\nhallo\nvelo\nfertig'
    const s = make(saved, starter, [2])
    expect(type(s, { changes: { from: 12, insert: 'X' } }).doc.toString()).toBe(saved)
    const replaced = s.update({ changes: { from: 0, to: s.doc.length, insert: 'velo\nzwei' } }).state
    expect(type(replaced, { changes: { from: 2, insert: 'X' } }).doc.toString()).toBe('velo\nzwei')
  })
})
