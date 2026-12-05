import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getViewerClassSiteSelection } from '@/lib/class-sites'

// «My Classes» structure picker (src/lib/class-sites.ts).
//   GET → per teacher site where the student has a real choice (≥2 options):
//         { siteId, siteName, options, selectedId }
//   PUT → { siteId, classSiteId: string | null } — null = default structure;
//         must be one of the student's current options.

export async function GET() {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Sites that have class sites AND whose owner teaches one of the student's
  // classes. Usually 0–2 sites → a few queries each.
  const sites = await prisma.site.findMany({
    where: {
      classSites: { some: {} },
      user: {
        teacherClasses: {
          some: { memberships: { some: { studentId: session.user.id } }, isImplicit: false, archivedAt: null },
        },
      },
    },
    select: { id: true, slug: true, pageName: true },
    orderBy: { slug: 'asc' },
  })

  const result = []
  for (const site of sites) {
    const sel = await getViewerClassSiteSelection(session.user.id, site.id)
    if (!sel || sel.options.length < 2) continue
    result.push({
      siteId: site.id,
      siteName: site.pageName || site.slug,
      siteSlug: site.slug,
      options: sel.options,
      selectedId: sel.selectedId,
    })
  }
  return NextResponse.json({ sites: result })
}

export async function PUT(request: NextRequest) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json().catch(() => ({}))
  const siteId = typeof body?.siteId === 'string' ? body.siteId : null
  const classSiteId = body?.classSiteId === null ? null : typeof body?.classSiteId === 'string' ? body.classSiteId : undefined
  if (!siteId || classSiteId === undefined) {
    return NextResponse.json({ error: 'siteId and classSiteId are required' }, { status: 400 })
  }

  // A student may only pick a structure one of their classes maps to.
  const sel = await getViewerClassSiteSelection(session.user.id, siteId)
  if (!sel || !sel.options.some(o => o.id === classSiteId)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  await prisma.classSiteChoice.upsert({
    where: { userId_siteId: { userId: session.user.id, siteId } },
    update: { classSiteId },
    create: { userId: session.user.id, siteId, classSiteId },
  })
  return NextResponse.json({ success: true, selectedId: classSiteId })
}
