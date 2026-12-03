import { describe, it, expect } from 'vitest'
import { applyEdits, requireOneOf } from '@/lib/mcp/apply-edits'

describe('applyEdits', () => {
  it('applies edits in order', () => {
    expect(applyEdits('a b c', [{ old: 'b', new: 'B' }, { old: 'B c', new: 'X' }])).toBe('a X')
  })
  it('deletes with empty new', () => {
    expect(applyEdits('keep drop', [{ old: ' drop', new: '' }])).toBe('keep')
  })
  it('rejects missing and ambiguous old, all or nothing', () => {
    expect(() => applyEdits('a a', [{ old: 'a', new: 'x' }])).toThrow(/found 2 times/)
    expect(() => applyEdits('abc', [{ old: 'b', new: 'B' }, { old: 'zz', new: 'y' }])).toThrow(/Edit 2: .*found 0 times/)
  })
  it('treats $ patterns literally', () => {
    expect(applyEdits('x', [{ old: 'x', new: '$& $1' }])).toBe('$& $1')
  })
})

describe('requireOneOf', () => {
  it('refuses both', () => {
    expect(() => requireOneOf('full', [{ old: 'a', new: 'b' }], 'content')).toThrow(/either/)
  })
})
