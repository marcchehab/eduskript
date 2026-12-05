import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getOwnedClassSite } from '@/lib/class-sites'
import {
  hydratePageLayoutItems,
  revalidateSiteContent,
  validatePersonalLayoutItems,
} from '@/lib/page-layout'

// A class site's structure — same contract as /api/sites/[siteId]/page-layout
// (the Site Builder talks to either), stored in the class site's own
// PageLayout row (PageLayout.classSiteId). Owner of the parent site only.

type Params = { params: Promise<{ siteId: string; classSiteId: string }> }

async function authorize(params: Params['params']) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  const { siteId, classSiteId } = await params
  const classSite = await getOwnedClassSite(siteId, classSiteId, session.user.id)
  if (!classSite) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { userId: session.user.id, isAdmin: !!session.user.isAdmin, classSite }
}

export async function GET(_request: NextRequest, { params }: Params) {
  const auth = await authorize(params)
  if ('error' in auth) return auth.error

  const pageLayout = await prisma.pageLayout.findUnique({
    where: { classSiteId: auth.classSite.id },
    include: { items: { orderBy: { order: 'asc' } } },
  })
  if (!pageLayout) return NextResponse.json({ success: true, data: { items: [] } })

  const items = await hydratePageLayoutItems(pageLayout.items, {
    userId: auth.userId,
    isAdmin: auth.isAdmin,
    orgRoles: [],
  })
  return NextResponse.json({ success: true, data: { id: pageLayout.id, items } })
}

export async function POST(request: NextRequest, { params }: Params) {
  const auth = await authorize(params)
  if ('error' in auth) return auth.error

  const body = await request.json().catch(() => ({}))
  if (!Array.isArray(body?.items)) {
    return NextResponse.json({ error: 'Items must be an array' }, { status: 400 })
  }

  // Same rules as the default layout: collections of THIS site, skripts the
  // owner can access.
  const validated = await validatePersonalLayoutItems(auth.classSite.siteId, auth.userId, body.items)
  const create = validated.map((item, index) => ({ type: item.type, contentId: item.id, order: index }))

  const pageLayout = await prisma.pageLayout.upsert({
    where: { classSiteId: auth.classSite.id },
    update: { items: { deleteMany: {}, create } },
    create: { classSiteId: auth.classSite.id, items: { create } },
    include: { items: { orderBy: { order: 'asc' } } },
  })

  // Class-site items count as placed on the parent site (site-access.ts), so
  // adding/removing one changes which skripts render at the site's URLs.
  revalidateSiteContent(auth.classSite.site.slug)
  return NextResponse.json({ success: true, data: pageLayout })
}
