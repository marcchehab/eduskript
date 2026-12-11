import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { checkClassSiteRead } from '@/lib/class-site-auth'

interface RouteParams {
  params: Promise<{ id: string }>
}

/** Upper bound on requested records: a lock with ~20 refs × 5 candidate records. */
const MAX_KEYS = 100

/**
 * GET /api/classes/[id]/lock-responses?pageId=P&siteId=S&keys=[["itemId","adapter"],…]
 *
 * Raw saved records of every class member for the given (itemId, adapter)
 * pairs, for the <lock> class bar (components/markdown/lock-progress-bar.tsx).
 * Deliberately no "solved" logic here: the teacher's browser applies the same
 * rule as the student's lock (src/lib/locks.ts).
 *
 * Auth: like the other *-responses routes, the caller must be allowed to read
 * this class's data on site S for page P (checkClassSiteRead). Records of
 * other pages are read from the same site S only. O(students × keys) rows.
 */
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { id: classId } = await params
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { searchParams } = new URL(request.url)
    const pageId = searchParams.get('pageId')
    const siteId = searchParams.get('siteId')
    let keys: [string, string][]
    try {
      const parsed: unknown = JSON.parse(searchParams.get('keys') ?? '[]')
      if (!Array.isArray(parsed)) throw new Error()
      keys = parsed.filter(
        (k): k is [string, string] => Array.isArray(k) && k.length === 2 && typeof k[0] === 'string' && typeof k[1] === 'string',
      )
    } catch {
      return NextResponse.json({ error: 'keys must be a JSON array of [itemId, adapter]' }, { status: 400 })
    }
    if (!pageId) return NextResponse.json({ error: 'Missing required parameter: pageId' }, { status: 400 })
    if (keys.length > MAX_KEYS) return NextResponse.json({ error: `At most ${MAX_KEYS} keys` }, { status: 400 })

    const classRecord = await prisma.class.findUnique({
      where: { id: classId },
      select: { teacherId: true, isImplicit: true, implicitPageId: true },
    })
    if (!classRecord) return NextResponse.json({ error: 'Class not found' }, { status: 404 })
    const denied = await checkClassSiteRead(session.user.id, classRecord, siteId, pageId)
    if (denied) return denied

    const memberships = await prisma.classMembership.findMany({
      where: { classId },
      select: { student: { select: { id: true, name: true } } },
    })
    const studentIds = memberships.map(m => m.student.id)

    const rows = keys.length === 0 ? [] : await prisma.userData.findMany({
      where: {
        userId: { in: studentIds },
        siteId: siteId!,
        targetType: null,
        OR: keys.map(([itemId, adapter]) => ({ itemId, adapter })),
      },
      select: { userId: true, itemId: true, adapter: true, data: true },
    })

    const byStudent = new Map<string, Record<string, unknown>>()
    for (const r of rows) {
      const rec = byStudent.get(r.userId) ?? {}
      rec[`${r.itemId}|${r.adapter}`] = r.data
      byStudent.set(r.userId, rec)
    }

    return NextResponse.json({
      students: memberships.map(m => ({
        studentId: m.student.id,
        displayName: m.student.name ?? '—',
        records: byStudent.get(m.student.id) ?? {},
      })),
    })
  } catch (error) {
    console.error('[API] Error fetching lock responses:', error)
    return NextResponse.json({ error: 'Failed to fetch lock responses' }, { status: 500 })
  }
}
