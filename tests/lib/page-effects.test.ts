import { describe, expect, it } from 'vitest'
import {
  BURST_TYPES, EFFECT_TYPES, createScene, isExpired, parseEffectType, parseIntensity, particleCount,
} from '@/lib/page-effects'

/** Deterministic PRNG so the scenes are reproducible. */
function seeded(seed = 1) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

/** Canvas stub: every method a no-op, so draw() can run under jsdom. */
function fakeCtx(): CanvasRenderingContext2D {
  return new Proxy({}, {
    get: (_t, key) => (key === 'canvas' ? {} : () => {}),
    set: () => true,
  }) as unknown as CanvasRenderingContext2D
}

describe('parseEffectType', () => {
  it('accepts the types, case and dash variants, and aliases', () => {
    expect(parseEffectType('snow')).toBe('snow')
    expect(parseEffectType('Rain-Lightning')).toBe('rain_lightning')
    expect(parseEffectType('storm')).toBe('rain_lightning')
    expect(parseEffectType('heart')).toBe('hearts')
  })
  it('rejects unknown values', () => {
    expect(parseEffectType('lava')).toBeNull()
    expect(parseEffectType(undefined)).toBeNull()
  })
})

describe('parseIntensity', () => {
  it('defaults to medium', () => {
    expect(parseIntensity('heavy')).toBe('heavy')
    expect(parseIntensity('extreme')).toBe('medium')
  })
})

describe('isExpired', () => {
  it('keeps the effect through the whole until day', () => {
    expect(isExpired('2026-12-24', new Date(2026, 11, 24, 23, 59))).toBe(false)
    expect(isExpired('2026-12-24', new Date(2026, 11, 25, 0, 0))).toBe(true)
  })
  it('never expires without or with an unparseable date', () => {
    expect(isExpired(undefined)).toBe(false)
    expect(isExpired('Weihnachten')).toBe(false)
  })
})

describe('particleCount', () => {
  it('scales with intensity and stays capped on huge screens', () => {
    const light = particleCount('snow', 'light', 1280, 800)
    const heavy = particleCount('snow', 'heavy', 1280, 800)
    expect(heavy).toBe(light * 4)
    expect(particleCount('snow', 'heavy', 7680, 4320)).toBeLessThanOrEqual(400)
  })
})

describe('createScene', () => {
  const W = 1280
  const H = 800
  const run = (type: (typeof EFFECT_TYPES)[number], seconds: number, stopAt = Infinity) => {
    const scene = createScene(type, 'medium', W, H, seeded())
    const ctx = fakeCtx()
    let t = 0
    while (t < seconds && !scene.done()) {
      if (t >= stopAt) scene.stopSpawning()
      scene.step(1 / 60, W, H)
      scene.draw(ctx, W, H, t > seconds / 2)
      t += 1 / 60
    }
    return scene
  }

  for (const type of EFFECT_TYPES) {
    if (BURST_TYPES.has(type)) {
      it(`${type} plays once and ends`, () => {
        expect(run(type, 30).done()).toBe(true)
      })
    } else {
      it(`${type} keeps going until stopped, then ends`, () => {
        expect(run(type, 10).done()).toBe(false)
        expect(run(type, 60, 2).done()).toBe(true)
      })
    }
  }
})
