import { describe, it, expect } from 'vitest'
import {
  formatOrderAnswer,
  initialOrder,
  moveItem,
  normalizeOrder,
  orderResult,
  parseOrderQuestionMarkdown,
  sanitizeOrderAnswer,
} from '@/lib/order-question'
import { parseGradableComponents } from '@/lib/scoring/components'
import { scoreFromRatio } from '@/lib/output-comparison'

describe('initialOrder (seeded shuffle)', () => {
  it('is a permutation, stable for a seed, different between seeds', () => {
    const a = initialOrder(6, 'quiz-r:u1')
    expect([...a].sort()).toEqual([0, 1, 2, 3, 4, 5])
    expect(initialOrder(6, 'quiz-r:u1')).toEqual(a)
    const others = ['u2', 'u3', 'u4', 'u5'].map((u) => initialOrder(6, `quiz-r:${u}`).join())
    expect(others.some((o) => o !== a.join())).toBe(true)
  })

  it('never starts solved when there are 2+ items', () => {
    for (let i = 0; i < 200; i++) {
      const o = initialOrder(2, `seed-${i}`)
      expect(o).toEqual([1, 0])
      const o3 = initialOrder(3, `seed-${i}`)
      expect(o3).not.toEqual([0, 1, 2])
    }
    expect(initialOrder(1, 'x')).toEqual([0])
    expect(initialOrder(0, 'x')).toEqual([])
  })
})

describe('moveItem / normalizeOrder', () => {
  it('moves an entry, clamping the target', () => {
    expect(moveItem([0, 1, 2, 3], 0, 2)).toEqual([1, 2, 0, 3])
    expect(moveItem([0, 1, 2, 3], 3, 0)).toEqual([3, 0, 1, 2])
    expect(moveItem([0, 1, 2], 1, 99)).toEqual([0, 2, 1])
    expect(moveItem([0, 1, 2], 5, 0)).toEqual([0, 1, 2])
  })

  it('normalizeOrder drops invalid/duplicate indices and appends missing ones', () => {
    expect(normalizeOrder([2, 2, 7, -1, 0], 4)).toEqual([2, 0, 1, 3])
    expect(normalizeOrder(null, 3)).toEqual([0, 1, 2])
  })
})

describe('orderResult (longest correctly ordered run)', () => {
  it('correct order = 1, reversed = 0', () => {
    expect(orderResult([0, 1, 2, 3], 4)).toMatchObject({ inOrder: 4, misplaced: 0, ratio: 1 })
    expect(orderResult([3, 2, 1, 0], 4)).toMatchObject({ inOrder: 1, misplaced: 3, ratio: 0 })
  })

  it('one misplaced item costs points / (n − 1) and is the only one marked', () => {
    // Last item moved to the front: only that item has to move.
    const r = orderResult([4, 0, 1, 2, 3], 5)
    expect(r).toMatchObject({ inOrder: 4, misplaced: 1, ratio: 3 / 4 })
    expect(r.positions).toEqual([false, true, true, true, true])
    expect(scoreFromRatio(r.ratio, 4)).toBe(3)
  })

  it('two swapped neighbours: one item has to move', () => {
    const r = orderResult([0, 2, 1, 3], 4)
    expect(r.misplaced).toBe(1)
    expect(r.ratio).toBeCloseTo(2 / 3)
    expect(r.positions.filter((p) => !p)).toHaveLength(1)
  })

  it('no answer scores 0; a single item scores 1', () => {
    expect(orderResult(undefined, 3)).toMatchObject({ ratio: 0, misplaced: 3, positions: [false, false, false] })
    expect(orderResult([0], 1).ratio).toBe(1)
    expect(orderResult([], 0).ratio).toBe(0)
  })

  it('an answer from before items were added is normalized', () => {
    // Stored for 3 items, the author added a 4th: appended at the end.
    expect(orderResult([0, 1, 2], 4).ratio).toBe(1)
  })
})

describe('sanitize + format + parse', () => {
  it('sanitizeOrderAnswer accepts distinct non-negative integers only', () => {
    expect(sanitizeOrderAnswer([2, 0, 1])).toEqual([2, 0, 1])
    expect(sanitizeOrderAnswer([1, 1])).toBeNull()
    expect(sanitizeOrderAnswer([0, -1])).toBeNull()
    expect(sanitizeOrderAnswer([0.5])).toBeNull()
    expect(sanitizeOrderAnswer({ 0: 1 })).toBeNull()
  })

  it('formatOrderAnswer with and without labels', () => {
    expect(formatOrderAnswer([1, 0, 2], ['A', 'B', 'C'])).toBe('B → A → C')
    expect(formatOrderAnswer([1, 0, 2])).toBe('2 → 1 → 3')
    expect(formatOrderAnswer(undefined)).toBe('')
  })

  it('parseOrderQuestionMarkdown counts every <answer> (dense)', () => {
    expect(parseOrderQuestionMarkdown('Prompt\n<answer>Read</answer>\n<answer feedback="x">$a$</answer>\n<answer></answer>')).toEqual([
      'Read',
      '$a$',
      '',
    ])
  })

  it('parseGradableComponents attaches the items of an order question', () => {
    const md = '<question id="r" type="order" points="3">\nOrder:\n<answer>A</answer>\n<answer>B</answer>\n</question>'
    const [c] = parseGradableComponents(md)
    expect(c).toMatchObject({ componentId: 'quiz-r', questionType: 'order', maxPoints: 3, orderItems: ['A', 'B'] })
  })
})
