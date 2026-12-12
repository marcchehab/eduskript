/**
 * Public (unsigned) URL of a bucket from S3_PUBLIC_BASE_URL. Client-safe.
 *
 * Forms in use:
 *   Scaleway / AWS path style:  `${endpoint}/${bucket}`
 *   Infomaniak Swift (≤ 2026-12): `https://s3.pub1.infomaniak.cloud/object/v1/AUTH_<project>/${bucket}`
 *   Infomaniak Ceph:            `https://s3.gva2.infomaniak.cloud/<tenant_id>:${bucket}`
 * A base ending in ":" is the Ceph form and is joined without a slash.
 * scripts/video-worker.mjs has a copy of this (plain .mjs, can't import TS).
 */
export function publicBucketUrl(base: string, bucket: string): string {
  const b = base.replace(/\/+$/, '')
  return b.endsWith(':') ? `${b}${bucket}` : `${b}/${bucket}`
}

/**
 * Bucket name to sign browser-facing presigned URLs with. On Ceph (base ends
 * in ":") that is `<tenant_id>:<bucket>`: RGW resolves an anonymous CORS
 * preflight (OPTIONS) only under the tenant form; on the plain path-style URL
 * it answers 403 without CORS headers, so the browser blocks the PUT (seen
 * 2026-12-12 with video uploads). Signed requests work in both forms and
 * address the same bucket. Elsewhere the bucket name is returned unchanged.
 */
export function presignBucketName(base: string, bucket: string): string {
  const b = base.replace(/\/+$/, '')
  if (!b.endsWith(':')) return bucket
  const tenant = b.slice(b.lastIndexOf('/') + 1, -1)
  return tenant ? `${tenant}:${bucket}` : bucket
}
