import { unstable_cache } from 'next/cache'
import type { SidebarItem } from '@/components/public/layout'
import { prisma } from './prisma'
import { compactClassSiteSidebar } from './class-site-sidebar'
import {
  getTeacherWithLayout,
  getFullSiteStructure,
  getTeacherHomepageContent,
  getOrgWithLayout,
  getOrgFullSiteStructure,
  getOrgHomepageContent,
  buildCollectionsStructure,
  buildHomepageContent,
  CACHE_TAGS,
} from './cached-queries'

// Builds the interleaved sidebar list (collections + root skripts in
// site-builder order) that PublicSiteLayout renders in "full" mode. One
// shared implementation for the [domain] layout and the org routes so a
// teacher's root skripts appear in the sidebar on eduskript.org/<slug>/...
// exactly as they do on a custom domain. All inputs come from cached queries
// (revalidate:false, tag-invalidated), so calling this from several routes
// costs no extra DB work after the first render.

type PageItemRef = { type: string; contentId: string }

function interleave<
  C extends { id: string },
  S extends { id: string },
>(
  pageItems: PageItemRef[],
  collections: C[],
  rootSkripts: S[]
): Array<{ kind: 'collection'; data: C } | { kind: 'skript'; data: S }> {
  type Item = { kind: 'collection'; data: C } | { kind: 'skript'; data: S }
  return pageItems.flatMap((item): Item[] => {
    if (item.type === 'collection') {
      const col = collections.find(c => c.id === item.contentId)
      return col ? [{ kind: 'collection' as const, data: col }] : []
    }
    if (item.type === 'skript') {
      const sk = rootSkripts.find(s => s.id === item.contentId)
      return sk ? [{ kind: 'skript' as const, data: sk }] : []
    }
    return []
  })
}

/** Full-mode sidebar data for a teacher site (published content only). */
export async function getTeacherSidebarData(teacherId: string, pageSlug: string) {
  const teacher = await getTeacherWithLayout(pageSlug)
  const pageItems = teacher?.pageLayout?.items ?? []
  const [fullSiteStructure, homepageContent] = await Promise.all([
    getFullSiteStructure(teacherId, pageSlug),
    pageItems.length > 0
      ? getTeacherHomepageContent(
          teacherId,
          pageSlug,
          pageItems.map(i => ({ type: i.type, contentId: i.contentId }))
        )
      : null,
  ])
  const rootSkripts = homepageContent?.rootSkripts ?? []
  const sidebarItems: SidebarItem[] = interleave(pageItems, fullSiteStructure, rootSkripts)
  const classSites = (await getClassSiteStructures(teacherId, pageSlug))
    .map(cs => compactClassSiteSidebar(cs, sidebarItems))
  return { sidebarItems, fullSiteStructure, rootSkripts, classSites }
}

interface ClassSiteStructureEntry {
  id: string
  name: string
  sidebarItems: SidebarItem[]
}

/**
 * Every class site of the teacher's site `pageSlug` with its full sidebar
 * items (src/lib/class-sites.ts). getTeacherSidebarData compacts them against
 * the default sidebar (src/lib/class-site-sidebar.ts) before they go into the
 * ISR HTML for all visitors; the client picks one by the class-site id it
 * gets from /api/class-sites/current (src/hooks/use-class-site-structure.ts).
 * Contains only class-site ids/names and published, listed content placed on
 * the site — no class ids, no memberships.
 *
 * Cached per site, tag teacherContent(pageSlug) — the same tag the class-site
 * CRUD/layout routes and every content change revalidate. Cost on a cache
 * miss: 1 query + 2–3 per class site.
 */
const getClassSiteStructures = (teacherId: string, pageSlug: string) =>
  unstable_cache(
    async (): Promise<ClassSiteStructureEntry[]> => {
      const classSites = await prisma.classSite.findMany({
        where: { site: { slug: pageSlug, userId: teacherId } },
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          name: true,
          pageLayout: {
            select: { items: { orderBy: { order: 'asc' }, select: { type: true, contentId: true } } },
          },
        },
      })
      return Promise.all(
        classSites.map(async cs => ({
          id: cs.id,
          name: cs.name,
          sidebarItems: (await getClassSiteSidebarData(teacherId, cs.pageLayout?.items ?? [])).sidebarItems,
        })),
      )
    },
    [`class-site-structures-${pageSlug}`],
    { tags: [CACHE_TAGS.teacherContent(pageSlug)], revalidate: false },
  )()

/** Full-mode sidebar data for an org site (published content only). */
export async function getOrgSidebarData(orgId: string, orgSlug: string) {
  const org = await getOrgWithLayout(orgSlug)
  const pageItems = org?.pageLayout?.items ?? []
  const [fullSiteStructure, homepageContent] = await Promise.all([
    getOrgFullSiteStructure(orgId, orgSlug),
    pageItems.length > 0
      ? getOrgHomepageContent(
          orgId,
          orgSlug,
          pageItems.map(i => ({ type: i.type, contentId: i.contentId }))
        )
      : null,
  ])
  const rootSkripts = homepageContent?.rootSkripts ?? []
  const sidebarItems: SidebarItem[] = interleave(pageItems, fullSiteStructure, rootSkripts)
  return { sidebarItems, fullSiteStructure, rootSkripts }
}

/**
 * Full-mode sidebar data for a Class Site's layout (src/lib/class-sites.ts).
 * Same shape as getTeacherSidebarData. Uncached itself; only called inside
 * the cached getClassSiteStructures. 2–3 queries per call.
 */
export async function getClassSiteSidebarData(teacherId: string, pageItems: PageItemRef[]) {
  const collectionIds = pageItems.filter(i => i.type === 'collection').map(i => i.contentId)
  const [fullSiteStructure, homepageContent] = await Promise.all([
    buildCollectionsStructure(teacherId, collectionIds),
    pageItems.length > 0 ? buildHomepageContent(teacherId, pageItems) : null,
  ])
  const rootSkripts = homepageContent?.rootSkripts ?? []
  const sidebarItems: SidebarItem[] = interleave(pageItems, fullSiteStructure, rootSkripts)
  return { sidebarItems, fullSiteStructure, rootSkripts }
}
