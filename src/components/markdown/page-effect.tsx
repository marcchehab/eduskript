'use client'

/**
 * <effect> — a full-page weather or celebration effect.
 *
 *   <effect type="snow" />
 *   <effect type="rain_lightning" intensity="light" until="2026-12-24" />
 *   <effect type="confetti" on="leaderboard-top" />
 *
 * Types and particle code: src/lib/page-effects.ts. The canvas is portaled to
 * <body> (position: fixed would otherwise be trapped by transformed ancestors
 * such as the scaled #paper), covers the viewport with pointer-events: none,
 * so clicks, editors and annotation pens keep working underneath.
 *
 * Triggers (`on`):
 * - `load` (default): continuous types run until the page is left (or for
 *   `duration` seconds), burst types (confetti, fireworks) play once.
 * - `leaderboard-top`: plays when the viewer climbs to rank 1 of a
 *   <leaderboard> on this page (LEADERBOARD_TOP event, see leaderboard.tsx).
 *   Continuous types then run for `duration` seconds (default 8).
 *
 * Off switches: prefers-reduced-motion disables all effects; a small button
 * bottom-left (only while a continuous effect runs) turns them off for this
 * browser (localStorage, shared by every <effect> on every page). Hidden in
 * print. requestAnimationFrame already pauses in background tabs.
 *
 * Limitations: one canvas per <effect> tag, so several tags on a page each
 * pay their own draw cost; `until` uses the viewer's clock.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Sparkles } from 'lucide-react'
import {
  BURST_TYPES, createScene, isExpired, parseEffectType, parseIntensity, type Scene,
} from '@/lib/page-effects'
import { LEADERBOARD_TOP } from '@/lib/plugin-share'

const OFF_KEY = 'es-effects-off'
const OFF_EVENT = 'es-effects-toggle'
/** Bitmap cap per side so a huge DPR-3 screen doesn't allocate a giant canvas. */
const MAX_BITMAP = 4096

function subscribeOff(cb: () => void) {
  window.addEventListener(OFF_EVENT, cb)
  window.addEventListener('storage', cb)
  return () => {
    window.removeEventListener(OFF_EVENT, cb)
    window.removeEventListener('storage', cb)
  }
}
function readOff(): boolean {
  try { return localStorage.getItem(OFF_KEY) === '1' } catch { return false }
}
function setOff(off: boolean) {
  try {
    if (off) localStorage.setItem(OFF_KEY, '1')
    else localStorage.removeItem(OFF_KEY)
  } catch { /* storage blocked: the toggle then only lasts until reload */ }
  window.dispatchEvent(new Event(OFF_EVENT))
}

function subscribeMotion(cb: () => void) {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}
const readReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

const noopSubscribe = () => () => {}

interface PageEffectProps {
  type?: string
  intensity?: string
  on?: string
  until?: string
  duration?: string
}

export function PageEffect({ type, intensity, on = 'load', until, duration }: PageEffectProps) {
  const effect = parseEffectType(type)
  const level = parseIntensity(intensity)
  const trigger = on === 'leaderboard-top' ? 'leaderboard-top' : 'load'
  const seconds = Number(duration)
  const limit = Number.isFinite(seconds) && seconds > 0
    ? seconds
    : trigger === 'leaderboard-top' ? 8 : Infinity

  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false)
  const off = useSyncExternalStore(subscribeOff, readOff, () => true)
  const reduced = useSyncExternalStore(subscribeMotion, readReducedMotion, () => true)
  const expired = mounted && isExpired(until)
  const enabled = mounted && !!effect && !off && !reduced && !expired

  // Each run gets a new id; 0 = idle. A load trigger starts run 1 at once.
  const [run, setRun] = useState(trigger === 'load' ? 1 : 0)
  const [running, setRunning] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (trigger !== 'leaderboard-top') return
    const onTop = () => setRun((n) => n + 1)
    window.addEventListener(LEADERBOARD_TOP, onTop)
    return () => window.removeEventListener(LEADERBOARD_TOP, onTop)
  }, [trigger])

  const isDark = useCallback(() => document.documentElement.classList.contains('dark'), [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!enabled || !effect || run === 0 || !canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let w = 0
    let h = 0
    const fit = () => {
      w = window.innerWidth
      h = window.innerHeight
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_BITMAP / Math.max(w, h, 1))
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      canvas.style.width = `${w}px`
      canvas.style.height = `${h}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    fit()
    window.addEventListener('resize', fit)

    let scene: Scene = createScene(effect, level, w, h)
    let last = performance.now()
    let elapsed = 0
    let frame = 0
    let started = false

    const tick = (now: number) => {
      if (!started) {
        started = true
        setRunning(true)
      }
      // Clamp: a tab coming back from the background must not teleport particles.
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      elapsed += dt
      if (elapsed >= limit) scene.stopSpawning()
      try {
        scene.step(dt, w, h)
        ctx.clearRect(0, 0, w, h)
        scene.draw(ctx, w, h, isDark())
      } catch {
        scene = { step() {}, draw() {}, stopSpawning() {}, done: () => true }
      }
      if (scene.done()) {
        ctx.clearRect(0, 0, w, h)
        setRunning(false)
        return
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', fit)
      ctx.clearRect(0, 0, w, h)
      setRunning(false)
    }
  }, [enabled, effect, level, run, limit, isDark])

  if (!mounted || !effect || expired) return null

  // The toggle only makes sense for something that keeps going.
  const continuous = !BURST_TYPES.has(effect) && trigger === 'load' && limit === Infinity
  const showToggle = continuous && !reduced && (running || off)

  return createPortal(
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        data-effect={effect}
        className="pointer-events-none fixed inset-0 z-[45] print:hidden"
      />
      {showToggle && (
        <button
          type="button"
          onClick={() => setOff(!off)}
          aria-label={off ? 'Turn page effects on' : 'Turn page effects off'}
          title={off ? 'Turn page effects on' : 'Turn page effects off'}
          aria-pressed={!off}
          className={`fixed bottom-3 left-3 z-[46] rounded-full border border-border bg-background/80 p-2 text-muted-foreground shadow-sm backdrop-blur hover:text-foreground print:hidden ${off ? 'opacity-50' : ''}`}
        >
          <Sparkles className="h-4 w-4" />
        </button>
      )}
    </>,
    document.body,
  )
}
