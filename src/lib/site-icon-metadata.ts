import type { Metadata } from 'next'

type SiteIcon = { slug: string; pageIcon: string | null | undefined }

/** Short stable hash of the icon URL, used to bust the touch-icon cache when it changes. */
function iconVersion(s: string): string {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

/**
 * Favicon + apple-touch-icon for a public site page, from the site's own icon
 * (Site.pageIcon). Returns {} when there is none (null, or 'default' = the
 * Eduskript notebook glyph), so the default from rootMetadata
 * (src/components/root-shell.tsx) applies.
 *
 * The touch icon is a PNG rendered by /api/site-icon/[slug] (iOS ignores SVG
 * touch icons). Next merges `icons` shallowly, so both must be set here.
 */
export function siteIconMetadata(site: SiteIcon | null): Pick<Metadata, 'icons'> {
  const icon = site?.pageIcon
  if (!site || !icon || icon === 'default') return {}
  return {
    icons: {
      icon,
      apple: `/api/site-icon/${encodeURIComponent(site.slug)}?v=${iconVersion(icon)}`,
    },
  }
}

/** Icon a teacher site shows on the org route: own icon, else the org's (if shown). */
export function teacherOnOrgIcon(
  teacher: SiteIcon,
  org: { slug: string; pageIcon: string | null; showIcon: boolean },
): SiteIcon | null {
  if (teacher.pageIcon) return teacher
  return org.showIcon ? org : null
}
