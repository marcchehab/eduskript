import { describe, it, expect } from 'vitest'
import { publicBucketUrl, presignBucketName } from '@/lib/s3-public-url'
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

describe('presignBucketName', () => {
  it('uses the tenant form on Ceph', () => {
    expect(presignBucketName('https://s3.gva2.infomaniak.cloud/abc123:', 'b')).toBe('abc123:b')
  })
  it('keeps the bucket name elsewhere', () => {
    expect(presignBucketName('https://s3.fr-par.scw.cloud', 'b')).toBe('b')
    expect(presignBucketName('https://s3.pub1.infomaniak.cloud/object/v1/AUTH_x', 'b')).toBe('b')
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
