import 'server-only'
import { prisma } from '@/lib/prisma'

export interface PageNavLink {
  slug: string
  title: string
}

/**
 * Previous/next page for <page-nav>: neighbours in skript order among pages
 * that are published and NOT unlisted. One query per render (only when the
 * page uses the tag). `null` sides when the page is first/last or itself
 * not in that list.
 */
export async function getPageNeighbours(skriptId: string, pageId: string): Promise<{ prev: PageNavLink | null; next: PageNavLink | null }> {
  const pages = await prisma.page.findMany({
    where: { skriptId, isPublished: true, isUnlisted: false },
    orderBy: { order: 'asc' },
    select: { id: true, slug: true, title: true },
  })
  const i = pages.findIndex(p => p.id === pageId)
  if (i === -1) return { prev: null, next: null }
  const pick = (p?: { slug: string; title: string }) => (p ? { slug: p.slug, title: p.title } : null)
  return { prev: pick(pages[i - 1]), next: pick(pages[i + 1]) }
}

/**
 * Page slug → id of the skript's published pages (unlisted included: an escape
 * game may hide its next page from the sidebar). For `<lock requires="slug/id">`
 * (components/markdown/lock.tsx), which needs the other page's id to find the
 * saved answers. Baked into the page's ISR HTML: a page renamed later keeps its
 * id, so the old slug still resolves until this page is re-rendered.
 */
export async function getSkriptPageIds(skriptId: string): Promise<Record<string, string>> {
  const pages = await prisma.page.findMany({
    where: { skriptId, isPublished: true },
    select: { id: true, slug: true },
  })
  return Object.fromEntries(pages.map(p => [p.slug, p.id]))
}
