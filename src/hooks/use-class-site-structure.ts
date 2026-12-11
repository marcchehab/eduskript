'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { useSession } from 'next-auth/react'
import type { ClassSiteSidebar } from '@/lib/class-site-sidebar'

/**
 * Class-site sidebar for the logged-in student on `siteId`
 * (src/lib/class-sites.ts). Returns null while unknown / not applicable — the
 * caller then keeps the default structure.
 *
 * All class-site structures of the site come with the ISR HTML
 * (`classSites`, compact refs — src/lib/class-site-sidebar.ts). Only the
 * choice — which class-site id applies to this student — is per user: fetched
 * from /api/class-sites/current and kept in a module-level Map, i.e. in the
 * memory of this tab's JS. It survives client-side navigation (no further
 * request) and is gone on reload, new tab and sign-out (all full page loads).
 * So a full page load costs one request; an earlier sessionStorage cache was
 * dropped because it kept stale choices across reloads after joining/leaving
 * a class or choosing in another tab, and outlived sign-out (QA 2026-12-05).
 *
 * No fetch at all when the site has no class sites or the viewer is not a
 * logged-in student.
 *
 * Preview: `?classSite=<id>` (the site builder's "View Page" while editing a
 * class site) shows that structure to anyone, teachers included. Not a
 * permission question: all structures are in the public HTML anyway. The id
 * is remembered per site in `previews` (this tab's memory), so it survives
 * client-side navigation; a reload without the parameter shows the normal
 * structure again.
 *
 * Known limits:
 *   - The first paint after a full page load is always the default sidebar
 *     (the HTML is shared ISR output, identical for everyone).
 *   - A change made elsewhere (teacher reassigns classes, choice in another
 *     tab) shows up after the next reload of this tab.
 */

/** key `${userId}:${siteId}` → class-site id (null = default structure). */
const choices = new Map<string, string | null>()
const inflight = new Map<string, Promise<void>>()
/** siteId → class-site id from `?classSite=` (preview). */
const previews = new Map<string, string>()
const noSubscribe = () => () => {}

/** Preview id for siteId; a `?classSite=` in the current URL is remembered. Idempotent. */
function readPreview(siteId: string | null): string | null {
  if (!siteId) return null
  const fromUrl = new URLSearchParams(window.location.search).get('classSite')
  if (fromUrl) previews.set(siteId, fromUrl)
  return previews.get(siteId) ?? null
}

/** Forget all known choices of this tab. Call after the student changes their
 *  choice or joins/leaves a class without a full page load. */
export function clearClassSiteChoiceCache() {
  choices.clear()
}

function loadChoice(key: string, siteId: string): Promise<void> {
  let p = inflight.get(key)
  if (!p) {
    p = fetch(`/api/class-sites/current?siteId=${encodeURIComponent(siteId)}`, { cache: 'no-store' })
      .then(res => (res.ok ? res.json() : null))
      .then((data: { classSiteId: string | null } | null) => {
        if (data) choices.set(key, data.classSiteId)
      })
      .catch(() => {
        // network error: keep the default, retry on next mount
      })
      .finally(() => inflight.delete(key))
    inflight.set(key, p)
  }
  return p
}

export function useClassSiteStructure(
  siteId: string | null,
  classSites: ClassSiteSidebar[] | undefined,
): ClassSiteSidebar | null {
  const { data: session } = useSession()
  // getServerSnapshot = null: the ISR HTML is identical for everyone, so
  // hydration renders without the preview and React re-renders with it.
  const previewId = useSyncExternalStore(noSubscribe, () => readPreview(siteId), () => null)

  const userId = session?.user?.id
  const isStudent = session?.user?.accountType === 'student'
  const hasClassSites = !!classSites && classSites.length > 0
  const key = siteId && userId && isStudent && hasClassSites ? `${userId}:${siteId}` : null
  // Bumped when a fetch lands, to re-read `choices`.
  const [, setLoaded] = useState(0)

  useEffect(() => {
    if (!key || !siteId || choices.has(key)) return
    let alive = true
    loadChoice(key, siteId).then(() => {
      if (alive) setLoaded(n => n + 1)
    })
    return () => {
      alive = false
    }
  }, [key, siteId])

  const preview = previewId ? classSites?.find(cs => cs.id === previewId) : undefined
  if (preview) return preview

  const classSiteId = key ? choices.get(key) : undefined
  if (!classSiteId) return null
  return classSites?.find(cs => cs.id === classSiteId) ?? null
}
