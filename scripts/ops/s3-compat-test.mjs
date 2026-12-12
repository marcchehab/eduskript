#!/usr/bin/env node
/**
 * Throwaway-bucket test of everything the app needs from an S3 endpoint
 * (MIGRATION-S3.md step 0.2; the 2026-10-05 Swift test did the same by hand).
 * Creates bucket `eduskript-compat-test-<timestamp>`, runs each check, prints
 * PASS/FAIL per check (continues after a failure), deletes the bucket.
 *
 *   TEST_S3_ENDPOINT=https://s3.gva2.infomaniak.cloud \
 *   TEST_S3_PUBLIC_BASE=https://s3.gva2.infomaniak.cloud/<tenant_id>: \
 *   TEST_S3_ACCESS_KEY=… TEST_S3_SECRET_KEY=… \
 *   node scripts/ops/s3-compat-test.mjs
 *
 * Checks mirror src/lib/s3.ts and scripts/video-worker.mjs: path-style
 * PutObject/HeadObject/GetObject, presigned PUT with signed Content-Length
 * (right size accepted, wrong size rejected), DeleteObjects with and without
 * Content-MD5, multipart upload, PutBucketCors + browser preflight, public read
 * via bucket policy at the public URL, private object not public.
 * Uploads ~5 MB (multipart part minimum).
 */

import {
  S3Client, CreateBucketCommand, DeleteBucketCommand, PutObjectCommand, HeadObjectCommand,
  GetObjectCommand, DeleteObjectsCommand, ListObjectsV2Command, PutBucketCorsCommand,
  PutBucketPolicyCommand, CreateMultipartUploadCommand, UploadPartCommand,
  CompleteMultipartUploadCommand, AbortMultipartUploadCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { createHash } from 'crypto'

const endpoint = process.env.TEST_S3_ENDPOINT?.replace(/\/+$/, '')
const publicBase = process.env.TEST_S3_PUBLIC_BASE?.replace(/\/+$/, '')
const { TEST_S3_ACCESS_KEY: accessKeyId, TEST_S3_SECRET_KEY: secretAccessKey } = process.env
if (!endpoint || !publicBase || !accessKeyId || !secretAccessKey) {
  console.error('Set TEST_S3_ENDPOINT, TEST_S3_PUBLIC_BASE, TEST_S3_ACCESS_KEY, TEST_S3_SECRET_KEY')
  process.exit(1)
}

const mkClient = (md5) => {
  const c = new S3Client({
    region: process.env.TEST_S3_REGION || 'us-east-1', endpoint, forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  })
  // Same middleware as getS3Client() in src/lib/s3.ts.
  if (md5) c.middlewareStack.add((next, ctx) => async (args) => {
    const r = args.request
    if (ctx.commandName === 'DeleteObjectsCommand' && r?.headers && typeof r.body === 'string') {
      r.headers['content-md5'] = createHash('md5').update(r.body).digest('base64')
    }
    return next(args)
  }, { step: 'build', name: 'deleteObjectsContentMd5' })
  return c
}
const s3 = mkClient(true)
const s3NoMd5 = mkClient(false)
const Bucket = `eduskript-compat-test-${Date.now()}`
const pub = (key) => `${publicBase.endsWith(':') ? publicBase + Bucket : `${publicBase}/${Bucket}`}/${key}`

let failed = 0
async function check(name, fn) {
  try {
    const note = await fn()
    console.log(`PASS ${name}${note ? ` (${note})` : ''}`)
  } catch (e) {
    failed++
    console.log(`FAIL ${name}: ${e?.name ?? ''} ${e?.message ?? e} ${e?.$metadata?.httpStatusCode ?? ''}`)
  }
}
const put = (Key, Body, extra = {}) => s3.send(new PutObjectCommand({ Bucket, Key, Body, ContentType: 'text/plain', ...extra }))

await check('CreateBucket', () => s3.send(new CreateBucketCommand({ Bucket })))

await check('PutObject + HeadObject + GetObject', async () => {
  await put('a.txt', 'hello', { CacheControl: 'public, max-age=31536000, immutable', ContentDisposition: 'inline; filename="a.txt"' })
  const h = await s3.send(new HeadObjectCommand({ Bucket, Key: 'a.txt' }))
  const body = await (await s3.send(new GetObjectCommand({ Bucket, Key: 'a.txt' }))).Body.transformToString()
  if (body !== 'hello') throw new Error(`body ${body}`)
  return `CacheControl=${h.CacheControl}, ContentDisposition=${h.ContentDisposition}`
})

await check('HeadObject on missing key → 404', async () => {
  try { await s3.send(new HeadObjectCommand({ Bucket, Key: 'missing' })) } catch (e) {
    if (e.$metadata?.httpStatusCode === 404) return e.name
    throw e
  }
  throw new Error('no error')
})

await check('presigned PUT, signed Content-Length', async () => {
  const body = 'x'.repeat(100)
  const url = await getSignedUrl(s3, new PutObjectCommand({ Bucket, Key: 'p.txt', ContentType: 'text/plain', ContentLength: 100 }),
    { expiresIn: 300, signableHeaders: new Set(['content-type', 'content-length']) })
  const ok = await fetch(url, { method: 'PUT', body, headers: { 'Content-Type': 'text/plain' } })
  if (!ok.ok) throw new Error(`right size → ${ok.status} ${await ok.text()}`)
  const bad = await fetch(url, { method: 'PUT', body: body + 'y', headers: { 'Content-Type': 'text/plain' } })
  if (bad.ok) throw new Error('wrong size accepted (size limit not enforced)')
  return `wrong size → ${bad.status}`
})

await check('DeleteObjects without Content-MD5', async () => {
  await put('d1.txt', '1')
  await s3NoMd5.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects: [{ Key: 'd1.txt' }], Quiet: true } }))
  return 'middleware not needed if PASS'
})

await check('DeleteObjects with Content-MD5', async () => {
  await put('d2.txt', '2')
  const r = await s3.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects: [{ Key: 'd2.txt' }], Quiet: true } }))
  if (r.Errors?.length) throw new Error(JSON.stringify(r.Errors))
})

await check('multipart upload (5 MiB + 1 B)', async () => {
  const Key = 'mp.bin'
  const { UploadId } = await s3.send(new CreateMultipartUploadCommand({ Bucket, Key }))
  try {
    const parts = []
    for (const [i, size] of [[1, 5 * 1024 * 1024], [2, 1]]) {
      const { ETag } = await s3.send(new UploadPartCommand({ Bucket, Key, UploadId, PartNumber: i, Body: Buffer.alloc(size) }))
      parts.push({ ETag, PartNumber: i })
    }
    await s3.send(new CompleteMultipartUploadCommand({ Bucket, Key, UploadId, MultipartUpload: { Parts: parts } }))
  } catch (e) {
    await s3.send(new AbortMultipartUploadCommand({ Bucket, Key, UploadId })).catch(() => {})
    throw e
  }
  const h = await s3.send(new HeadObjectCommand({ Bucket, Key }))
  return `size ${h.ContentLength}`
})

await check('private object not public', async () => {
  const r = await fetch(pub('a.txt'))
  if (r.ok) throw new Error(`anonymous GET ${pub('a.txt')} → ${r.status}`)
  return `${r.status}`
})

await check('PutBucketPolicy public read + anonymous GET at public URL', async () => {
  await s3.send(new PutBucketPolicyCommand({ Bucket, Policy: JSON.stringify({
    Version: '2012-10-17',
    Statement: [{ Effect: 'Allow', Principal: '*', Action: ['s3:GetObject'], Resource: [`arn:aws:s3:::${Bucket}/*`] }],
  }) }))
  const r = await fetch(pub('a.txt'))
  if (!r.ok || (await r.text()) !== 'hello') throw new Error(`GET ${pub('a.txt')} → ${r.status}`)
  return `${pub('a.txt')}, cache-control=${r.headers.get('cache-control')}`
})

await check('anonymous GET via endpoint path style (expected to fail on Ceph)', async () => {
  const r = await fetch(`${endpoint}/${Bucket}/a.txt`)
  return `${r.status}`
})

await check('PutBucketCors + preflight', async () => {
  await s3.send(new PutBucketCorsCommand({ Bucket, CORSConfiguration: { CORSRules: [{
    AllowedOrigins: ['*'], AllowedMethods: ['GET', 'HEAD', 'PUT'], AllowedHeaders: ['*'], ExposeHeaders: ['ETag'], MaxAgeSeconds: 3600,
  }] } }))
  const r = await fetch(pub('a.txt'), { method: 'OPTIONS', headers: {
    Origin: 'https://eduskript.org', 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'content-type',
  } })
  const allow = r.headers.get('access-control-allow-origin')
  if (!allow) throw new Error(`preflight ${r.status}, no Access-Control-Allow-Origin`)
  const g = await fetch(pub('a.txt'), { headers: { Origin: 'https://eduskript.org' } })
  return `preflight ${r.status} allow-origin=${allow}; GET allow-origin=${g.headers.get('access-control-allow-origin')}`
})

// Cleanup
await check('cleanup', async () => {
  const keys = ((await s3.send(new ListObjectsV2Command({ Bucket }))).Contents ?? []).map(o => ({ Key: o.Key }))
  if (keys.length) await s3.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects: keys, Quiet: true } }))
  await s3.send(new DeleteBucketCommand({ Bucket }))
})

console.log(failed ? `${failed} check(s) failed` : 'all checks passed')
process.exit(failed ? 1 : 0)
