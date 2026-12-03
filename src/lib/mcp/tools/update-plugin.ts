/**
 * MCP tool: update_plugin — partial update of one of the caller's plugins.
 *
 * Unlike create_plugin (overwrite=true replaces name/description/manifest
 * too), omitted fields stay unchanged. An entryHtml change writes a
 * restorable PluginVersion (updatePluginForUser).
 */

import { z } from 'zod'
import { getMcpContext, requireScope } from '@/lib/mcp/context'
import { getOwnPluginBySlug, updatePluginForUser } from '@/lib/services/plugins'
import { ValidationError } from '@/lib/services/pages'
import { applyEdits, editsSchema, requireOneOf, type TextEdit } from '@/lib/mcp/apply-edits'

// Same cap as create_plugin.
const MAX_ENTRY_HTML_SIZE = 512 * 1024 // 512KB

export const updatePluginConfig = {
  title: 'Update plugin',
  description:
    'Change one of the caller\'s own plugins by slug. Only the fields you pass change. Change the HTML with either entryHtml (the complete new HTML) or edits (exact-string replacements, preferred for small changes) (max 512KB, same Plugin SDK contract as `create_plugin`); read it first with `read_plugin`. Each HTML change is saved as a restorable version; pages embedding the plugin pick it up immediately.',
  inputSchema: {
    slug: z.string().min(1).describe('Plugin slug.'),
    name: z.string().min(1).optional(),
    description: z.string().optional(),
    manifest: z.record(z.string(), z.unknown()).optional().describe('Replaces the whole manifest, e.g. { defaultHeight }. The thumbnail is kept.'),
    entryHtml: z.string().min(1).optional().describe('Complete new HTML body content. Omit when using `edits`.'),
    edits: editsSchema,
    changeLog: z.string().max(300).optional().describe('Short note stored with the version.'),
  },
}

export async function updatePlugin(args: {
  slug: string
  name?: string
  description?: string
  manifest?: Record<string, unknown>
  entryHtml?: string
  edits?: TextEdit[]
  changeLog?: string
}) {
  requireScope('content:write')
  const ctx = getMcpContext()
  console.log(`[mcp:update_plugin] userId=${ctx.userId} slug=${args.slug} client=${ctx.clientName}`)

  requireOneOf(args.entryHtml, args.edits, 'entryHtml')

  const { slug, edits, ...patch } = args
  const existing = await getOwnPluginBySlug(ctx.userId, slug)
  if (edits) patch.entryHtml = applyEdits(existing.entryHtml, edits)

  if (patch.entryHtml !== undefined && patch.entryHtml.length > MAX_ENTRY_HTML_SIZE) {
    throw new ValidationError(`entryHtml too large. Maximum is ${MAX_ENTRY_HTML_SIZE / 1024}KB.`)
  }
  const updated = await updatePluginForUser(ctx.userId, existing.id, patch)
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(
          { id: updated.id, slug: updated.slug, name: updated.name, updatedAt: updated.updatedAt },
          null,
          2
        ),
      },
    ],
  }
}
