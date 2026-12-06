/**
 * Particle scenes for `<effect>` (src/components/markdown/page-effect.tsx):
 * full-page weather and celebration effects drawn on one canvas.
 *
 * Pure canvas code, no React. A scene is stepped with the elapsed time and
 * drawn in CSS pixels; the component handles DPR scaling, the animation loop
 * and when to start/stop. Cost per frame is O(particles); counts scale with
 * the viewport area and the intensity (see `particleCount`), capped so a
 * heavy effect on a 4K screen stays at a few hundred particles.
 *
 * Two kinds of scenes:
 * - continuous (snow, rain, rain_lightning, hearts, leaves, bubbles): particles
 *   respawn forever until `stopSpawning()`, then the scene ends once the last
 *   one has left the screen.
 * - burst (confetti, fireworks): one show, then `done()`.
 *
 * Lightning flashes are deliberately weak (max 18 % white overlay, at most
 * one strike every 4 s) to stay far below photosensitivity thresholds.
 */

export const EFFECT_TYPES = [
  'snow', 'rain', 'rain_lightning', 'confetti', 'fireworks', 'hearts', 'leaves', 'bubbles',
] as const
export type EffectType = (typeof EFFECT_TYPES)[number]

const ALIASES: Record<string, EffectType> = {
  storm: 'rain_lightning',
  thunderstorm: 'rain_lightning',
  lightning: 'rain_lightning',
  leaf: 'leaves',
  heart: 'hearts',
  bubble: 'bubbles',
  firework: 'fireworks',
}

export const BURST_TYPES: ReadonlySet<EffectType> = new Set(['confetti', 'fireworks'])

export type Intensity = 'light' | 'medium' | 'heavy'

/** `rain-lightning`, `Rain_Lightning` and the aliases all resolve; unknown → null. */
export function parseEffectType(value: unknown): EffectType | null {
  if (typeof value !== 'string') return null
  const key = value.trim().toLowerCase().replace(/[-\s]+/g, '_')
  if ((EFFECT_TYPES as readonly string[]).includes(key)) return key as EffectType
  return ALIASES[key] ?? null
}

export function parseIntensity(value: unknown): Intensity {
  return value === 'light' || value === 'heavy' ? value : 'medium'
}

/**
 * `until="2026-12-24"` keeps the effect through that whole (local) day.
 * Unparseable dates never expire, so a typo doesn't silently hide the effect.
 */
export function isExpired(until: string | undefined, now: Date = new Date()): boolean {
  if (!until) return false
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(until.trim())
  if (!m) return false
  const end = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1)
  return now.getTime() >= end.getTime()
}

const BASE_COUNT: Record<EffectType, number> = {
  snow: 130, rain: 170, rain_lightning: 200, confetti: 220, fireworks: 0,
  hearts: 26, leaves: 34, bubbles: 30,
}
const INTENSITY_FACTOR: Record<Intensity, number> = { light: 0.5, medium: 1, heavy: 2 }

export function particleCount(type: EffectType, intensity: Intensity, w: number, h: number): number {
  const area = Math.min(1.5, Math.max(0.35, (w * h) / (1280 * 800)))
  return Math.round(BASE_COUNT[type] * INTENSITY_FACTOR[intensity] * area)
}

export interface Scene {
  step(dt: number, w: number, h: number): void
  draw(ctx: CanvasRenderingContext2D, w: number, h: number, dark: boolean): void
  /** Continuous scenes: stop respawning, let the rest leave the screen. */
  stopSpawning(): void
  done(): boolean
}

type Rand = () => number

interface P {
  x: number; y: number; vx: number; vy: number
  size: number; rot: number; vr: number; phase: number
  color: string; life: number; maxLife: number
}

const CONFETTI_COLORS = ['#ef4444', '#f59e0b', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#a855f7', '#ec4899']
const LEAF_COLORS = ['#d97706', '#b45309', '#ea580c', '#ca8a04', '#9a3412', '#a16207']
const HEART_COLORS = ['#ef4444', '#f43f5e', '#ec4899', '#db2777', '#fb7185']
const FIREWORK_COLORS = ['#f43f5e', '#f59e0b', '#facc15', '#4ade80', '#22d3ee', '#60a5fa', '#c084fc', '#f472b6']

function pick<T>(arr: readonly T[], rand: Rand): T {
  return arr[Math.floor(rand() * arr.length) % arr.length]
}

function between(a: number, b: number, rand: Rand): number {
  return a + (b - a) * rand()
}

/** Shared base for the continuous scenes: spawn, move, respawn at the entry edge. */
abstract class Continuous implements Scene {
  protected ps: P[] = []
  private spawning = true

  constructor(protected rand: Rand, count: number, w: number, h: number) {
    for (let i = 0; i < count; i++) this.ps.push(this.spawn(w, h, true))
  }

  /** initial = scatter over the whole screen instead of the entry edge. */
  protected abstract spawn(w: number, h: number, initial: boolean): P
  protected abstract move(p: P, dt: number, t: number): void
  protected abstract gone(p: P, w: number, h: number): boolean
  abstract draw(ctx: CanvasRenderingContext2D, w: number, h: number, dark: boolean): void

  protected t = 0

  step(dt: number, w: number, h: number) {
    this.t += dt
    for (let i = this.ps.length - 1; i >= 0; i--) {
      const p = this.ps[i]
      this.move(p, dt, this.t)
      if (this.gone(p, w, h)) {
        if (this.spawning) this.ps[i] = this.spawn(w, h, false)
        else this.ps.splice(i, 1)
      }
    }
  }

  stopSpawning() { this.spawning = false }
  done() { return !this.spawning && this.ps.length === 0 }
}

class Snow extends Continuous {
  protected spawn(w: number, h: number, initial: boolean): P {
    const r = this.rand
    const size = between(1.5, 4.5, r)
    return {
      x: between(0, w, r), y: initial ? between(-h * 0.1, h, r) : between(-30, -5, r),
      vx: between(-15, 15, r), vy: 25 + size * between(9, 14, r),
      size, rot: 0, vr: 0, phase: between(0, Math.PI * 2, r),
      color: '', life: 0, maxLife: 0,
    }
  }
  protected move(p: P, dt: number, t: number) {
    p.x += (p.vx + Math.sin(t * 0.8 + p.phase) * 18) * dt
    p.y += p.vy * dt
  }
  protected gone(p: P, w: number, h: number) { return p.y > h + 10 || p.x < -20 || p.x > w + 20 }
  draw(ctx: CanvasRenderingContext2D, _w: number, _h: number, dark: boolean) {
    ctx.fillStyle = dark ? 'rgba(255,255,255,0.85)' : 'rgba(148,174,206,0.85)'
    ctx.beginPath()
    for (const p of this.ps) {
      ctx.moveTo(p.x + p.size, p.y)
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
    }
    ctx.fill()
  }
}

class Rain extends Continuous {
  protected spawn(w: number, h: number, initial: boolean): P {
    const r = this.rand
    const speed = between(850, 1250, r)
    return {
      x: between(-50, w + 50, r), y: initial ? between(-h * 0.2, h, r) : between(-80, -10, r),
      vx: -speed * 0.08, vy: speed, size: between(10, 20, r),
      rot: 0, vr: 0, phase: 0, color: '', life: 0, maxLife: 0,
    }
  }
  protected move(p: P, dt: number) {
    p.x += p.vx * dt
    p.y += p.vy * dt
  }
  protected gone(p: P, _w: number, h: number) { return p.y > h + 20 }
  draw(ctx: CanvasRenderingContext2D, _w: number, _h: number, dark: boolean) {
    ctx.strokeStyle = dark ? 'rgba(170,200,255,0.45)' : 'rgba(70,110,170,0.4)'
    ctx.lineWidth = 1.2
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (const p of this.ps) {
      const k = p.size / p.vy
      ctx.moveTo(p.x, p.y)
      ctx.lineTo(p.x - p.vx * k, p.y - p.size)
    }
    ctx.stroke()
  }
}

class RainLightning extends Rain {
  private nextStrike: number
  private flash = 0
  private bolt: { x: number; y: number }[] | null = null
  private boltAge = 0
  private w = 0
  private h = 0

  constructor(rand: Rand, count: number, w: number, h: number) {
    super(rand, count, w, h)
    this.nextStrike = between(1.5, 4, rand)
  }

  step(dt: number, w: number, h: number) {
    super.step(dt, w, h)
    this.w = w
    this.h = h
    this.flash = Math.max(0, this.flash - dt * 0.8)
    if (this.bolt) {
      this.boltAge += dt
      if (this.boltAge > 0.35) this.bolt = null
    }
    this.nextStrike -= dt
    if (this.nextStrike <= 0 && !this.done()) {
      this.strike()
      this.nextStrike = between(4, 10, this.rand)
    }
  }

  private strike() {
    const r = this.rand
    let x = between(this.w * 0.15, this.w * 0.85, r)
    let y = 0
    const end = between(this.h * 0.35, this.h * 0.7, r)
    const pts = [{ x, y }]
    while (y < end) {
      y += between(18, 45, r)
      x += between(-35, 35, r)
      pts.push({ x, y })
    }
    this.bolt = pts
    this.boltAge = 0
    this.flash = 0.18
  }

  stopSpawning() {
    super.stopSpawning()
    this.bolt = null
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number, dark: boolean) {
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${this.flash.toFixed(3)})`
      ctx.fillRect(0, 0, w, h)
    }
    super.draw(ctx, w, h, dark)
    if (this.bolt) {
      const alpha = Math.max(0, 1 - this.boltAge / 0.35)
      ctx.save()
      ctx.lineJoin = 'round'
      ctx.strokeStyle = dark ? `rgba(255,250,210,${alpha})` : `rgba(120,110,40,${alpha})`
      ctx.shadowColor = dark ? 'rgba(255,255,200,0.9)' : 'rgba(250,204,21,0.9)'
      ctx.shadowBlur = 12
      ctx.lineWidth = 2.5
      ctx.beginPath()
      this.bolt.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
      ctx.stroke()
      ctx.restore()
    }
  }
}

class Hearts extends Continuous {
  protected spawn(w: number, h: number, initial: boolean): P {
    const r = this.rand
    return {
      x: between(0, w, r), y: initial ? between(h * 0.2, h + 40, r) : h + between(10, 60, r),
      vx: 0, vy: -between(40, 90, r), size: between(8, 18, r),
      rot: between(-0.3, 0.3, r), vr: 0, phase: between(0, Math.PI * 2, r),
      color: pick(HEART_COLORS, r), life: 0, maxLife: 0,
    }
  }
  protected move(p: P, dt: number, t: number) {
    p.x += Math.sin(t * 1.5 + p.phase) * 25 * dt
    p.y += p.vy * dt
  }
  protected gone(p: P) { return p.y < -30 }
  draw(ctx: CanvasRenderingContext2D, _w: number, h: number) {
    for (const p of this.ps) {
      ctx.globalAlpha = Math.max(0, Math.min(0.85, p.y / (h * 0.35)))
      ctx.fillStyle = p.color
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.rot)
      const s = p.size / 16
      ctx.scale(s, s)
      ctx.beginPath()
      ctx.moveTo(0, 5)
      ctx.bezierCurveTo(-14, -4, -8, -16, 0, -8)
      ctx.bezierCurveTo(8, -16, 14, -4, 0, 5)
      ctx.fill()
      ctx.restore()
    }
    ctx.globalAlpha = 1
  }
}

class Leaves extends Continuous {
  protected spawn(w: number, h: number, initial: boolean): P {
    const r = this.rand
    return {
      x: between(-20, w, r), y: initial ? between(-h * 0.1, h, r) : between(-40, -10, r),
      vx: between(10, 40, r), vy: between(45, 85, r), size: between(8, 15, r),
      rot: between(0, Math.PI * 2, r), vr: between(-2, 2, r), phase: between(0, Math.PI * 2, r),
      color: pick(LEAF_COLORS, r), life: 0, maxLife: 0,
    }
  }
  protected move(p: P, dt: number, t: number) {
    p.x += (p.vx + Math.sin(t * 1.2 + p.phase) * 40) * dt
    p.y += p.vy * dt
    p.rot += p.vr * dt
  }
  protected gone(p: P, w: number, h: number) { return p.y > h + 20 || p.x > w + 40 }
  draw(ctx: CanvasRenderingContext2D) {
    ctx.globalAlpha = 0.9
    for (const p of this.ps) {
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.rot)
      ctx.fillStyle = p.color
      ctx.beginPath()
      ctx.ellipse(0, 0, p.size, p.size * 0.5, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = 'rgba(80,40,10,0.5)'
      ctx.lineWidth = 0.8
      ctx.beginPath()
      ctx.moveTo(-p.size, 0)
      ctx.lineTo(p.size, 0)
      ctx.stroke()
      ctx.restore()
    }
    ctx.globalAlpha = 1
  }
}

class Bubbles extends Continuous {
  protected spawn(w: number, h: number, initial: boolean): P {
    const r = this.rand
    return {
      x: between(0, w, r), y: initial ? between(0, h + 40, r) : h + between(10, 50, r),
      vx: 0, vy: -between(30, 70, r), size: between(5, 16, r),
      rot: 0, vr: 0, phase: between(0, Math.PI * 2, r), color: '', life: 0, maxLife: 0,
    }
  }
  protected move(p: P, dt: number, t: number) {
    p.x += Math.sin(t * 2 + p.phase) * 20 * dt
    p.y += p.vy * dt
  }
  protected gone(p: P) { return p.y < -30 }
  draw(ctx: CanvasRenderingContext2D, _w: number, _h: number, dark: boolean) {
    ctx.lineWidth = 1.2
    for (const p of this.ps) {
      ctx.strokeStyle = dark ? 'rgba(180,220,255,0.6)' : 'rgba(60,130,200,0.5)'
      ctx.fillStyle = dark ? 'rgba(180,220,255,0.08)' : 'rgba(60,130,200,0.07)'
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.7)' : 'rgba(60,130,200,0.45)'
      ctx.beginPath()
      ctx.arc(p.x - p.size * 0.35, p.y - p.size * 0.35, p.size * 0.18, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

/** A shower of confetti from above, one show (a few seconds). */
class Confetti implements Scene {
  private ps: P[] = []

  constructor(private rand: Rand, count: number, w: number, h: number) {
    // A shower from above: staggered heights so it keeps raining for a few seconds.
    for (let i = 0; i < count; i++) {
      this.ps.push({
        x: between(0, w, rand), y: -between(10, h * 1.3, rand),
        vx: between(-40, 40, rand), vy: between(120, 260, rand),
        size: between(6, 11, rand), rot: between(0, Math.PI * 2, rand), vr: between(-8, 8, rand),
        phase: between(0, Math.PI * 2, rand), color: pick(CONFETTI_COLORS, rand), life: 0, maxLife: 0,
      })
    }
  }

  step(dt: number, _w: number, h: number) {
    for (let i = this.ps.length - 1; i >= 0; i--) {
      const p = this.ps[i]
      p.vy = Math.min(p.vy + 200 * dt, 200 + p.size * 10) // flutter: low terminal velocity
      p.x += (p.vx + Math.sin(p.rot + p.phase) * 40) * dt
      p.y += p.vy * dt
      p.rot += p.vr * dt
      if (p.y > h + 20) this.ps.splice(i, 1)
    }
  }

  draw(ctx: CanvasRenderingContext2D) {
    for (const p of this.ps) {
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.rot)
      ctx.scale(1, Math.cos(p.rot * 1.7 + p.phase))
      ctx.fillStyle = p.color
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2)
      ctx.restore()
    }
  }

  stopSpawning() {}
  done() { return this.ps.length === 0 }
}

/** Rockets for `showSeconds`, then the sparks fade out. */
class Fireworks implements Scene {
  private rockets: (P & { apex: number })[] = []
  private sparks: P[] = []
  private t = 0
  private nextLaunch = 0
  private showSeconds: number

  constructor(private rand: Rand, intensity: Intensity) {
    this.showSeconds = { light: 2.5, medium: 4, heavy: 6 }[intensity]
  }

  step(dt: number, w: number, h: number) {
    const r = this.rand
    this.t += dt
    this.nextLaunch -= dt
    if (this.t < this.showSeconds && this.nextLaunch <= 0) {
      this.nextLaunch = between(0.25, 0.55, r)
      this.rockets.push({
        x: between(w * 0.15, w * 0.85, r), y: h + 5, vx: between(-40, 40, r), vy: -between(600, 850, r),
        size: 2, rot: 0, vr: 0, phase: 0, color: pick(FIREWORK_COLORS, r), life: 0, maxLife: 0,
        apex: between(h * 0.15, h * 0.45, r),
      })
    }
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const k = this.rockets[i]
      k.vy += 300 * dt
      k.x += k.vx * dt
      k.y += k.vy * dt
      if (k.y <= k.apex || k.vy >= 0) {
        this.rockets.splice(i, 1)
        const n = Math.round(between(40, 70, r))
        const speed = between(160, 280, r)
        for (let j = 0; j < n; j++) {
          const a = (j / n) * Math.PI * 2 + between(-0.05, 0.05, r)
          const s = speed * between(0.6, 1, r)
          this.sparks.push({
            x: k.x, y: k.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, size: between(1.5, 2.5, r),
            rot: 0, vr: 0, phase: 0, color: k.color, life: 0, maxLife: between(0.9, 1.5, r),
          })
        }
      }
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const p = this.sparks[i]
      p.life += dt
      p.vy += 160 * dt
      p.vx *= Math.pow(0.4, dt)
      p.vy *= Math.pow(0.6, dt)
      p.x += p.vx * dt
      p.y += p.vy * dt
      if (p.life >= p.maxLife) this.sparks.splice(i, 1)
    }
  }

  draw(ctx: CanvasRenderingContext2D) {
    for (const k of this.rockets) {
      ctx.fillStyle = k.color
      ctx.fillRect(k.x - 1.5, k.y - 6, 3, 10)
    }
    for (const p of this.sparks) {
      ctx.globalAlpha = Math.max(0, 1 - p.life / p.maxLife)
      ctx.fillStyle = p.color
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }

  stopSpawning() { this.t = Math.max(this.t, this.showSeconds) }
  done() { return this.t >= this.showSeconds && this.rockets.length === 0 && this.sparks.length === 0 }
}

export function createScene(
  type: EffectType, intensity: Intensity, w: number, h: number, rand: Rand = Math.random,
): Scene {
  const n = particleCount(type, intensity, w, h)
  switch (type) {
    case 'snow': return new Snow(rand, n, w, h)
    case 'rain': return new Rain(rand, n, w, h)
    case 'rain_lightning': return new RainLightning(rand, n, w, h)
    case 'hearts': return new Hearts(rand, n, w, h)
    case 'leaves': return new Leaves(rand, n, w, h)
    case 'bubbles': return new Bubbles(rand, n, w, h)
    case 'confetti': return new Confetti(rand, n, w, h)
    case 'fireworks': return new Fireworks(rand, intensity)
  }
}
