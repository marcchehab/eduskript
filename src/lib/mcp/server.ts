/**
 * MCP server factory — produces a fresh `McpServer` per HTTP request.
 *
 * Stateless mode: no server-state is shared across requests. The transport
 * route in src/app/api/mcp/[transport]/route.ts builds a server, attaches a
 * fresh stateless `WebStandardStreamableHTTPServerTransport`, and disposes
 * both at the end of the request.
 *
 * Tool handlers are wrapped in a typed-error catch so service-level errors
 * (PermissionDeniedError, NotFoundError, ValidationError, ConflictError)
 * become structured MCP errors instead of generic 500s.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { BASE_PROMPT } from '@/lib/ai/prompts'
import { getCondensedSyntaxReference } from '@/lib/ai/syntax-reference'
import {
  ConflictError,
  NotFoundError,
  PermissionDeniedError,
  ValidationError,
} from '@/lib/services/pages'
import { createPage, createPageConfig } from '@/lib/mcp/tools/create-page'
import {
  getEduskriptContext,
  getEduskriptContextConfig,
} from '@/lib/mcp/tools/get-eduskript-context'
import { listMySkripts, listMySkriptsConfig } from '@/lib/mcp/tools/list-my-skripts'
import { readPage, readPageConfig } from '@/lib/mcp/tools/read-page'
import {
  resolvePageUrl,
  resolvePageUrlConfig,
} from '@/lib/mcp/tools/resolve-page-url'
import { searchMyContent, searchMyContentConfig } from '@/lib/mcp/tools/search-my-content'
import { updatePage, updatePageConfig } from '@/lib/mcp/tools/update-page'
import {
  updatePageMetadata,
  updatePageMetadataConfig,
} from '@/lib/mcp/tools/update-page-metadata'
import {
  updatePageContent,
  updatePageContentConfig,
} from '@/lib/mcp/tools/update-page-content'
import {
  listPageVersions,
  listPageVersionsConfig,
} from '@/lib/mcp/tools/list-page-versions'
import {
  restorePageVersion,
  restorePageVersionConfig,
} from '@/lib/mcp/tools/restore-page-version'
import { readSkript, readSkriptConfig } from '@/lib/mcp/tools/read-skript'
import { updateSkript, updateSkriptConfig } from '@/lib/mcp/tools/update-skript'
import {
  readSkriptFrontpage,
  readSkriptFrontpageConfig,
} from '@/lib/mcp/tools/read-skript-frontpage'
import {
  updateSkriptFrontpage,
  updateSkriptFrontpageConfig,
} from '@/lib/mcp/tools/update-skript-frontpage'
import {
  readSiteFrontpage,
  readSiteFrontpageConfig,
} from '@/lib/mcp/tools/read-site-frontpage'
import {
  updateSiteFrontpage,
  updateSiteFrontpageConfig,
} from '@/lib/mcp/tools/update-site-frontpage'
import { listMySites, listMySitesConfig } from '@/lib/mcp/tools/list-my-sites'
import { readCollection, readCollectionConfig } from '@/lib/mcp/tools/read-collection'
import {
  updateCollection,
  updateCollectionConfig,
} from '@/lib/mcp/tools/update-collection'
import {
  auditSkriptSeo,
  auditSkriptSeoConfig,
} from '@/lib/mcp/tools/audit-skript-seo'
import { createSkript, createSkriptConfig } from '@/lib/mcp/tools/create-skript'
import {
  createCollection,
  createCollectionConfig,
} from '@/lib/mcp/tools/create-collection'
import { placeSkript, placeSkriptConfig } from '@/lib/mcp/tools/place-skript'
import {
  reorderCollectionSkripts,
  reorderCollectionSkriptsConfig,
} from '@/lib/mcp/tools/reorder-collection-skripts'
import { uploadAsset, uploadAssetConfig } from '@/lib/mcp/tools/upload-asset'
import {
  createAssetUploadUrl,
  createAssetUploadUrlConfig,
} from '@/lib/mcp/tools/create-asset-upload-url'
import {
  confirmAssetUpload,
  confirmAssetUploadConfig,
} from '@/lib/mcp/tools/confirm-asset-upload'
import { createPlugin, createPluginConfig } from '@/lib/mcp/tools/create-plugin'
import {
  reorderSkriptPages,
  reorderSkriptPagesConfig,
} from '@/lib/mcp/tools/reorder-skript-pages'
import { movePage, movePageConfig } from '@/lib/mcp/tools/move-page'
import { deletePage, deletePageConfig } from '@/lib/mcp/tools/delete-page'
import { deleteSkript, deleteSkriptConfig } from '@/lib/mcp/tools/delete-skript'
import { unplaceSkript, unplaceSkriptConfig } from '@/lib/mcp/tools/unplace-skript'
import { listSkriptFiles, listSkriptFilesConfig } from '@/lib/mcp/tools/list-skript-files'
import { deleteAsset, deleteAssetConfig } from '@/lib/mcp/tools/delete-asset'
import { listMyPlugins, listMyPluginsConfig } from '@/lib/mcp/tools/list-my-plugins'
import { readPlugin, readPluginConfig } from '@/lib/mcp/tools/read-plugin'
import { updatePlugin, updatePluginConfig } from '@/lib/mcp/tools/update-plugin'

type ToolResult = Awaited<ReturnType<typeof readPage>>

function asMcpError(message: string): ToolResult {
  return {
    content: [{ type: 'text' as const, text: `Error: ${message}` }],
    isError: true,
  } as unknown as ToolResult
}

async function safe<T>(toolName: string, fn: () => Promise<T>): Promise<T | ToolResult> {
  try {
    const result = await fn()
    console.log(`[mcp:${toolName}] ok`)
    return result
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      console.log(`[mcp:${toolName}] denied: ${error.message}`)
      return asMcpError(`Permission denied: ${error.message}`)
    }
    if (error instanceof NotFoundError) {
      console.log(`[mcp:${toolName}] not-found: ${error.message}`)
      return asMcpError(`Not found: ${error.message}`)
    }
    if (error instanceof ValidationError) {
      console.log(`[mcp:${toolName}] invalid: ${error.message}`)
      return asMcpError(`Invalid input: ${error.message}`)
    }
    if (error instanceof ConflictError) {
      console.log(`[mcp:${toolName}] conflict: ${error.message}`)
      return asMcpError(`Conflict: ${error.message}`)
    }
    if (error instanceof Error && /Missing required scope/.test(error.message)) {
      console.log(`[mcp:${toolName}] scope-missing: ${error.message}`)
      return asMcpError(error.message)
    }
    console.error(`[mcp:${toolName}] crashed:`, error)
    return asMcpError('Internal server error')
  }
}

/**
 * Capabilities "intro" sent on the MCP `initialize` handshake. The client
 * model treats this like persistent system context for the connector.
 *
 * Single source of truth — the same BASE_PROMPT and syntax reference the
 * in-product AI assistant uses (src/lib/ai/prompts.ts +
 * src/lib/ai/syntax-reference.ts). When the in-product AI learns about a new
 * markdown extension, MCP-connected clients learn about it too.
 *
 * The optional `userPrompt` is the teacher's own User.aiSystemPrompt — same
 * field the dashboard AI assistant respects. Appended last so it can override
 * defaults without losing the platform context.
 */
function buildServerInstructions(userPrompt?: string | null): string {
  const parts = [
    BASE_PROMPT,
    '',
    getCondensedSyntaxReference(),
    '',
    '## MCP-specific guidance',
    'You are connected to a teacher\'s Eduskript account via MCP. Use the available tools to discover, read, and edit their content. Page-level: list_my_skripts, search_my_content, read_page, resolve_page_url (turn a pasted dashboard/public/org URL into a page — prefer this over search_my_content when given a URL), create_page, update_page_metadata (title/slug/description/publish), update_page_content (markdown body — pass `edits` [exact-string replacements, all or nothing] for changes to an existing page, `content` only for a full rewrite; each call creates a new version), list_page_versions + restore_page_version (audit & undo). The legacy update_page is deprecated; prefer the metadata/content split. Skript-level: read_skript, update_skript, read_skript_frontpage, update_skript_frontpage. Sites: list_my_sites (a teacher may own several public pages; primary first). Site-level landing page: read_site_frontpage, update_site_frontpage (no organizationId = the teacher\'s own landing page under their pageSlug — pass siteId to target a specific one of your sites, else the primary is used; pass organizationId for an org landing page, owner/admin only). Collection-level: read_collection, update_collection. Structure & sidebar: create_collection (new sidebar section), create_skript (new skript, placed in the sidebar — published by default; add pages with create_page), place_skript (move an existing skript into a collection or to the sidebar root), reorder_collection_skripts (order skripts within a collection), reorder_skript_pages (order pages within a skript), move_page (move a page to another skript, keeping id/history/student data), unplace_skript (take a skript out of a collection or the sidebar root, content kept). Deleting: delete_page and delete_skript are irreversible, need the exact current title as confirmTitle, refuse when students have work on the content, and should only be used when the teacher explicitly asks — prefer unpublishing. Creating a skript this way makes it appear in the public sidebar immediately; the dashboard site-builder is only needed for drag-and-drop tweaks. Bulk SEO scan: audit_skript_seo (returns excerpts + issue flags for every page in a skript — call this before sweeping descriptions). Files (referenced from markdown as `![](name.png)` or a code editor\'s `assets="name.csv"`) — two ways, pick by where the bytes are: (1) upload_asset takes plain UTF-8 `text` and only accepts text files you write yourself (SVG, CSV, JSON, .py, .excalidraw, …); (2) every binary file (images, PDF, video, .db) and every file that already exists on disk goes through create_asset_upload_url → upload the raw file to the returned presigned URL (e.g. `curl -T <path> -H "Content-Type: <type>" "<uploadUrl>"`) → confirm_asset_upload. Never re-type or base64-encode file bytes yourself: models corrupt long encoded strings. If you have no shell to run the PUT, ask the teacher to upload via the dashboard. list_skript_files shows what a skript already has (check before uploading); delete_asset removes a file (refused while pages reference it). Plugins: create_plugin upserts a self-contained HTML plugin by slug (capped at 512KB, overwrite=true to replace) and returns a ready-to-paste `<plugin src="owner/slug" />` tag for update_page_content — use this to port a self-contained page (e.g. a Claude Artifact\'s HTML) into Eduskript as an interactive embed; the tool description includes the full Plugin SDK contract. list_my_plugins, read_plugin and update_plugin (partial update, each HTML change versioned; use `edits` instead of re-sending the whole entryHtml) fix existing plugins. update_skript_frontpage and update_site_frontpage take the same `edits` field. Never re-type a long document to change a few lines: a full rewrite of a large page or plugin risks dropped or altered lines. The teacher only sees the natural-language reply — show edits in human-readable form rather than raw markdown dumps.',
    '- Prefer interactive code editors (`editor` keyword) when an example is meant to be run by students.',
  ]
  if (userPrompt && userPrompt.trim()) {
    parts.push('', '## Teacher\'s personal preferences', userPrompt.trim())
  }
  return parts.join('\n')
}

export function buildMcpServer(opts: { userPrompt?: string | null } = {}): McpServer {
  const server = new McpServer(
    {
      name: 'eduskript-mcp',
      version: '1.0.0',
    },
    { instructions: buildServerInstructions(opts.userPrompt) }
  )

  server.registerTool('get_eduskript_context', getEduskriptContextConfig, async () =>
    safe('get_eduskript_context', () => getEduskriptContext()) as never
  )
  server.registerTool('list_my_skripts', listMySkriptsConfig, async (args) =>
    safe('list_my_skripts', () => listMySkripts(args)) as never
  )
  server.registerTool('read_page', readPageConfig, async (args) =>
    safe('read_page', () => readPage(args)) as never
  )
  server.registerTool('resolve_page_url', resolvePageUrlConfig, async (args) =>
    safe('resolve_page_url', () => resolvePageUrl(args)) as never
  )
  server.registerTool('create_page', createPageConfig, async (args) =>
    safe('create_page', () => createPage(args)) as never
  )
  server.registerTool('update_page', updatePageConfig, async (args) =>
    safe('update_page', () => updatePage(args)) as never
  )
  server.registerTool(
    'update_page_metadata',
    updatePageMetadataConfig,
    async (args) => safe('update_page_metadata', () => updatePageMetadata(args)) as never
  )
  server.registerTool(
    'update_page_content',
    updatePageContentConfig,
    async (args) => safe('update_page_content', () => updatePageContent(args)) as never
  )
  server.registerTool(
    'list_page_versions',
    listPageVersionsConfig,
    async (args) => safe('list_page_versions', () => listPageVersions(args)) as never
  )
  server.registerTool(
    'restore_page_version',
    restorePageVersionConfig,
    async (args) => safe('restore_page_version', () => restorePageVersion(args)) as never
  )
  server.registerTool('search_my_content', searchMyContentConfig, async (args) =>
    safe('search_my_content', () => searchMyContent(args)) as never
  )
  server.registerTool('read_skript', readSkriptConfig, async (args) =>
    safe('read_skript', () => readSkript(args)) as never
  )
  server.registerTool('update_skript', updateSkriptConfig, async (args) =>
    safe('update_skript', () => updateSkript(args)) as never
  )
  server.registerTool('read_skript_frontpage', readSkriptFrontpageConfig, async (args) =>
    safe('read_skript_frontpage', () => readSkriptFrontpage(args)) as never
  )
  server.registerTool(
    'update_skript_frontpage',
    updateSkriptFrontpageConfig,
    async (args) => safe('update_skript_frontpage', () => updateSkriptFrontpage(args)) as never
  )
  server.registerTool('list_my_sites', listMySitesConfig, async () =>
    safe('list_my_sites', () => listMySites()) as never
  )
  server.registerTool('read_site_frontpage', readSiteFrontpageConfig, async (args) =>
    safe('read_site_frontpage', () => readSiteFrontpage(args)) as never
  )
  server.registerTool(
    'update_site_frontpage',
    updateSiteFrontpageConfig,
    async (args) => safe('update_site_frontpage', () => updateSiteFrontpage(args)) as never
  )
  server.registerTool('read_collection', readCollectionConfig, async (args) =>
    safe('read_collection', () => readCollection(args)) as never
  )
  server.registerTool('update_collection', updateCollectionConfig, async (args) =>
    safe('update_collection', () => updateCollection(args)) as never
  )
  server.registerTool('audit_skript_seo', auditSkriptSeoConfig, async (args) =>
    safe('audit_skript_seo', () => auditSkriptSeo(args)) as never
  )
  server.registerTool('create_collection', createCollectionConfig, async (args) =>
    safe('create_collection', () => createCollection(args)) as never
  )
  server.registerTool('create_skript', createSkriptConfig, async (args) =>
    safe('create_skript', () => createSkript(args)) as never
  )
  server.registerTool('place_skript', placeSkriptConfig, async (args) =>
    safe('place_skript', () => placeSkript(args)) as never
  )
  server.registerTool(
    'reorder_collection_skripts',
    reorderCollectionSkriptsConfig,
    async (args) => safe('reorder_collection_skripts', () => reorderCollectionSkripts(args)) as never
  )
  server.registerTool('upload_asset', uploadAssetConfig, async (args) =>
    safe('upload_asset', () => uploadAsset(args)) as never
  )
  server.registerTool('create_asset_upload_url', createAssetUploadUrlConfig, async (args) =>
    safe('create_asset_upload_url', () => createAssetUploadUrl(args)) as never
  )
  server.registerTool('confirm_asset_upload', confirmAssetUploadConfig, async (args) =>
    safe('confirm_asset_upload', () => confirmAssetUpload(args)) as never
  )
  server.registerTool('create_plugin', createPluginConfig, async (args) =>
    safe('create_plugin', () => createPlugin(args)) as never
  )
  server.registerTool('reorder_skript_pages', reorderSkriptPagesConfig, async (args) =>
    safe('reorder_skript_pages', () => reorderSkriptPages(args)) as never
  )
  server.registerTool('move_page', movePageConfig, async (args) =>
    safe('move_page', () => movePage(args)) as never
  )
  server.registerTool('delete_page', deletePageConfig, async (args) =>
    safe('delete_page', () => deletePage(args)) as never
  )
  server.registerTool('delete_skript', deleteSkriptConfig, async (args) =>
    safe('delete_skript', () => deleteSkript(args)) as never
  )
  server.registerTool('unplace_skript', unplaceSkriptConfig, async (args) =>
    safe('unplace_skript', () => unplaceSkript(args)) as never
  )
  server.registerTool('list_skript_files', listSkriptFilesConfig, async (args) =>
    safe('list_skript_files', () => listSkriptFiles(args)) as never
  )
  server.registerTool('delete_asset', deleteAssetConfig, async (args) =>
    safe('delete_asset', () => deleteAsset(args)) as never
  )
  server.registerTool('list_my_plugins', listMyPluginsConfig, async () =>
    safe('list_my_plugins', () => listMyPlugins()) as never
  )
  server.registerTool('read_plugin', readPluginConfig, async (args) =>
    safe('read_plugin', () => readPlugin(args)) as never
  )
  server.registerTool('update_plugin', updatePluginConfig, async (args) =>
    safe('update_plugin', () => updatePlugin(args)) as never
  )

  return server
}
