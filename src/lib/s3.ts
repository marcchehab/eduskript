/**
 * S3-compatible object storage client. Production: Infomaniak Ceph Object
 * Storage (s3.gva2) since 2026-12-12; Infomaniak's S3 layer over OpenStack
 * Swift (s3.pub1) 2026-10-05..2026-12-12; Scaleway before. Local dev still
 * uses Scaleway -dev buckets. See MIGRATION-S3.md.
 *
 * Used for storing user-generated content like snaps (screenshots)
 * that would be too large/expensive to store in PostgreSQL.
 *
 * Provider specifics on Ceph:
 *  - path style only → S3_FORCE_PATH_STYLE=true
 *  - public objects are served under `<tenant_id>:<bucket>` (tenant id = the
 *    Keystone project id), so S3_PUBLIC_BASE_URL ends in ":" and is joined by
 *    src/lib/s3-public-url.ts; anonymous reads on the plain path-style URL 404
 *  - the teacher bucket is public via a bucket policy; per-object
 *    `ACL: public-read` is not relied on
 *  - CORS via PutBucketCors
 * Verified with scripts/ops/s3-compat-test.mjs on 2026-12-03. The Content-MD5
 * middleware in getS3Client() was needed for Swift's DeleteObjects; Ceph
 * accepts requests without it, and it is harmless there.
 */

import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { createHash } from 'crypto'
import { publicBucketUrl } from './s3-public-url'
import { snapKeyFromUrl } from './snap-url'

// Scaleway Object Storage configuration
// Supports both SCW_* (Scaleway CLI convention) and SCALEWAY_* naming
// Set these in your .env file:
//   SCW_REGION, SCW_USER_BUCKET, SCW_ACCESS_KEY, SCW_SECRET_KEY
//   SCW_IMPORT_BUCKET (optional, for large file imports)
//   SCW_TEACHER_BUCKET (for teacher-uploaded files like images, databases)
//   S3_ENDPOINT / S3_REGION / S3_FORCE_PATH_STYLE / S3_PUBLIC_BASE_URL override
//   the Scaleway defaults for other providers (production: Infomaniak, see
//   config/deploy.yml).
const SCALEWAY_REGION = process.env.S3_REGION || process.env.SCALEWAY_REGION || process.env.SCW_REGION || 'fr-par'
const SCALEWAY_ENDPOINT = process.env.S3_ENDPOINT || process.env.SCALEWAY_ENDPOINT || `https://s3.${SCALEWAY_REGION}.scw.cloud`
const FORCE_PATH_STYLE = process.env.S3_FORCE_PATH_STYLE === 'true'
// Base for public (unsigned) object URLs, joined with publicBucketUrl(). Same
// as the endpoint on Scaleway; the Swift URL (…/object/v1/AUTH_<project>) or
// the Ceph form (…/<tenant_id>:) on Infomaniak.
const PUBLIC_BASE_URL = process.env.S3_PUBLIC_BASE_URL || SCALEWAY_ENDPOINT
const SCALEWAY_BUCKET = process.env.SCALEWAY_BUCKET || process.env.SCW_USER_BUCKET
const SCALEWAY_IMPORT_BUCKET = process.env.SCW_IMPORT_BUCKET
const SCALEWAY_TEACHER_BUCKET = process.env.SCW_TEACHER_BUCKET
const SCALEWAY_ACCESS_KEY = process.env.S3_ACCESS_KEY || process.env.SCALEWAY_ACCESS_KEY_ID || process.env.SCW_ACCESS_KEY
const SCALEWAY_SECRET_KEY = process.env.S3_SECRET_KEY || process.env.SCALEWAY_SECRET_ACCESS_KEY || process.env.SCW_SECRET_KEY

// Check if S3 credentials are configured (needed for any S3 operation)
function hasS3Credentials(): boolean {
  return !!(SCALEWAY_ACCESS_KEY && SCALEWAY_SECRET_KEY)
}

// Check if S3 is configured (for snaps/file storage - requires main bucket)
export function isS3Configured(): boolean {
  return !!(SCALEWAY_ACCESS_KEY && SCALEWAY_SECRET_KEY && SCALEWAY_BUCKET)
}

// Check if S3 import bucket is configured (for large file imports)
export function isImportS3Configured(): boolean {
  return !!(SCALEWAY_ACCESS_KEY && SCALEWAY_SECRET_KEY && SCALEWAY_IMPORT_BUCKET)
}

// Check if teacher files bucket is configured
export function isTeacherS3Configured(): boolean {
  return !!(SCALEWAY_ACCESS_KEY && SCALEWAY_SECRET_KEY && SCALEWAY_TEACHER_BUCKET)
}

// Get the teacher bucket name
export function getTeacherBucketName(): string {
  return SCALEWAY_TEACHER_BUCKET || ''
}

// Get the import bucket name
export function getImportBucketName(): string {
  return SCALEWAY_IMPORT_BUCKET || ''
}

// Create S3 client (lazy initialization)
let s3Client: S3Client | null = null

function getS3Client(): S3Client {
  if (!s3Client) {
    if (!hasS3Credentials()) {
      throw new Error(`S3 credentials not configured. Set SCW_ACCESS_KEY and SCW_SECRET_KEY. Got ACCESS_KEY=${!!SCALEWAY_ACCESS_KEY}, SECRET_KEY=${!!SCALEWAY_SECRET_KEY}`)
    }

    s3Client = new S3Client({
      region: SCALEWAY_REGION,
      endpoint: SCALEWAY_ENDPOINT,
      credentials: {
        accessKeyId: SCALEWAY_ACCESS_KEY!,
        secretAccessKey: SCALEWAY_SECRET_KEY!,
      },
      // Virtual-hosted on Scaleway; Infomaniak (Swift) only supports path style.
      forcePathStyle: FORCE_PATH_STYLE,
    })
    // Swift's S3 API rejects DeleteObjects without Content-MD5; SDK v3 only
    // sends a CRC32 checksum. Scaleway accepts the extra header as well.
    s3Client.middlewareStack.add(
      (next, context) => async (args) => {
        const request = args.request as { headers?: Record<string, string>; body?: unknown }
        if (context.commandName === 'DeleteObjectsCommand' && request?.headers && typeof request.body === 'string') {
          request.headers['content-md5'] = createHash('md5').update(request.body).digest('base64')
        }
        return next(args)
      },
      { step: 'build', name: 'deleteObjectsContentMd5' }
    )
  }
  return s3Client
}

/**
 * Upload a snap image to S3
 *
 * @param userId - User ID (for path organization)
 * @param pageId - Page ID (for path organization)
 * @param snapId - Unique snap ID
 * @param imageData - Base64 encoded image data (data URL)
 * @returns S3 URL of the uploaded (private) image
 */
export async function uploadSnapImage(
  userId: string,
  pageId: string,
  snapId: string,
  imageData: string
): Promise<string> {
  const client = getS3Client()

  // Parse base64 data URL
  const matches = imageData.match(/^data:image\/(\w+);base64,(.+)$/)
  if (!matches) {
    throw new Error('Invalid image data URL format')
  }

  const [, format, base64Data] = matches
  const buffer = Buffer.from(base64Data, 'base64')

  // Generate S3 key: snaps/{userId}/{pageId}/{snapId}.{format}
  const key = `snaps/${userId}/${pageId}/${snapId}.${format}`

  await client.send(new PutObjectCommand({
    Bucket: SCALEWAY_BUCKET,
    Key: key,
    Body: buffer,
    ContentType: `image/${format}`,
    // Private (bucket default). Snaps can be student screenshots; they are
    // served through the access-checked /api/snaps/image proxy instead.
  }))

  // Stored as the S3 URL (existing data uses this form too); clients rewrite it
  // to the proxy with snapImageSrc() from src/lib/snap-url.ts.
  return `${SCALEWAY_ENDPOINT}/${SCALEWAY_BUCKET}/${key}`
}

/**
 * Delete a snap image from S3
 *
 * @param imageUrl - Full URL of the image to delete
 */
export async function deleteSnapImage(imageUrl: string): Promise<void> {
  const client = getS3Client()

  // Key from any stored snap URL form, not just the current endpoint's: rows
  // written before a storage move keep the old host (see src/lib/snap-url.ts).
  const key = snapKeyFromUrl(imageUrl)
  if (!key) {
    console.warn('Could not extract S3 key from URL:', imageUrl)
    return
  }

  await client.send(new DeleteObjectCommand({
    Bucket: SCALEWAY_BUCKET,
    Key: key,
  }))
}

/**
 * Get the bucket name for reference
 */
export function getBucketName(): string {
  return SCALEWAY_BUCKET || ''
}

/**
 * Generate a presigned URL for uploading a file to S3
 *
 * @param key - The S3 object key (path)
 * @param contentType - MIME type of the file
 * @param expiresIn - URL expiry time in seconds (default: 900 = 15 minutes)
 * @param bucket - Optional bucket name (defaults to main bucket)
 * @param contentLength - Optional exact size; signed, so a PUT of any other
 *   size is rejected by the storage
 * @returns Object with upload URL and expiration time
 */
export async function generatePresignedUploadUrl(
  key: string,
  contentType: string,
  expiresIn: number = 900,
  bucket?: string,
  contentLength?: number
): Promise<{ url: string; expiresAt: Date }> {
  const client = getS3Client()
  const targetBucket = bucket || SCALEWAY_BUCKET

  const command = new PutObjectCommand({
    Bucket: targetBucket,
    Key: key,
    ContentType: contentType,
    ...(contentLength ? { ContentLength: contentLength } : {}),
  })

  const url = await getSignedUrl(client, command, {
    expiresIn,
    ...(contentLength ? { signableHeaders: new Set(['content-type', 'content-length']) } : {}),
  })
  const expiresAt = new Date(Date.now() + expiresIn * 1000)

  return { url, expiresAt }
}

/**
 * Presigned upload URL as handed to the browser. With S3_UPLOAD_PROXY_PATH set
 * (production: "/_s3"), the endpoint is replaced by that same-origin path and
 * Caddy (config/Caddyfile) streams the PUT to S3_ENDPOINT, so no CORS request
 * is involved. Reason: Ceph RGW answers the browser's CORS preflight for a
 * presigned URL unreliably (403 without CORS headers on some requests, seen
 * 2026-12-12; MIGRATION-S3.md). The signature stays valid because Caddy sends
 * the original Host header and path. Caddy does not buffer the body, the
 * Next.js process never sees it. Without the env var the URL is unchanged
 * (local dev, Scaleway). Only for browser uploads: the MCP tool hands its URL
 * to curl and keeps the absolute form.
 */
export function browserUploadUrl(url: string): string {
  const prefix = process.env.S3_UPLOAD_PROXY_PATH
  if (!prefix || !url.startsWith(`${SCALEWAY_ENDPOINT}/`)) return url
  return `${prefix.replace(/\/+$/, '')}${url.slice(SCALEWAY_ENDPOINT.length)}`
}

/**
 * Generate a presigned URL for downloading a file from S3
 *
 * @param key - The S3 object key (path)
 * @param expiresIn - URL expiry time in seconds (default: 3600 = 1 hour)
 * @param bucket - Optional bucket name (defaults to main bucket)
 * @returns Presigned download URL
 */
export async function generatePresignedDownloadUrl(
  key: string,
  expiresIn: number = 3600,
  bucket?: string
): Promise<string> {
  const client = getS3Client()

  const command = new GetObjectCommand({
    Bucket: bucket || SCALEWAY_BUCKET,
    Key: key,
  })

  return await getSignedUrl(client, command, { expiresIn })
}

/**
 * Download a file from S3 as a buffer
 *
 * @param key - The S3 object key (path)
 * @param bucket - Optional bucket name (defaults to main bucket)
 * @returns File contents as Buffer
 */
export async function downloadFromS3(key: string, bucket?: string): Promise<Buffer> {
  const client = getS3Client()
  const targetBucket = bucket || SCALEWAY_BUCKET

  const response = await client.send(new GetObjectCommand({
    Bucket: targetBucket,
    Key: key,
  }))

  if (!response.Body) {
    throw new Error(`Empty response for S3 key: ${key}`)
  }

  // Convert stream to buffer
  const chunks: Uint8Array[] = []
  for await (const chunk of response.Body as AsyncIterable<Uint8Array>) {
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

/**
 * Delete a file from S3 by key
 *
 * @param key - The S3 object key (path)
 * @param bucket - Optional bucket name (defaults to main bucket)
 */
export async function deleteFromS3(key: string, bucket?: string): Promise<void> {
  const client = getS3Client()
  const targetBucket = bucket || SCALEWAY_BUCKET

  await client.send(new DeleteObjectCommand({
    Bucket: targetBucket,
    Key: key,
  }))
}

/**
 * Delete every object under a key prefix.
 *
 * Only safe for prefixes that belong to a single owner — snaps/{userId}/ is,
 * files/ is not (it is content-addressed and shared across users).
 *
 * O(n) in objects: lists 1000 at a time, deletes each page in one batch call.
 *
 * @returns how many objects were deleted
 */
export async function deleteS3Prefix(prefix: string, bucket?: string): Promise<number> {
  const client = getS3Client()
  const targetBucket = bucket || SCALEWAY_BUCKET

  let deleted = 0
  let continuationToken: string | undefined

  do {
    const listed = await client.send(new ListObjectsV2Command({
      Bucket: targetBucket,
      Prefix: prefix,
      ContinuationToken: continuationToken,
    }))

    const keys = (listed.Contents ?? []).map(o => o.Key).filter((k): k is string => !!k)
    if (keys.length > 0) {
      await client.send(new DeleteObjectsCommand({
        Bucket: targetBucket,
        Delete: { Objects: keys.map(Key => ({ Key })), Quiet: true },
      }))
      deleted += keys.length
    }

    continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined
  } while (continuationToken)

  return deleted
}

// File types that should display inline in browsers rather than triggering download
const INLINE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'pdf'])

/**
 * Upload a teacher file to S3 (images, databases, etc.)
 *
 * Sets Content-Disposition so browsers suggest the original filename on download.
 * Inline types (images, PDFs) get `inline`; everything else gets `attachment`.
 *
 * @param hash - Content hash (for deduplication and content-addressed storage)
 * @param extension - File extension
 * @param buffer - File contents
 * @param contentType - MIME type
 * @param filename - Original filename (for Content-Disposition header)
 * @returns S3 key for the uploaded file
 */
export async function uploadTeacherFile(
  hash: string,
  extension: string,
  buffer: Buffer,
  contentType: string,
  filename?: string,
): Promise<string> {
  if (!isTeacherS3Configured()) {
    throw new Error('Teacher S3 bucket not configured. Set SCW_TEACHER_BUCKET.')
  }

  const client = getS3Client()

  // Store files by hash for deduplication: files/{hash}.{extension}
  const key = `files/${hash}.${extension}`

  const disposition = INLINE_EXTENSIONS.has(extension.toLowerCase()) ? 'inline' : 'attachment'
  // HTTP headers are ASCII-only; a raw "ü" breaks the S3 request signature.
  // RFC 6266: ASCII fallback in filename=, the real name in filename*=.
  const asciiName = filename?.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/["\\]/g, '_')
  const contentDisposition = filename
    ? `${disposition}; filename="${asciiName || 'file'}"; filename*=UTF-8''${encodeURIComponent(filename)}`
    : undefined

  await client.send(new PutObjectCommand({
    Bucket: SCALEWAY_TEACHER_BUCKET,
    Key: key,
    Body: buffer,
    ContentType: contentType,
    // Make publicly readable for serving
    ACL: 'public-read',
    // Cache for 1 year (content-addressed by hash, so immutable)
    CacheControl: 'public, max-age=31536000, immutable',
    ...(contentDisposition && { ContentDisposition: contentDisposition }),
  }))

  return key
}

/**
 * Download a teacher file from S3
 *
 * @param key - S3 object key
 * @returns File contents as Buffer
 */
export async function downloadTeacherFile(key: string): Promise<Buffer> {
  if (!isTeacherS3Configured()) {
    throw new Error('Teacher S3 bucket not configured. Set SCW_TEACHER_BUCKET.')
  }

  return downloadFromS3(key, SCALEWAY_TEACHER_BUCKET)
}

/**
 * Delete a teacher file from S3
 *
 * @param key - S3 object key
 */
export async function deleteTeacherFile(key: string): Promise<void> {
  if (!isTeacherS3Configured()) {
    throw new Error('Teacher S3 bucket not configured. Set SCW_TEACHER_BUCKET.')
  }

  await deleteFromS3(key, SCALEWAY_TEACHER_BUCKET)
}

/**
 * Get public URL for a teacher file
 *
 * @param key - S3 object key
 * @returns Public URL
 */
export function getTeacherFileUrl(key: string): string {
  return `${publicBucketUrl(PUBLIC_BASE_URL, SCALEWAY_TEACHER_BUCKET || '')}/${key}`
}

/**
 * Public URL prefix under which every teacher file lives (`…/files/`), or
 * null when the teacher bucket isn't configured. Used as the url() allowlist
 * for site custom CSS (src/lib/site-theme.ts).
 */
export function getTeacherFilesUrlPrefix(): string | null {
  return SCALEWAY_TEACHER_BUCKET ? getTeacherFileUrl('files/') : null
}

/**
 * Check if a teacher file exists in S3
 *
 * @param hash - Content hash
 * @param extension - File extension
 * @returns true if file exists
 */
export async function teacherFileExists(hash: string, extension: string): Promise<boolean> {
  if (!isTeacherS3Configured()) {
    return false
  }

  const client = getS3Client()
  const key = `files/${hash}.${extension}`

  // HEAD, not GET: a GetObject whose body stream is never read keeps its
  // socket checked out, so every hit leaked one connection until the client's
  // pool (50) was full and all S3 calls queued (seen locally: Kara voice
  // lines check each line here, uploads then hung for minutes).
  try {
    await client.send(new HeadObjectCommand({
      Bucket: SCALEWAY_TEACHER_BUCKET,
      Key: key,
    }))
    return true
  } catch (error: unknown) {
    if (error && typeof error === 'object' && 'name' in error && (error.name === 'NotFound' || error.name === 'NoSuchKey')) {
      return false
    }
    const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode
    if (status === 404) return false
    throw error
  }
}
