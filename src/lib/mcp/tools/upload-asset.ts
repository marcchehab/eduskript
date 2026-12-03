/**
 * MCP tool: upload_asset — store a TEXT file the model writes itself (SVG, CSV,
 * .py, .json, …) in a skript's file storage.
 *
 * Requires content:write scope. Content arrives as plain UTF-8 in `text` and is
 * passed to the same `saveFile()` used by the dashboard's multipart upload route
 * (src/app/api/upload/route.ts) — same dedup/hash/S3 path.
 *
 * Binary files are refused here on purpose: until 2026-12-03 this tool took
 * base64, and a model re-typing base64 of a file on disk corrupted it (a 5.5 KB
 * PNG arrived as 3.5 KB of garbage). Files on disk go through
 * create_asset_upload_url (presigned PUT, bytes never pass through the model)
 * + confirm_asset_upload.
 */

import { z } from 'zod'
import { getMcpContext, requireScope } from '@/lib/mcp/context'
import { prisma } from '@/lib/prisma'
import { saveFile, sanitizeFilename, validateFile } from '@/lib/file-storage'
import { PermissionDeniedError, NotFoundError, ValidationError, ConflictError } from '@/lib/services/pages'

const MAX_TEXT_BYTES = 8 * 1024 * 1024 // 8MB UTF-8

// Extensions accepted as text. Anything else must use the presigned flow.
const TEXT_EXTENSIONS = new Set([
  'svg', 'csv', 'tsv', 'txt', 'md', 'json', 'excalidraw', 'py', 'js', 'ts', 'html', 'css',
  'sql', 'tex', 'xml', 'yml', 'yaml',
])

function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf('.')
  return dot === -1 ? '' : filename.slice(dot + 1).toLowerCase()
}

export const uploadAssetConfig = {
  title: 'Upload asset',
  description:
    "Store a TEXT file you write yourself (SVG, CSV, TSV, TXT, MD, JSON, .excalidraw, .py, .js, .html, .css, .sql, .tex, XML, YAML) in a skript's file storage, so page markdown (e.g. `![](diagram.svg)`) or a code editor's `assets=\"data.csv\"` can reference it. Content is plain UTF-8 in `text`, max 8MB. Binary files (images, PDF, video, .db) and any file that already exists on disk: use create_asset_upload_url + confirm_asset_upload instead — never re-type file bytes. The caller must be a direct author on the skript.",
  inputSchema: {
    skriptId: z.string().min(1).describe('Skript ID to upload the file into.'),
    filename: z.string().min(1).describe('Filename including a text extension, e.g. "diagram.svg" or "data.csv".'),
    text: z.string().min(1).describe('File content as plain UTF-8 text.'),
    parentId: z
      .string()
      .optional()
      .describe('Directory (File with isDirectory=true) to upload into. Omit for skript root.'),
    overwrite: z
      .boolean()
      .optional()
      .describe('Replace an existing file with the same name (default false).'),
  },
}

export async function uploadAsset(args: {
  skriptId: string
  filename: string
  text: string
  parentId?: string
  overwrite?: boolean
}) {
  requireScope('content:write')
  const ctx = getMcpContext()
  console.log(`[mcp:upload_asset] userId=${ctx.userId} skriptId=${args.skriptId} client=${ctx.clientName}`)

  if (!TEXT_EXTENSIONS.has(extensionOf(args.filename))) {
    throw new ValidationError(
      `upload_asset only stores text files (${[...TEXT_EXTENSIONS].join(', ')}). For "${args.filename}" use create_asset_upload_url + confirm_asset_upload.`
    )
  }
  const buffer = Buffer.from(args.text, 'utf8')
  if (buffer.length > MAX_TEXT_BYTES) {
    throw new ValidationError(
      `File too large for upload_asset (max ${MAX_TEXT_BYTES / 1048576}MB). Use create_asset_upload_url + confirm_asset_upload.`
    )
  }

  const skript = await prisma.skript.findFirst({
    where: { id: args.skriptId, authors: { some: { userId: ctx.userId } } },
  })
  if (!skript) {
    throw new PermissionDeniedError('Skript not found or you are not an author')
  }

  if (args.parentId) {
    const parent = await prisma.file.findFirst({
      where: { id: args.parentId, skriptId: args.skriptId, isDirectory: true },
    })
    if (!parent) throw new NotFoundError('Target directory not found in this skript')
  }

  const sanitizedFilename = sanitizeFilename(args.filename)

  const validation = validateFile(sanitizedFilename, buffer.length)
  if (!validation.valid) {
    throw new ValidationError(validation.error!)
  }

  let savedFile
  try {
    savedFile = await saveFile({
      buffer,
      filename: sanitizedFilename,
      skriptId: args.skriptId,
      userId: ctx.userId,
      parentId: args.parentId || null,
      overwrite: args.overwrite ?? false,
    })
  } catch (err) {
    if (err instanceof Error && err.message.includes('File already exists')) {
      throw new ConflictError(
        `A file named "${sanitizedFilename}" already exists in this location. Pass overwrite=true to replace it.`
      )
    }
    throw err
  }

  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(
          {
            id: savedFile.id,
            name: sanitizedFilename,
            size: savedFile.size,
            url: savedFile.url,
            skriptId: args.skriptId,
            parentId: args.parentId || null,
          },
          null,
          2
        ),
      },
    ],
  }
}
