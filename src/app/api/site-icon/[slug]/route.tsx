import { ImageResponse } from 'next/og'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { resolveIconUrl } from '@/lib/seo/og-layout'

export const runtime = 'nodejs'

const SIZE = 180

/**
 * apple-touch-icon for a site: its pageIcon rendered as a 180×180 PNG on a
 * white square (iOS ignores SVG touch icons and blacks out transparency).
 * Linked from siteIconMetadata (src/lib/site-icon-metadata.ts) with
 * `?v=<hash of pageIcon>`, so a changed icon gets a new URL and the long
 * cache below never serves a stale one.
 *
 * Rendered on every cache miss (Satori + one fetch of the icon). Sites
 * without a custom icon redirect to the Eduskript logo.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const site = await prisma.site.findUnique({ where: { slug }, select: { pageIcon: true } })
  const src = resolveIconUrl(site?.pageIcon)
  if (!src) return NextResponse.redirect(new URL('/eduskript-logo.png', _req.url), 302)

  const res = new ImageResponse(
    (
      <div style={{ display: 'flex', width: '100%', height: '100%', background: '#ffffff', alignItems: 'center', justifyContent: 'center' }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- Satori needs a plain <img> */}
        <img src={src} width={148} height={148} alt="" style={{ objectFit: 'contain' }} />
      </div>
    ),
    { width: SIZE, height: SIZE },
  )
  res.headers.set('Cache-Control', 'public, max-age=604800, immutable')
  return res
}
