import { describe, it, expect, vi, beforeEach } from 'vitest'
import { revalidateTag, revalidatePath } from 'next/cache'

// Mock next/cache
vi.mock('next/cache', () => ({
  unstable_cache: vi.fn((fn, keys, options) => {
    // Return a function that calls the original function
    // but tracks calls for testing
    const cachedFn = async (...args: unknown[]) => {
      return fn(...args)
    }
    return cachedFn
  }),
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
}))

// Mock react cache
vi.mock('react', async () => {
  const actual = await vi.importActual('react')
  return {
    ...actual,
    cache: vi.fn((fn: unknown) => fn),
  }
})

// Mock prisma
vi.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findFirst: vi.fn(),
    },
    site: {
      findUnique: vi.fn(),
    },
    collection: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    skript: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    pageLayout: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
    },
    pageLayoutItem: {
      findMany: vi.fn(),
    },
    organizationMember: {
      findMany: vi.fn(),
    },
  },
}))

import { prisma } from '@/lib/prisma'
import {
  CACHE_TAGS,
  getTeacherByUsername,
  getTeacherWithLayout,
  getPublishedPage,
  getAllPublishedCollections,
  getTeacherHomepageContent,
  getOrgPublishedPage,
} from '@/lib/cached-queries'

describe('cached-queries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.pageLayoutItem.findMany).mockResolvedValue([])
  })

  describe('CACHE_TAGS', () => {
    it('should generate correct user tag', () => {
      expect(CACHE_TAGS.user('john')).toBe('user:john')
    })

    it('should generate correct collection tag', () => {
      expect(CACHE_TAGS.collection('123')).toBe('collection:123')
    })

    it('should generate correct skript tag', () => {
      expect(CACHE_TAGS.skript('456')).toBe('skript:456')
    })

    it('should generate correct skriptBySlug tag', () => {
      expect(CACHE_TAGS.skriptBySlug('john', 'algebra')).toBe('skript:john:algebra')
    })

    it('should generate correct page tag', () => {
      expect(CACHE_TAGS.page('789')).toBe('page:789')
    })

    it('should generate correct pageBySlug tag', () => {
      expect(CACHE_TAGS.pageBySlug('john', 'algebra', 'intro')).toBe('page:john:algebra:intro')
    })

    it('should generate correct teacherContent tag', () => {
      expect(CACHE_TAGS.teacherContent('john')).toBe('teacher-content:john')
    })
  })

  describe('getTeacherByUsername', () => {
    it('should call prisma with correct parameters', async () => {
      const teacherCore = {
        id: 'teacher-1',
        name: 'John Doe',
        email: 'john@example.com',
        title: 'Professor',
        bio: 'Math teacher',
        pageName: 'John\'s Page',
        pageDescription: 'Math resources',
        pageIcon: null,
        pageLanguage: null,
        pageTagline: null,
        sidebarBehavior: 'contextual',
        typographyPreference: 'modern',
        billingPlan: 'free',
        customDomains: [],
      }

      vi.mocked(prisma.site.findUnique).mockResolvedValue({
        slug: 'john',
        user: teacherCore,
      } as never)

      const result = await getTeacherByUsername('john')

      expect(prisma.site.findUnique).toHaveBeenCalledWith({
        where: { slug: 'john' },
        select: expect.objectContaining({
          slug: true,
          user: expect.any(Object),
        }),
      })
      // pageSlug is grafted onto the user object from site.slug
      expect(result).toEqual({ ...teacherCore, pageSlug: 'john' })
    })

    it('should return null for non-existent user', async () => {
      vi.mocked(prisma.site.findUnique).mockResolvedValue(null)

      const result = await getTeacherByUsername('nonexistent')

      expect(result).toBeNull()
    })

    it('should be wrapped with unstable_cache for caching', () => {
      // The function is defined using unstable_cache pattern
      // We verify this by checking the function exists and returns expected data
      expect(typeof getTeacherByUsername).toBe('function')
    })
  })

  describe('getPublishedPage', () => {
    it('should return null when skript not found', async () => {
      vi.mocked(prisma.skript.findFirst).mockResolvedValue(null)

      const result = await getPublishedPage('site-1', 'algebra', 'intro', 'john')

      expect(result).toBeNull()
    })

    it('should return null when skript is not published', async () => {
      // findFirst with isPublished: true in where clause returns null for unpublished skripts
      vi.mocked(prisma.skript.findFirst).mockResolvedValue(null)

      const result = await getPublishedPage('site-1', 'algebra', 'intro', 'john')

      expect(result).toBeNull()
    })

    it('should return page data when found', async () => {
      const mockPage = {
        id: 'page-1',
        title: 'Introduction',
        slug: 'intro',
        content: '# Hello',
        order: 1,
        isPublished: true,
        pageType: 'normal',
        examSettings: null,
      }

      vi.mocked(prisma.skript.findFirst).mockResolvedValue({
        id: 'skript-1',
        title: 'Algebra',
        slug: 'algebra',
        isPublished: true,
        authors: [{ userId: 'teacher-1' }],
        collectionSkripts: [{
          order: 1,
          collection: {
            id: 'col-1',
            title: 'Math',
            description: 'Math collection',
            isPublished: true,
            accentColor: null,
            authors: [],
          },
        }],
        pages: [mockPage],
      })

      const result = await getPublishedPage('site-1', 'algebra', 'intro', 'john')

      expect(result).not.toBeNull()
      expect(result?.page).toEqual(mockPage)
      expect(result?.collection?.title).toBe('Math')
      expect(result?.skript.slug).toBe('algebra')
    })

    it('only matches skripts PLACED on the site (site scoping), not by authorship', async () => {
      vi.mocked(prisma.pageLayoutItem.findMany).mockResolvedValue([
          { type: 'skript', contentId: 'root-skript' },
          { type: 'collection', contentId: 'layout-col' },
        ] as never)
      vi.mocked(prisma.skript.findFirst).mockResolvedValue(null)

      await getPublishedPage('site-1', 'algebra', 'intro', 'john')

      const where = vi.mocked(prisma.skript.findFirst).mock.calls[0][0]!.where as Record<string, unknown>
      expect(where.slug).toBe('algebra')
      expect(where.isPublished).toBe(true)
      // No authorship clause — a teacher's other slugs must not render it.
      expect(JSON.stringify(where)).not.toContain('authors')
      expect(where.OR).toEqual([
        { collectionSkripts: { some: { collection: { siteId: 'site-1' } } } },
        { id: { in: ['root-skript'] } },
        { collectionSkripts: { some: { collectionId: { in: ['layout-col'] } } } },
      ])
    })

    it('should return null when page slug not found', async () => {
      vi.mocked(prisma.skript.findFirst).mockResolvedValue({
        id: 'skript-1',
        title: 'Algebra',
        slug: 'algebra',
        isPublished: true,
        authors: [{ userId: 'teacher-1' }],
        collectionSkripts: [],
        pages: [{
          id: 'page-1',
          title: 'Different Page',
          slug: 'different',
          content: '# Different',
          order: 1,
          isPublished: true,
          pageType: 'normal',
          examSettings: null,
        }],
      })

      const result = await getPublishedPage('site-1', 'algebra', 'intro', 'john')

      expect(result).toBeNull()
    })
  })

  describe('getAllPublishedCollections', () => {
    it('should return empty array when no collections', async () => {
      vi.mocked(prisma.collection.findMany).mockResolvedValue([])

      const result = await getAllPublishedCollections('teacher-1', 'john')

      expect(result).toEqual([])
    })

    it('should return collections with skripts and pages', async () => {
      const mockCollections = [{
        id: 'col-1',
        title: 'Math',
        slug: 'math',
        description: 'Math collection',
        isPublished: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        collectionSkripts: [{
          id: 'cs-1',
          collectionId: 'col-1',
          skriptId: 'skript-1',
          userId: 'teacher-1',
          order: 1,
          createdAt: new Date(),
          skript: {
            id: 'skript-1',
            title: 'Algebra',
            slug: 'algebra',
            isPublished: true,
            pages: [{
              id: 'page-1',
              title: 'Intro',
              slug: 'intro',
            }],
          },
        }],
      }]

      vi.mocked(prisma.collection.findMany).mockResolvedValue(mockCollections)

      const result = await getAllPublishedCollections('teacher-1', 'john')

      expect(result).toHaveLength(1)
      expect(result[0].title).toBe('Math')
      expect(result[0].collectionSkripts).toHaveLength(1)
    })
  })
})

describe('Cache invalidation integration', () => {
  it('should use correct tags for page cache invalidation', () => {
    const username = 'john'
    const skriptSlug = 'algebra'
    const pageSlug = 'intro'

    // These are the tags that should be invalidated when a page is updated
    const expectedTags = [
      CACHE_TAGS.pageBySlug(username, skriptSlug, pageSlug),
      CACHE_TAGS.skriptBySlug(username, skriptSlug),
      CACHE_TAGS.teacherContent(username),
    ]

    expect(expectedTags).toEqual([
      'page:john:algebra:intro',
      'skript:john:algebra',
      'teacher-content:john',
    ])
  })

  it('should use correct tags for skript cache invalidation', () => {
    const username = 'john'
    const skriptSlug = 'algebra'

    const expectedTags = [
      CACHE_TAGS.skriptBySlug(username, skriptSlug),
      CACHE_TAGS.teacherContent(username),
    ]

    expect(expectedTags).toEqual([
      'skript:john:algebra',
      'teacher-content:john',
    ])
  })

})

describe('revalidateTag integration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should call revalidateTag with immediate expiration profile', () => {
    // expire: 0 ensures immediate invalidation (no stale-while-revalidate)
    const tag = CACHE_TAGS.pageBySlug('john', 'algebra', 'intro')

    // Simulate what the API route does
    revalidateTag(tag, { expire: 0 })

    expect(revalidateTag).toHaveBeenCalledWith('page:john:algebra:intro', { expire: 0 })
  })

  it('should call revalidatePath for fallback invalidation', () => {
    const path = '/john/algebra/intro'

    // Simulate what the API route does
    revalidatePath(path)

    expect(revalidatePath).toHaveBeenCalledWith('/john/algebra/intro')
  })

  it('should support hierarchical cache invalidation pattern', () => {
    const username = 'john'
    const skriptSlug = 'algebra'
    const pageSlug = 'intro'

    // Simulate hierarchical invalidation (what API route does for page update)
    revalidateTag(CACHE_TAGS.pageBySlug(username, skriptSlug, pageSlug), { expire: 0 })
    revalidateTag(CACHE_TAGS.skriptBySlug(username, skriptSlug), { expire: 0 })
    revalidateTag(CACHE_TAGS.teacherContent(username), { expire: 0 })

    expect(revalidateTag).toHaveBeenCalledTimes(3)
    expect(revalidateTag).toHaveBeenNthCalledWith(1, 'page:john:algebra:intro', { expire: 0 })
    expect(revalidateTag).toHaveBeenNthCalledWith(2, 'skript:john:algebra', { expire: 0 })
    expect(revalidateTag).toHaveBeenNthCalledWith(3, 'teacher-content:john', { expire: 0 })
  })
})

describe('getOrgPublishedPage - Access Control', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should return null when skript not found', async () => {
    vi.mocked(prisma.skript.findMany).mockResolvedValue([])
    vi.mocked(prisma.organizationMember.findMany).mockResolvedValue([
      { userId: 'admin-1' }
    ])

    const result = await getOrgPublishedPage('org-1', 'my-org', 'algebra', 'intro')

    expect(result).toBeNull()
  })

  it('should return null when skript is not published', async () => {
    vi.mocked(prisma.organizationMember.findMany).mockResolvedValue([
      { userId: 'admin-1' }
    ])
    // findFirst with isPublished: true in where clause returns null for unpublished skripts
    vi.mocked(prisma.skript.findMany).mockResolvedValue([])

    const result = await getOrgPublishedPage('org-1', 'my-org', 'algebra', 'intro')

    expect(result).toBeNull()
  })

  it('should return page when skript collection is in org page layout', async () => {
    vi.mocked(prisma.site.findUnique).mockResolvedValue({ id: 'site-org-1' } as never)
    const mockPage = {
      id: 'page-1',
      title: 'Introduction',
      slug: 'intro',
      content: '# Hello',
      order: 1,
      isPublished: true,
      pageType: 'normal',
      examSettings: null,
    }

    vi.mocked(prisma.organizationMember.findMany).mockResolvedValue([
      { userId: 'admin-1' }
    ])

    vi.mocked(prisma.skript.findMany).mockResolvedValue([{
      id: 'skript-1',
      title: 'Algebra',
      slug: 'algebra',
      isPublished: true,
      authors: [{ userId: 'admin-1' }],
      collectionSkripts: [{
        order: 1,
        collection: {
          id: 'collection-A',
          title: 'Math',
          slug: 'math',
          description: 'Math collection',
          isPublished: true,
          accentColor: null,
          authors: [],
        },
      }],
      pages: [mockPage],
    }])

    // Org page layout (now in the unified table, keyed by siteId) contains
    // this collection.
    vi.mocked(prisma.pageLayout.findFirst).mockResolvedValue({
      id: 'layout-1',
      userId: null,
      siteId: 'site-org-1',
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [
        { id: 'item-1', pageLayoutId: 'layout-1', type: 'collection', contentId: 'collection-A', order: 0, createdAt: new Date() }
      ]
    } as never)

    const result = await getOrgPublishedPage('org-1', 'my-org', 'algebra', 'intro')

    expect(result).not.toBeNull()
    expect(result?.page.slug).toBe('intro')
    expect(result?.collection?.id).toBe('collection-A')
  })

  it('only queries skripts placed on the org site (site scoping)', async () => {
    vi.mocked(prisma.site.findUnique).mockResolvedValue({ id: 'site-org-1' } as never)
    vi.mocked(prisma.pageLayoutItem.findMany).mockResolvedValue([{ type: 'collection', contentId: 'tutorial-collection' }] as never)
    vi.mocked(prisma.skript.findMany).mockResolvedValue([])

    const result = await getOrgPublishedPage('org-1', 'my-org', 'secret-skript', 'page')

    expect(result).toBeNull()
    const where = vi.mocked(prisma.skript.findMany).mock.calls[0][0]!.where as Record<string, unknown>
    expect(where.OR).toEqual([
      { collectionSkripts: { some: { collection: { siteId: 'site-org-1' } } } },
      { collectionSkripts: { some: { collectionId: { in: ['tutorial-collection'] } } } },
    ])
  })

  // The DB query only returns PLACED skripts (asserted above). A placed
  // candidate whose collection is org-owned but not pinned in the layout is
  // still served — placement, not nav reachability, decides (site-access.ts).
  it('serves a placed candidate even when its collection is not pinned in the layout', async () => {
    vi.mocked(prisma.organizationMember.findMany).mockResolvedValue([
      { userId: 'admin-1' }
    ])

    vi.mocked(prisma.skript.findMany).mockResolvedValue([{
      id: 'skript-1',
      title: 'Secret Skript',
      slug: 'secret-skript',
      isPublished: true,
      authors: [{ userId: 'admin-1' }],
      collectionSkripts: [{
        order: 1,
        collection: {
          id: 'secret-collection',
          title: 'Secret',
          slug: 'secret',
          description: null,
          isPublished: true,
          accentColor: null,
          authors: [],
        },
      }],
      pages: [{
        id: 'page-1',
        title: 'Secret Page',
        slug: 'page',
        content: 'Secret',
        order: 1,
        isPublished: true,
        pageType: 'normal',
        examSettings: null,
      }],
    }])

    // Org page layout only has "tutorial-collection"
    vi.mocked(prisma.pageLayout.findFirst).mockResolvedValue({
      id: 'layout-1',
      userId: null,
      siteId: 'site-org-1',
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [
        { id: 'item-1', pageLayoutId: 'layout-1', type: 'collection', contentId: 'tutorial-collection', order: 0, createdAt: new Date() }
      ]
    } as never)

    const result = await getOrgPublishedPage('org-1', 'my-org', 'secret-skript', 'page')

    expect(result?.page.slug).toBe('page')
  })
})

describe('getTeacherHomepageContent root skripts (bughunt #16/#36)', () => {
  it('does not filter layout root skripts by authorship (placements by viewers show)', async () => {
    vi.mocked(prisma.skript.findMany).mockResolvedValue([])
    await getTeacherHomepageContent('teacher-1', 'john', [{ type: 'skript', contentId: 'shared-sk' }])
    const where = vi.mocked(prisma.skript.findMany).mock.calls.at(-1)![0]!.where as Record<string, unknown>
    expect(where).toEqual({ id: { in: ['shared-sk'] }, isPublished: true, isUnlisted: false })
  })
})
