/**
 * MCP tool: update_site_frontpage — upsert a Site's FrontPage row.
 *
 * With no organizationId, targets the authenticated teacher's own landing page;
 * with an organizationId, targets that org's landing page (caller must be org
 * owner/admin). Creates the FrontPage if absent; updates content and/or publish
 * state otherwise. Every content change appends a FrontPageVersion row.
 * Requires content:write.
 *
 * **Before rewriting frontpage content, call `get_eduskript_context` once
 * per session** — it returns the markdown syntax reference (callouts, code
 * editors, math, etc.) the platform expects.
 */

import { z } from 'zod'
import { getMcpContext, requireScope } from '@/lib/mcp/context'
import { getSiteFrontPageForUser, upsertSiteFrontPageForUser } from '@/lib/services/site-frontpages'
import { applyEdits, editsSchema, requireOneOf, type TextEdit } from '@/lib/mcp/apply-edits'

export const updateSiteFrontpageConfig = {
  title: 'Update site frontpage',
  description:
    "Upsert the FrontPage (landing page) of a Site. With NO organizationId, edits the authenticated teacher's OWN landing page (shown under their pageSlug); with organizationId, edits that organization's landing page (caller must be org owner/admin). At least one of {content, edits, isPublished} must be provided; `edits` (exact-string replacements) is preferred over `content` for small changes. Content changes auto-create a new FrontPageVersion. **Before rewriting content, call `get_eduskript_context` once** for the markdown syntax reference.",
  inputSchema: {
    organizationId: z
      .string()
      .min(1)
      .optional()
      .describe(
        "Omit to edit your own teacher landing page. Set to an org ID (cuid) to edit that organization's landing page (requires owner/admin)."
      ),
    siteId: z
      .string()
      .min(1)
      .optional()
      .describe(
        'When you own MULTIPLE sites, the specific site to edit. Omit to use your primary site. Ignored if organizationId is set. Use list_my_sites to get IDs.'
      ),
    content: z
      .string()
      .optional()
      .describe('Full markdown content. Replaces existing content. Omit when using `edits`.'),
    edits: editsSchema,
    isPublished: z.boolean().optional(),
  },
}

export async function updateSiteFrontpage(args: {
  organizationId?: string
  siteId?: string
  content?: string
  edits?: TextEdit[]
  isPublished?: boolean
}) {
  requireScope('content:write')
  const ctx = getMcpContext()
  requireOneOf(args.content, args.edits, 'content')
  const { organizationId, siteId, edits, ...patch } = args
  if (edits) {
    const current = await getSiteFrontPageForUser(ctx.userId, { organizationId, siteId })
    patch.content = applyEdits(current?.content ?? '', edits)
  }
  const { frontPage, contentChanged } = await upsertSiteFrontPageForUser(
    ctx.userId,
    { organizationId, siteId },
    patch,
    { editSource: 'mcp', editClient: ctx.clientName }
  )

  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(
          {
            id: frontPage.id,
            isPublished: frontPage.isPublished,
            updatedAt: frontPage.updatedAt,
            contentChanged,
          },
          null,
          2
        ),
      },
    ],
  }
}
