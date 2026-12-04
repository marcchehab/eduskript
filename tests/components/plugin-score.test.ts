import { describe, it, expect } from 'vitest'
import { capPluginScore } from '@/components/exam/plugin-score'

describe('capPluginScore', () => {
  it('caps the reported score to 0..max', () => {
    expect(capPluginScore(7, 4)).toBe(4)
    expect(capPluginScore(-2, 4)).toBe(0)
    expect(capPluginScore(2.5, 4)).toBe(2.5)
  })

  it('ignores non-numbers', () => {
    expect(capPluginScore('3', 4)).toBeNull()
    expect(capPluginScore(NaN, 4)).toBeNull()
    expect(capPluginScore(undefined, 4)).toBeNull()
  })
})
