/**
 * Phone sensors for `<sensor-lab>`: channel spec + batch validation, shared by
 * - the phone page (src/app/(app)/sensor/[token]/route.ts; the spec is injected as JSON),
 * - the relay (src/app/api/sensor/[token]/route.ts),
 * - the page component (src/components/markdown/sensor-lab.tsx).
 *
 * Every row is [t, ...cols]: t = ms since Start on the phone, values in the listed units,
 * null where the phone delivered no value (e.g. GPS speed while standing).
 */

export interface SensorSpec {
  label: string
  cols: string[]
  units: string[]
  /** Page chart offers |v| = sqrt(x²+y²+z²) as an extra (display only, not in the CSV). */
  magnitude?: boolean
  /** Columns hidden in the chart by default (still in the CSV). */
  hidden?: string[]
}

export const SENSORS = {
  // DeviceMotionEvent.accelerationIncludingGravity: at rest |a| ≈ 9.81.
  acc_g: { label: 'Acceleration (incl. gravity)', cols: ['x', 'y', 'z'], units: ['m/s²', 'm/s²', 'm/s²'], magnitude: true },
  // DeviceMotionEvent.acceleration: gravity removed by the phone's OS (needs a gyroscope; null on some phones).
  acc: { label: 'Acceleration (without gravity)', cols: ['x', 'y', 'z'], units: ['m/s²', 'm/s²', 'm/s²'], magnitude: true },
  // DeviceMotionEvent.rotationRate: beta → x, gamma → y, alpha → z.
  gyro: { label: 'Rotation rate', cols: ['x', 'y', 'z'], units: ['°/s', '°/s', '°/s'], magnitude: true },
  // DeviceOrientationEvent. alpha (compass-like) is relative to an arbitrary start on many phones.
  orient: { label: 'Orientation', cols: ['alpha', 'beta', 'gamma'], units: ['°', '°', '°'] },
  // Microphone RMS level in dB relative to full scale (≤ 0). Uncalibrated: compare, don't read as dB SPL.
  sound: { label: 'Sound level', cols: ['level'], units: ['dBFS'] },
  gps: { label: 'GPS', cols: ['lat', 'lon', 'speed', 'accuracy'], units: ['°', '°', 'm/s', 'm'], hidden: ['lat', 'lon'] },
} satisfies Record<string, SensorSpec>

export type SensorKey = keyof typeof SENSORS
export const SENSOR_KEYS = Object.keys(SENSORS) as SensorKey[]
export const DEFAULT_SENSORS: SensorKey[] = ['acc_g']

export type Row = (number | null)[]
export type Batch = Partial<Record<SensorKey, Row[]>>

/** Upper bound per POST (the phone sends every 500 ms; 60 Hz × 4 motion channels ≈ 120 rows). */
export const MAX_ROWS_PER_BATCH = 400

/** Random token from the QR code / URL. */
export const SENSOR_TOKEN_RE = /^[a-z0-9]{20,32}$/

export function isSensorKey(k: string): k is SensorKey {
  return Object.prototype.hasOwnProperty.call(SENSORS, k)
}

/** "acc_g, gyro" → valid keys in spec order; empty/invalid → DEFAULT_SENSORS. */
export function parseSensorList(s: string | null | undefined): SensorKey[] {
  const want = new Set((s ?? '').split(/[\s,]+/).filter(Boolean))
  const keys = SENSOR_KEYS.filter(k => want.has(k))
  return keys.length ? keys : DEFAULT_SENSORS
}

/**
 * Checks a phone batch and rounds it (t → ms, GPS lat/lon → 7 decimals, rest → 4).
 * Returns null on anything malformed. O(rows).
 */
export function validateBatch(data: unknown): Batch | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const out: Batch = {}
  let total = 0
  for (const [key, rows] of Object.entries(data)) {
    if (!isSensorKey(key) || !Array.isArray(rows)) return null
    total += rows.length
    if (total > MAX_ROWS_PER_BATCH) return null
    const width = SENSORS[key].cols.length + 1
    const clean: Row[] = []
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== width) return null
      const [t, ...vals] = row
      if (typeof t !== 'number' || !Number.isFinite(t)) return null
      const r: Row = [Math.round(t)]
      for (let i = 0; i < vals.length; i++) {
        const v = vals[i]
        if (v === null) { r.push(null); continue }
        if (typeof v !== 'number' || !Number.isFinite(v)) return null
        const f = key === 'gps' && i < 2 ? 1e7 : 1e4
        r.push(Math.round(v * f) / f)
      }
      clean.push(r)
    }
    out[key] = clean
  }
  return out
}
