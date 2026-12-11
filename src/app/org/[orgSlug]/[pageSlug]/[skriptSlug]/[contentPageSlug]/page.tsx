import { publicContent } from '@/lib/teacher-content'
import { notFound, permanentRedirect, redirect } from 'next/navigation'
import { PrintEditSource } from '@/components/print/print-edit-source'
import { currentSlugForAlias } from '@/lib/site-slugs'
import { PublicSiteLayout } from '@/components/public/layout'
import { ServerMarkdownRenderer } from '@/components/markdown/markdown-renderer.server'
import { ReflowGate } from '@/components/public/reflow-gate'
import { ForkAttribution } from '@/components/public/fork-attribution'
import { getPublicLayers } from '@/lib/public-page-data'
import { ClassToolbar } from '@/components/teacher/class-toolbar'
import type { Metadata } from 'next'
import { siteIconMetadata, teacherOnOrgIcon } from '@/lib/site-icon-metadata'
import { getOrgTeacherContentPage } from '@/lib/cached-queries'
import { getTeacherSidebarData } from '@/lib/sidebar-items'
import { CurrentSiteProvider } from '@/contexts/current-site-context'
import { buildSiteStructure } from '@/lib/site-structure'
import { readExtraSettings } from '@/lib/settings'
import { readSiteTheme } from '@/lib/site-theme'

interface PageProps {
  params: Promise<{
    orgSlug: string
    pageSlug: string
    skriptSlug: string
    contentPageSlug: string
  }>
}

// ISR: published content only, no session/cookie/header reads. Exam pages —
// the one part that genuinely needs the request — redirect to /exam/... below.
export const revalidate = false
export const dynamicParams = true

export async function generateStaticParams() {
  return []
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { orgSlug, pageSlug, skriptSlug, contentPageSlug } = await params

  try {
    // Same cached entry the component below uses, so metadata is free.
    const data = await getOrgTeacherContentPage(orgSlug, pageSlug, skriptSlug, contentPageSlug)

    if (!data) {
      return { title: 'Page Not Found', robots: 'noindex' }
    }

    const { organization, orgSite, teacher, page } = data
    const teacherName = teacher.sites[0]?.pageName || teacher.name || 'Teacher'
    const title = `${page.title} | ${teacherName} | ${organization.name}`

    return {
      title,
      description: `${page.title} by ${teacherName}`,
      ...siteIconMetadata(teacherOnOrgIcon({ slug: pageSlug, pageIcon: teacher.sites[0]?.pageIcon }, { ...orgSite, slug: orgSlug })),
      openGraph: {
        title,
        type: 'article',
        siteName: organization.name,
        url: `/org/${orgSlug}/${pageSlug}/${skriptSlug}/${contentPageSlug}`
      },
      twitter: { card: 'summary_large_image', title }
    }
  } catch (error) {
    console.error('Error generating metadata:', error)
    return { title: 'Eduskript' }
  }
}

export default async function OrgTeacherContentPage({ params }: PageProps) {
  const { orgSlug, pageSlug, skriptSlug, contentPageSlug } = await params

  // One cached lookup for org + teacher + page (shared with generateMetadata).
  const data = await getOrgTeacherContentPage(orgSlug, pageSlug, skriptSlug, contentPageSlug)

  if (!data) {
    // Old slug of a renamed site → its current slug (src/lib/site-slugs.ts).
    const currentSlug = await currentSlugForAlias(pageSlug)
    if (currentSlug) permanentRedirect(`/${currentSlug}/${skriptSlug}/${contentPageSlug}`)
    notFound()
  }

  const { orgSite, teacher, page } = data
  const organization = {
    ...data.organization,
    description: orgSite.pageDescription,
    iconUrl: orgSite.pageIcon,
    showIcon: orgSite.showIcon,
  }

  const skript = page.skript
  const collectionSkript = skript.collectionSkripts[0]
  const collection = collectionSkript?.collection
  const allPages = skript.pages

  // Exam pages go through /exam/<siteSlug>/<skript>/<page>, which reads
  // headers() + cookies() for SEB detection and exam-session auth. That whole
  // flow used to be inlined here, which forced a dynamic render for every
  // visitor of every content page on eduskript.org. The custom-domain twin
  // ([domain]/[skriptSlug]/[pageSlug]) has always redirected instead; this now
  // matches it, and the redirect itself is part of the ISR output.
  if (page.pageType === 'exam') {
    redirect(`/exam/${pageSlug}/${skriptSlug}/${contentPageSlug}`)
  }

  const { publicAnnotations, publicSnaps, publicStickyNotes } = await getPublicLayers(page.id, teacher.sites[0]?.id)

  // Authorship is resolved client-side (AnnotationLayer for the toolbar,
  // ClassToolbar's own site-management gate); reading the session here would opt
  // the route out of static rendering again.

  // Build site structure
  const siteStructure = collection
    ? buildSiteStructure([{
        id: collection.id,
        title: collection.title,
        accentColor: collection.accentColor,
        collectionSkripts: [{
          order: collectionSkript?.order ?? 0,
          skript: {
            id: skript.id,
            title: skript.title,
            slug: skript.slug,
            isPublished: skript.isPublished,
            pages: allPages
          }
        }]
      }], { onlyPublished: true })
    : [{
        id: 'standalone',
        title: skript.title,
        skripts: [{
          id: skript.id,
          title: skript.title,
          slug: skript.slug,
          order: 0,
          pages: allPages.map(p => ({ id: p.id, title: p.title, slug: p.slug }))
        }]
      }]

  const teacherSite = teacher.sites[0]
  // Full mode gets the interleaved site-builder sidebar (collections + root
  // skripts) — same data the [domain] layout renders, so eduskript.org/<slug>
  // matches the custom-domain sidebar. Contextual mode keeps the
  // single-skript siteStructure built above.
  const sidebarData = (teacherSite?.sidebarBehavior || 'full') === 'full'
    ? await getTeacherSidebarData(teacher.id, teacherSite.slug)
    : undefined

  const teacherSiteExtra = readExtraSettings(teacherSite)
  const teacherData = {
    name: teacher.name || 'Teacher',
    pageSlug: teacherSite?.slug || pageSlug,
    pageName: teacherSite?.pageName || null,
    pageDescription: teacherSite?.pageDescription || null,
    // A teacher site without its own icon inherits the org's icon on the
    // org route (eduskript.org/<slug>) — same mapping as the org homepage:
    // custom icon, else the 'default' notebook glyph, none if the org hides
    // its icon. Custom hosts ([domain]) have no org context; letter fallback.
    pageIcon: teacherSite?.pageIcon || (organization.showIcon ? (organization.iconUrl || 'default') : null),
    titleStyle: teacherSiteExtra.titleStyle ?? 'icon',
    logoUrl: teacherSiteExtra.logoUrl ?? null,
    bio: teacher.bio || null,
    title: teacher.title || null,
    billingPlan: teacher.billingPlan,
    supporterBadgeHidden: teacherSiteExtra.supporterBadgeHidden ?? false,
    supporterBadgeMessage: teacherSiteExtra.supporterBadgeMessage ?? null,
  }

  const currentPath = `/${skriptSlug}/${contentPageSlug}`

  const body = (
    <div id="paper" className="paper-responsive py-24 bg-card paper-shadow border border-border relative">
      {(page.forkedFromPageId || page.forkedFromAuthorId) && (
        <div className="absolute top-16 right-16">
          <ForkAttribution
            forkedFromPageId={page.forkedFromPageId}
            forkedFromAuthorId={page.forkedFromAuthorId}
          />
        </div>
      )}
      <PrintEditSource pageId={page.id} content={publicContent(page.content)} />
      <article className="prose-theme">
        <ReflowGate pageId={page.id} content={publicContent(page.content)} publicAnnotations={publicAnnotations} publicSnaps={publicSnaps} publicStickyNotes={publicStickyNotes}>
          <ServerMarkdownRenderer
            content={publicContent(page.content)}
            skriptId={skript.id}
            pageId={page.id}
            organizationSlug={orgSlug}
            pageLanguage={orgSite.pageLanguage}
          />
        </ReflowGate>
      </article>
    </div>
  )

  return (
    <CurrentSiteProvider siteId={teacherSite?.id ?? null} organizationId={organization.id}>
    <PublicSiteLayout
      teacher={teacherData}
      siteStructure={siteStructure}
      sidebarItems={sidebarData?.sidebarItems}
      classSites={sidebarData?.classSites}
      fullSiteStructure={sidebarData?.fullSiteStructure}
      currentPath={currentPath}
      sidebarBehavior={(teacherSite?.sidebarBehavior as 'contextual' | 'full') || 'full'}
      theme={readSiteTheme(teacherSite)}
      routePrefix={`/org/${orgSlug}/${pageSlug}`}
      pageId={page.id}
    >
      {/* Class toolbar for the site's owner. Self-gates client-side on
          site management (src/lib/site-access.ts) — the route stays ISR.
          Exam controls are not needed here: exam pages redirect to /exam/... */}
      <ClassToolbar
        pageId={page.id}
        pageType={page.pageType ?? 'standard'}
        unlockedClasses={[]}
        siteId={teacherSite?.id ?? null}
      />

      {body}
    </PublicSiteLayout>
    </CurrentSiteProvider>
  )
}
