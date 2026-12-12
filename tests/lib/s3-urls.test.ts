import { describe, it, expect, vi, afterEach } from 'vitest'
import { publicBucketUrl } from '@/lib/s3-public-url'
import { snapImageSrc, snapKeyFromUrl } from '@/lib/snap-url'

describe('publicBucketUrl', () => {
  it('joins path-style and Swift bases with a slash', () => {
    expect(publicBucketUrl('https://s3.fr-par.scw.cloud', 'b')).toBe('https://s3.fr-par.scw.cloud/b')
    expect(publicBucketUrl('https://s3.pub1.infomaniak.cloud/object/v1/AUTH_x/', 'b'))
      .toBe('https://s3.pub1.infomaniak.cloud/object/v1/AUTH_x/b')
  })
  it('joins the Ceph tenant form without a slash', () => {
    expect(publicBucketUrl('https://s3.gva2.infomaniak.cloud/abc123:', 'b')).toBe('https://s3.gva2.infomaniak.cloud/abc123:b')
  })
})

describe('snap URLs', () => {
  const key = 'snaps/u1/p1/s1.png'
  it.each([
    `https://s3.fr-par.scw.cloud/bucket/${key}`,
    `https://s3.pub1.infomaniak.cloud/eduskript-user-data/${key}`,
    `https://s3.pub1.infomaniak.cloud/object/v1/AUTH_x/eduskript-user-data/${key}`,
    `https://s3.gva2.infomaniak.cloud/eduskript-user-data/${key}`,
    `https://s3.gva2.infomaniak.cloud/abc123:eduskript-user-data/${key}`,
  ])('extracts the key from %s', (url) => {
    expect(snapKeyFromUrl(url)).toBe(key)
    expect(snapImageSrc(url)).toBe(`/api/snaps/image/${key}`)
  })
  it('passes other URLs through', () => {
    expect(snapKeyFromUrl('data:image/png;base64,AAA')).toBeNull()
    expect(snapImageSrc('https://example.com/snaps/x.png')).toBe('https://example.com/snaps/x.png')
  })
})

describe('browserUploadUrl', () => {
  const signed = 'https://s3.gva2.infomaniak.cloud/eduskript-teacher-files/video-uploads/a.mp4?X-Amz-Signature=x'
  async function load(env: Record<string, string>) {
    vi.resetModules()
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v)
    return (await import('@/lib/s3')).browserUploadUrl
  }
  afterEach(() => vi.unstubAllEnvs())

  it('rewrites the endpoint to the same-origin proxy path', async () => {
    const f = await load({ S3_ENDPOINT: 'https://s3.gva2.infomaniak.cloud', S3_UPLOAD_PROXY_PATH: '/_s3' })
    expect(f(signed)).toBe('/_s3/eduskript-teacher-files/video-uploads/a.mp4?X-Amz-Signature=x')
  })
  it('leaves the URL alone without a proxy path', async () => {
    const f = await load({ S3_ENDPOINT: 'https://s3.gva2.infomaniak.cloud', S3_UPLOAD_PROXY_PATH: '' })
    expect(f(signed)).toBe(signed)
  })
})
