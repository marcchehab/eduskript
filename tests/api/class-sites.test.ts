import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Class Sites API (src/lib/class-sites.ts): owner-only management, the
// at-most-one-class-site-per-class rule, and the student-facing endpoints.

const mocks = vi.hoisted(() => ({
  prisma: {
    site: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn() },
    classSite: {
      findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(),
      updateMany: vi.fn(), delete: vi.fn(), aggregate: vi.fn(),
    },
    class: { findMany: vi.fn(), count: vi.fn(), updateMany: vi.fn() },
    classMembership: { findMany: vi.fn() },
    classSiteChoice: { findUnique: vi.fn(), upsert: vi.fn() },
    pageLayout: { findUnique: vi.fn(), upsert: vi.fn() },
    collection: { findFirst: vi.fn() },
    skript: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}))
vi.mock('next-auth', () => ({ getServerSession: vi.fn() }))
vi.mock('next/cache', () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn(), unstable_cache: (fn: unknown) => fn }))
vi.mock('@/lib/auth', () => ({ authOptions: {} }))
vi.mock('@/lib/prisma', () => ({ prisma: mocks.prisma }))
vi.mock('@/lib/page-stable-link.server', () => ({ invalidateStableLinks: vi.fn() }))
vi.mock('@/lib/page-layout', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/page-layout')>()),
  hydratePageLayoutItems: vi.fn(async () => []),
}))

import { getServerSession } from 'next-auth'
import { revalidateTag } from 'next/cache'
import { GET as listClassSites, POST as createClassSite } from '@/app/api/sites/[siteId]/class-sites/route'
import { PATCH as patchClassSite, DELETE as deleteClassSite } from '@/app/api/sites/[siteId]/class-sites/[classSiteId]/route'
import { POST as saveClassSiteLayout } from '@/app/api/sites/[siteId]/class-sites/[classSiteId]/page-layout/route'
import { GET as currentStructure } from '@/app/api/class-sites/current/route'
import { PUT as chooseStructure } from '@/app/api/class-sites/mine/route'

const p = mocks.prisma
const session = getServerSession as unknown as ReturnType<typeof vi.fn>

const req = (body?: unknown, url = 'http://localhost/api/x') =>
  new NextRequest(url, body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body) })
const siteParams = (siteId = 'site-1') => ({ params: Promise.resolve({ siteId }) })
const csParams = (siteId = 'site-1', classSiteId = 'cs-1') => ({ params: Promise.resolve({ siteId, classSiteId }) })

beforeEach(() => {
  vi.clearAllMocks()
  session.mockResolvedValue({ user: { id: 'teacher-1' } })
  p.$transaction.mockImplementation(async (ops: unknown[]) => Promise.all(ops))
})

describe('owner-only management', () => {
  it('401 without session', async () => {
    session.mockResolvedValue(null)
    expect((await listClassSites(req(), siteParams())).status).toBe(401)
  })

  it('403 for a site the caller does not own (lookup is scoped to userId)', async () => {
    p.site.findFirst.mockResolvedValue(null)
    const res = await createClassSite(req({ name: 'X' }), siteParams())
    expect(res.status).toBe(403)
    expect(p.site.findFirst.mock.calls[0][0].where).toEqual({ id: 'site-1', userId: 'teacher-1' })
    expect(p.classSite.create).not.toHaveBeenCalled()
  })

  it('create copies the default layout and appends to the order', async () => {
    p.site.findFirst.mockResolvedValue({ id: 'site-1', slug: 's' })
    p.classSite.aggregate.mockResolvedValue({ _max: { order: 1 } })
    p.pageLayout.findUnique.mockResolvedValue({ items: [{ type: 'collection', contentId: 'col-1', order: 0 }] })
    p.classSite.create.mockResolvedValue({ id: 'cs-new', name: 'X', order: 2 })
    const res = await createClassSite(req({ name: '  X  ' }), siteParams())
    expect(res.status).toBe(201)
    const data = p.classSite.create.mock.calls[0][0].data
    expect(data.name).toBe('X')
    expect(data.order).toBe(2)
    expect(data.pageLayout.create.items.create).toEqual([{ type: 'collection', contentId: 'col-1', order: 0 }])
    // Class-site structures are part of the site's ISR HTML.
    expect(revalidateTag).toHaveBeenCalledWith('teacher-content:s', { expire: 0 })
  })

  it('create rejects a name another class site of the site already uses (case-insensitive)', async () => {
    p.site.findFirst.mockResolvedValue({ id: 'site-1', slug: 's' })
    p.classSite.findFirst.mockResolvedValue({ id: 'cs-other' })
    const res = await createClassSite(req({ name: 'x' }), siteParams())
    expect(res.status).toBe(409)
    expect(p.classSite.findFirst.mock.calls[0][0].where).toEqual({ siteId: 'site-1', name: { equals: 'x', mode: 'insensitive' } })
    expect(p.classSite.create).not.toHaveBeenCalled()
  })

  it('PATCH/DELETE/layout 403 when the class site is not under an owned site', async () => {
    p.classSite.findFirst.mockResolvedValue(null)
    expect((await patchClassSite(req({ name: 'Y' }), csParams())).status).toBe(403)
    expect((await deleteClassSite(req(), csParams())).status).toBe(403)
    expect((await saveClassSiteLayout(req({ items: [] }), csParams())).status).toBe(403)
    expect(p.classSite.findFirst.mock.calls[0][0].where).toEqual({ id: 'cs-1', siteId: 'site-1', site: { userId: 'teacher-1' } })
  })
})

describe('assigning classes (at most one class site per class)', () => {
  beforeEach(() => {
    p.classSite.findFirst.mockResolvedValue({ id: 'cs-1', name: 'A', siteId: 'site-1', site: { slug: 's' } })
  })

  it('rejects classes of another teacher', async () => {
    p.class.count.mockResolvedValue(1) // only 1 of 2 is the caller's
    const res = await patchClassSite(req({ classIds: ['mine', 'foreign'] }), csParams())
    expect(res.status).toBe(403)
    expect(p.class.updateMany).not.toHaveBeenCalled()
  })

  it('replaces the assigned set: unassigns the rest, assigns via the single FK', async () => {
    p.class.count.mockResolvedValue(2)
    p.class.updateMany.mockResolvedValue({ count: 1 })
    const res = await patchClassSite(req({ classIds: ['c1', 'c2'] }), csParams())
    expect(res.status).toBe(200)
    const [unassign, assign] = p.class.updateMany.mock.calls.map(c => c[0])
    expect(unassign).toEqual({ where: { classSiteId: 'cs-1', id: { notIn: ['c1', 'c2'] } }, data: { classSiteId: null } })
    // Overwriting Class.classSiteId moves a class away from any other class
    // site — a class can never be in two.
    expect(assign).toEqual({ where: { id: { in: ['c1', 'c2'] }, teacherId: 'teacher-1' }, data: { classSiteId: 'cs-1' } })
  })
})

describe('class site layout save', () => {
  beforeEach(() => {
    p.classSite.findFirst.mockResolvedValue({ id: 'cs-1', name: 'A', siteId: 'site-1', site: { slug: 's' } })
    p.pageLayout.upsert.mockImplementation(async (args: { create: unknown }) => args.create)
  })

  it('drops collections of other sites and inaccessible skripts; busts the site cache', async () => {
    p.collection.findFirst.mockImplementation(async ({ where }: { where: { id: string; siteId: string } }) =>
      where.id === 'own-col' && where.siteId === 'site-1' ? { id: 'own-col' } : null)
    p.skript.count.mockImplementation(async ({ where }: { where: { id: string } }) => (where.id === 'ok-skript' ? 1 : 0))
    const res = await saveClassSiteLayout(
      req({ items: [
        { id: 'own-col', type: 'collection' },
        { id: 'foreign-col', type: 'collection' },
        { id: 'ok-skript', type: 'skript' },
        { id: 'secret-skript', type: 'skript' },
      ] }),
      csParams(),
    )
    expect(res.status).toBe(200)
    const args = p.pageLayout.upsert.mock.calls[0][0]
    expect(args.where).toEqual({ classSiteId: 'cs-1' })
    expect(args.create.items.create).toEqual([
      { type: 'collection', contentId: 'own-col', order: 0 },
      { type: 'skript', contentId: 'ok-skript', order: 1 },
    ])
    expect(revalidateTag).toHaveBeenCalledWith('teacher-content:s', { expire: 0 })
  })
})

describe('student endpoints', () => {
  const studentOn = (memberClassSiteIds: Array<string | null>, choice: { classSiteId: string | null } | null = null) => {
    session.mockResolvedValue({ user: { id: 'student-1', accountType: 'student' } })
    p.site.findUnique.mockResolvedValue({ id: 'site-1', userId: 'teacher-1', slug: 's' })
    p.classSite.findMany.mockResolvedValue([
      { id: 'cs-a', name: 'A', order: 0 },
      { id: 'cs-b', name: 'B', order: 1 },
    ])
    p.classMembership.findMany.mockResolvedValue(memberClassSiteIds.map(id => ({ class: { classSiteId: id } })))
    p.classSiteChoice.findUnique.mockResolvedValue(choice)
  }

  it('current: logged-out visitors get the default (null)', async () => {
    session.mockResolvedValue(null)
    const res = await currentStructure(req(undefined, 'http://localhost/api/class-sites/current?siteId=site-1'))
    expect(await res.json()).toEqual({ classSiteId: null })
  })

  it('current: memberships are only those of classes owned by the site owner', async () => {
    studentOn(['cs-b'])
    const res = await currentStructure(req(undefined, 'http://localhost/api/class-sites/current?siteId=site-1'))
    // Only the class-site id leaves the server — no class ids, no names.
    expect(await res.json()).toEqual({ classSiteId: 'cs-b' })
    expect(p.classMembership.findMany.mock.calls[0][0].where).toEqual({
      studentId: 'student-1',
      // isActive: deleted classes (DELETE /api/classes/[id] soft-deletes) no longer count.
      class: { teacherId: 'teacher-1', isImplicit: false, isActive: true, archivedAt: null },
    })
  })

  it('current: org sites (no owner) never apply class sites', async () => {
    session.mockResolvedValue({ user: { id: 'student-1' } })
    p.site.findUnique.mockResolvedValue({ id: 'org-site', userId: null, slug: 'o' })
    const res = await currentStructure(req(undefined, 'http://localhost/api/class-sites/current?siteId=org-site'))
    expect(await res.json()).toEqual({ classSiteId: null })
  })

  it('choice: rejects a class site none of the student\'s classes uses', async () => {
    studentOn(['cs-a'])
    const res = await chooseStructure(new NextRequest('http://localhost/api/class-sites/mine', {
      method: 'PUT', body: JSON.stringify({ siteId: 'site-1', classSiteId: 'cs-b' }),
    }))
    expect(res.status).toBe(403)
    expect(p.classSiteChoice.upsert).not.toHaveBeenCalled()
  })

  it('choice: persists an allowed pick (incl. the default when a class has none)', async () => {
    studentOn(['cs-a', null])
    const res = await chooseStructure(new NextRequest('http://localhost/api/class-sites/mine', {
      method: 'PUT', body: JSON.stringify({ siteId: 'site-1', classSiteId: null }),
    }))
    expect(res.status).toBe(200)
    expect(p.classSiteChoice.upsert.mock.calls[0][0]).toEqual({
      where: { userId_siteId: { userId: 'student-1', siteId: 'site-1' } },
      update: { classSiteId: null },
      create: { userId: 'student-1', siteId: 'site-1', classSiteId: null },
    })
  })
})
