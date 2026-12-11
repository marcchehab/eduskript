import { publicContent } from '@/lib/teacher-content'
import { Suspense } from 'react'
import { PrintEditSource } from '@/components/print/print-edit-source'
import { notFound } from 'next/navigation'
import { PublicSiteLayout } from '@/components/public/layout'
import { ClassToolbar } from '@/components/teacher/class-toolbar'
import { ServerMarkdownRenderer } from '@/components/markdown/markdown-renderer.server'
import { ReflowGate } from '@/components/public/reflow-gate'
import type { Metadata } from 'next'
import { siteIconMetadata } from '@/lib/site-icon-metadata'
import { prisma } from '@/lib/prisma'
import { getOrgPublishedPage } from '@/lib/cached-queries'
import { ForkAttribution } from '@/components/public/fork-attribution'
import { getOrgSidebarData } from '@/lib/sidebar-items'
import { CurrentSiteProvider } from '@/contexts/current-site-context'
import { buildSiteStructure } from '@/lib/site-structure'
import { canonicalUrl, canonicalBase } from '@/lib/seo/canonical'
import { generateExcerpt } from '@/lib/markdown'
import { JsonLd, learningResourceSchema, breadcrumbSchema } from '@/lib/seo/json-ld'
import { getPublicLayers } from '@/lib/public-page-data'
import { readExtraSettings } from '@/lib/settings'
import { readSiteTheme } from '@/lib/site-theme'

interface PageProps {
  params: Promise<{
    orgSlug: string
    skriptSlug: string
    pageSlug: string
  }>
}

// Enable ISR - pages are cached until explicitly invalidated via revalidateTag
export const revalidate = false
export const dynamicParams = true

export async function generateStaticParams() {
  return []
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { orgSlug, skriptSlug, pageSlug } = await params

  try {
    const orgSite = await prisma.site.findUnique({
      where: { slug: orgSlug },
      select: {
        pageIcon: true,
        showIcon: true,
        organization: {
          select: {
            id: true,
            name: true,
            customDomains: {
              where: { isVerified: true, isPrimary: true },
              select: { domain: true },
              take: 1,
            },
          }
        }
      }
    })

    const organization = orgSite?.organization
    if (!organization) {
      return { title: 'Page Not Found' }
    }

    const content = await getOrgPublishedPage(
      organization.id,
      orgSlug,
      skriptSlug,
      pageSlug
    )

    if (!content) {
      return { title: 'Page Not Found', robots: 'noindex' }
    }

    const browserTitle = `${content.page.title} | ${organization.name}`
    const ogTitle = content.page.title
    // og:description fallback chain — teacher-authored wins, then auto-excerpt,
    // then collection-level, then template. See teacher route for rationale.
    const description =
      content.page.description ||
      generateExcerpt(content.page.content, 160) ||
      `${content.page.title} by ${organization.name}`
    const canonical = canonicalUrl({
      type: 'org',
      slug: orgSlug,
      customDomains: organization.customDomains,
      path: `/c/${skriptSlug}/${pageSlug}`,
    })

    // og:image: explicit URL from canonical. See teacher content route for the
    // rationale (custom-domain proxy strips the /org/<slug>/ internal prefix).
    const ogImage = `${canonical}/opengraph-image`
    return {
      metadataBase: canonicalBase({
        type: 'org',
        slug: orgSlug,
        customDomains: organization.customDomains,
      }),
      title: browserTitle,
      description,
      ...siteIconMetadata(orgSite!.showIcon ? { slug: orgSlug, pageIcon: orgSite!.pageIcon } : null),
      alternates: { canonical },
      openGraph: {
        title: ogTitle,
        description,
        type: 'article',
        siteName: organization.name,
        url: canonical,
        images: [ogImage],
        // unstable_cache may have serialised these to ISO strings already.
        publishedTime: typeof content.page.createdAt === 'string' ? content.page.createdAt : content.page.createdAt.toISOString(),
        modifiedTime: typeof content.page.updatedAt === 'string' ? content.page.updatedAt : content.page.updatedAt.toISOString(),
      },
      twitter: { card: 'summary_large_image', title: ogTitle, description, images: [ogImage] }
    }
  } catch (error) {
    console.error('Error generating metadata:', error)
    return { title: 'Eduskript' }
  }
}

export default async function OrgPublicPage({ params }: PageProps) {
  const { orgSlug, skriptSlug, pageSlug } = await params

  const orgSiteRow = await prisma.site.findUnique({
    where: { slug: orgSlug },
    select: {
      id: true,
      // Page-display fields live on Site.
      pageDescription: true,
      pageIcon: true,
      pageLanguage: true,
      showIcon: true,
      sidebarBehavior: true,
      typographyPreference: true,
      extraSettings: true,
      organization: {
        select: {
          id: true,
          name: true,
          customDomains: {
            where: { isVerified: true, isPrimary: true },
            select: { domain: true },
            take: 1,
          },
        }
      }
    }
  })
  const orgRowExtra = readExtraSettings(orgSiteRow)
  const organization = orgSiteRow?.organization
    ? {
        ...orgSiteRow.organization,
        description: orgSiteRow.pageDescription,
        iconUrl: orgSiteRow.pageIcon,
        pageLanguage: orgSiteRow.pageLanguage,
        showIcon: orgSiteRow.showIcon,
        sidebarBehavior: orgSiteRow.sidebarBehavior,
        titleStyle: orgRowExtra.titleStyle ?? 'icon',
        logoUrl: orgRowExtra.logoUrl ?? null,
        theme: readSiteTheme(orgSiteRow),
      }
    : null

  if (!organization) {
    notFound()
  }

  const content = await getOrgPublishedPage(
    organization.id,
    orgSlug,
    skriptSlug,
    pageSlug
  )

  if (!content) {
    notFound()
  }

  const { collection, skript, page, allPages } = content

  // Fetch public annotations, snaps, and sticky notes
  const orgSiteId = orgSiteRow!.id
  const { publicAnnotations, publicSnaps, publicStickyNotes } = await getPublicLayers(page.id, orgSiteId)

  // Build site structure for navigation
  const siteStructure = collection
    ? buildSiteStructure([{
        id: collection.id,
        title: collection.title,
        accentColor: collection.accentColor,
        collectionSkripts: [{
          order: skript.order,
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

  const orgAsTeacher = {
    name: organization.name,
    pageSlug: `org/${orgSlug}`,
    pageName: organization.name,
    pageDescription: organization.description,
    pageIcon: organization.showIcon ? (organization.iconUrl || 'default') : null,
    titleStyle: organization.titleStyle,
    logoUrl: organization.logoUrl,
    bio: null,
    title: null
  }

  const currentPath = `/${skriptSlug}/${pageSlug}`

  // Full mode: interleaved site-builder sidebar incl. the org's root skripts.
  const sidebarData = organization.sidebarBehavior === 'full'
    ? await getOrgSidebarData(organization.id, orgSlug)
    : undefined

  const canonical = canonicalUrl({
    type: 'org',
    slug: orgSlug,
    customDomains: organization.customDomains,
    path: `/c/${skriptSlug}/${pageSlug}`,
  })
  const orgHome = canonicalUrl({
    type: 'org',
    slug: orgSlug,
    customDomains: organization.customDomains,
  })
  const description =
    generateExcerpt(page.content, 160) ||
    `${page.title} by ${organization.name}`
  const ldSchemas = [
    learningResourceSchema({
      title: page.title,
      description,
      url: canonical,
      // Omit when null instead of defaulting to 'en' — see teacher route.
      inLanguage: organization.pageLanguage || null,
      author: organization.name,
      dateCreated: page.createdAt,
      dateModified: page.updatedAt,
    }),
    breadcrumbSchema([
      { name: organization.name, url: orgHome },
      { name: skript.title, url: `${orgHome}/c/${skriptSlug}` },
      { name: page.title, url: canonical },
    ]),
  ]

  return (
    <CurrentSiteProvider siteId={orgSiteId} organizationId={organization.id}>
    <JsonLd schema={ldSchemas} />
    <PublicSiteLayout
      teacher={orgAsTeacher}
      siteStructure={siteStructure}
      currentPath={currentPath}
      sidebarItems={sidebarData?.sidebarItems}
      fullSiteStructure={sidebarData?.fullSiteStructure}
      sidebarBehavior={organization.sidebarBehavior as 'contextual' | 'full' || 'contextual'}
      theme={organization.theme}
      routePrefix={`/org/${orgSlug}/c`}
      homeUrl={`/org/${orgSlug}`}
      pageId={page.id}
    >
      {/* Site toolbar (portals into the sidebar slot) — the only UI that sets
          the public broadcast target. Self-gates client-side on org
          owner/admin (src/lib/site-access.ts); org sites have no classes.
          Wrapped in Suspense because ClassToolbar calls useSearchParams().
          Skipped for exam pages, mirroring PublicPageBody. */}
      {page.pageType !== 'exam' && (
        <Suspense fallback={null}>
          <ClassToolbar
            pageId={page.id}
            pageType={page.pageType ?? 'standard'}
            unlockedClasses={[]}
            siteId={orgSiteId}
          />
        </Suspense>
      )}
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
              pageLanguage={organization?.pageLanguage}
            />
          </ReflowGate>
        </article>
      </div>
    </PublicSiteLayout>
    </CurrentSiteProvider>
  )
}
