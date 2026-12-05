import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { revalidateSiteContent } from '@/lib/page-layout'
import { prisma } from '@/lib/prisma'
import { getOwnedPersonalSite, classSiteNameTaken } from '@/lib/class-sites'

// Class Sites of one personal site (src/lib/class-sites.ts). Owner only.
//   GET  → class sites (Site Builder order) + the owner's assignable classes
//   POST → create { name } — starts as a copy of the default structure
//   PUT  → reorder { order: classSiteId[] }

type Params = { params: Promise<{ siteId: string }> }

async function authorize(params: Params['params']) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  const { siteId } = await params
  const site = await getOwnedPersonalSite(siteId, session.user.id)
  if (!site) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { userId: session.user.id, site }
}

export async function GET(_request: NextRequest, { params }: Params) {
  const auth = await authorize(params)
  if ('error' in auth) return auth.error

  const [classSites, classes] = await Promise.all([
    prisma.classSite.findMany({
      where: { siteId: auth.site.id },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, name: true, order: true, classes: { select: { id: true } } },
    }),
    // Classes are teacher-global (not per site): every active class of the
    // owner can be assigned here, also one already on another site's class
    // site (assigning moves it — a class has at most one class site).
    prisma.class.findMany({
      where: { teacherId: auth.userId, isImplicit: false, isActive: true, archivedAt: null },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        classSiteId: true,
        classSite: { select: { name: true, siteId: true } },
        _count: { select: { memberships: true } },
      },
    }),
  ])

  return NextResponse.json({
    classSites: classSites.map(cs => ({
      id: cs.id,
      name: cs.name,
      order: cs.order,
      classIds: cs.classes.map(c => c.id),
    })),
    classes: classes.map(c => ({
      id: c.id,
      name: c.name,
      memberCount: c._count.memberships,
      classSiteId: c.classSiteId,
      classSiteName: c.classSite?.name ?? null,
      // True when the class is assigned to a class site of ANOTHER site.
      onOtherSite: !!c.classSite && c.classSite.siteId !== auth.site.id,
    })),
  })
}

export async function POST(request: NextRequest, { params }: Params) {
  const auth = await authorize(params)
  if ('error' in auth) return auth.error

  const body = await request.json().catch(() => ({}))
  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 100) : ''
  if (!name) return NextResponse.json({ error: 'Name is required' }, { status: 400 })
  if (await classSiteNameTaken(auth.site.id, name)) {
    return NextResponse.json({ error: 'A class site with this name already exists' }, { status: 409 })
  }

  const [max, defaultLayout] = await Promise.all([
    prisma.classSite.aggregate({ where: { siteId: auth.site.id }, _max: { order: true } }),
    prisma.pageLayout.findUnique({
      where: { siteId: auth.site.id },
      select: { items: { orderBy: { order: 'asc' }, select: { type: true, contentId: true, order: true } } },
    }),
  ])

  // Starts as a copy of the default structure so the teacher edits from what
  // the class sees today. The copied items were already validated when the
  // default layout was saved; placement is unchanged, but the class-site
  // structures shipped in the ISR HTML (sidebar-items.ts) need a bust.
  const classSite = await prisma.classSite.create({
    data: {
      siteId: auth.site.id,
      name,
      order: (max._max.order ?? -1) + 1,
      pageLayout: {
        create: {
          items: { create: (defaultLayout?.items ?? []).map(i => ({ type: i.type, contentId: i.contentId, order: i.order })) },
        },
      },
    },
    select: { id: true, name: true, order: true },
  })

  revalidateSiteContent(auth.site.slug)
  return NextResponse.json({ classSite: { ...classSite, classIds: [] } }, { status: 201 })
}

export async function PUT(request: NextRequest, { params }: Params) {
  const auth = await authorize(params)
  if ('error' in auth) return auth.error

  const body = await request.json().catch(() => ({}))
  const order: unknown = body?.order
  if (!Array.isArray(order) || !order.every(id => typeof id === 'string')) {
    return NextResponse.json({ error: 'order must be an array of ids' }, { status: 400 })
  }
  // Only ids of this site's class sites are touched (updateMany is scoped).
  await prisma.$transaction(
    (order as string[]).map((id, index) =>
      prisma.classSite.updateMany({ where: { id, siteId: auth.site.id }, data: { order: index } }),
    ),
  )
  return NextResponse.json({ success: true })
}
