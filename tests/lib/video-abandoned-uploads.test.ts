/**
 * deleteAbandonedVideoUploads (src/lib/video-jobs.server.ts): rows stuck in
 * "waiting" after the 6 h upload URL expired are deleted with their original.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const findMany = vi.fn()
const del = vi.fn()
const deleteFromS3 = vi.fn()
vi.mock('@/lib/prisma', () => ({ prisma: { video: { findMany, delete: del, count: vi.fn() }, videoEncodeJob: {} } }))
vi.mock('@/lib/s3', () => ({ deleteFromS3, deleteS3Prefix: vi.fn(), getTeacherBucketName: () => 'teacher' }))

describe('deleteAbandonedVideoUploads', () => {
  beforeEach(() => vi.clearAllMocks())

  it('queries only self-hosted "waiting" rows older than 7 h', async () => {
    findMany.mockResolvedValue([])
    const { deleteAbandonedVideoUploads } = await import('@/lib/video-jobs.server')
    const before = Date.now()
    expect(await deleteAbandonedVideoUploads()).toBe(0)
    const where = findMany.mock.calls[0][0].where
    expect(where.provider).toBe('self')
    expect(where.metadata).toEqual({ path: ['status'], equals: 'waiting' })
    const cutoff = (where.updatedAt.lt as Date).getTime()
    expect(before - cutoff).toBeGreaterThanOrEqual(7 * 3600 * 1000 - 1000)
    expect(before - cutoff).toBeLessThanOrEqual(7 * 3600 * 1000 + 1000)
  })

  it('deletes each row and its original upload', async () => {
    findMany.mockResolvedValue([{ id: 'v1', encodeJobId: null, metadata: { status: 'waiting', uploadKey: 'video-uploads/a.mp4' } }])
    const { deleteAbandonedVideoUploads } = await import('@/lib/video-jobs.server')
    expect(await deleteAbandonedVideoUploads()).toBe(1)
    expect(del).toHaveBeenCalledWith({ where: { id: 'v1' } })
    expect(deleteFromS3).toHaveBeenCalledWith('video-uploads/a.mp4', 'teacher')
  })
})
