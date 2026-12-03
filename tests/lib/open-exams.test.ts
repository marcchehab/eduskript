import { describe, it, expect, beforeEach, vi } from 'vitest'

// "Open" section of My Assessments: which assigned assessments a student still
// has to do (src/lib/exam-state.ts pickOpenExams / listOpenExamsForStudent).

const mocks = vi.hoisted(() => ({ findMany: vi.fn() }))
vi.mock('@/lib/prisma', () => ({ prisma: { examState: { findMany: mocks.findMany } } }))

import { pickOpenExams, listOpenExamsForStudent } from '@/lib/exam-state'

const row = (pageId: string, state: string, opts: { siteId?: string; studentId?: string | null } = {}) => ({
  pageId,
  siteId: opts.siteId ?? 'siteA',
  studentId: opts.studentId ?? null,
  state,
  page: { title: `T ${pageId}`, examSettings: null },
})
const key = (p: string, s = 'siteA') => `${p}\u0000${s}`

describe('pickOpenExams', () => {
  it('keeps lobby and open, drops closed and hidden', () => {
    const out = pickOpenExams([row('p1', 'open'), row('p2', 'lobby'), row('p3', 'closed'), row('p4', 'hidden')], new Set())
    expect(out.map((o) => [o.pageId, o.state])).toEqual([['p1', 'open'], ['p2', 'lobby']])
  })

  it('drops assessments already handed in on that site only', () => {
    const out = pickOpenExams(
      [row('p1', 'open', { siteId: 'siteA' }), row('p1', 'open', { siteId: 'siteB' })],
      new Set([key('p1', 'siteA')]),
    )
    expect(out.map((o) => o.siteId)).toEqual(['siteB'])
  })

  it('takes the most open class row when the student is in several classes', () => {
    const out = pickOpenExams([row('p1', 'closed'), row('p1', 'open'), row('p1', 'lobby')], new Set())
    expect(out).toHaveLength(1)
    expect(out[0].state).toBe('open')
  })

  it('lets a per-student override win over the class row', () => {
    expect(pickOpenExams([row('p1', 'open'), row('p1', 'closed', { studentId: 's1' })], new Set())).toEqual([])
    const out = pickOpenExams([row('p1', 'closed'), row('p1', 'open', { studentId: 's1' })], new Set())
    expect(out[0].state).toBe('open')
  })

  it('ignores legacy rows without a site', () => {
    expect(pickOpenExams([row('p1', 'open', { siteId: '' })], new Set())).toEqual([])
  })
})

describe('listOpenExamsForStudent', () => {
  beforeEach(() => vi.clearAllMocks())

  it('queries override + class rows on published pages, without a state filter', async () => {
    mocks.findMany.mockResolvedValue([row('p1', 'open')])
    const out = await listOpenExamsForStudent('s1', new Set())
    expect(out).toHaveLength(1)
    const where = mocks.findMany.mock.calls[0][0].where
    expect(where.state).toBeUndefined()
    expect(where.page).toEqual({ pageType: 'exam', isPublished: true, skript: { isPublished: true } })
    expect(where.OR).toEqual([
      { studentId: 's1' },
      { studentId: null, class: { memberships: { some: { studentId: 's1' } } } },
    ])
  })
})
