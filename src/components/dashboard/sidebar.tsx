'use client'

import Link from 'next/link'
import { TERMS_DATE } from '@/components/legal-footer'
import { usePathname } from 'next/navigation'
import { useState, useEffect } from 'react'
import { useSession, signOut } from 'next-auth/react'
import { cn } from '@/lib/utils'
import { BookOpen, Settings, Users, ChevronLeft, ChevronRight, Shield, GraduationCap, User, Camera, Globe, BarChart3, CreditCard, Lock, Tag, Puzzle, ClipboardCheck, LogOut, NotebookPen, UserCog, Palette, Mail } from 'lucide-react'
import { NotebookCog } from '@/components/icons/settings-icons'
import { Button } from '@/components/ui/button'
import { ThemeToggle } from './theme-toggle'

const SIDEBAR_COLLAPSED_KEY = 'eduskript:dashboard-sidebar-collapsed'

// Per-site authoring items (site-scoped URLs). A teacher normally has one
// site; superadmin-granted extra sites each get their own stacked block.
const siteNavItems = [
  { name: 'Site Builder', suffix: '/site-builder', icon: BookOpen },
  { name: 'Settings', suffix: '/settings', icon: NotebookCog },
  { name: 'Theme', suffix: '/theme', icon: Palette },
]

// Account-level items — user-wide, not tied to a single site.
const accountNavigation = [
  { name: 'Settings', href: '/dashboard/settings', icon: UserCog },
  { name: 'Plugins', href: '/dashboard/plugins', icon: Puzzle },
  { name: 'Collaborate', href: '/dashboard/collaborate', icon: Users },
  { name: 'My Classes', href: '/dashboard/classes', icon: GraduationCap },
  { name: 'Billing', href: '/dashboard/billing', icon: CreditCard },
]

// Student navigation items
const studentNavigation = [
  { name: 'My Classes', href: '/dashboard/my-classes', icon: GraduationCap },
  { name: 'Assignments & Exams', href: '/dashboard/my-exams', icon: ClipboardCheck },
  { name: 'My Snaps', href: '/dashboard/my-snaps', icon: Camera },
  { name: 'Profile', href: '/dashboard/profile', icon: User },
]

// Organization navigation items (relative to org)
const orgNavigationItems = [
  { name: 'Site Builder', suffix: '/site-builder', icon: BookOpen },
  { name: 'Settings', suffix: '/settings', icon: Settings },
  { name: 'Theme', suffix: '/theme', icon: Palette },
  { name: 'Members', suffix: '/members', icon: Users },
  { name: 'Domains', suffix: '/domains', icon: Globe },
]

interface OrgWithRole {
  id: string
  name: string
  slug: string
  role: 'owner' | 'admin' | 'member'
}

interface UserSite {
  id: string
  slug: string
  pageName: string | null
  pageIcon: string | null
  order: number
}

/** Two-letter monogram: first letters of the first two words, else the first two characters. */
function initials(name: string) {
  const words = name.trim().split(/[\s._-]+/).filter(Boolean)
  return (words.length > 1 ? words[0][0] + words[1][0] : name.trim().slice(0, 2)).toUpperCase()
}

// Section header. Collapsed: site/org sections show a divider + monogram so
// several sites' identical icons can be told apart; other sections show nothing.
function SectionHeader({ title, isCollapsed, monogram = false }: { title: string; isCollapsed: boolean; monogram?: boolean }) {
  if (isCollapsed) {
    if (!monogram) return null
    return (
      <div className="mb-1 flex justify-center border-t border-border pt-2" title={title}>
        <div className="flex h-5 w-8 items-center justify-center rounded border border-border text-[10px] font-semibold leading-none text-muted-foreground">
          {initials(title)}
        </div>
      </div>
    )
  }
  return (
    <div className="px-3 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
      {title}
    </div>
  )
}

export function DashboardSidebar() {
  const pathname = usePathname()
  // Collapsed state is remembered per browser; without a saved choice the
  // sidebar starts collapsed below 1024px. Read after mount (SSR renders
  // expanded; reading in the initializer would be a hydration mismatch).
  const [isCollapsed, setIsCollapsedState] = useState(false)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_COLLAPSED_KEY)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsCollapsedState(saved !== null ? saved === '1' : window.innerWidth < 1024)
    } catch { /* private mode */ }
  }, [])
  const setIsCollapsed = (value: boolean) => {
    setIsCollapsedState(value)
    try { localStorage.setItem(SIDEBAR_COLLAPSED_KEY, value ? '1' : '0') } catch { /* private mode */ }
  }
  const { data: session } = useSession()
  const [lastTeacherPage, setLastTeacherPage] = useState<{ slug: string; name: string; pageIcon?: string | null; href?: string } | null>(null)
  const [adminOrgs, setAdminOrgs] = useState<OrgWithRole[]>([])
  const [sites, setSites] = useState<UserSite[]>([])
  // Students: sites they work on (/api/student/sites), for the "Back to" links.
  const [studentSites, setStudentSites] = useState<{ id: string; slug: string; pageName: string | null; pageIcon: string | null; href: string }[]>([])

  // Determine which navigation to show based on account type
  const isStudent = session?.user?.accountType === 'student'
  const isTeacher = session?.user?.accountType === 'teacher'
  const isFreePlan = !session?.user?.isAdmin && (session?.user?.billingPlan === 'free' || !session?.user?.billingPlan)

  // Read localStorage immediately on mount — don't wait for session.
  // The render condition still gates on isStudent, but this way the data
  // is ready as soon as the session confirms the user is a student.
  useEffect(() => {
    try {
      const stored = localStorage.getItem('lastTeacherPage')
      if (stored) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setLastTeacherPage(JSON.parse(stored))
      }
    } catch {
      // Ignore parse errors
    }
  }, [])

  // Fetch organizations where user is admin/owner (teachers only)
  useEffect(() => {
    if (!isTeacher || !session?.user?.id) return

    const fetchOrgs = async () => {
      try {
        const response = await fetch('/api/user/organizations')
        if (response.ok) {
          const data = await response.json()
          // Filter to only show orgs where user is admin or owner
          const adminOrgsFiltered = data.organizations.filter(
            (org: OrgWithRole) => org.role === 'admin' || org.role === 'owner'
          )
          setAdminOrgs(adminOrgsFiltered)
        }
      } catch {
        // Silently fail - org nav is optional
      }
    }

    fetchOrgs()

    // Allow other components to trigger a sidebar refresh
    const handler = () => fetchOrgs()
    window.addEventListener('sidebar:refresh', handler)
    return () => window.removeEventListener('sidebar:refresh', handler)
  }, [isTeacher, session?.user?.id])

  useEffect(() => {
    if (!isStudent || !session?.user?.id) return
    fetch('/api/student/sites')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (data?.sites) setStudentSites(data.sites) })
      .catch(() => { /* best-effort */ })
  }, [isStudent, session?.user?.id])

  // Fetch the teacher's own sites (usually one; superadmin can grant more).
  useEffect(() => {
    if (!isTeacher || !session?.user?.id) return

    const fetchSites = async () => {
      try {
        const response = await fetch('/api/user/sites')
        if (response.ok) {
          const data = await response.json()
          setSites(data.sites ?? [])
        }
      } catch {
        // Silently fail — site nav is best-effort.
      }
    }

    fetchSites()
    const handler = () => fetchSites()
    window.addEventListener('sidebar:refresh', handler)
    return () => window.removeEventListener('sidebar:refresh', handler)
  }, [isTeacher, session?.user?.id])

  // Get user's display name
  const userName = session?.user?.name || 'My Account'

  // Brand at the top: students see the teacher site they came from (as the
  // old top bar did), everyone else Eduskript.
  // Students: "Back to" links. The site of the last visited page (this
  // browser, localStorage, written by components/public/layout.tsx) comes
  // first and links to that exact page; then the server list (sites with the
  // student's data, then their class teachers' sites), which also covers a
  // new device or a nickname student who has not opened a page yet.
  const backSites: { slug: string; name: string; pageIcon: string | null; href: string }[] = []
  if (isStudent) {
    if (lastTeacherPage) {
      backSites.push({
        slug: lastTeacherPage.slug,
        name: lastTeacherPage.name,
        pageIcon: lastTeacherPage.pageIcon ?? null,
        href: lastTeacherPage.href || `/${lastTeacherPage.slug}`,
      })
    }
    for (const s of studentSites) {
      if (backSites.some((b) => b.slug === s.slug)) continue
      backSites.push({ slug: s.slug, name: s.pageName || s.slug, pageIcon: s.pageIcon, href: s.href })
    }
  }
  const topSite = backSites[0]
  const siteIcon = (site: { name: string; pageIcon: string | null }, size: 'sm' | 'lg') => {
    const box = size === 'lg' ? 'w-10 h-10' : 'w-7 h-7'
    return site.pageIcon && site.pageIcon !== 'default' ? (
      <div className={cn(box, 'rounded-md overflow-hidden shrink-0 bg-background')}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={site.pageIcon} alt="" className="w-full h-full object-cover" />
      </div>
    ) : (
      <div className={cn(box, 'rounded-md border border-border flex items-center justify-center shrink-0 text-[10px] font-semibold text-muted-foreground')}>
        {initials(site.name)}
      </div>
    )
  }

  const brandName = topSite ? topSite.name : 'Eduskript'
  const brandHref = topSite ? topSite.href : '/dashboard'
  const brandIcon = topSite?.pageIcon && topSite.pageIcon !== 'default' ? (
    <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-background">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={topSite.pageIcon} alt="" className="w-full h-full object-cover" />
    </div>
  ) : (
    <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center shrink-0">
      <NotebookPen className="w-6 h-6 text-muted-foreground" />
    </div>
  )

  // Students go back to the teacher site they came from; everyone else home.
  const signOutUrl = isStudent
    ? (topSite ? topSite.href : session?.user?.signedUpFromPageSlug ? `/${session.user.signedUpFromPageSlug}` : '/')
    : '/'

  return (
    <div className={cn(
      "bg-card border-r border-border h-full transition-all duration-300 flex flex-col",
      isCollapsed ? "w-16 min-w-16" : "w-52"
    )}>
      {/* Header — same structure and styling as the public sidebar
          (components/public/layout.tsx): brand row, then a row of bordered
          square controls with the collapse chevron on the right, then a
          divider. The dashboard has no top bar. */}
      <div className={cn('border-b border-border', isCollapsed ? 'p-3' : 'p-5')}>
        {isCollapsed ? (
          <div className="flex flex-col items-center gap-2">
            <Link href={brandHref} title={brandName} className="cursor-pointer">
              {brandIcon}
            </Link>
            <ThemeToggle variant="bordered" />
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: signOutUrl })}
              title={`Sign out (${userName})`}
              className="p-2 rounded-md border border-border bg-card hover:bg-muted transition-colors"
            >
              <LogOut className="w-4 h-4 text-foreground" />
            </button>
            <Button variant="ghost" size="sm" onClick={() => setIsCollapsed(false)} title="Expand sidebar" className="p-2">
              <ChevronRight className="w-5 h-5" />
            </Button>
          </div>
        ) : (
          <>
            <Link href={brandHref} className="flex items-center justify-center gap-3 w-full" title={brandName}>
              {brandIcon}
              <div className="text-2xl font-bold text-foreground truncate font-heading">{brandName}</div>
            </Link>
            <div className="flex items-center mt-5">
              {/* Spacer to balance the collapse button */}
              <div className="w-9" />
              <div className="flex-1 flex items-center justify-center gap-2">
                <ThemeToggle variant="bordered" />
                <button
                  type="button"
                  onClick={() => signOut({ callbackUrl: signOutUrl })}
                  title={`Sign out (${userName})`}
                  className="p-2 rounded-md border border-border bg-card hover:bg-muted transition-colors"
                >
                  <LogOut className="w-4 h-4 text-foreground" />
                </button>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setIsCollapsed(true)} title="Collapse sidebar" className="p-2">
                <ChevronLeft className="w-5 h-5" />
              </Button>
            </div>
          </>
        )}
      </div>

      <div className="p-4 flex-1 min-h-0 flex flex-col">
        {backSites.length > 0 && (
          <div className="mb-3">
            <SectionHeader title="Back to" isCollapsed={isCollapsed} />
            <div className="space-y-1">
              {backSites.map((site) => (
                <Link
                  key={site.slug}
                  href={site.href}
                  className={cn(
                    'flex items-center px-2 py-1.5 text-sm rounded-lg transition-colors',
                    'text-foreground hover:bg-muted',
                    isCollapsed ? 'justify-center' : 'gap-3'
                  )}
                  title={`Back to ${site.name}`}
                >
                  {siteIcon(site, 'sm')}
                  {!isCollapsed && <span className="truncate font-medium">{site.name}</span>}
                </Link>
              ))}
            </div>
          </div>
        )}

        <nav className="space-y-1 flex-1 min-h-0 overflow-y-auto">
          {/* Student Navigation */}
          {isStudent && (
            <>
              <SectionHeader title="My Dashboard" isCollapsed={isCollapsed} />
              {studentNavigation.map((item) => {
                const Icon = item.icon
                const isActive = pathname === item.href

                return (
                  <Link
                    key={item.name}
                    href={item.href}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2 text-sm rounded-lg transition-colors',
                      isActive
                        ? 'bg-primary/10 text-primary'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                      isCollapsed ? 'justify-center px-2' : ''
                    )}
                    title={isCollapsed ? item.name : undefined}
                  >
                    <Icon className="w-5 h-5" />
                    {!isCollapsed && <span>{item.name}</span>}
                  </Link>
                )
              })}
            </>
          )}

          {/* Teacher Navigation (hidden for eduadmin default account).
              Stacking order: one block per site → orgs → account → admin. */}
          {isTeacher && session?.user?.pageSlug !== 'eduadmin' && (
            <>
              {/* Per-site blocks. A teacher normally has exactly one; extra
                  sites are superadmin-granted and stack below it. Falls back to
                  a single legacy block if the sites fetch hasn't resolved. */}
              {sites.length > 0 ? (
                sites.map((site) => (
                  <div key={site.id} className="mb-2">
                    <SectionHeader title={site.pageName || site.slug} isCollapsed={isCollapsed} monogram />
                    {siteNavItems.map((item) => {
                      const Icon = item.icon
                      const href = `/dashboard/site/${site.id}${item.suffix}`
                      const isActive = pathname === href ||
                        (item.suffix === '/site-builder' &&
                          site.order === 0 &&
                          (pathname === '/dashboard' || pathname === '/dashboard/site-builder'))

                      return (
                        <Link
                          key={`${site.id}-${item.name}`}
                          href={href}
                          className={cn(
                            'flex items-center gap-3 px-3 py-2 text-sm rounded-lg transition-colors',
                            isActive
                              ? 'bg-primary/10 text-primary'
                              : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                            isCollapsed ? 'justify-center px-2' : ''
                          )}
                          title={isCollapsed ? `${site.pageName || site.slug} · ${item.name}` : undefined}
                        >
                          <Icon className="w-5 h-5" />
                          {!isCollapsed && <span>{item.name}</span>}
                        </Link>
                      )
                    })}
                  </div>
                ))
              ) : (
                <div className="mb-2">
                  <SectionHeader title={userName} isCollapsed={isCollapsed} />
                  <Link
                    href="/dashboard/site-builder"
                    className={cn(
                      'flex items-center gap-3 px-3 py-2 text-sm rounded-lg transition-colors',
                      pathname === '/dashboard/site-builder' || pathname === '/dashboard'
                        ? 'bg-primary/10 text-primary'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                      isCollapsed ? 'justify-center px-2' : ''
                    )}
                    title={isCollapsed ? 'Site Builder' : undefined}
                  >
                    <BookOpen className="w-5 h-5" />
                    {!isCollapsed && <span>Site Builder</span>}
                  </Link>
                </div>
              )}
            </>
          )}

          {/* Organization Sections (for org admins/owners) */}
          {adminOrgs.map((org) => (
            <div key={org.id} className="mt-6">
              <SectionHeader title={org.name} isCollapsed={isCollapsed} monogram />
              {orgNavigationItems.map((item) => {
                const Icon = item.icon
                const href = `/dashboard/org/${org.id}${item.suffix}`
                const isActive = pathname === href

                return (
                  <Link
                    key={`${org.id}-${item.name}`}
                    href={href}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2 text-sm rounded-lg transition-colors',
                      isActive
                        ? 'bg-primary/10 text-primary'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                      isCollapsed ? 'justify-center px-2' : ''
                    )}
                    title={isCollapsed ? `${org.name} ${item.name}` : undefined}
                  >
                    <Icon className="w-5 h-5" />
                    {!isCollapsed && <span>{item.name}</span>}
                  </Link>
                )
              })}
            </div>
          ))}

          {/* Account Section (user-wide teacher items, hidden for eduadmin) */}
          {isTeacher && session?.user?.pageSlug !== 'eduadmin' && (
            <div className="mt-6">
              <SectionHeader title="Account" isCollapsed={isCollapsed} />
              {accountNavigation.map((item) => {
                const Icon = item.icon
                const isActive = pathname === item.href
                // Classes (student management) is paid; everything else is free.
                const gatedPaths = ['/dashboard/classes']
                const isGated = isFreePlan && gatedPaths.includes(item.href)

                return (
                  <Link
                    key={item.name}
                    href={item.href}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2 text-sm rounded-lg transition-colors',
                      isActive
                        ? 'bg-primary/10 text-primary'
                        : isGated
                          ? 'text-muted-foreground/50 hover:bg-muted hover:text-muted-foreground'
                          : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                      isCollapsed ? 'justify-center px-2' : ''
                    )}
                    title={isCollapsed ? item.name : undefined}
                  >
                    <Icon className="w-5 h-5" />
                    {!isCollapsed && (
                      <span className="flex items-center gap-2">
                        {item.name}
                        {isGated && <Lock className="w-3 h-3" />}
                      </span>
                    )}
                  </Link>
                )
              })}
            </div>
          )}

          {/* Admin Section (only visible to admins) */}
          {session?.user?.isAdmin && (
            <div className="mt-6">
              <SectionHeader title="Admin" isCollapsed={isCollapsed} />
              <Link
                href="/dashboard/admin"
                className={cn(
                  'flex items-center gap-3 px-3 py-2 text-sm rounded-lg transition-colors',
                  pathname === '/dashboard/admin'
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  isCollapsed ? 'justify-center px-2' : ''
                )}
                title={isCollapsed ? 'Admin Panel' : undefined}
              >
                <Shield className="w-5 h-5" />
                {!isCollapsed && <span>Admin Panel</span>}
              </Link>
              <Link
                href="/dashboard/admin/plans"
                className={cn(
                  'flex items-center gap-3 px-3 py-2 text-sm rounded-lg transition-colors',
                  pathname === '/dashboard/admin/plans'
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  isCollapsed ? 'justify-center px-2' : ''
                )}
                title={isCollapsed ? 'Subscription Plans' : undefined}
              >
                <Tag className="w-5 h-5" />
                {!isCollapsed && <span>Subscription Plans</span>}
              </Link>
              <Link
                href="/dashboard/admin/metrics"
                className={cn(
                  'flex items-center gap-3 px-3 py-2 text-sm rounded-lg transition-colors',
                  pathname === '/dashboard/admin/metrics'
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  isCollapsed ? 'justify-center px-2' : ''
                )}
                title={isCollapsed ? 'Metrics' : undefined}
              >
                <BarChart3 className="w-5 h-5" />
                {!isCollapsed && <span>Metrics</span>}
              </Link>
              <Link
                href="/dashboard/admin/product-updates"
                className={cn(
                  'flex items-center gap-3 px-3 py-2 text-sm rounded-lg transition-colors',
                  pathname.startsWith('/dashboard/admin/product-updates')
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  isCollapsed ? 'justify-center px-2' : ''
                )}
                title={isCollapsed ? 'Product Updates' : undefined}
              >
                <Mail className="w-5 h-5" />
                {!isCollapsed && <span>Product Updates</span>}
              </Link>
            </div>
          )}
        </nav>

        {/* Legal links - bottom of sidebar */}
        {!isCollapsed && (
          <div className="px-3 py-3 text-center text-[11px] text-muted-foreground/40">
            <Link href="/impressum" className="hover:text-muted-foreground">Legal</Link>
            <span className="mx-1.5">·</span>
            <Link href="/datenschutz" className="hover:text-muted-foreground">Privacy</Link>
            <span className="mx-1.5">·</span>
            <Link href="/terms" className="hover:text-muted-foreground">Terms ({TERMS_DATE})</Link>
          </div>
        )}
      </div>
    </div>
  )
}
