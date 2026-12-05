import { revalidatePath, revalidateTag } from 'next/cache'
import { prisma } from './prisma'
import { CACHE_TAGS } from './cached-queries'
import { invalidateStableLinks } from './page-stable-link.server'
import { canEditSite, checkSkriptPermissions, type OrgRole } from './permissions'
import { canPlaceSkript } from './site-access'

/**
 * Append a collection or skript to a site's sidebar layout if it isn't already
 * present. This is what actually makes a skript/collection *appear* in the
 * public sidebar — a CollectionSkript row alone is not enough; the container
 * must be referenced by the site's PageLayout (see getTeacherHomepageContent
 * in cached-queries.ts). Idempotent: an existing item is left untouched (its
 * order is preserved). New items go to the end.
 *
 * Ordering within a collection is CollectionSkript.order; this only governs the
 * top-level sidebar position of the collection / root-skript.
 */
export async function ensurePageLayoutItem(
  siteId: string,
  type: 'collection' | 'skript',
  contentId: string
): Promise<void> {
  const layout = await prisma.pageLayout.upsert({
    where: { siteId },
    update: {},
    create: { siteId },
    include: { items: { select: { contentId: true, type: true, order: true } } },
  })

  const exists = layout.items.some(i => i.contentId === contentId && i.type === type)
  if (exists) return

  const maxOrder = layout.items.reduce((m, i) => Math.max(m, i.order), -1)
  await prisma.pageLayoutItem.create({
    data: { pageLayoutId: layout.id, type, contentId, order: maxOrder + 1 },
  })
}

/**
 * Flush the caches behind the public sidebar (getTeacherWithLayout +
 * getTeacherHomepageContent) plus the dashboard. Without this a freshly placed
 * skript stays invisible on the live site until some other write bumps the tag.
 * No-op when the site has no slug (page not claimed yet).
 */
export function revalidateSiteContent(siteSlug?: string | null): void {
  if (!siteSlug) return
  revalidateTag(CACHE_TAGS.teacherContent(siteSlug), { expire: 0 })
  revalidateTag(CACHE_TAGS.user(siteSlug), { expire: 0 })
  // Placement decides which site /p/{id} stable links resolve to (bughunt #7).
  invalidateStableLinks()
  revalidatePath('/dashboard')
}

/** A raw page-layout item row — a reference to a collection or skript. */
export interface LayoutItemRow {
  type: string
  contentId: string
  order: number
}

/** Who's viewing the layout — drives per-item edit permissions. */
export interface LayoutViewer {
  userId: string
  isAdmin: boolean
  /** Org memberships, for collections owned by an org site. Empty for a
   *  user's own page layout (its collections live on the user's own site). */
  orgRoles: OrgRole[]
}

interface HydratedPermissions {
  canEdit: boolean
  canView: boolean
}

export interface HydratedLayoutSkript {
  id: string
  type: 'skript'
  title: string
  description: string | null
  order: number
  slug: string
  parentId?: string
  permissions: HydratedPermissions
  isInLayout?: boolean
  isPublished: boolean
  isUnlisted: boolean
}

export interface HydratedLayoutCollection {
  id: string
  type: 'collection'
  title: string
  accentColor: string | null
  order: number
  permissions: HydratedPermissions
  skripts: HydratedLayoutSkript[]
}

export type HydratedLayoutItem = HydratedLayoutCollection | HydratedLayoutSkript

/**
 * Resolve raw page-layout item rows into fully-hydrated items — collections
 * with their nested skripts, every node carrying its edit/view permissions.
 *
 * Two queries total (collections + root skripts) regardless of layout size.
 * The site builder previously assembled the same thing client-side with
 * `1 + N + N×M + R` separate API round-trips. Orphan rows (content since
 * deleted) are dropped; a skript that is both a root item and a member of a
 * pinned collection is kept only inside the collection.
 */
export async function hydratePageLayoutItems(
  items: LayoutItemRow[],
  viewer: LayoutViewer
): Promise<HydratedLayoutItem[]> {
  const collectionIds = items.filter(i => i.type === 'collection').map(i => i.contentId)
  const skriptIds = items.filter(i => i.type === 'skript').map(i => i.contentId)

  const [collections, rootSkripts] = await Promise.all([
    collectionIds.length
      ? prisma.collection.findMany({
          where: { id: { in: collectionIds } },
          include: {
            site: { select: { userId: true, organizationId: true } },
            collectionSkripts: {
              orderBy: { order: 'asc' },
              include: {
                skript: {
                  include: { authors: { include: { user: { select: { id: true } } } } },
                },
              },
            },
          },
        })
      : [],
    skriptIds.length
      ? prisma.skript.findMany({
          where: { id: { in: skriptIds } },
          include: { authors: { include: { user: { select: { id: true } } } } },
        })
      : [],
  ])

  const collectionById = new Map(collections.map(c => [c.id, c]))
  const skriptById = new Map(rootSkripts.map(s => [s.id, s]))

  const hydrated: HydratedLayoutItem[] = []
  for (const item of items) {
    if (item.type === 'collection') {
      const collection = collectionById.get(item.contentId)
      if (!collection) continue // orphan layout row — content was deleted
      const canEdit = canEditSite(viewer.userId, collection.site, viewer.orgRoles, viewer.isAdmin)
      hydrated.push({
        id: collection.id,
        type: 'collection',
        title: collection.title,
        accentColor: collection.accentColor ?? null,
        order: item.order,
        permissions: { canEdit, canView: true },
        skripts: collection.collectionSkripts.map(cs => {
          const perms = checkSkriptPermissions(viewer.userId, cs.skript.authors, viewer.isAdmin)
          return {
            id: cs.skript.id,
            type: 'skript' as const,
            title: cs.skript.title,
            description: cs.skript.description,
            order: cs.order,
            slug: cs.skript.slug,
            parentId: collection.id,
            permissions: { canEdit: perms.canEdit, canView: perms.canView },
            isInLayout: true,
            isPublished: cs.skript.isPublished,
            isUnlisted: cs.skript.isUnlisted,
          }
        }),
      })
    } else if (item.type === 'skript') {
      const skript = skriptById.get(item.contentId)
      if (!skript) continue // orphan layout row
      const perms = checkSkriptPermissions(viewer.userId, skript.authors, viewer.isAdmin)
      hydrated.push({
        id: skript.id,
        type: 'skript',
        title: skript.title,
        description: skript.description,
        order: item.order,
        slug: skript.slug,
        permissions: { canEdit: perms.canEdit, canView: perms.canView },
        isPublished: skript.isPublished,
        isUnlisted: skript.isUnlisted,
      })
    }
  }

  // A skript can be both a root layout item and a member of a pinned
  // collection — render it only inside the collection.
  const skriptsInCollections = new Set(
    hydrated.flatMap(i => (i.type === 'collection' ? i.skripts.map(s => s.id) : []))
  )
  return hydrated.filter(i => i.type !== 'skript' || !skriptsInCollections.has(i.id))
}

/**
 * SECURITY filter for a personal site's layout save (default layout and class
 * site layouts alike): collections must belong to the site; skripts must be
 * accessible to the user (read access suffices — site-access.ts
 * canPlaceSkript). Invalid entries are dropped (and logged), not rejected.
 * O(n) queries, one per item.
 */
export async function validatePersonalLayoutItems(
  siteId: string,
  userId: string,
  items: unknown[]
): Promise<Array<{ id: string; type: string }>> {
  const validated: Array<{ id: string; type: string }> = []
  for (const raw of items) {
    const item = raw as { id?: unknown; type?: unknown }
    if (typeof item?.id !== 'string' || typeof item?.type !== 'string') continue
    if (item.type === 'collection') {
      const collection = await prisma.collection.findFirst({
        where: { id: item.id, siteId },
        select: { id: true },
      })
      if (collection) validated.push({ id: item.id, type: item.type })
      else console.warn(`[Page Layout] User ${userId} attempted to add collection ${item.id} without permission`)
    } else if (item.type === 'skript') {
      // Rule 3 (site scoping): read access (author OR viewer) suffices to
      // PLACE a skript; editing still needs 'author'.
      if (await canPlaceSkript(userId, item.id)) validated.push({ id: item.id, type: item.type })
      else console.warn(`[Page Layout] User ${userId} attempted to add skript ${item.id} without permission`)
    }
  }
  return validated
}
