import { describe, it, expect, beforeEach, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  mockPrisma: { examSubmission: { findMany: vi.fn() } },
  getCurrentReturnsForStudent: vi.fn(),
  computeExamGrades: vi.fn(),
  listOpenExamsForStudent: vi.fn(),
  getExamUrl: vi.fn(),
}))

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }))
vi.mock('@/lib/auth', () => ({ authOptions: {} }))
vi.mock('@/lib/prisma', () => ({ prisma: mocks.mockPrisma }))
vi.mock('@/lib/scoring/return-state', () => ({
  getCurrentReturnsForStudent: mocks.getCurrentReturnsForStudent,
  pageSiteKey: (p: string, s: string) => `${p}\u0000${s}`,
}))
vi.mock('@/lib/scoring/aggregate', () => ({ computeExamGrades: mocks.computeExamGrades }))
vi.mock('@/lib/scoring/auth', () => ({ getExamUrl: mocks.getExamUrl }))
vi.mock('@/lib/exam-state', () => ({ listOpenExamsForStudent: mocks.listOpenExamsForStudent }))

import { getServerSession } from 'next-auth'
import { GET } from '@/app/api/student/my-exams/route'

const sub = (pageId: string, siteId = 'site-a') => ({
  pageId,
  siteId,
  submittedAt: new Date('2026-10-01T08:00:00Z'),
  page: { title: `Exam ${pageId}` },
})
const key = (p: string, s = 'site-a') => `${p}\u0000${s}`

describe('GET /api/student/my-exams', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: 'stu1' } } as never)
    mocks.getExamUrl.mockResolvedValue('/exam/site-a/sk/p')
    mocks.listOpenExamsForStudent.mockResolvedValue([])
  })

  it('lists open assessments with kind and URL, excluding handed-in ones via the submitted keys', async () => {
    mocks.mockPrisma.examSubmission.findMany.mockResolvedValue([sub('p1')])
    mocks.getCurrentReturnsForStudent.mockResolvedValue(new Map())
    mocks.listOpenExamsForStudent.mockResolvedValue([
      { pageId: 'p2', siteId: 'site-a', state: 'open', title: 'A2', examSettings: { kind: 'assignment' } },
      { pageId: 'p3', siteId: 'site-a', state: 'lobby', title: 'E3', examSettings: { requireSEB: true } },
    ])
    const body = await (await GET()).json()
    expect(mocks.listOpenExamsForStudent).toHaveBeenCalledWith('stu1', new Set([key('p1')]))
    expect(body.open).toEqual([
      { pageId: 'p2', siteId: 'site-a', title: 'A2', kind: 'assignment', state: 'open', examUrl: '/exam/site-a/sk/p' },
      { pageId: 'p3', siteId: 'site-a', title: 'E3', kind: 'exam', state: 'lobby', examUrl: '/exam/site-a/sk/p' },
    ])
  })

  it('drops open assessments whose URL cannot be resolved', async () => {
    mocks.mockPrisma.examSubmission.findMany.mockResolvedValue([])
    mocks.getCurrentReturnsForStudent.mockResolvedValue(new Map())
    mocks.listOpenExamsForStudent.mockResolvedValue([
      { pageId: 'p2', siteId: 'gone', state: 'open', title: 'A2', examSettings: null },
    ])
    mocks.getExamUrl.mockResolvedValue(null)
    const body = await (await GET()).json()
    expect(body.open).toEqual([])
  })

  it('includes grade and points for returned exams, none for pending ones', async () => {
    mocks.mockPrisma.examSubmission.findMany.mockResolvedValue([sub('p1'), sub('p2')])
    mocks.getCurrentReturnsForStudent.mockResolvedValue(
      new Map([
        [key('p1'), { returned: true, score: 10, at: new Date('2026-10-02T08:00:00Z'), by: 't1', grade: 4.3, totalEarned: 10, totalMax: 15 }],
      ]),
    )
    const body = await (await GET()).json()
    const p1 = body.exams.find((e: { pageId: string }) => e.pageId === 'p1')
    const p2 = body.exams.find((e: { pageId: string }) => e.pageId === 'p2')
    expect(p1).toMatchObject({ status: 'returned', grade: 4.3, totalEarned: 10, totalMax: 15 })
    expect(p2).toMatchObject({ status: 'submitted', grade: null, totalEarned: null, totalMax: null })
  })

  it('falls back to a live recompute for legacy returns without a snapshot', async () => {
    mocks.mockPrisma.examSubmission.findMany.mockResolvedValue([sub('p1')])
    mocks.getCurrentReturnsForStudent.mockResolvedValue(
      new Map([
        [key('p1'), { returned: true, score: null, at: new Date(), by: null, grade: null, totalEarned: null, totalMax: null }],
      ]),
    )
    mocks.computeExamGrades.mockResolvedValue({
      components: [],
      byStudent: new Map([['stu1', { grade: 5, totalEarned: 12, totalMax: 15, components: [] }]]),
    })
    const body = await (await GET()).json()
    expect(body.exams[0]).toMatchObject({ grade: 5, totalEarned: 12, totalMax: 15 })
    expect(mocks.computeExamGrades).toHaveBeenCalledWith('p1', ['stu1'], new Map([['stu1', 'site-a']]))
  })

  it('lists the same exam once per site, each with its own return state', async () => {
    mocks.mockPrisma.examSubmission.findMany.mockResolvedValue([sub('p1', 'site-a'), sub('p1', 'site-b')])
    mocks.getCurrentReturnsForStudent.mockResolvedValue(
      new Map([[key('p1', 'site-b'), { returned: true, score: 1, at: new Date(), by: 't', grade: 6, totalEarned: 1, totalMax: 1 }]]),
    )
    const body = await (await GET()).json()
    expect(body.exams).toHaveLength(2)
    expect(body.exams.find((e: { siteId: string }) => e.siteId === 'site-a').status).toBe('submitted')
    expect(body.exams.find((e: { siteId: string }) => e.siteId === 'site-b').status).toBe('returned')
  })
})
