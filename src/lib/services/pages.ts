/**
 * Pages service — single source of truth for page reads/writes.
 *
 * Both the REST API handlers (under src/app/api/pages/) and the MCP tools
 * (under src/lib/mcp/tools/) call into this module. Going through one service
 * guarantees that page-write side effects — PageVersion creation and the
 * revalidateTag/revalidatePath fan-out — fire identically regardless of caller.
 *
 * Side effects on update (mirrors the original PATCH at src/app/api/pages/[id]/route.ts):
 *   - PageVersion.create when content changes
 *   - 3 static revalidateTag (pageBySlug, skriptBySlug, teacherContent)
 *   - 1 revalidateTag(orgContent) per org membership
 *   - 2 revalidatePath (public page route, /dashboard)
 *   - All gated on the author having a pageSlug — null pageSlug = no revalidation
 *
 * The contract is enforced by tests/api/pages-cache.test.ts. Don't bypass it.
 */

import { revalidatePath, revalidateTag } from 'next/cache'
import { prisma } from '@/lib/prisma'
import { CACHE_TAGS } from '@/lib/cached-queries'
import { invalidateSitemaps } from '@/lib/sitemap-cache'
import { checkPagePermissions, checkSkriptPermissions } from '@/lib/permissions'
import { extractReferencedFilenames } from '@/lib/extract-file-references'
import { matchByRefs, normalizeFileName } from '@/lib/file-refs'
import { invalidateStableLinks } from '@/lib/page-stable-link.server'
import { invalidateSkriptFiles } from '@/lib/skript-files.server'
import { generateSlug } from '@/lib/markdown'
import { createLogger } from '@/lib/logger'
import { PRIMARY_SITE_ORDER } from '@/lib/sites'
import { revalidateSkriptOnPlacingSites } from '@/lib/site-revalidate'

const log = createLogger('cache:invalidate')

export class PermissionDeniedError extends Error {
  constructor(message = 'Permission denied') {
    super(message)
    this.name = 'PermissionDeniedError'
  }
}

export class NotFoundError extends Error {
  constructor(message = 'Not found') {
    super(message)
    this.name = 'NotFoundError'
  }
}

export class ValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ValidationError'
  }
}

export class StaleContentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StaleContentError'
  }
}

export class ConflictError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ConflictError'
  }
}

export interface UpdatePagePatch {
  title?: string
  slug?: string
  // Optional teacher-authored summary used as the og:description on the
  // public page. Pass `null` (or empty string, normalised below) to clear.
  description?: string | null
  content?: string
  isPublished?: boolean
  isUnlisted?: boolean
  pageType?: string
  examSettings?: unknown
  presentationPublic?: boolean
  // Optimistic concurrency for content: the PageVersion number the caller's
  // content is based on. When set and the latest version differs (another tab,
  // or an editor restored from the router cache after Back), a content change
  // is rejected with StaleContentError instead of overwriting newer content.
  baseVersion?: number
}

export interface CreatePageInput {
  skriptId: string
  title: string
  slug: string
  description?: string | null
  content?: string
  /** Create the page as an assignment (no SEB) or an exam (always SEB).
   *  Stored as pageType 'exam' + examSettings.kind (see src/lib/seb.ts). */
  kind?: 'assignment' | 'exam'
}

/** See updatePageForUser: consecutive inline edits share one PageVersion. */
const INLINE_COALESCE_MS = 10 * 60_000

interface ActorContext {
  isAdmin?: boolean
  /**
   * Attribution for the version row this write produces. `null`/undefined →
   * direct dashboard edit. `"mcp"` → set by the MCP transport on tool calls.
   * `"ai-edit"` → set by the dashboard AI Edit "Apply" flow.
   * `"inline"` → an exact-text replace from the public page
   * (/api/pages/[id]/replace, e.g. editing Kara voice lines in a level).
   */
  editSource?: 'mcp' | 'ai-edit' | 'inline'
  /** Snapshot of OAuthClient.name; only meaningful when editSource === 'mcp'. */
  editClient?: string
  /**
   * Opt-in escape hatch for the destructive-write guard in updatePageForUser.
   * When true, an empty/whitespace-only `content` string is accepted even if
   * the page currently has content. Default false — the guard exists because
   * partial-update tools that treat `content: ""` as "set content to empty"
   * silently wipe pages, and the recovery path (restorePageVersionForUser)
   * shouldn't be the default workflow.
   */
  allowEmptyContent?: boolean
}

/**
 * Page with all relations needed for permission checks + cache invalidation.
 */
export async function loadPageForActor(pageId: string, userId: string, isAdmin: boolean) {
  return prisma.page.findFirst({
    where: {
      id: pageId,
      // Page-level authors override skript-level ones; a page without its own
      // PageAuthor rows inherits the skript's authors (as checkPagePermissions
      // does). Before, such pages 404'd on save. Inherited access requires
      // skript permission 'author'; direct PageAuthor rows are not filtered by
      // permission (unchanged legacy behaviour).
      ...(isAdmin ? {} : {
        OR: [
          { authors: { some: { userId } } },
          { authors: { none: {} }, skript: { authors: { some: { userId, permission: 'author' } } } },
        ],
      }),
    },
    include: {
      skript: {
        include: {
          collectionSkripts: { include: { collection: true } },
        },
      },
      versions: { orderBy: { version: 'desc' }, take: 1 },
    },
  })
}

/**
 * Resolve the slugs of every Site that publishes this page's skript, for
 * cache-invalidation purposes. A teacher can own multiple Sites, and one
 * skript can be pinned in several sites' PageLayouts at once (e.g. `mop-7`
 * on both `marc` and `eduadmin`). Invalidating only one of them — the old
 * findFirst behavior — left the other site's public page stale until a
 * restart.
 *
 * Collects: the sites of all the skript's collections + all sites whose
 * PageLayout pins the skript. Falls back to the caller's primary site only
 * when neither exists (orphaned skripts not yet placed anywhere).
 * Cost: 2 queries + 1 more for the fallback.
 */
/** The fields resolveOwningSiteSlugs / invalidatePublicPageCaches read. */
interface PageCacheScope {
  skriptId: string
  skript: {
    slug: string
    collectionSkripts: Array<{ collection: { siteId: string | null } | null }>
  }
}

async function resolveOwningSiteSlugs(
  existingPage: PageCacheScope,
  userId: string
): Promise<string[]> {
  const slugs = new Set<string>()

  const collectionSiteIds = existingPage.skript.collectionSkripts
    .map((cs) => cs.collection?.siteId)
    .filter((id): id is string => !!id)
  if (collectionSiteIds.length > 0) {
    const sites = await prisma.site.findMany({
      where: { id: { in: collectionSiteIds } },
      select: { slug: true },
    })
    for (const site of sites) slugs.add(site.slug)
  }

  const layoutItems = await prisma.pageLayoutItem.findMany({
    where: { type: 'skript', contentId: existingPage.skriptId },
    select: { pageLayout: { select: { site: { select: { slug: true } } } } },
  })
  for (const item of layoutItems) {
    if (item.pageLayout.site?.slug) slugs.add(item.pageLayout.site.slug)
  }

  if (slugs.size === 0) {
    const primarySite = await prisma.site.findFirst({
      where: { userId },
      orderBy: PRIMARY_SITE_ORDER,
      select: { slug: true },
    })
    if (primarySite) slugs.add(primarySite.slug)
  }
  return [...slugs]
}

/**
 * Revalidate every public cache that lists or renders this page: the page
 * itself, its skript (sidebar page list), the teacher's site content, the
 * /p/{id} stable link, sitemaps, and the org-route mirrors. Called after
 * update and delete. Gated on the page's owning site existing (URL slug lives
 * on Site now); pages with no resolvable site have nothing to invalidate.
 *
 * Known limitation: org tags come from the *acting* user's memberships, not
 * the site owner's, so an admin editing someone else's page misses them.
 */
export async function invalidatePublicPageCaches(
  existingPage: PageCacheScope,
  page: { id: string; slug: string },
  userId: string
): Promise<void> {
  const siteSlugs = await resolveOwningSiteSlugs(existingPage, userId)

  // Site scoping (bughunt #14): every site that PLACES the skript renders the
  // page — including org sites the editor isn't a member of and layout-
  // referenced collections — so invalidate all of them.
  await revalidateSkriptOnPlacingSites(existingPage.skriptId, [existingPage.skript.slug], [page.slug])

  if (siteSlugs.length > 0) {
    for (const pageSlug of siteSlugs) {
      log('Invalidating cache tags', {
        pageSlug,
        skriptSlug: existingPage.skript.slug,
        page: page.slug,
      })
      revalidateTag(
        CACHE_TAGS.pageBySlug(pageSlug, existingPage.skript.slug, page.slug),
        { expire: 0 }
      )
      revalidateTag(
        CACHE_TAGS.skriptBySlug(pageSlug, existingPage.skript.slug),
        { expire: 0 }
      )

      revalidatePath(
        `/${pageSlug}/${existingPage.skript.slug}/${page.slug}`
      )

      revalidateTag(CACHE_TAGS.teacherContent(pageSlug), { expire: 0 })
    }

    // Keyed on the page id rather than its slugs: the /p/{id} stable-link
    // redirect caches this page's canonical URL, and publishing, unpublishing
    // or renaming or deleting it all change what that redirect should do (or whether it
    // should 404 at all). See resolveStableLink in page-stable-link.server.ts.
    revalidateTag(CACHE_TAGS.page(page.id), { expire: 0 })

    // Publishing, unpublishing, renaming or deleting changes what the sitemaps list.
    invalidateSitemaps()

    revalidatePath('/dashboard')

    const orgMemberships = await prisma.organizationMember.findMany({
      where: { userId },
      select: { organization: { select: { site: { select: { slug: true } } } } },
    })
    for (const membership of orgMemberships) {
      const orgSlug = membership.organization.site?.slug
      if (orgSlug) {
        revalidateTag(CACHE_TAGS.orgContent(orgSlug), { expire: 0 })
      }
    }
  }
}

/**
 * Read a page if the user has view permission. Throws on miss / denial.
 */
export async function getPageForUser(
  userId: string,
  pageId: string,
  ctx: ActorContext = {}
) {
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    include: {
      authors: { include: { user: { select: { id: true, name: true } } } },
      skript: {
        include: {
          authors: { include: { user: { select: { id: true, name: true } } } },
        },
      },
    },
  })

  if (!page) throw new NotFoundError('Page not found')

  const perms = checkPagePermissions(
    userId,
    page.authors,
    page.skript.authors,
    ctx.isAdmin
  )
  if (!perms.canView) throw new PermissionDeniedError('Cannot view this page')

  return page
}

/**
 * Create a page within a skript the user authors. Mirrors POST /api/pages exactly:
 * one PageVersion.create with version=1; one revalidatePath('/dashboard').
 */
export async function createPageForUser(
  userId: string,
  input: CreatePageInput,
  ctx: ActorContext = {}
) {
  const { skriptId, title, slug, description, content = '' } = input

  if (!title || !slug || !skriptId) {
    throw new ValidationError('Title, slug, and skript ID are required')
  }

  // Empty string normalises to null so DB stays clean and og:description
  // falls through to the auto-derived excerpt instead of rendering "".
  const normalizedDescription = description !== undefined && description !== null
    ? description.trim() || null
    : null

  const skript = await prisma.skript.findFirst({
    where: { id: skriptId, authors: { some: { userId } } },
  })
  if (!skript) throw new NotFoundError('Skript not found or access denied')

  const normalizedSlug = generateSlug(slug)
  const existing = await prisma.page.findFirst({
    where: { skriptId, slug: normalizedSlug },
  })
  if (existing) {
    throw new ConflictError('A page with this slug already exists in this skript')
  }

  const lastPage = await prisma.page.findFirst({
    where: { skriptId },
    orderBy: { order: 'desc' },
  })
  const nextOrder = (lastPage?.order ?? 0) + 1

  const page = await prisma.page.create({
    data: {
      title,
      slug: normalizedSlug,
      description: normalizedDescription,
      content,
      order: nextOrder,
      skriptId,
      ...(input.kind
        ? { pageType: 'exam', examSettings: { kind: input.kind, requireSEB: input.kind === 'exam' } }
        : {}),
      authors: { create: { userId, permission: 'author' } },
    },
    include: { authors: { include: { user: true } } },
  })

  await prisma.pageVersion.create({
    data: {
      content,
      version: 1,
      authorId: userId,
      pageId: page.id,
      editSource: ctx.editSource ?? null,
      editClient: ctx.editSource === 'mcp' ? ctx.editClient ?? null : null,
    },
  })

  revalidatePath('/dashboard')
  return page
}

/**
 * Update a page. The hard part: replicating every side-effect from the original
 * PATCH so the regression test in tests/api/pages-cache.test.ts stays green.
 */
export async function updatePageForUser(
  userId: string,
  pageId: string,
  patch: UpdatePagePatch,
  ctx: ActorContext = {}
) {
  const isAdmin = !!ctx.isAdmin
  const rawPatch = patch
  const { content, isPublished, isUnlisted, pageType, examSettings, presentationPublic } = rawPatch

  // Empty-string-as-no-change normalisation. Partial-update tools (REST
  // PATCH, MCP update_page_metadata, MCP update_page) often receive
  // `title: ""` / `slug: ""` / `description: ""` from clients that
  // "pass everything to be safe" — the LLM-friendly interpretation is
  // that an empty value means "leave alone", not "set to empty". Title
  // and slug can never legitimately be empty (DB-non-null), so this
  // collapses cleanly. Description is a tristate: undefined / "" → no
  // change, `null` → clear, non-empty string → set. `content` keeps
  // its own destructive-write guard semantics (see further down) and
  // is intentionally NOT normalised here.
  const title =
    typeof rawPatch.title === 'string' && rawPatch.title.trim().length === 0
      ? undefined
      : rawPatch.title
  // Same normalisation as createPage: "Präsentation" → "praesentation". A raw
  // "ä" in the slug was stored as is and the page 404ed.
  const slug =
    typeof rawPatch.slug === 'string' && rawPatch.slug.trim().length === 0
      ? undefined
      : typeof rawPatch.slug === 'string'
        ? generateSlug(rawPatch.slug)
        : rawPatch.slug
  const description =
    typeof rawPatch.description === 'string' &&
    rawPatch.description.trim().length === 0
      ? undefined
      : rawPatch.description

  // Post-normalisation: any title / slug we kept must be a real value.
  // (The empty-string case is already gone; this only fires if a caller
  // somehow lands a non-string here, which Zod should have prevented.)
  if (title !== undefined && !title.trim()) {
    throw new ValidationError('Title cannot be whitespace only')
  }
  if (slug !== undefined && !slug.trim()) {
    throw new ValidationError('Slug must contain letters or digits')
  }

  const existingPage = await loadPageForActor(pageId, userId, isAdmin)
  if (!existingPage) {
    throw new NotFoundError('Page not found')
  }

  if (slug) {
    const slugExists = await prisma.page.findFirst({
      where: {
        slug: slug.trim(),
        skriptId: existingPage.skriptId,
        id: { not: pageId },
      },
    })
    if (slugExists) {
      throw new ConflictError('Slug already exists in this skript')
    }
  }

  const currentVersion = existingPage.versions[0]
  const contentChanged =
    content !== undefined && currentVersion?.content !== content

  if (
    contentChanged &&
    rawPatch.baseVersion !== undefined &&
    (currentVersion?.version ?? 0) !== rawPatch.baseVersion
  ) {
    throw new StaleContentError(
      'This page was changed elsewhere since you opened it (another tab, or an older copy after navigating back). Your edit was not saved.',
    )
  }

  // Destructive-write guard: a partial-update tool that treats `content: ""`
  // as "set content to empty" silently wipes pages. We require an explicit
  // `allowEmptyContent` opt-in when an empty/whitespace-only content would
  // overwrite a non-trivial existing page.
  if (
    content !== undefined &&
    content.trim().length === 0 &&
    (currentVersion?.content?.trim().length ?? 0) > 0 &&
    !ctx.allowEmptyContent
  ) {
    throw new ValidationError(
      'Refusing to overwrite non-empty page content with an empty string. ' +
        'If you wanted to update only metadata (title, slug, description, ' +
        'isPublished, isUnlisted), omit the `content` field entirely. ' +
        'If wiping the page is intentional, set confirm_destructive=true. ' +
        'To recover an accidentally wiped page, use list_page_versions + ' +
        'restore_page_version.',
    )
  }

  const updateData: Record<string, unknown> = { updatedAt: new Date() }
  if (title !== undefined) updateData.title = title.trim()
  if (slug !== undefined) updateData.slug = slug.trim()
  if (description !== undefined) {
    // After empty-string normalisation above, `description` is one of:
    //   - null         → clear the column (caller's explicit intent)
    //   - non-empty    → store trimmed value
    // Empty string was collapsed to undefined and is already filtered out.
    updateData.description = description === null ? null : description.trim()
  }
  if (content !== undefined) updateData.content = content
  if (isPublished !== undefined) updateData.isPublished = isPublished
  if (isUnlisted !== undefined) updateData.isUnlisted = isUnlisted
  if (pageType !== undefined) updateData.pageType = pageType
  if (examSettings !== undefined) updateData.examSettings = examSettings
  if (presentationPublic !== undefined) updateData.presentationPublic = presentationPublic

  const updatedPage = await prisma.page.update({
    where: { id: pageId },
    data: updateData,
  })

  let version = currentVersion?.version ?? 0
  if (contentChanged) {
    version += 1
    // Inline edits (print-preview layout clicks, Kara voice lines) come one
    // per click; by the same author within INLINE_COALESCE_MS of the latest
    // version's creation they overwrite that version instead of adding one.
    // The window is fixed from the first edit (createdAt is kept), so a long
    // session still yields one version per window. The version number still
    // goes up: an open editor's baseVersion check must see the change.
    // Never into a version an exam was handed in with: it must keep its
    // content and number (src/lib/scoring/exam-version.ts).
    const coalesce =
      ctx.editSource === 'inline' &&
      currentVersion?.editSource === 'inline' &&
      currentVersion.authorId === userId && // null (author deleted) never coalesces
      Date.now() - currentVersion.createdAt.getTime() < INLINE_COALESCE_MS &&
      !(await prisma.examSubmission.findFirst({ where: { pageId, pageVersion: currentVersion.version }, select: { id: true } }))
    if (coalesce) {
      await prisma.pageVersion.update({
        where: { id: currentVersion.id },
        data: { content: content || '', version },
      })
    } else {
      await prisma.pageVersion.create({
        data: {
          pageId,
          content: content || '',
          version,
          authorId: userId,
          editSource: ctx.editSource ?? null,
          editClient: ctx.editSource === 'mcp' ? ctx.editClient ?? null : null,
        },
      })
    }
  }

  await invalidatePublicPageCaches(existingPage, updatedPage, userId)

  return { ...updatedPage, version }
}

/** Current editable state of a page for its editor (freshness check after Back). */
export async function getPageForEditor(userId: string, pageId: string, ctx: ActorContext = {}) {
  const page = await loadPageForActor(pageId, userId, !!ctx.isAdmin)
  if (!page) throw new NotFoundError('Page not found')
  return {
    id: page.id,
    title: page.title,
    slug: page.slug,
    description: page.description,
    content: page.content,
    version: page.versions[0]?.version ?? 0,
  }
}

/**
 * Full-text-ish search across title + content for content the user authors
 * (directly or inherited via skript/collection authorship). Capped at 20.
 *
 * Uses ILIKE via Prisma's case-insensitive contains. Acceptable for v1 — the
 * underlying Postgres trigram/FTS path can be added later if relevance matters.
 */
export async function searchPagesForUser(
  userId: string,
  query: string,
  limit = 20
) {
  if (!query.trim()) return []

  const q = query.trim()

  return prisma.page.findMany({
    where: {
      OR: [
        { authors: { some: { userId } } },
        { skript: { authors: { some: { userId } } } },
        {
          skript: {
            collectionSkripts: {
              some: {
                collection: { site: { userId } },
              },
            },
          },
        },
      ],
      AND: {
        OR: [
          { title: { contains: q, mode: 'insensitive' } },
          { content: { contains: q, mode: 'insensitive' } },
        ],
      },
    },
    include: {
      skript: { select: { id: true, title: true, slug: true } },
    },
    orderBy: { updatedAt: 'desc' },
    take: limit,
  })
}

/**
 * Extract {skriptSlug, pageSlug} from a pasted Eduskript URL. Every URL shape
 * a teacher actually pastes ends in that slug pair:
 *   - dashboard editor:  /dashboard/skripts/{skriptSlug}/pages/{pageSlug}[/edit]
 *   - public custom domain: https://host/{skriptSlug}/{pageSlug}
 *   - public org shorthand: https://eduskript.org/c/{skriptSlug}/{pageSlug}
 *   - public org full path: https://eduskript.org/{teacherPageSlug}/{skriptSlug}/{pageSlug}
 * A bare "/path" (no scheme) is accepted too. Returns null if no pair can be
 * found (e.g. a frontpage URL, which has no page slug).
 */
export function parseSkriptAndPageSlugs(
  url: string
): { skriptSlug: string; pageSlug: string } | null {
  let pathname: string
  try {
    pathname = new URL(url).pathname
  } catch {
    pathname = url
  }

  const segments = pathname.split('/').filter(Boolean).map(decodeURIComponent)

  if (segments[0] === 'dashboard' && segments[1] === 'skripts') {
    const skriptSlug = segments[2]
    const pagesIdx = segments.indexOf('pages', 3)
    const pageSlug = pagesIdx !== -1 ? segments[pagesIdx + 1] : undefined
    if (!skriptSlug || !pageSlug) return null
    return { skriptSlug, pageSlug }
  }

  if (segments.length < 2) return null
  const skriptSlug = segments[segments.length - 2]
  const pageSlug = segments[segments.length - 1]
  return { skriptSlug, pageSlug }
}

/**
 * Resolve a pasted Eduskript URL (dashboard editor, public page, or the /c/
 * org shorthand) to the page it points at, scoped to the same authorship
 * check as searchPagesForUser (direct, skript-level, or collection/site
 * authorship). Unpublished pages resolve fine — only the dashboard editor
 * URL is expected to point at drafts, and it carries no publish filter.
 */
export async function resolvePageUrlForUser(
  userId: string,
  url: string,
  ctx: ActorContext = {}
) {
  const parsed = parseSkriptAndPageSlugs(url)
  if (!parsed) {
    throw new ValidationError(
      'Could not find a skript/page slug pair in this URL. Expected a dashboard editor URL ' +
        '(/dashboard/skripts/{skript}/pages/{page}), a public page URL, or an eduskript.org/c/... URL.'
    )
  }

  const skript = await prisma.skript.findFirst({
    where: {
      slug: parsed.skriptSlug,
      ...(ctx.isAdmin
        ? {}
        : {
            OR: [
              { authors: { some: { userId } } },
              { collectionSkripts: { some: { collection: { site: { userId } } } } },
            ],
          }),
    },
    select: { id: true },
  })
  if (!skript) {
    throw new NotFoundError(`No skript with slug "${parsed.skriptSlug}" found for this account`)
  }

  const page = await prisma.page.findFirst({
    where: { slug: parsed.pageSlug, skriptId: skript.id },
    select: { id: true },
  })
  if (!page) {
    throw new NotFoundError(
      `No page with slug "${parsed.pageSlug}" in skript "${parsed.skriptSlug}"`
    )
  }

  return getPageForUser(userId, page.id, ctx)
}

/**
 * List PageVersion rows for a page the actor authors. Newest first.
 * Returned shape mirrors the GET /api/pages/[id]/versions REST route, plus a
 * `contentLength` field so MCP callers can spot a wipe without fetching every
 * version's content.
 */
export async function listPageVersionsForUser(
  userId: string,
  pageId: string,
  ctx: ActorContext = {},
) {
  const isAdmin = !!ctx.isAdmin
  const page = await prisma.page.findFirst({
    where: {
      id: pageId,
      ...(isAdmin ? {} : { authors: { some: { userId } } }),
    },
    select: { id: true },
  })
  if (!page) throw new NotFoundError('Page not found')

  const versions = await prisma.pageVersion.findMany({
    where: { pageId },
    include: {
      author: { select: { name: true, email: true } },
    },
    orderBy: { version: 'desc' },
  })

  return versions.map(v => ({
    id: v.id,
    version: v.version,
    changeLog: v.changeLog,
    createdAt: v.createdAt,
    editSource: v.editSource,
    editClient: v.editClient,
    contentLength: v.content.length,
    author: v.author,
  }))
}

/**
 * Restore a page to a prior PageVersion. Mirrors the side effects of
 * src/app/api/pages/[id]/versions/[versionId]/restore/route.ts (which now
 * delegates to this function): updates Page.content, appends a new
 * PageVersion row with `Restored from version N` changeLog, and fires the
 * same cache invalidations as a content-update.
 */
export async function restorePageVersionForUser(
  userId: string,
  pageId: string,
  versionId: string,
  ctx: ActorContext = {},
) {
  const isAdmin = !!ctx.isAdmin

  // Permission gate via loadPageForActor (same shape as updatePageForUser).
  const existingPage = await loadPageForActor(pageId, userId, isAdmin)
  if (!existingPage) throw new NotFoundError('Page not found')

  const versionToRestore = await prisma.pageVersion.findFirst({
    where: { id: versionId, pageId },
  })
  if (!versionToRestore) throw new NotFoundError('Version not found')

  const latestVersion = await prisma.pageVersion.findFirst({
    where: { pageId },
    orderBy: { version: 'desc' },
    select: { version: true },
  })
  const newVersionNumber = (latestVersion?.version || 0) + 1

  const updatedPage = await prisma.page.update({
    where: { id: pageId },
    data: {
      content: versionToRestore.content,
      updatedAt: new Date(),
    },
  })

  await prisma.pageVersion.create({
    data: {
      pageId,
      content: versionToRestore.content,
      version: newVersionNumber,
      changeLog: `Restored from version ${versionToRestore.version}`,
      authorId: userId,
      editSource: ctx.editSource ?? null,
      editClient: ctx.editSource === 'mcp' ? ctx.editClient ?? null : null,
    },
  })

  // Same cache fan-out as updatePageForUser.
  await invalidatePublicPageCaches(existingPage, updatedPage, userId)

  return {
    page: updatedPage,
    restoredFromVersion: versionToRestore.version,
  }
}

/**
 * Count rows of student work attached to the given pages: progress,
 * submissions, per-student exam state, exam submissions, component scores
 * (all cascade-deleted with the page), plus UserData (code, annotations,
 * answers) of users other than `exceptUserId` — UserData has no FK, so it is
 * orphaned rather than deleted. Six COUNT queries regardless of page count.
 * Used by the MCP delete tools to refuse destroying student work.
 */
export async function countStudentWorkOnPages(pageIds: string[], exceptUserId: string): Promise<number> {
  if (pageIds.length === 0) return 0
  const where = { pageId: { in: pageIds } }
  const counts = await Promise.all([
    prisma.studentProgress.count({ where }),
    prisma.studentSubmission.count({ where }),
    prisma.examState.count({ where: { ...where, studentId: { not: null } } }),
    prisma.examSubmission.count({ where }),
    prisma.componentScore.count({ where }),
    prisma.userData.count({ where: { itemId: { in: pageIds }, userId: { not: exceptUserId } } }),
  ])
  return counts.reduce((a, b) => a + b, 0)
}

/**
 * Delete a page (cascades versions + all page-attached student data).
 * Irreversible. Requires page edit permission. Used by DELETE /api/pages/[id]
 * and the MCP delete_page tool.
 */
export async function deletePageForUser(userId: string, pageId: string, ctx: ActorContext = {}) {
  // Pages without their own PageAuthor rows inherit from the skript's
  // authors (checkPagePermissions), so a page-authors-only filter would 404
  // on those.
  const existingPage = await prisma.page.findUnique({
    where: { id: pageId },
    include: {
      authors: { include: { user: { select: { id: true, name: true } } } },
      skript: {
        include: {
          authors: { include: { user: { select: { id: true, name: true } } } },
          collectionSkripts: { include: { collection: true } },
        },
      },
    },
  })
  if (!existingPage) throw new NotFoundError('Page not found')

  const perms = checkPagePermissions(userId, existingPage.authors, existingPage.skript.authors, ctx.isAdmin)
  if (!perms.canEdit) throw new NotFoundError('Page not found')

  await prisma.page.delete({ where: { id: pageId } })

  // Same set as an update: without the skript/teacher/org tags the sidebar
  // keeps listing the deleted page and its URL can stay a cached 404 while
  // the link to it is still shown.
  await invalidatePublicPageCaches(existingPage, existingPage, userId)
  revalidatePath('/dashboard/site-builder')
  return { pageId, deleted: true }
}

/**
 * Move a page to another skript, keeping its id (versions, student data and
 * /p/{id} links survive). Copies the root-level files the page's markdown
 * references into the target skript (same hash → no S3 copy), appends the
 * page at the end of the target, renames the slug with -2, -3, … on conflict,
 * and re-indexes the source skript's page order. Requires edit permission on
 * BOTH skripts. Used by POST /api/pages/move and the MCP move_page tool.
 *
 * Slug-conflict resolution is one query per tried suffix: O(k) for k taken
 * suffixes.
 */
export async function movePageForUser(
  userId: string,
  pageId: string,
  targetSkriptId: string,
  ctx: ActorContext = {}
) {
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    include: { skript: { include: { authors: { include: { user: { select: { id: true } } } } } } },
  })
  if (!page) throw new NotFoundError('Page not found')
  if (page.skriptId === targetSkriptId) throw new ValidationError('Page is already in this skript')
  if (!checkSkriptPermissions(userId, page.skript.authors, ctx.isAdmin).canEdit) {
    throw new PermissionDeniedError('You need edit permissions on the source skript')
  }

  const targetSkript = await prisma.skript.findUnique({
    where: { id: targetSkriptId },
    include: { authors: { include: { user: { select: { id: true } } } } },
  })
  if (!targetSkript) throw new NotFoundError('Target skript not found')
  if (!checkSkriptPermissions(userId, targetSkript.authors, ctx.isAdmin).canEdit) {
    throw new PermissionDeniedError('You need edit permissions on the target skript')
  }

  const referencedFilenames = extractReferencedFilenames(page.content)
  // Loaded per skript and filtered here, because name IN (…) cannot match a
  // stored U+202F or NFD name the way rendering does (matchByRefs).
  const sourceFiles = referencedFilenames.length > 0
    ? matchByRefs(
        await prisma.file.findMany({ where: { skriptId: page.skriptId, parentId: null } }),
        referencedFilenames,
        f => f.name,
      )
    : []
  const existingTargetFiles = sourceFiles.length > 0
    ? await prisma.file.findMany({
        where: { skriptId: targetSkriptId, parentId: null },
        select: { name: true },
      })
    : []
  const existingNames = new Set(existingTargetFiles.map(f => normalizeFileName(f.name)))
  const filesToCopy = sourceFiles.filter(f => !existingNames.has(normalizeFileName(f.name)))

  let finalSlug = page.slug
  await prisma.$transaction(async (tx) => {
    if (filesToCopy.length > 0) {
      await tx.file.createMany({
        data: filesToCopy.map(f => ({
          name: f.name,
          parentId: null,
          isDirectory: f.isDirectory,
          skriptId: targetSkriptId,
          hash: f.hash,
          contentType: f.contentType,
          size: f.size,
          width: f.width,
          height: f.height,
          createdBy: userId,
        })),
      })
    }

    let suffix = 2
    while (await tx.page.findFirst({ where: { skriptId: targetSkriptId, slug: finalSlug }, select: { id: true } })) {
      finalSlug = `${page.slug}-${suffix++}`
    }

    const maxOrder = await tx.page.aggregate({ where: { skriptId: targetSkriptId }, _max: { order: true } })
    await tx.page.update({
      where: { id: pageId },
      data: { skriptId: targetSkriptId, slug: finalSlug, order: (maxOrder._max.order ?? -1) + 1 },
    })

    const remaining = await tx.page.findMany({
      where: { skriptId: page.skriptId },
      orderBy: { order: 'asc' },
      select: { id: true },
    })
    for (let i = 0; i < remaining.length; i++) {
      await tx.page.update({ where: { id: remaining[i].id }, data: { order: i } })
    }
  })

  if (filesToCopy.length > 0) invalidateSkriptFiles(targetSkriptId)
  // The page's canonical URL changed (/p/{id} caches it) and both skripts'
  // sidebars changed on every site that places them.
  invalidateStableLinks()
  invalidateSitemaps()
  await revalidateSkriptOnPlacingSites(page.skriptId, [page.skript.slug], [page.slug])
  await revalidateSkriptOnPlacingSites(targetSkriptId, [targetSkript.slug], [finalSlug])
  revalidateTag(CACHE_TAGS.page(pageId), { expire: 0 })
  revalidatePath('/dashboard')

  return {
    pageId,
    targetSkriptId,
    targetSkriptSlug: targetSkript.slug,
    pageSlug: finalSlug,
    copiedFiles: filesToCopy.map(f => f.name),
  }
}
