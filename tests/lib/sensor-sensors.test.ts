import { describe, it, expect } from 'vitest'
import { parseSensorList, validateBatch, MAX_ROWS_PER_BATCH } from '@/lib/sensor/sensors'

describe('sensor/sensors', () => {
  it('parses sensor lists in spec order, defaulting to acc_g', () => {
    expect(parseSensorList('gyro, acc_g bogus')).toEqual(['acc_g', 'gyro'])
    expect(parseSensorList('')).toEqual(['acc_g'])
    expect(parseSensorList(undefined)).toEqual(['acc_g'])
  })

  it('accepts and rounds a valid batch', () => {
    const b = validateBatch({
      acc_g: [[12.6, 0.123456, null, 9.81]],
      gps: [[100, 47.123456789, 8.1, null, 5]],
    })
    expect(b).toEqual({ acc_g: [[13, 0.1235, null, 9.81]], gps: [[100, 47.1234568, 8.1, null, 5]] })
  })

  it('rejects malformed batches', () => {
    expect(validateBatch({ bogus: [] })).toBeNull()
    expect(validateBatch({ acc_g: [[1, 2, 3]] })).toBeNull()
    expect(validateBatch({ acc_g: [[null, 1, 2, 3]] })).toBeNull()
    expect(validateBatch({ sound: [[1, 'x']] })).toBeNull()
    expect(validateBatch({ sound: [[1, Infinity]] })).toBeNull()
    expect(validateBatch([])).toBeNull()
    expect(validateBatch({ sound: Array.from({ length: MAX_ROWS_PER_BATCH + 1 }, (_, i) => [i, -40]) })).toBeNull()
  })
})
