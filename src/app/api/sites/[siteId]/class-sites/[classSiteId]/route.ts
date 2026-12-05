import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getOwnedClassSite, classSiteNameTaken } from '@/lib/class-sites'
import { revalidateSiteContent } from '@/lib/page-layout'

// One class site (src/lib/class-sites.ts). Owner of the parent site only.
//   PATCH  → { name?, classIds? } — classIds REPLACES the assigned set
//   DELETE → removes it; its classes fall back to the default structure

type Params = { params: Promise<{ siteId: string; classSiteId: string }> }

async function authorize(params: Params['params']) {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  }
  const { siteId, classSiteId } = await params
  const classSite = await getOwnedClassSite(siteId, classSiteId, session.user.id)
  if (!classSite) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { userId: session.user.id, classSite }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const auth = await authorize(params)
  if ('error' in auth) return auth.error
  const { classSite, userId } = auth

  const body = await request.json().catch(() => ({}))

  if (body?.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 100) : ''
    if (!name) return NextResponse.json({ error: 'Name is required' }, { status: 400 })
    if (await classSiteNameTaken(classSite.siteId, name, classSite.id)) {
      return NextResponse.json({ error: 'A class site with this name already exists' }, { status: 409 })
    }
    await prisma.classSite.update({ where: { id: classSite.id }, data: { name } })
    // The name is shipped with the structures in the ISR HTML (sidebar-items.ts).
    revalidateSiteContent(classSite.site.slug)
  }

  if (body?.classIds !== undefined) {
    const classIds: unknown = body.classIds
    if (!Array.isArray(classIds) || !classIds.every(id => typeof id === 'string')) {
      return NextResponse.json({ error: 'classIds must be an array of ids' }, { status: 400 })
    }
    // Only the caller's own real classes may be assigned.
    const owned = await prisma.class.count({
      where: { id: { in: classIds as string[] }, teacherId: userId, isImplicit: false, isActive: true },
    })
    if (owned !== new Set(classIds as string[]).size) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    // At most one class site per class holds by construction
    // (Class.classSiteId is a single FK): assigning here moves a class away
    // from whatever class site it had before.
    await prisma.$transaction([
      prisma.class.updateMany({
        where: { classSiteId: classSite.id, id: { notIn: classIds as string[] } },
        data: { classSiteId: null },
      }),
      prisma.class.updateMany({
        where: { id: { in: classIds as string[] }, teacherId: userId },
        data: { classSiteId: classSite.id },
      }),
    ])
  }

  return NextResponse.json({ success: true })
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const auth = await authorize(params)
  if ('error' in auth) return auth.error
  // Cascades: its PageLayout (+ items) and students' choices; classes are
  // set to null (onDelete: SetNull) → default structure.
  await prisma.classSite.delete({ where: { id: auth.classSite.id } })
  // Its layout may have been the only placement of some skript on the site.
  revalidateSiteContent(auth.classSite.site.slug)
  return NextResponse.json({ success: true })
}
