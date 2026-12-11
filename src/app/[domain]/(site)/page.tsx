import { publicContent } from '@/lib/teacher-content'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { siteIconMetadata } from '@/lib/site-icon-metadata'
import { ServerMarkdownRenderer } from '@/components/markdown/markdown-renderer.server'
import { ReflowGate } from '@/components/public/reflow-gate'
import { FrontpageOwnerCta } from '@/components/public/frontpage-owner-cta'
import { ClassToolbar } from '@/components/teacher/class-toolbar'
import { getTeacherByUsernameDeduped } from '@/lib/cached-queries'
import { prisma } from '@/lib/prisma'
import { canonicalUrl, canonicalBase } from '@/lib/seo/canonical'
import { JsonLd, personSchema } from '@/lib/seo/json-ld'
import { generateExcerpt, plainInlineText } from '@/lib/markdown'
import { getPublicLayers, EMPTY_PUBLIC_LAYERS } from '@/lib/public-page-data'

// ISR: cached until explicitly invalidated. Next.js 16 requires
// generateStaticParams() — even returning [] — for a dynamic route to use ISR
// instead of rendering dynamically, matching the content route at
// [domain]/[skriptSlug]/[pageSlug]/page.tsx.
export const revalidate = false
export const dynamicParams = true
export async function generateStaticParams() {
  return []
}

interface DomainIndexProps {
  params: Promise<{
    domain: string
  }>
}

// Generate metadata for SEO (uses cached queries)
export async function generateMetadata({ params }: DomainIndexProps): Promise<Metadata> {
  const { domain } = await params

  try {
    const teacher = await getTeacherByUsernameDeduped(domain)

    if (!teacher) {
      return {
        title: 'Teacher Not Found',
        description: 'The requested teacher could not be found.'
      }
    }

    // ISR-safe SEO metadata: derive everything from cached DB data, never
    // from request headers. Reading headers() here would opt this route
    // out of static generation.
    const canonical = canonicalUrl({
      type: 'teacher',
      slug: teacher.pageSlug ?? domain,
      customDomains: teacher.customDomains,
    })

    const baseTitle = teacher.pageName || teacher.name || 'Eduskript'
    // Title/description come from the Meta section of the site settings
    // (pageTagline, extraSettings.metaDescription); the markdown sidebar
    // pageDescription is only the fallback. Keep in sync with opengraph-image.tsx.
    const title = teacher.pageTagline
      ? `${baseTitle} — ${teacher.pageTagline}`
      : baseTitle
    const description = teacher.metaDescription
      || (teacher.pageDescription && plainInlineText(teacher.pageDescription))
      || teacher.bio
      || `Educational content by ${teacher.pageName || teacher.name}`

    // og:image: explicit URL built from the canonical so multi-tenant custom
    // domains don't ship the proxy-prepended `/<pageSlug>/` prefix that
    // Next.js's auto-detected file-OG URL would include (and which 404s for
    // external crawlers). The colocated opengraph-image.tsx still generates
    // the PNG — we just point at it via the public-facing URL.
    const ogImage = `${canonical}/opengraph-image`
    return {
      metadataBase: canonicalBase({
        type: 'teacher',
        slug: teacher.pageSlug ?? domain,
        customDomains: teacher.customDomains,
      }),
      title,
      description,
      authors: [{ name: teacher.name || 'Unknown' }],
      alternates: { canonical },
      ...siteIconMetadata({ slug: domain, pageIcon: teacher.pageIcon }),
      openGraph: {
        title,
        description,
        type: 'website',
        siteName: teacher.pageName || teacher.name || 'Eduskript',
        url: canonical,
        images: [ogImage],
      },
      twitter: {
        card: 'summary_large_image',
        title,
        description,
        images: [ogImage],
      }
    }
  } catch (error) {
    console.error('Error generating metadata:', error)
    return {
      title: 'Eduskript',
      description: 'Educational content platform'
    }
  }
}

export default async function DomainIndex({ params }: DomainIndexProps) {
  const { domain } = await params

  // The parent layout (src/app/[domain]/layout.tsx) already validates the
  // domain and renders the PublicSiteLayout shell. This page only produces
  // the homepage content that slots into children.

  const teacher = await getTeacherByUsernameDeduped(domain)
  if (!teacher) notFound()

  // No session read here on purpose. `revalidate = false` above only takes
  // effect while the route stays static; a getServerSession() call reads
  // cookies and silently turns every request into a dynamic render — which is
  // what it used to do, so crawlers re-rendered this page (and re-hit the DB)
  // on every visit. Owner-only affordances are decided client-side instead.

  // Scope to THIS site (by its URL slug), not the user — a teacher may own
  // several sites, each with its own frontpage. Keying on userId returned the
  // primary site's frontpage on every one of the user's sites.
  const frontPage = await prisma.frontPage.findFirst({
    where: { site: { slug: teacher.pageSlug ?? domain } },
    select: {
      id: true,
      content: true,
      isPublished: true,
      fileSkriptId: true,
    }
  })

  // Always run the lookup when there's a frontpage. Reading `teacher.billingPlan`
  // here was unsafe: it comes from `getTeacherByPageSlug`'s unstable_cache and
  // none of the billing_plan mutation sites invalidate its tags, so a free→pro
  // upgrade left the cache returning 'free' forever and permanently zero-ed
  // every public layer for the upgraded teacher.
  const { publicAnnotations, publicSnaps, publicStickyNotes } = frontPage
    ? await getPublicLayers(frontPage.id, teacher.siteId)
    : EMPTY_PUBLIC_LAYERS

  // Authorship for the annotation toolbar is resolved client-side inside
  // AnnotationLayer (src/components/annotations/annotation-layer.tsx), so the
  // cached HTML carries no per-visitor state.

  // Person JSON-LD reinforces E-A-T (Expertise/Authority/Trust) — reuses the
  // same Person identity that LearningResource schemas on content pages name
  // as `author`, so Google can merge the signals across the tenant's pages
  // and across hosts (custom domain + eduskript.org via `sameAs`).
  const teacherCanonical = canonicalUrl({
    type: 'teacher',
    slug: teacher.pageSlug ?? domain,
    customDomains: teacher.customDomains,
  })
  const fallbackUrl = `https://eduskript.org/${teacher.pageSlug ?? domain}`
  const sameAs = teacherCanonical !== fallbackUrl ? [fallbackUrl] : []
  const personImage =
    teacher.pageIcon && teacher.pageIcon !== 'default'
      ? /^https?:\/\//i.test(teacher.pageIcon)
        ? teacher.pageIcon
        : new URL(teacher.pageIcon, teacherCanonical).toString()
      : null

  return (
    <>
      {/* Class toolbar (portals into the sidebar slot). Mounted on the teacher
          frontpage so broadcast/class controls are reachable here too — same
          ISR-friendly self-gate (own-site + paid + has-classes) used on content
          pages. Needs a pageId; the frontPage record supplies one. */}
      {frontPage?.id && (
        <ClassToolbar
          pageId={frontPage.id}
          pageType="standard"
          unlockedClasses={[]}
          siteId={teacher.siteId}
        />
      )}
    <div id="paper" className="paper-responsive py-24 bg-card paper-shadow border border-border">
      <JsonLd
        schema={personSchema({
          // Person.name = the actual person, not the page brand. pageName
          // (which often holds the site identity like "informatikgarten.ch")
          // becomes a sane last-resort fallback for teachers who haven't
          // filled in their real name.
          name: teacher.name || teacher.pageName || teacher.pageSlug || domain,
          url: teacherCanonical,
          jobTitle: teacher.title,
          // Strip markdown — pageDescription is rendered as markdown in the
          // sidebar (so it can carry links), but JSON-LD wants plain text.
          description: teacher.pageDescription
            ? generateExcerpt(teacher.pageDescription, 250)
            : teacher.bio,
          image: personImage,
          sameAs,
        })}
      />
      {frontPage?.content ? (
        <article className="prose-theme">
          <ReflowGate pageId={frontPage.id} content={publicContent(frontPage.content)} publicAnnotations={publicAnnotations} publicSnaps={publicSnaps} publicStickyNotes={publicStickyNotes}>
            <ServerMarkdownRenderer
              content={publicContent(frontPage.content)}
              pageId={frontPage.id}
              skriptId={frontPage.fileSkriptId || undefined}
              ownerPageSlug={teacher.pageSlug ?? domain}
              pageLanguage={teacher.pageLanguage}
            />
          </ReflowGate>
        </article>
      ) : (
        <div className="text-center py-12">
          {/* Owner-only prompt, rendered client-side so this stays cacheable.
              The public heading below is what every visitor gets. */}
          <FrontpageOwnerCta ownerId={teacher.id} href="/dashboard/frontpage" />
          <h1 className="text-3xl font-bold mb-4">
            {teacher.name}&apos;s Educational Platform
          </h1>
          {teacher.bio && (
            <p className="text-muted-foreground">
              {teacher.bio}
            </p>
          )}
        </div>
      )}
    </div>
    </>
  )
}
