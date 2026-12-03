/**
 * MCP tool: update_skript_frontpage — upsert the skript's FrontPage row.
 *
 * Creates the FrontPage if it doesn't exist; updates content and/or
 * publish state otherwise. Every content change appends a FrontPageVersion
 * row (mirrors PageVersion behaviour). Requires content:write.
 *
 * **Before rewriting frontpage content, call `get_eduskript_context` once
 * per session** — it returns the markdown syntax reference (callouts,
 * code editors, math, etc.) the platform expects.
 */

import { z } from 'zod'
import { getMcpContext, requireScope } from '@/lib/mcp/context'
import { getSkriptFrontPageForUser, upsertSkriptFrontPageForUser } from '@/lib/services/skript-frontpages'
import { applyEdits, editsSchema, requireOneOf, type TextEdit } from '@/lib/mcp/apply-edits'

export const updateSkriptFrontpageConfig = {
  title: 'Update skript frontpage',
  description:
    "Upsert the FrontPage attached to a skript. At least one of {content, edits, isPublished} must be provided; `edits` (exact-string replacements) is preferred over `content` for small changes. Content changes auto-create a new FrontPageVersion. Caller must be a direct skript author. **Before rewriting content, call `get_eduskript_context` once** for the markdown syntax reference.",
  inputSchema: {
    skriptId: z.string().min(1),
    content: z
      .string()
      .optional()
      .describe('Full markdown content. Replaces existing content. Omit when using `edits`.'),
    edits: editsSchema,
    isPublished: z.boolean().optional(),
  },
}

export async function updateSkriptFrontpage(args: {
  skriptId: string
  content?: string
  edits?: TextEdit[]
  isPublished?: boolean
}) {
  requireScope('content:write')
  const ctx = getMcpContext()
  requireOneOf(args.content, args.edits, 'content')
  const { skriptId, edits, ...patch } = args
  if (edits) {
    const current = await getSkriptFrontPageForUser(ctx.userId, skriptId)
    patch.content = applyEdits(current?.content ?? '', edits)
  }
  const { frontPage, contentChanged } = await upsertSkriptFrontPageForUser(
    ctx.userId,
    skriptId,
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
