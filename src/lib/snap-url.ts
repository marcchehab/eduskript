/**
 * Snap images live in a private bucket; UserData still stores their full S3
 * URL (https://s3.fr-par.scw.cloud/<bucket>/snaps/..., the S3_ENDPOINT path
 * form on Infomaniak, or a Swift/Ceph public form, see below). Rewrite those to
 * the access-checked proxy (src/app/api/snaps/image/[...key]/route.ts) before
 * rendering. data: URLs (unsynced local snaps) and anything else pass through.
 *
 * Accepted Infomaniak forms (the bucket segment is not checked):
 *   https://s3.pub1.infomaniak.cloud/<bucket>/snaps/…                 (S3 path style)
 *   https://s3.pub1.infomaniak.cloud/object/v1/AUTH_<p>/<bucket>/snaps/… (Swift)
 *   https://s3.gva2.infomaniak.cloud/<tenant>:<bucket>/snaps/…        (Ceph public)
 * The proxy reads the key from the current user bucket, so a URL whose host
 * is an old endpoint still resolves after a storage move.
 */
const S3_SNAP_RE = /^https:\/\/[^/]+\.(?:scw|infomaniak)\.cloud\/(?:object\/v1\/AUTH_[^/]+\/)?[^/]+\/(snaps\/.+)$/

/** Object key (`snaps/…`) of a stored snap URL, or null for anything else. */
export function snapKeyFromUrl(url: string): string | null {
  return url.match(S3_SNAP_RE)?.[1] ?? null
}

export function snapImageSrc(url: string): string {
  const key = snapKeyFromUrl(url)
  return key ? `/api/snaps/image/${key}` : url
}
