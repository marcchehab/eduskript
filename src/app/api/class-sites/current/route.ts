import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { getViewerClassSiteSelection } from '@/lib/class-sites'

// GET /api/class-sites/current?siteId=… — which class site the logged-in
// viewer sees on that site (src/lib/class-sites.ts). { classSiteId: null } =
// default structure. The structures themselves are in the ISR HTML
// (getTeacherSidebarData → classSites); the client keeps this answer in tab
// memory (src/hooks/use-class-site-structure.ts), so it is called once per
// full page load, not on client-side navigation.
//
// Returns only the class-site id: class ids and memberships stay server-side.
export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions)
  const siteId = new URL(request.url).searchParams.get('siteId')
  if (!session?.user?.id || !siteId) {
    return NextResponse.json({ classSiteId: null })
  }

  const selection = await getViewerClassSiteSelection(session.user.id, siteId)
  return NextResponse.json(
    { classSiteId: selection?.selectedId ?? null },
    { headers: { 'Cache-Control': 'private, no-store' } },
  )
}
