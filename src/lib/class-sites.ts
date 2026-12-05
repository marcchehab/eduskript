/**
 * Class Sites — alternative sidebar structures of ONE personal Site, shown to
 * logged-in members of the classes assigned to them.
 *
 * What a class site is (and isn't):
 *   - A ClassSite row + its own PageLayout (PageLayout.classSiteId). Nothing
 *     else: URLs, frontpage, annotations, answers, exams — every siteId-scoped
 *     row — stay those of the parent site. Only the sidebar differs.
 *   - Its layout items count as placed on the parent site
 *     (src/lib/site-access.ts), so a skript that only a class site shows still
 *     renders at the site's URLs — for everyone, by direct URL.
 *   - Personal sites only. Classes are teacher-owned; org sites have none.
 *
 * Assignment: Class.classSiteId (nullable FK) — a class has at most one class
 * site by construction; null = the site's default structure. A class whose
 * class site belongs to ANOTHER site of the same teacher counts as "default"
 * on this site.
 *
 * Rendering: public pages are ISR-cached and identical for every visitor.
 * The HTML carries the default structure plus ALL class-site structures of
 * the site (ids, names, sidebar data — no class ids; getTeacherSidebarData in
 * src/lib/sidebar-items.ts, cached under teacherContent). A logged-in student
 * asks /api/class-sites/current once per full page load which class-site id
 * applies, keeps that id in tab memory and swaps the sidebar client-side
 * (src/hooks/use-class-site-structure.ts). Sites without class sites cause no
 * request. The first paint after a full load shows the default sidebar.
 *
 * Selection rule: selectClassSite() below.
 */

import { prisma } from '@/lib/prisma'

export interface ClassSiteRef {
  id: string
  name: string
  order: number
}

export interface ClassSiteOption {
  /** null = the site's default structure. */
  id: string | null
  name: string
}

export interface ClassSiteSelection {
  /** The class site the viewer sees; null = default structure. */
  selectedId: string | null
  /** What the viewer may pick under «My Classes». Empty when no class site
   *  applies (nothing to choose). Includes the default (id null) only when at
   *  least one of the viewer's classes has no class site on this site. */
  options: ClassSiteOption[]
}

export const DEFAULT_STRUCTURE_NAME = 'Default structure'

/**
 * Which structure a viewer sees on a site. Pure.
 *
 * @param classSites          all class sites of THIS site (any order)
 * @param memberClassSiteIds  for each of the viewer's classes owned by the
 *                            site's owner: that class's classSiteId (null =
 *                            none). Ids not among `classSites` (class site of
 *                            another site) are treated as null.
 * @param choice              the viewer's stored ClassSiteChoice for this
 *                            site, if any (classSiteId null = default chosen)
 *
 * Rule:
 *   1. candidates = distinct class sites of the viewer's classes, ordered by
 *      ClassSite.order (ties: name, then id).
 *   2. no candidates → default.
 *   3. a stored choice wins when it is still an option (its class site still
 *      exists and still has one of the viewer's classes, or the default while
 *      a class without class site remains).
 *   4. otherwise the first candidate.
 */
export function selectClassSite(
  classSites: ClassSiteRef[],
  memberClassSiteIds: Array<string | null>,
  choice?: { classSiteId: string | null } | null,
): ClassSiteSelection {
  const byId = new Map(classSites.map(cs => [cs.id, cs]))
  const candidateIds = new Set<string>()
  let hasDefaultMember = false
  for (const id of memberClassSiteIds) {
    if (id && byId.has(id)) candidateIds.add(id)
    else hasDefaultMember = true
  }
  const candidates = [...candidateIds]
    .map(id => byId.get(id)!)
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))

  if (candidates.length === 0) return { selectedId: null, options: [] }

  const options: ClassSiteOption[] = candidates.map(cs => ({ id: cs.id, name: cs.name }))
  if (hasDefaultMember) options.push({ id: null, name: DEFAULT_STRUCTURE_NAME })

  if (choice && options.some(o => o.id === choice.classSiteId)) {
    return { selectedId: choice.classSiteId, options }
  }
  return { selectedId: candidates[0].id, options }
}

/**
 * The viewer's selection on `siteId`, from the DB. 3 small indexed queries
 * (site, class sites + memberships in parallel, choice). Returns null for
 * sites without an owner (org sites) — class sites never apply there.
 */
export async function getViewerClassSiteSelection(userId: string, siteId: string) {
  const site = await prisma.site.findUnique({
    where: { id: siteId },
    select: { id: true, userId: true, slug: true },
  })
  if (!site?.userId) return null

  const [classSites, memberships, choice] = await Promise.all([
    prisma.classSite.findMany({
      where: { siteId },
      select: { id: true, name: true, order: true },
    }),
    prisma.classMembership.findMany({
      where: {
        studentId: userId,
        // isActive: DELETE /api/classes/[id] only sets isActive=false.
        class: { teacherId: site.userId, isImplicit: false, isActive: true, archivedAt: null },
      },
      select: { class: { select: { classSiteId: true } } },
    }),
    prisma.classSiteChoice.findUnique({
      where: { userId_siteId: { userId, siteId } },
      select: { classSiteId: true },
    }),
  ])

  const selection = selectClassSite(
    classSites,
    memberships.map(m => m.class.classSiteId),
    choice,
  )
  return { site, ...selection }
}

/** The personal site `siteId` when `userId` owns it, else null. Class sites
 *  are managed by the site owner only (no admin bypass, no org sites). */
export async function getOwnedPersonalSite(siteId: string, userId: string) {
  return prisma.site.findFirst({
    where: { id: siteId, userId },
    select: { id: true, slug: true },
  })
}

/** The class site when it belongs to `siteId` and `userId` owns that site. */
export async function getOwnedClassSite(siteId: string, classSiteId: string, userId: string) {
  return prisma.classSite.findFirst({
    where: { id: classSiteId, siteId, site: { userId } },
    select: { id: true, name: true, siteId: true, site: { select: { slug: true } } },
  })
}

/** Another class site of the site already uses `name` (case-insensitive).
 *  Names are what students pick from under «My Classes», so they must differ.
 *  Check-then-write, no DB constraint: two concurrent requests can still
 *  create a duplicate. */
export async function classSiteNameTaken(siteId: string, name: string, exceptId?: string) {
  const hit = await prisma.classSite.findFirst({
    where: { siteId, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  })
  return !!hit
}
