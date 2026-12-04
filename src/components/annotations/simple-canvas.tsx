/**
 * Simple Canvas - Low-Level Drawing Surface
 *
 * This is the core canvas implementation for drawing annotations. It handles:
 * - Pointer events (mouse, touch, stylus with pressure sensitivity)
 * - Stroke rendering via perfect-freehand (outline polygon fill, no stroke() artifacts)
 * - Eraser mode with visual cursor and collision detection
 * - Section tracking for cross-device repositioning
 *
 * ## Architecture
 *
 * ```
 * Pointer Events → Point Collection → Canvas Render → Data Export
 *                                                          ↓
 *                                    Parent (annotation-layer.tsx)
 * ```
 *
 * ## Drawing Pipeline
 *
 * 1. Pointer down: Start new stroke, record mode (draw/erase), capture canvas snapshot
 * 2. Pointer move: Collect points with pressure, render in-progress stroke via snapshot restore
 * 3. Pointer up: Finalize stroke, full redraw of all committed strokes, export data
 *
 * ## Rendering Approach
 *
 * Uses perfect-freehand to compute a variable-width outline polygon from pressure-sensitive
 * input points, then fills it. This eliminates the overlapping round-cap artifacts that occur
 * with per-segment stroke() calls (visible as periodic "blotches" on iPad/Safari).
 *
 * Real-time drawing uses a snapshot approach: on pointer down, the current canvas state
 * (all committed strokes) is saved to an offscreen canvas. On each pointer move, the
 * snapshot is restored and the in-progress stroke is rendered on top via perfect-freehand.
 *
 * ## Known Limitations
 *
 * 1. **Single canvas**: All strokes render on one canvas. For very large
 *    annotation sets (1000+ strokes), performance may degrade. A tiled or
 *    virtualized canvas approach would scale better.
 *
 * 2. **Eraser collision is O(n*m)**: Each eraser point checks against all
 *    strokes and all points. Large drawings get slower. Could be optimized
 *    with spatial indexing (quadtree).
 *
 * 3. **Two eraser variants** (`eraserVariant`): 'stroke' deletes whole
 *    strokes (marked during the gesture, removed on pointer up); 'point'
 *    splits strokes under a circular rubber (lib/annotations/eraser.ts).
 *    The point eraser edits pathsRef live, previews via onPointErasePreview
 *    (RAF-throttled, only when something was cut) and commits once per
 *    gesture through onUpdate — one save/sync per gesture. pointercancel
 *    restores the gesture-start strokes.
 *
 * 3b. **Lasso**: in draw mode the hold timer (shape snap) first checks for a
 *    closed-ish loop enclosing strokes of this canvas; if so it calls
 *    onLassoSelect and the loop is never committed. Rules + thresholds in
 *    lib/annotations/selection.ts; the selection UI lives in
 *    annotation-selection.tsx / annotation-layer.tsx.
 *
 * 4. **Hardware eraser detection**: Uses heuristics (button === 5, pointerType
 *    checks) that may not work on all stylus hardware.
 *
 * ## Performance Optimizations
 *
 * - RAF throttling for eraser operations
 * - Snapshot-based real-time rendering (1 drawImage + 1 getStroke + 1 fill per frame)
 * - Cached bounding rect to avoid layout thrashing
 * - Direct DOM manipulation for eraser cursor (no React re-renders)
 * - Strokes marked for deletion in batch (applied on pointer up)
 *
 * @see annotation-layer.tsx - Parent component managing multiple canvases
 * @see reposition-strokes.ts - Cross-device stroke alignment
 */

'use client'

import { forwardPointer, pointerInputFrameAt } from '@/lib/plugin-pointer-forward'
import { useRef, useEffect, useCallback, forwardRef, useImperativeHandle, useState } from 'react'
import { determineSectionFromY, liveSectionYShift, measureSectionOffsetY, type HeadingPosition } from '@/lib/annotations/reposition-strokes'
import { recordStrokeGroup, startStrokeGroup, type GroupStart } from '@/lib/annotations/anchor-debug'
import { HIGHLIGHTER_OPACITY_LIGHT, strokeOutline } from '@/lib/annotations/svg-path'
import { safeRandomUUID } from '@/lib/uuid'
import {
  HOLD_SNAP_MS,
  HOLD_SNAP_TOLERANCE_PX,
  recognizeShape,
  straightenPath,
  snapLineToAxis,
  HOLD_SNAP_RELEASE_PX,
} from '@/lib/annotations/shape-snap'
import type { StrokeTelemetry } from '@/lib/userdata/types'
import { POINT_ERASER_RADIUS, eraserSamples, splitStrokeAtCircle, type EraserVariant } from '@/lib/annotations/eraser'
import { findEnclosedStrokes, isLassoLoop } from '@/lib/annotations/selection'

export type DrawMode = 'draw' | 'erase'

/** A committed stroke as held by the canvas (and serialized on save). */
export interface CanvasStroke {
  id: string  // Unique identifier for per-stroke animations
  points: Array<{ x: number; y: number; pressure: number }>
  mode: DrawMode
  color: string
  width: number
  sectionId: string
  sectionOffsetY: number
  avgX?: number  // Average X position of all points (for grouping)
  avgY?: number  // Average Y position of all points (for section detection)
  tool?: 'highlighter'
}

// Telemetry sampling rate - collect every Nth stroke
const TELEMETRY_SAMPLE_RATE = 10

/**
 * False for an anchor without a layout box (display:none itself or inside a
 * display:none ancestor, e.g. a locked step of <question-steps>, which is
 * `hidden`). Such an element reports a rect at the viewport origin (top 0), so
 * it would win over a visible anchor scrolled above the viewport, and the
 * stroke would be stored on an invisible element and disappear. Uses
 * checkVisibility() where the browser has it; otherwise (jsdom) only the
 * `hidden` attribute is recognised.
 */
function isRendered(el: HTMLElement): boolean {
  if (typeof el.checkVisibility === 'function') return el.checkVisibility()
  return !el.closest('[hidden]')
}

/**
 * Picks the anchor element for a stroke starting at screen y `clientY`: the
 * live `[data-section-id]` element in `root` with the greatest top <= clientY
 * (ties → the later one in document order, like determineSectionFromY).
 *
 * If the point lies below that element's border box (in its bottom margin)
 * and the DOM has a `${id}-end` sentinel for it, the sentinel is returned
 * instead, so ink just under a plugin/callout/editor follows the content
 * below it when the element resizes. The sentinel sits after the margin, so
 * such strokes are stored with a small negative offset from their anchor.
 * Without a sentinel: an enclosing anchor that contains the point wins (ink
 * on list text below a code block inside that list), else the next anchor
 * below (ink in the gap between two paragraphs follows the lower one, so a
 * taller upper paragraph after a font-size change doesn't pull it into its
 * text). Also stored with a negative offset.
 * The `-end` suffix is the convention of heading-section-ids.ts and
 * measureHeadingPositions; any other id is taken as-is from the DOM.
 *
 * Reads one getBoundingClientRect per section element: O(n), called once per
 * pointerdown (not per move).
 */
export function pickAnchorElement(clientY: number, root: ParentNode): HTMLElement | null {
  let best: HTMLElement | null = null
  let bestTop = -Infinity
  let bestBottom = -Infinity
  // Deepest anchor whose box contains the point; first anchor below it.
  let inside: HTMLElement | null = null
  let insideTop = -Infinity
  let below: HTMLElement | null = null
  let belowTop = Infinity
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-section-id]'))) {
    if (!isRendered(el)) continue
    const r = el.getBoundingClientRect()
    if (r.top <= clientY && r.top >= bestTop) {
      best = el
      bestTop = r.top
      bestBottom = r.bottom
    }
    if (r.top <= clientY && clientY < r.bottom && r.top >= insideTop) {
      inside = el
      insideTop = r.top
    }
    if (r.top > clientY && r.top < belowTop) {
      below = el
      belowTop = r.top
    }
  }
  if (!best) return null
  if (bestBottom > bestTop && clientY >= bestBottom) {
    const id = best.getAttribute('data-section-id')
    const end = id ? root.querySelector<HTMLElement>(`[data-section-id="${CSS.escape(`${id}-end`)}"]`) : null
    if (end) return end
    return inside ?? below ?? best
  }
  return best
}

/**
 * Stroke groups: a stroke that starts shortly after the previous one and
 * close to it takes the previous stroke's anchor instead of picking its own,
 * so a word, formula or arrow written across a block boundary stays on one
 * anchor and moves as one piece when the text reflows (font size).
 * Conditions (paper px / ms): starts at most STROKE_GROUP_MAX_GAP_MS after the
 * previous stroke ended, its start point lies within STROKE_GROUP_MAX_DIST of
 * the previous stroke's bounding box, and the group's height stays within
 * STROKE_GROUP_MAX_HEIGHT (about a dozen lines), so continuous writing down a
 * page does not chain everything onto the first block. Only decided at
 * pointerdown; stored strokes are never re-anchored, and the group itself is
 * not stored.
 */
export const STROKE_GROUP_MAX_GAP_MS = 1500
export const STROKE_GROUP_MAX_DIST = 80
export const STROKE_GROUP_MAX_HEIGHT = 500

export interface LastStroke {
  endAt: number
  left: number
  right: number
  top: number
  bottom: number
  /** Vertical extent of the group the stroke belongs to. */
  groupTop: number
  groupBottom: number
}

/** 'join', or why the stroke starts a new group (shown by anchor-debug.ts). */
export function strokeGroupDecision(last: LastStroke | null, x: number, y: number, now: number): 'join' | GroupStart {
  if (!last) return 'first'
  if (now - last.endAt > STROKE_GROUP_MAX_GAP_MS) return 'time'
  const dx = Math.max(last.left - x, 0, x - last.right)
  const dy = Math.max(last.top - y, 0, y - last.bottom)
  if (Math.hypot(dx, dy) > STROKE_GROUP_MAX_DIST) return 'distance'
  if (Math.max(last.groupBottom, y) - Math.min(last.groupTop, y) > STROKE_GROUP_MAX_HEIGHT) return 'height'
  return 'join'
}

export function joinsStrokeGroup(last: LastStroke | null, x: number, y: number, now: number): boolean {
  return strokeGroupDecision(last, x, y, now) === 'join'
}

/**
 * Re-expresses a stroke's points in the layout at commit time.
 *
 * Points are captured in paper coords from the canvas rect cached at
 * pointerdown. If the anchor moved on screen during the stroke (content above
 * it grew, e.g. a plugin iframe loading; or the page scrolled), points
 * captured after that move are off by the move. `shifts[i]` is the anchor's
 * on-screen move (in paper units) when point i was captured; subtracting it
 * gives the point in the pointerdown layout, relative to the anchor as the
 * user saw it. `delta` (anchor paper-top at commit − at pointerdown) then
 * moves the whole stroke into the commit layout, matching the sectionOffsetY
 * measured at commit.
 *
 * With no move during the stroke (every shift 0, delta 0) the input array is
 * returned unchanged — identical stored coords to before this correction.
 * When `shifts` does not line up with `points` (a straightened/snapped
 * stroke replaced the raw path), `fallbackShift` (the latest shift) is used
 * for every point.
 */
export function rebaseStrokePoints<P extends { y: number }>(
  points: P[],
  shifts: number[] | null,
  fallbackShift: number,
  delta: number,
): P[] {
  const aligned = shifts !== null && shifts.length === points.length
  if (delta === 0 && (aligned ? shifts.every(s => s === 0) : fallbackShift === 0)) return points
  return points.map((p, i) => ({ ...p, y: p.y - (aligned ? shifts[i] : fallbackShift) + delta }))
}

// Convert perfect-freehand outline points to a Path2D using quadratic curves for smoothness.
// Same approach as the perfect-freehand README / Excalidraw.
function getPathFromStroke(outlinePoints: number[][]): Path2D {
  const path = new Path2D()
  if (outlinePoints.length < 2) return path

  path.moveTo(outlinePoints[0][0], outlinePoints[0][1])
  for (let i = 1; i < outlinePoints.length - 1; i++) {
    const [x0, y0] = outlinePoints[i]
    const [x1, y1] = outlinePoints[i + 1]
    path.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2)
  }
  const last = outlinePoints[outlinePoints.length - 1]
  path.lineTo(last[0], last[1])
  path.closePath()
  return path
}

// Canvas 2D has no inherited `color`, so the CSS `currentColor` keyword paints
// as opaque black. Strokes stored as `currentColor` are "theme ink" (see
// FOREGROUND_COLOR in lib/annotations/pens): resolve them to the page
// foreground. getComputedStyle reflects the active theme, so a redraw after a
// theme toggle flips them black↔white. Non-ink colours pass through untouched.
function resolveCanvasColor(color: string, el: HTMLElement): string {
  if (color !== 'currentColor') return color
  const fg = getComputedStyle(el).getPropertyValue('--foreground').trim()
  return fg ? `hsl(${fg})` : '#000'
}

// Highlighter fill opacity for the active theme (`--highlighter-opacity`,
// globals.css), so the live stroke matches the committed SVG.
function highlighterAlpha(el: HTMLElement): number {
  const v = parseFloat(getComputedStyle(el).getPropertyValue('--highlighter-opacity'))
  return Number.isFinite(v) ? v : HIGHLIGHTER_OPACITY_LIGHT
}

// Generate stable content-based ID for strokes without IDs (backward compat)
function generateStableStrokeId(stroke: {
  points?: Array<{ x: number; y: number; pressure: number }>
  color?: string
  width?: number
  sectionId?: string
}): string {
  const points = stroke.points || []
  const first = points[0]
  const last = points[points.length - 1]

  const parts = [
    first ? `${first.x.toFixed(1)},${first.y.toFixed(1)}` : '0,0',
    last ? `${last.x.toFixed(1)},${last.y.toFixed(1)}` : '0,0',
    points.length,
    stroke.color || 'black',
    stroke.width || 2,
    stroke.sectionId || 'unknown'
  ]

  return `stroke-${parts.join('-')}`
}

interface SimpleCanvasProps {
  width: number
  height: number
  mode: DrawMode | 'view'
  onUpdate?: (data: string) => void  // Optional - not needed for read-only canvases
  initialData?: string
  strokeWidth?: number
  strokeColor?: string
  stylusModeActive?: boolean
  onStylusDetected?: () => void
  onNonStylusInput?: () => void
  onPenStateChange?: (active: boolean) => void  // Notify parent when pen is actively drawing
  onDrawStart?: () => void  // Called when user starts drawing (pointer down in draw mode)
  onEraserMarksChange?: (markedIds: Set<string>) => void  // Stroke IDs marked for deletion (eraser preview)
  onTelemetry?: (telemetry: StrokeTelemetry) => void  // Optional telemetry callback (sampled)
  zoom?: number
  headingPositions?: HeadingPosition[]
  readOnly?: boolean  // When true, disables all interaction
  svgHandlesDisplay?: boolean  // When true, skip rendering committed strokes (SVG layer shows them)
  scrollContainer?: HTMLElement | null  // For viewport-sized canvas (svgHandlesDisplay mode)
  highlighter?: boolean  // Active pen is a highlighter: strokes are stored with tool 'highlighter'
  eraserVariant?: EraserVariant  // 'stroke' (default): whole strokes; 'point': split under a circular rubber
  /** Point eraser only: the full stroke list while a gesture is cutting
   *  (RAF-throttled), then null when the gesture ends. Lets the parent show
   *  the cut without saving per pointermove. */
  onPointErasePreview?: (strokes: CanvasStroke[] | null) => void
  /** Lasso: a closed-ish loop + hold that encloses strokes of this canvas
   *  calls this with their ids instead of snapping/committing the loop (see
   *  lib/annotations/selection.ts). Omitted → hold behaves as before. */
  onLassoSelect?: (ids: string[]) => void
}

export interface SimpleCanvasHandle {
  clear: () => void
  exportData: () => string
}

export const SimpleCanvas = forwardRef<SimpleCanvasHandle, SimpleCanvasProps>(
  ({ width, height, mode, onUpdate, initialData, strokeWidth = 2, strokeColor = '#000000', stylusModeActive = false, onStylusDetected, onNonStylusInput, onPenStateChange, onDrawStart, onEraserMarksChange, onTelemetry, zoom = 1.0, headingPositions = [], readOnly = false, svgHandlesDisplay = false, scrollContainer = null, highlighter = false, eraserVariant = 'stroke', onPointErasePreview, onLassoSelect }, ref) => {
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const isDrawingRef = useRef(false)
    const [isPenDrawing, setIsPenDrawing] = useState(false) // Track if pen is actively drawing
    const pathsRef = useRef<CanvasStroke[]>([])
    const currentPathRef = useRef<Array<{ x: number; y: number; pressure: number }>>([])
    // Straightening. `currentPathRef` always holds the raw hand path; when a
    // straighten rule fires, the drawn AND committed geometry comes from
    // `snappedPathRef` instead, so releasing the modifier restores freehand.
    //   - Shift: straight line from the stroke's start to the live position
    //     with the angle snapped to a 15° grid
    //   - holding still for HOLD_SNAP_MS: recognise line / circle / rectangle
    const snappedPathRef = useRef<Array<{ x: number; y: number; pressure: number }> | null>(null)
    const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    // Which rule produced snappedPathRef: Shift previews vanish when Shift is
    // released; a hold-snapped line stays straight for the rest of the stroke
    // (moving on only moves its endpoint); a hold-snapped circle/rectangle
    // stays until the pointer clearly moves on.
    const snapSourceRef = useRef<'shift' | 'line' | 'hold' | null>(null)
    const holdAnchorRef = useRef<{ x: number; y: number } | null>(null)
    const strokeStartTimeRef = useRef<number>(0) // Track when current stroke started for telemetry
    const currentModeRef = useRef<DrawMode>('draw') // Track the effective mode for current stroke
    const strokesMarkedForDeletionRef = useRef<Set<number>>(new Set()) // Track strokes to delete when eraser lifts
    const eraserTrailRef = useRef<Array<{ x: number; y: number }>>([]) // Track eraser position history for tail effect
    const [shouldFadeIn, setShouldFadeIn] = useState(false)
    const isEraserActiveRef = useRef(false) // Track if hardware eraser is actively being used (ref to avoid re-renders)
    const hasLoadedInitialDataRef = useRef(false)
    const activePointersRef = useRef<Set<number>>(new Set())
    const activeTouchPointersRef = useRef<Set<number>>(new Set()) // Track only touch/mouse (not pen) for multi-touch detection
    // Potential tap-through click (pointer-down position/time) — see stopDrawing
    const tapCandidateRef = useRef<{ id: number; x: number; y: number; t: number } | null>(null)
    const eraserRedrawRafRef = useRef<number | null>(null) // RAF ID for throttling eraser redraws
    const eraserCursorRef = useRef<HTMLDivElement>(null) // Ref to eraser cursor element for direct DOM manipulation
    const canvasRectRef = useRef<DOMRect | null>(null) // Cache canvas bounding rect to avoid layout thrashing
    const drawRafRef = useRef<number | null>(null) // RAF ID for throttling draw operations
    const snapshotCanvasRef = useRef<HTMLCanvasElement | null>(null) // Offscreen canvas snapshot for real-time drawing
    const telemetryStrokeCountRef = useRef(0) // Track stroke count for telemetry sampling
    // Viewport canvas: paper-space rect of the visible area (when svgHandlesDisplay + scrollContainer)
    const viewportRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null)
    // Latest headingPositions, read by the eraser hit-test without re-binding
    // the (large, hot) draw callback. The SVG layer repositions committed
    // strokes through the browser's layout engine on reflow; pathsRef keeps the
    // STORED coords (it's serialized on save), so the hit-test shifts the query
    // point per stroke to match where the SVG actually painted it. See
    // liveSectionYShift.
    const headingPositionsRef = useRef<HeadingPosition[]>(headingPositions)
    headingPositionsRef.current = headingPositions
    // Point-eraser gesture state. `pointEraseStartRef` holds pathsRef as it
    // was at pointer down (restored on pointercancel); `pointEraseLastRef` is
    // the previous eraser sample (gap filling); `pointEraseShiftRef` maps
    // sectionId → live y-shift, computed once per gesture instead of a
    // headingPositions scan per stroke per sample.
    const pointEraseStartRef = useRef<CanvasStroke[] | null>(null)
    const pointEraseLastRef = useRef<{ x: number; y: number } | null>(null)
    const pointEraseShiftRef = useRef<Map<string, number>>(new Map())
    const pointEraseChangedRef = useRef(false)
    const pointErasePreviewRafRef = useRef<number | null>(null)
    const isPointEraser = eraserVariant === 'point'
    // Lasso: set when the hold turned the current stroke into a selection.
    // The rest of the gesture is ignored and nothing is committed.
    const lassoFiredRef = useRef(false)
    // Section anchor of the in-progress draw stroke, picked at pointerdown
    // from live element positions (not the 300 ms-debounced headingPositions).
    // `shifts` runs parallel to the raw currentPathRef (one entry per pushed
    // point): the anchor's on-screen move since pointerdown, in paper units.
    // See rebaseStrokePoints.
    const strokeAnchorRef = useRef<{
      el: HTMLElement | null
      sectionId: string
      screenTop: number
      paperTop: number | null
      shifts: number[]
      lastShift: number
      /** Took the previous stroke's anchor (joinsStrokeGroup). */
      grouped: boolean
      /** Group number and why it started (anchor-debug.ts). */
      group: number
      groupStart: GroupStart
    } | null>(null)
    // Previous committed stroke + its anchor, for joinsStrokeGroup.
    const lastStrokeRef = useRef<(LastStroke & { sectionId: string; el: HTMLElement; group: number; groupStart: GroupStart }) | null>(null)
    const onLassoSelectRef = useRef(onLassoSelect)
    onLassoSelectRef.current = onLassoSelect

    // Update eraser cursor state and apply styles directly (no React re-render)
    const updateEraserCursor = useCallback((isActive: boolean) => {
      isEraserActiveRef.current = isActive
      const canvas = canvasRef.current
      if (!canvas) return

      // Apply cursor and className directly via DOM
      if (isActive) {
        canvas.style.cursor = 'none'
        canvas.classList.add('eraser-cursor-hidden')
      } else if (mode === 'draw') {
        canvas.style.cursor = 'crosshair'
        canvas.classList.remove('eraser-cursor-hidden')
      } else {
        canvas.style.cursor = 'default'
        canvas.classList.remove('eraser-cursor-hidden')
      }
    }, [mode])

    // Update eraser cursor position directly (no React re-render, no canvas redraw)
    const updateEraserCursorPosition = useCallback((x: number, y: number) => {
      const cursor = eraserCursorRef.current
      if (!cursor) return

      // Position the cursor at the eraser location
      cursor.style.left = `${x}px`
      cursor.style.top = `${y}px`
      cursor.style.display = 'block'
    }, [])

    // Hide eraser cursor
    const hideEraserCursor = useCallback(() => {
      const cursor = eraserCursorRef.current
      if (cursor) {
        cursor.style.display = 'none'
      }
    }, [])

    // Convert screen coordinates to paper-space coordinates.
    // In viewport mode, accounts for the canvas covering only a portion of the page.
    const screenToPaper = useCallback((clientX: number, clientY: number, rect: DOMRect) => {
      const vp = viewportRef.current
      if (vp) {
        return {
          x: vp.x + (clientX - rect.left) * (vp.w / rect.width),
          y: vp.y + (clientY - rect.top) * (vp.h / rect.height),
        }
      }
      return {
        x: (clientX - rect.left) * (width / rect.width),
        y: (clientY - rect.top) * (height / rect.height),
      }
    }, [width, height])

    // Check if a point is near a stroke (for eraser collision detection)
    const isPointNearStroke = useCallback((px: number, py: number, stroke: typeof pathsRef.current[0], threshold: number = 11): boolean => {
      for (let i = 0; i < stroke.points.length - 1; i++) {
        const p1 = stroke.points[i]
        const p2 = stroke.points[i + 1]

        // Calculate distance from point to line segment
        const dx = p2.x - p1.x
        const dy = p2.y - p1.y
        const lengthSquared = dx * dx + dy * dy

        if (lengthSquared === 0) {
          // Point to point distance
          const dist = Math.sqrt((px - p1.x) ** 2 + (py - p1.y) ** 2)
          if (dist < threshold) return true
        } else {
          // Project point onto line segment
          const t = Math.max(0, Math.min(1, ((px - p1.x) * dx + (py - p1.y) * dy) / lengthSquared))
          const projX = p1.x + t * dx
          const projY = p1.y + t * dy
          const dist = Math.sqrt((px - projX) ** 2 + (py - projY) ** 2)
          if (dist < threshold) return true
        }
      }
      return false
    }, [])

    const redrawCanvas = useCallback(() => {
      const canvas = canvasRef.current
      if (!canvas) return

      const ctx = canvas.getContext('2d')
      if (!ctx) return

      // Clear the whole backing store. Done under the identity transform: the
      // paper→pixel transform can scale below 1 (zoomed out at dpr 1), and a
      // clearRect(0, 0, width, height) in paper units would then miss the
      // right/bottom part of the store.
      ctx.save()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.restore()

      // When SVG layer handles display, only clear — don't redraw committed strokes.
      // Canvas still tracks pathsRef for eraser collision and data export.
      if (svgHandlesDisplay) return

      // Redraw all paths using perfect-freehand outline fill: highlighters
      // first, pens on top (same order as the SVG layers). No page blend here —
      // this legacy full-page raster path is unused while svgHandlesDisplay.
      const hlAlpha = highlighterAlpha(ctx.canvas)
      for (const highlighterPass of [true, false]) {
        pathsRef.current.forEach((path, index) => {
          if (path.points.length < 2) return
          if ((path.tool === 'highlighter') !== highlighterPass) return

          // Skip erase-mode strokes (they're historical markers, not visible)
          if (path.mode === 'erase') return

          // Reduced opacity if marked for deletion
          const base = highlighterPass ? hlAlpha : 1
          ctx.globalAlpha = strokesMarkedForDeletionRef.current.has(index) ? base * 0.3 : base

          const pathObj = getPathFromStroke(strokeOutline(path.points, path.width, path.tool))
          ctx.fillStyle = resolveCanvasColor(path.color, ctx.canvas)
          ctx.fill(pathObj)
        })
      }

      // Reset globalAlpha
      ctx.globalAlpha = 1.0
    }, [svgHandlesDisplay])

    // Repaint theme-ink (`currentColor`) strokes when the theme toggles — the
    // theme switch stamps `class` on <html>. Only affects the non-SVG raster
    // path (in SVG mode the committed strokes flip via CSS); harmless there
    // since redrawCanvas just clears and returns.
    useEffect(() => {
      if (typeof MutationObserver === 'undefined') return
      const obs = new MutationObserver(() => redrawCanvas())
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
      return () => obs.disconnect()
    }, [redrawCanvas])

    // Throttled redraw for eraser using RAF to avoid redrawing every single move
    const scheduleEraserRedraw = useCallback(() => {
      if (eraserRedrawRafRef.current === null) {
        eraserRedrawRafRef.current = requestAnimationFrame(() => {
          redrawCanvas()
          eraserRedrawRafRef.current = null
        })
      }
    }, [redrawCanvas])

    // Point eraser: hand the parent the current strokes at most once per frame,
    // and only after a cut actually changed something.
    const schedulePointErasePreview = useCallback(() => {
      if (pointErasePreviewRafRef.current !== null) return
      pointErasePreviewRafRef.current = requestAnimationFrame(() => {
        pointErasePreviewRafRef.current = null
        if (!isDrawingRef.current || !pointEraseStartRef.current) return
        if (svgHandlesDisplay) onPointErasePreview?.([...pathsRef.current])
        else redrawCanvas()
      })
    }, [svgHandlesDisplay, onPointErasePreview, redrawCanvas])

    const cancelPointErasePreview = useCallback(() => {
      if (pointErasePreviewRafRef.current !== null) {
        cancelAnimationFrame(pointErasePreviewRafRef.current)
        pointErasePreviewRafRef.current = null
      }
    }, [])

    // Point eraser at paper position (x, y): sample the gap since the last
    // position, split every stroke the circle touches, replace it in place
    // (keeps z-order). Strokes are hit where the SVG layer paints them, i.e.
    // stored y + live section shift (see headingPositionsRef above); the cut
    // happens in stored coords, so pieces keep the original anchor.
    // Cost per sample: O(strokes) bbox rejects + O(points) of touched strokes.
    const pointEraseAt = useCallback((x: number, y: number) => {
      const samples = eraserSamples(pointEraseLastRef.current, { x, y }, POINT_ERASER_RADIUS / 2)
      pointEraseLastRef.current = { x, y }
      const shifts = pointEraseShiftRef.current
      let paths = pathsRef.current
      let changed = false
      for (const sample of samples) {
        let next: CanvasStroke[] | null = null
        for (let i = 0; i < paths.length; i++) {
          const stroke = paths[i]
          const shift = shifts.get(stroke.sectionId) ?? 0
          const pieces = splitStrokeAtCircle(stroke, sample.x, sample.y - shift, POINT_ERASER_RADIUS)
          if (pieces === null) {
            next?.push(stroke)
            continue
          }
          if (!next) next = paths.slice(0, i)
          next.push(...pieces)
        }
        if (next) {
          paths = next
          changed = true
        }
      }
      if (changed) {
        pathsRef.current = paths
        pointEraseChangedRef.current = true
        schedulePointErasePreview()
      }
    }, [schedulePointErasePreview])

    // Set up canvas sizing.
    // Viewport mode (svgHandlesDisplay + scrollContainer): canvas covers only the visible
    // viewport at native screen resolution, staying crisp at any zoom level. Committed
    // strokes are SVG, so the canvas only renders the in-progress stroke.
    // Legacy mode: canvas covers the full page with DPI + zoom scaling (capped by iOS limits).
    useEffect(() => {
      const canvas = canvasRef.current
      if (!canvas) return

      // Viewport mode: canvas tracks the visible area
      if (svgHandlesDisplay && scrollContainer) {
        // Use the canvas's offset parent (nearest positioned ancestor) for rect calculations.
        // The canvas is position:absolute, so its top/left are relative to this element.
        // canvas.parentElement may be an intermediate wrapper with different bounds.
        const paper = (canvas.offsetParent as HTMLElement) || canvas.parentElement
        if (!paper) return

        const dpr = window.devicePixelRatio || 1

        const updateViewport = () => {
          // Don't reposition during active drawing — coordinate system must stay stable
          if (isDrawingRef.current) return

          const paperRect = paper.getBoundingClientRect()
          const containerRect = scrollContainer.getBoundingClientRect()

          // Extend canvas beyond visible area for scroll smoothness
          const pad = 100 // screen pixels
          const visLeft = Math.max(paperRect.left, containerRect.left - pad)
          const visTop = Math.max(paperRect.top, containerRect.top - pad)
          const visRight = Math.min(paperRect.right, containerRect.right + pad)
          const visBottom = Math.min(paperRect.bottom, containerRect.bottom + pad)

          if (visRight <= visLeft || visBottom <= visTop) {
            viewportRef.current = null
            // Collapse it: left where it was, a canvas below a paper that
            // just got shorter (leaving the print view) keeps the scroll
            // area tall and the view stuck on empty background.
            canvas.style.top = '0px'
            canvas.style.height = '0px'
            return
          }

          // Screen-to-paper scale (≈ zoom)
          const scale = paperRect.width / paper.offsetWidth

          // Paper-space viewport rect
          const vpX = (visLeft - paperRect.left) / scale
          const vpY = (visTop - paperRect.top) / scale
          const vpW = (visRight - visLeft) / scale
          const vpH = (visBottom - visTop) / scale

          viewportRef.current = { x: vpX, y: vpY, w: vpW, h: vpH }

          // Position canvas in paper-space (parent's scale(zoom) makes it viewport-sized on screen)
          canvas.style.left = `${vpX}px`
          canvas.style.top = `${vpY}px`
          canvas.style.width = `${vpW}px`
          canvas.style.height = `${vpH}px`
          canvas.style.right = 'auto'

          // Internal resolution: about screen pixels × dpr of the padded
          // container (or of the paper, if smaller), NOT of the clamped
          // visible rect — that one changes on every scroll frame near the
          // paper's top/bottom edge and on every pinch frame, and each
          // canvas.width/height assignment reallocates and clears the
          // backing store. The store is kept while it is between 1× and 1.5×
          // the needed size per axis; the transform below maps the paper-space
          // viewport onto the whole store and CSS scales it to the vpW×vpH box,
          // so a larger-than-needed store only means extra (sharper) pixels
          // and a slightly different x/y density.
          const needW = Math.max(1, Math.round(Math.min(paperRect.width, containerRect.width + 2 * pad) * dpr))
          const needH = Math.max(1, Math.round(Math.min(paperRect.height, containerRect.height + 2 * pad) * dpr))
          if (
            canvas.width < needW || canvas.width > needW * 1.5 ||
            canvas.height < needH || canvas.height > needH * 1.5
          ) {
            canvas.width = needW
            canvas.height = needH
          }
          // Always set transform explicitly — canvas.width/height assignment resets it,
          // and the legacy sizing path may have set a different scale.
          const ctx = canvas.getContext('2d')
          if (ctx) {
            ctx.setTransform(canvas.width / vpW, 0, 0, canvas.height / vpH, 0, 0)
          }
        }

        updateViewport()
        scrollContainer.addEventListener('scroll', updateViewport, { passive: true })
        window.addEventListener('resize', updateViewport)

        return () => {
          scrollContainer.removeEventListener('scroll', updateViewport)
          window.removeEventListener('resize', updateViewport)
        }
      }

      // Legacy full-page mode
      const dpr = window.devicePixelRatio || 1
      const totalScale = dpr * zoom

      const MAX_CANVAS_DIMENSION = 32767
      const maxScaleX = MAX_CANVAS_DIMENSION / width
      const maxScaleY = MAX_CANVAS_DIMENSION / height
      // iOS Safari silently produces a blank canvas when pixel count exceeds ~16M.
      const MAX_CANVAS_AREA = 16_777_216
      const maxScaleArea = Math.sqrt(MAX_CANVAS_AREA / (width * height))
      const maxSafeScale = Math.min(maxScaleX, maxScaleY, maxScaleArea, totalScale)

      const scaledWidth = width * maxSafeScale
      const scaledHeight = height * maxSafeScale

      if (canvas.width !== scaledWidth || canvas.height !== scaledHeight) {
        canvas.width = scaledWidth
        canvas.height = scaledHeight
        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.scale(maxSafeScale, maxSafeScale)
        }
        redrawCanvas()
      }
    }, [width, height, zoom, redrawCanvas, svgHandlesDisplay, scrollContainer])

    // Load initial data (or clear canvas when initialData becomes empty)
    useEffect(() => {
      if (!canvasRef.current) return

      // Handle empty initialData - clear the canvas
      if (!initialData || initialData === '' || initialData === '[]') {
        pathsRef.current = []
        redrawCanvas()
        return
      }

      try {
        const paths = JSON.parse(initialData)

        // Ensure all strokes have stable IDs (backward compatibility for existing data)
        pathsRef.current = paths.map((stroke: typeof pathsRef.current[0]) => ({
          ...stroke,
          id: stroke.id || generateStableStrokeId(stroke)
        }))
        // Only trigger fade-in animation on initial page load:
        // - Must be first load (!hasLoadedInitialDataRef.current)
        // - Must have data (paths.length > 0)
        // - Must NOT be a readOnly canvas (those update frequently via SSE)
        // - Must have significant data (> 5 strokes) to avoid fade-in on user's first few strokes
        //   when their data syncs back from server
        if (paths.length > 5 && !hasLoadedInitialDataRef.current && !readOnly) {
          setShouldFadeIn(true)
          // Remove the fade-in class after animation completes (0.5s)
          setTimeout(() => {
            setShouldFadeIn(false)
          }, 500)
        }
        redrawCanvas()
      } catch (error) {
        console.error('Error loading canvas data:', error)
      }

      // Mark as initialized after first load attempt, regardless of whether there was data
      if (!hasLoadedInitialDataRef.current) {
        hasLoadedInitialDataRef.current = true
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [initialData])

    // Drop a pending hold timer if the component goes away mid-stroke.
    useEffect(() => () => {
      if (holdTimerRef.current !== null) clearTimeout(holdTimerRef.current)
    }, [])

    const clearHoldTimer = useCallback(() => {
      if (holdTimerRef.current !== null) {
        clearTimeout(holdTimerRef.current)
        holdTimerRef.current = null
      }
    }, [])

    // A gesture that started over a plugin asking for pointer input belongs to
    // the plugin until pointer-up; see src/lib/plugin-pointer-forward.ts.
    const forwardedRef = useRef<{ id: number; iframe: HTMLIFrameElement } | null>(null)
    const endForwarded = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
      const fwd = forwardedRef.current
      if (!fwd || fwd.id !== e.pointerId) return false
      forwardedRef.current = null
      forwardPointer(fwd.iframe, 'up', e)
      try {
        e.currentTarget.releasePointerCapture(e.pointerId)
      } catch {
        // not captured
      }
      return true
    }, [])

    const startDrawing = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
      // Pen and mouse only: touch keeps its own rules (palm rejection, pinch,
      // multi-finger undo, leaving stylus mode).
      const pluginFrame = forwardedRef.current || e.pointerType === 'touch' ? null : pointerInputFrameAt(e.clientX, e.clientY)
      if (pluginFrame) {
        forwardedRef.current = { id: e.pointerId, iframe: pluginFrame }
        e.preventDefault()
        try {
          // Keep the moves coming when the pointer leaves the canvas mid-stroke.
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch {
          // capture is an optimisation here
        }
        forwardPointer(pluginFrame, 'down', e)
        return
      }
      // Record every pointer-down as a potential tap-through click. While a
      // pen is selected (or stylus mode is active) this canvas sits over the
      // whole paper with pointer-events:auto, so buttons/links underneath are
      // unreachable without this — see the tap check in stopDrawing.
      tapCandidateRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() }

      // Detect stylus input first
      const isStylusInput = e.pointerType === 'pen'
      // Detect eraser button (button 5 = 32 in bitmask)
      const isEraserButton = isStylusInput && (e.buttons & 32) !== 0

      // Prevent default only for stylus to stop iOS Safari from initiating text selection
      // Don't prevent for finger touches - let them scroll
      if (isStylusInput) {
        e.preventDefault()
      }

      // Track active pointers for multi-touch detection
      activePointersRef.current.add(e.pointerId)
      // Only track touch/mouse for multi-touch gestures (exclude stylus)
      if (!isStylusInput) {
        activeTouchPointersRef.current.add(e.pointerId)
      }

      // Don't draw if multiple touch/mouse pointers are active (pinch gesture)
      // But always allow stylus to proceed regardless of touch count
      if (!isStylusInput && activeTouchPointersRef.current.size > 1) {
        return
      }

      // Stylus detection callback
      if (isStylusInput && onStylusDetected) {
        onStylusDetected()
      }

      // In stylus mode, only allow pen input for drawing
      // Don't switch modes on non-stylus input (could be palm touch on iPad)
      // User can manually switch via toolbar if needed
      if (stylusModeActive && !isStylusInput) {
        return
      }

      // If we're in view mode but just detected stylus, allow it to proceed
      // (the mode will switch to draw, but that happens asynchronously)
      if (mode === 'view' && !isStylusInput) {
        return
      }

      // Auto-detect eraser mode from hardware eraser button
      const effectiveMode = isEraserButton ? 'erase' : mode
      currentModeRef.current = effectiveMode as DrawMode

      // Update eraser active state for cursor visibility (direct DOM update, no re-render)
      updateEraserCursor(currentModeRef.current === 'erase')

      // Clear marked strokes and trail when starting a new erase stroke
      if (currentModeRef.current === 'erase') {
        strokesMarkedForDeletionRef.current.clear()
        eraserTrailRef.current = []
      }

      const canvas = canvasRef.current
      if (!canvas) {
        return
      }

      if (currentModeRef.current === 'erase' && isPointEraser) {
        pointEraseStartRef.current = pathsRef.current
        pointEraseLastRef.current = null
        pointEraseChangedRef.current = false
        const shifts = new Map<string, number>()
        for (const stroke of pathsRef.current) {
          if (!shifts.has(stroke.sectionId)) {
            shifts.set(stroke.sectionId, liveSectionYShift(stroke.sectionId, stroke.sectionOffsetY, headingPositionsRef.current))
          }
        }
        pointEraseShiftRef.current = shifts
      } else {
        pointEraseStartRef.current = null
      }

      // Chrome fix: Explicitly capture pointer for pen input to ensure we get all move events
      // Without this, Chrome may stop sending pointermove events after the first few
      if (isStylusInput) {
        try {
          canvas.setPointerCapture(e.pointerId)
        } catch {
          // Inactive pointer id (synthetic events) — drawing still works without capture
        }
      }

      isDrawingRef.current = true
      lassoFiredRef.current = false
      strokeStartTimeRef.current = Date.now() // Track start time for telemetry

      // Capture canvas snapshot for real-time drawing (draw mode only).
      // In viewport mode (svgHandlesDisplay), canvas has no committed strokes — skip snapshot.
      if (currentModeRef.current === 'draw') {
        if (svgHandlesDisplay) {
          snapshotCanvasRef.current = null
        } else {
          const offscreen = document.createElement('canvas')
          offscreen.width = canvas.width
          offscreen.height = canvas.height
          offscreen.getContext('2d')!.drawImage(canvas, 0, 0)
          snapshotCanvasRef.current = offscreen
        }
      }

      // Defer state updates to avoid React re-renders blocking the first pointermove events
      // (causes choppy stroke start if done synchronously)
      requestAnimationFrame(() => {
        // Notify parent that drawing has started (for auto-showing hidden layers)
        onDrawStart?.()

        // Track pen drawing state for touch-action control
        if (isStylusInput) {
          setIsPenDrawing(true)
          onPenStateChange?.(true)
        }
      })

      // Cache bounding rect on pointer down to avoid layout recalculations during move
      const rect = canvas.getBoundingClientRect()
      canvasRectRef.current = rect

      // Convert screen coordinates to paper-space coordinates
      const { x, y } = screenToPaper(e.clientX, e.clientY, rect)
      const pressure = e.pressure || 0.5 // Default to 0.5 for mouse

      currentPathRef.current = [{ x, y, pressure }]
      strokeAnchorRef.current = null
      if (currentModeRef.current === 'draw') {
        // Anchor from LIVE positions at pen-down. Falls back to the cached
        // headingPositions only when no section element is in the DOM.
        // A stroke right after a nearby one joins its group: same anchor.
        const last = lastStrokeRef.current?.el.isConnected ? lastStrokeRef.current : null
        const decision = strokeGroupDecision(last, x, y, Date.now())
        const grouped = decision === 'join'
        const group = grouped ? last!.group : startStrokeGroup()
        const groupStart = grouped ? last!.groupStart : (decision as GroupStart)
        const root: ParentNode = document.getElementById('paper') ?? document
        const el = grouped ? last!.el : pickAnchorElement(e.clientY, root)
        const sectionId = grouped
          ? last!.sectionId
          : el?.getAttribute('data-section-id') ||
            determineSectionFromY(y, headingPositionsRef.current) ||
            'paper-top'
        strokeAnchorRef.current = {
          el,
          sectionId,
          screenTop: el ? el.getBoundingClientRect().top : 0,
          paperTop: measureSectionOffsetY(sectionId, (canvas.offsetParent as HTMLElement | null) ?? null),
          shifts: [0],
          lastShift: 0,
          grouped,
          group,
          groupStart,
        }
      }
      if (currentModeRef.current === 'erase') {
        // Touch has no hover: show the circle from the first contact on.
        updateEraserCursorPosition(x, y)
        if (pointEraseStartRef.current) pointEraseAt(x, y)
      }
      snappedPathRef.current = null
      snapSourceRef.current = null
      holdAnchorRef.current = { x, y }
      clearHoldTimer()
    }, [mode, clearHoldTimer, stylusModeActive, onStylusDetected, onPenStateChange, onDrawStart, screenToPaper, updateEraserCursor, updateEraserCursorPosition, svgHandlesDisplay, isPointEraser, pointEraseAt])

    // Paint the in-progress stroke: restore the snapshot, then draw either the
    // raw hand path or, when a straighten rule fired, the snapped geometry.
    // Extracted from draw() because the hold-to-snap timer has to repaint too —
    // it fires while the pointer is stationary, i.e. with no move event coming.
    const redrawInProgressStroke = useCallback(() => {
      const canvas = canvasRef.current
      const ctx = canvas?.getContext('2d')
      if (!canvas || !ctx) return

      if (snapshotCanvasRef.current) {
        ctx.save()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(snapshotCanvasRef.current, 0, 0)
        ctx.restore()
      } else {
        // Viewport mode: no snapshot, just clear
        ctx.save()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        ctx.restore()
      }

      // In viewport mode, offset points to canvas-local coordinates.
      const vp = viewportRef.current
      const livePoints = snappedPathRef.current ?? currentPathRef.current
      if (livePoints.length === 0) return
      // last: true matches the committed-stroke render in section-anchored-strokes.
      // Without this, the canvas paints with a full-width round end while the SVG
      // paints with the end taper enabled — the user sees the stroke "shrink"
      // toward the end at the handoff (looks like a few-pixel drift, especially
      // when the stroke ends going downward). Coordinate-wise the canvas and SVG
      // already agree to subpixel precision; this just makes the visual handoff
      // seamless.
      //
      // A highlighter is filled as ONE path at reduced alpha, so the stroke
      // never darkens where it crosses itself. The page blend (multiply/screen)
      // comes from the .annotation-highlighter class AnnotationLayer puts on
      // the canvas wrapper while a highlighter is active.
      const tool = highlighter ? 'highlighter' : undefined
      const outline = strokeOutline(livePoints, strokeWidth, tool, true, vp ? -vp.x : 0, vp ? -vp.y : 0)
      const pathObj = getPathFromStroke(outline)
      ctx.globalAlpha = highlighter ? highlighterAlpha(ctx.canvas) : 1
      ctx.fillStyle = resolveCanvasColor(strokeColor, ctx.canvas)
      ctx.fill(pathObj)
      ctx.globalAlpha = 1
    }, [strokeColor, strokeWidth, highlighter])

    const draw = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
      const fwd = forwardedRef.current
      if (fwd && fwd.id === e.pointerId) {
        e.preventDefault()
        forwardPointer(fwd.iframe, 'move', e)
        return
      }
      // Don't draw if multiple touch/mouse pointers are active (pinch gesture)
      // But always allow stylus to proceed regardless of touch count
      const isStylusInput = e.pointerType === 'pen'

      // Prevent default only for stylus to stop iOS Safari from initiating text selection during drawing
      // Don't prevent for finger touches - let them scroll
      if (isStylusInput) {
        e.preventDefault()
      }

      // Note: We no longer call onStylusDetected here on every move event
      // It's only called once in startDrawing, reducing React re-render overhead

      if (!isStylusInput && activeTouchPointersRef.current.size > 1) {
        return
      }

      // Detect eraser button during hover (even when not drawing)
      const isEraserButton = isStylusInput && (e.buttons & 32) !== 0
      if (isEraserButton && !isDrawingRef.current) {
        // Update cursor visibility for eraser hover (direct DOM update, no re-render)
        updateEraserCursor(true)
        return
      } else if (!isEraserButton && !isDrawingRef.current && isEraserActiveRef.current) {
        // Clear eraser cursor when stylus flips back to pen while hovering (direct DOM update, no re-render)
        updateEraserCursor(false)
        return
      }

      // Show eraser cursor when hovering in erase mode (not drawing yet)
      if (mode === 'erase' && !isDrawingRef.current) {
        const canvas = canvasRef.current
        if (canvas) {
          const rect = canvas.getBoundingClientRect()
          const { x, y } = screenToPaper(e.clientX, e.clientY, rect)
          updateEraserCursorPosition(x, y)
        }
        return
      }

      if (!isDrawingRef.current || mode === 'view') return
      // The loop became a selection: wait for the pointer to lift.
      if (lassoFiredRef.current) return

      const canvas = canvasRef.current
      if (!canvas) return

      const ctx = canvas.getContext('2d')
      if (!ctx) return

      // Use cached rect to avoid layout thrashing (rect cached in startDrawing)
      const rect = canvasRectRef.current || canvas.getBoundingClientRect()

      // Get all coalesced events for higher sampling rate
      // Falls back to single event if getCoalescedEvents is not supported
      // Chrome fix: getCoalescedEvents sometimes returns empty array, so ensure we have at least the main event
      const coalescedEvents = e.nativeEvent.getCoalescedEvents?.() || []
      const events = coalescedEvents.length > 0 ? coalescedEvents : [e.nativeEvent]

      // Anchor's on-screen move since pointerdown, in paper units — one rect
      // read per move event (layout is normally clean here, so cheap). The
      // paper-per-screen-px factor is the one screenToPaper uses.
      const anchor = strokeAnchorRef.current
      if (anchor?.el && currentModeRef.current === 'draw') {
        if (!anchor.el.isConnected) {
          // Re-rendered section: re-find it; keep the last shift if it's gone.
          anchor.el = document.querySelector<HTMLElement>(`[data-section-id="${CSS.escape(anchor.sectionId)}"]`)
        }
        if (anchor.el) {
          const vp = viewportRef.current
          const k = (vp ? vp.h : height) / rect.height
          anchor.lastShift = (anchor.el.getBoundingClientRect().top - anchor.screenTop) * k
        }
      }

      // Process each coalesced event to capture all intermediate points
      events.forEach((event) => {
        // Convert screen coordinates to paper-space coordinates
        const { x, y } = screenToPaper(event.clientX, event.clientY, rect)
        const pressure = event.pressure || 0.5 // Default to 0.5 for mouse

        // Deduplicate: iOS Safari fires coalesced events twice per pointermove,
        // causing the path to jump backward and retrace — which creates self-intersecting
        // outlines and triangular fill artifacts. Skip if this coordinate matches any
        // of the last 8 points (typical coalesced batch is 4 events).
        const path = currentPathRef.current
        const lookback = Math.min(path.length, 8)
        let isDuplicate = false
        for (let j = path.length - lookback; j < path.length; j++) {
          if (path[j].x === x && path[j].y === y) {
            isDuplicate = true
            break
          }
        }
        if (!isDuplicate) {
          path.push({ x, y, pressure })
          if (anchor) anchor.shifts.push(anchor.lastShift)
        }

        // For eraser mode, check for collisions with existing strokes
        if (currentModeRef.current === 'erase') {
          // Update eraser cursor position (direct DOM manipulation, no re-render)
          updateEraserCursorPosition(x, y)

          if (pointEraseStartRef.current) {
            pointEraseAt(x, y)
            return
          }

          // Check for stroke collisions and only redraw when marking NEW strokes.
          // pathsRef holds stored paper coords; the SVG layer may have carried the
          // committed stroke to a new y after content reflow. Shift the eraser's
          // query y by the same per-stroke amount so we hit the stroke where it's
          // actually drawn, not where it was first committed.
          const hp = headingPositionsRef.current
          let markedNewStroke = false
          pathsRef.current.forEach((stroke, strokeIndex) => {
            const shift = liveSectionYShift(stroke.sectionId, stroke.sectionOffsetY, hp)
            // Wide strokes (highlighters) are hit anywhere on their body.
            if (stroke.mode !== 'erase' && isPointNearStroke(x, y - shift, stroke, Math.max(11, stroke.width))) {
              // Only mark as new if it wasn't already marked
              if (!strokesMarkedForDeletionRef.current.has(strokeIndex)) {
                strokesMarkedForDeletionRef.current.add(strokeIndex)
                markedNewStroke = true
              }
            }
          })
          if (markedNewStroke) {
            if (svgHandlesDisplay) {
              // SVG layer shows committed strokes — notify parent to update opacity there
              if (onEraserMarksChange) {
                const markedIds = new Set<string>()
                strokesMarkedForDeletionRef.current.forEach(idx => {
                  const stroke = pathsRef.current[idx]
                  if (stroke) markedIds.add(stroke.id)
                })
                onEraserMarksChange(markedIds)
              }
            } else {
              // Canvas shows committed strokes — redraw with reduced opacity
              scheduleEraserRedraw()
            }
          }
        }
      })

      // Straightening rules, evaluated once per move (not per coalesced point).
      if (currentModeRef.current === 'draw') {
        const path = currentPathRef.current
        const last = path[path.length - 1]

        if (e.shiftKey && path.length > 1) {
          // Shift: straight from the stroke's start to the live position, the
          // angle snapped to 15° steps. Releasing Shift returns to freehand
          // (raw path was never overwritten) or to a latched hold line.
          snappedPathRef.current = straightenPath(path, true)
          if (snapSourceRef.current !== 'line') snapSourceRef.current = 'shift'
          clearHoldTimer()
        } else if (last) {
          if (snapSourceRef.current === 'shift') {
            // Shift was released mid-stroke — drop the straight preview.
            snappedPathRef.current = null
            snapSourceRef.current = null
          }
          if (snapSourceRef.current === 'line') {
            // Latched straight line: keep the start, follow the pointer; lands
            // exactly on horizontal/vertical when close to it.
            snappedPathRef.current = snapLineToAxis(straightenPath(path))
          } else {
            // Hold-to-snap: restart the timer whenever the pointer actually moves.
            // After a snap fired, only a clear move drops it (stylus lift drift).
            const anchor = holdAnchorRef.current
            const tolerance =
              snapSourceRef.current === 'hold' ? HOLD_SNAP_RELEASE_PX : HOLD_SNAP_TOLERANCE_PX
            const moved =
              !anchor || Math.hypot(last.x - anchor.x, last.y - anchor.y) > tolerance
            if (moved) {
              holdAnchorRef.current = { x: last.x, y: last.y }
              snappedPathRef.current = null
              snapSourceRef.current = null
              clearHoldTimer()
              holdTimerRef.current = setTimeout(() => {
                holdTimerRef.current = null
                if (!isDrawingRef.current) return
                // Lasso first: a closed-ish loop around existing strokes
                // selects them. Encloses nothing → shape snap as before.
                const lassoCb = onLassoSelectRef.current
                if (lassoCb && isLassoLoop(currentPathRef.current)) {
                  const hp = headingPositionsRef.current
                  const ids = findEnclosedStrokes(pathsRef.current, currentPathRef.current, (st) =>
                    liveSectionYShift(st.sectionId, st.sectionOffsetY, hp),
                  )
                  if (ids.length > 0) {
                    lassoFiredRef.current = true
                    currentPathRef.current = []
                    snappedPathRef.current = null
                    snapSourceRef.current = null
                    redrawInProgressStroke() // clears the loop off the canvas
                    lassoCb(ids)
                    return
                  }
                }
                const shape = recognizeShape(currentPathRef.current)
                if (!shape) return
                snappedPathRef.current = shape.points
                snapSourceRef.current = shape.kind === 'line' ? 'line' : 'hold'
                redrawInProgressStroke()
              }, HOLD_SNAP_MS)
            }
          }
        }
      }

      // After processing all coalesced events, render in-progress stroke (draw mode only)
      if (currentModeRef.current !== 'erase') {
        redrawInProgressStroke()
      }
    }, [mode, isPointNearStroke, scheduleEraserRedraw, updateEraserCursorPosition, updateEraserCursor, screenToPaper, onEraserMarksChange, redrawInProgressStroke, clearHoldTimer, svgHandlesDisplay, pointEraseAt, height])

    const stopDrawing = useCallback((e?: React.PointerEvent<HTMLCanvasElement>) => {
      if (e && endForwarded(e)) return
      // Remove pointer from tracking
      if (e) {
        activePointersRef.current.delete(e.pointerId)
        activeTouchPointersRef.current.delete(e.pointerId)

        // Chrome fix: Release pointer capture if we captured it
        const canvas = canvasRef.current
        if (canvas && e.pointerType === 'pen') {
          try {
            canvas.releasePointerCapture(e.pointerId)
          } catch (err) {
            // Ignore errors if pointer wasn't captured
          }

          // Clear pen drawing state after a brief delay to allow final stroke to complete
          // The delay gives the browser time to process the pen-up before allowing touch scrolling
          setTimeout(() => {
            setIsPenDrawing(false)
            onPenStateChange?.(false)
          }, 100)
        }
      }

      // Always hide eraser cursor on pointer leave/up, even if not actively drawing
      if (currentModeRef.current === 'erase') {
        hideEraserCursor()
        updateEraserCursor(false)
      }

      // Tap-through: a stationary, short pointer-up over an interactive
      // element clicks it instead of leaving a dot / being swallowed.
      // Covers all three stuck cases: pen tapping a button while a pen is
      // selected, mouse clicks while a pen is selected, and finger/mouse
      // clicks in stylus mode's view state (where startDrawing early-returns
      // and the event used to die on the canvas).
      if (e && e.type === 'pointerup') {
        const cand = tapCandidateRef.current
        tapCandidateRef.current = null
        const isErasing = isDrawingRef.current && currentModeRef.current === 'erase'
        if (
          cand && cand.id === e.pointerId && !isErasing &&
          Math.hypot(e.clientX - cand.x, e.clientY - cand.y) < 6 &&
          performance.now() - cand.t < 400
        ) {
          // A fast stroke that happens to end at its start is not a tap
          let pathLen = 0
          const pts = currentPathRef.current
          for (let i = 1; i < pts.length; i++) {
            pathLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
          }
          const canvas = canvasRef.current
          if (pathLen < 12 && canvas) {
            // Walk the full hit-test stack: the canvas AND its
            // annotation-content-wrapper cover the paper, so a single
            // elementFromPoint would only ever see overlay divs.
            const stack = document.elementsFromPoint(e.clientX, e.clientY)
            let target: HTMLElement | null = null
            for (const el of stack) {
              if (el === canvas || !(el instanceof HTMLElement)) continue
              const t = el.closest<HTMLElement>(
                'button, a[href], input, textarea, select, summary, label, [role="button"], [role="tab"], [role="checkbox"], [contenteditable="true"]'
              )
              if (t) {
                target = t
                break
              }
            }
            if (target) {
              // Discard the would-be dot stroke and forward the click
              if (isDrawingRef.current) {
                isDrawingRef.current = false
                currentPathRef.current = []
                snapshotCanvasRef.current = null
                redrawCanvas()
              }
              target.focus?.()
              target.click()
              return
            }
          }
        }
      }

      if (!isDrawingRef.current) return

      isDrawingRef.current = false

      if (lassoFiredRef.current) {
        lassoFiredRef.current = false
        clearHoldTimer()
        holdAnchorRef.current = null
        currentPathRef.current = []
        snapshotCanvasRef.current = null
        return
      }

      // A straightened stroke commits as its snapped geometry — from here on it
      // is an ordinary stroke: same storage, eraser, undo, sync, section anchor.
      clearHoldTimer()
      holdAnchorRef.current = null
      let pointsAreRaw = true
      if (snappedPathRef.current && currentModeRef.current === 'draw') {
        currentPathRef.current = snappedPathRef.current
        snappedPathRef.current = null
        pointsAreRaw = false
      }
      snapSourceRef.current = null

      // Point eraser: commit the whole gesture as ONE update (originals out,
      // pieces in), then drop the preview — both state updates land in the
      // same React batch, so the SVG layer switches without a flicker.
      if (currentModeRef.current === 'erase' && pointEraseStartRef.current) {
        cancelPointErasePreview()
        pointEraseStartRef.current = null
        pointEraseLastRef.current = null
        currentPathRef.current = []
        if (pointEraseChangedRef.current) {
          pointEraseChangedRef.current = false
          onUpdate?.(JSON.stringify(pathsRef.current))
        }
        onPointErasePreview?.(null)
        hideEraserCursor()
        updateEraserCursor(false)
        redrawCanvas()
        return
      }

      // If we just finished an eraser stroke, delete all marked strokes
      if (currentModeRef.current === 'erase') {
        if (strokesMarkedForDeletionRef.current.size > 0) {
          // Filter out strokes that were marked for deletion
          const indicesToDelete = new Set(strokesMarkedForDeletionRef.current)
          pathsRef.current = pathsRef.current.filter((_, index) => !indicesToDelete.has(index))

          // Clear the marked strokes set
          strokesMarkedForDeletionRef.current.clear()
          onEraserMarksChange?.(new Set())

          // Notify parent with updated data
          const data = JSON.stringify(pathsRef.current)
          onUpdate?.(data)

          // Clear current path for eraser
          currentPathRef.current = []
        }

        // Hide eraser cursor and do final redraw when lifting eraser
        hideEraserCursor()
        updateEraserCursor(false)
        // Cancel any pending eraser redraw and do final redraw immediately
        if (eraserRedrawRafRef.current !== null) {
          cancelAnimationFrame(eraserRedrawRafRef.current)
          eraserRedrawRafRef.current = null
        }
        redrawCanvas()
        return
      }

      if (currentPathRef.current.length > 0 && mode !== 'view') {
        // Calculate stroke telemetry for analysis
        const points = currentPathRef.current
        const pointCount = points.length

        // Calculate total stroke length (sum of distances between consecutive points)
        let totalLength = 0
        for (let i = 1; i < points.length; i++) {
          const dx = points[i].x - points[i-1].x
          const dy = points[i].y - points[i-1].y
          totalLength += Math.sqrt(dx * dx + dy * dy)
        }

        // Calculate stroke duration using tracked start time
        const strokeEndTime = Date.now()
        const durationMs = strokeEndTime - strokeStartTimeRef.current

        const lengthPerPoint = pointCount > 1 ? totalLength / (pointCount - 1) : 0
        const durationPerPoint = pointCount > 1 ? durationMs / (pointCount - 1) : 0

        // Section anchor: picked at pointerdown from live element positions
        // (strokeAnchorRef). The fallback (no anchor recorded) uses the first
        // point against the cached headingPositions, as before.
        // 'paper-top' is the always-present sentinel injected by the
        // heading-section-ids rehype plugin at the top of the markdown tree.
        // Falling back to it (rather than 'unknown') means even strokes drawn
        // above the first real heading have a valid DOM anchor.
        const anchor = strokeAnchorRef.current
        strokeAnchorRef.current = null
        const sectionId =
          anchor?.sectionId ?? (determineSectionFromY(currentPathRef.current[0].y, headingPositions) || 'paper-top')
        // Live-measure the section's current paper-top against the canvas's
        // own coord origin (the wrapper element that contains the canvas, which
        // sits at paper's padding edge — `position: absolute; inset: 0`).
        //
        // Three things had to be right for this to align with the canvas:
        //   1. Width-based scale (paperRect.width / offsetWidth). offsetHeight
        //      is integer-rounded by the browser, so paperRect.height /
        //      offsetHeight can drift to e.g. 1.000057 even at no transform.
        //   2. Wrapper rect as origin (NOT paperRect.top + border-top * scale).
        //      The browser rounds border rendering at the device-pixel grid,
        //      so the multiplied value drifts from the actual padding-edge
        //      screen position at heavy zoom.
        //   3. Live-measure rather than trust the debounced headingPositions
        //      cache, which can be stale at draw-commit time.
        // (implemented in measureSectionOffsetY, shared with selection moves)
        const sectionOffsetY =
          measureSectionOffsetY(sectionId, (canvasRef.current?.offsetParent as HTMLElement | null) ?? null) ??
          anchor?.paperTop ??
          headingPositions.find(h => h.sectionId === sectionId)?.offsetY ?? 0
        // Points were captured in the pointerdown layout; bring them into the
        // commit layout and undo any anchor move during the stroke (plugin
        // iframe growing above the anchor, scroll). Unchanged when nothing
        // moved. See rebaseStrokePoints.
        if (anchor) {
          currentPathRef.current = rebaseStrokePoints(
            currentPathRef.current,
            pointsAreRaw ? anchor.shifts : null,
            anchor.lastShift,
            anchor.paperTop !== null ? sectionOffsetY - anchor.paperTop : 0,
          )
        }

        // Telemetry: sample every Nth stroke
        telemetryStrokeCountRef.current++
        if (onTelemetry && telemetryStrokeCountRef.current % TELEMETRY_SAMPLE_RATE === 0) {
          onTelemetry({
            timestamp: strokeEndTime,
            pointCount,
            totalLengthPx: totalLength,
            durationMs,
            lengthPerPoint,
            durationPerPoint,
            sectionId,
            mode: currentModeRef.current
          })
        }

        // Remember this stroke for joinsStrokeGroup (paper coords, commit layout).
        if (anchor?.el) {
          let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
          for (const pt of currentPathRef.current) {
            if (pt.x < left) left = pt.x
            if (pt.x > right) right = pt.x
            if (pt.y < top) top = pt.y
            if (pt.y > bottom) bottom = pt.y
          }
          const prev = anchor.grouped ? lastStrokeRef.current : null
          lastStrokeRef.current = {
            endAt: strokeEndTime, left, right, top, bottom,
            groupTop: prev ? Math.min(prev.groupTop, top) : top,
            groupBottom: prev ? Math.max(prev.groupBottom, bottom) : bottom,
            sectionId, el: anchor.el, group: anchor.group, groupStart: anchor.groupStart,
          }
        } else {
          lastStrokeRef.current = null
        }

        // Compute average position for stroke grouping and quick section lookups
        let avgX = 0, avgY = 0
        for (const pt of currentPathRef.current) {
          avgX += pt.x
          avgY += pt.y
        }
        avgX /= pointCount
        avgY /= pointCount

        // Save the path with all original points and pressure data intact
        const strokeId = safeRandomUUID()
        if (anchor) recordStrokeGroup(strokeId, anchor.group, anchor.groupStart)
        pathsRef.current.push({
          id: strokeId,
          points: currentPathRef.current,
          mode: currentModeRef.current,
          color: strokeColor,
          width: strokeWidth,
          sectionId,
          sectionOffsetY,
          avgX,
          avgY,
          ...(highlighter ? { tool: 'highlighter' as const } : {}),
        })

        currentPathRef.current = []

        // Discard snapshot and do clean render of all committed strokes
        snapshotCanvasRef.current = null
        redrawCanvas()

        // Notify parent with debouncing handled at parent level
        const data = JSON.stringify(pathsRef.current)
        onUpdate?.(data)
      }
    }, [mode, strokeColor, strokeWidth, highlighter, onUpdate, onPenStateChange, onTelemetry, headingPositions, redrawCanvas, updateEraserCursor, hideEraserCursor, onEraserMarksChange, clearHoldTimer, cancelPointErasePreview, onPointErasePreview, endForwarded])

    const handlePointerCancel = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
      if (endForwarded(e)) return
      // A cancelled pen stroke (the browser/OS took the pointer, e.g. iPadOS
      // when fingers land) is real ink: commit it like a pointer-up. It used
      // to stay painted on this canvas without being saved, so undo removed
      // the stroke before it and the "last" one looked stuck.
      if (isDrawingRef.current && e.pointerType === 'pen' && currentModeRef.current === 'draw') {
        stopDrawing(e)
        return
      }

      // Clean up when pointer is cancelled
      activePointersRef.current.delete(e.pointerId)
      activeTouchPointersRef.current.delete(e.pointerId)

      // Chrome fix: Release pointer capture if we captured it
      const canvas = canvasRef.current
      if (canvas && e.pointerType === 'pen') {
        try {
          canvas.releasePointerCapture(e.pointerId)
        } catch (err) {
          // Ignore errors if pointer wasn't captured
        }
      }

      if (isDrawingRef.current) {
        isDrawingRef.current = false
        currentPathRef.current = []
        snapshotCanvasRef.current = null
        // Wipe the in-progress ink; nothing of it is saved.
        redrawCanvas()
      }
      lassoFiredRef.current = false

      // A cancelled point-erase gesture (e.g. the browser took over for a
      // scroll) is undone: nothing was saved yet, so restoring is enough.
      if (pointEraseStartRef.current) {
        cancelPointErasePreview()
        pathsRef.current = pointEraseStartRef.current
        pointEraseStartRef.current = null
        pointEraseLastRef.current = null
        pointEraseChangedRef.current = false
        onPointErasePreview?.(null)
        hideEraserCursor()
        redrawCanvas()
      }
    }, [cancelPointErasePreview, onPointErasePreview, hideEraserCursor, redrawCanvas, stopDrawing, endForwarded])

    // Expose methods
    useImperativeHandle(ref, () => {
      return {
        clear: () => {
          pathsRef.current = []
          redrawCanvas()
          onUpdate?.(JSON.stringify([]))
        },
        exportData: () => {
          return JSON.stringify(pathsRef.current)
        }
      }
    })

    // Handle pointer enter to detect eraser hover
    const handlePointerEnter = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
      const isStylusInput = e.pointerType === 'pen'
      const isEraserButton = isStylusInput && (e.buttons & 32) !== 0
      if (isEraserButton) {
        updateEraserCursor(true)
      }
    }, [updateEraserCursor])

    // Cleanup RAF on unmount. We intentionally read the *current* RAF id at
    // cleanup time (not a captured one) — the ref holds whatever frame is
    // outstanding when the component unmounts, which is what we want to
    // cancel. ESLint's "ref may have changed" warning is meant for DOM-node
    // refs, not transient handles like this.
    useEffect(() => {
      return () => {
        if (eraserRedrawRafRef.current !== null) {
          cancelAnimationFrame(eraserRedrawRafRef.current)
        }
        if (pointErasePreviewRafRef.current !== null) {
          cancelAnimationFrame(pointErasePreviewRafRef.current)
        }
        if (drawRafRef.current !== null) {
          // eslint-disable-next-line react-hooks/exhaustive-deps -- Intentional: drawRafRef holds the live RAF id, not a DOM node; reading it at cleanup time is correct.
          cancelAnimationFrame(drawRafRef.current)
        }
      }
    }, [])

    return (
      <>
        <canvas
          ref={canvasRef}
          onPointerDown={startDrawing}
          onPointerMove={draw}
          onPointerUp={stopDrawing}
          onPointerLeave={stopDrawing}
          onPointerCancel={handlePointerCancel}
          onPointerEnter={handlePointerEnter}
          className={`annotation-canvas ${shouldFadeIn ? 'annotation-fade-in' : ''} ${mode === 'erase' ? 'eraser-cursor-hidden' : ''}`}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            // Width determined by left:0 + right:0; height from prop
            height: `${height}px`,
            // CRITICAL: When pen is actively drawing, use 'none' to prevent scroll
            // When pen is not drawing, use 'auto' to allow finger scrolling
            touchAction: isPenDrawing ? 'none' : 'auto',
            cursor: mode === 'erase' ? 'none' : (mode === 'draw' ? 'crosshair' : 'default'),
            // Capture events in draw/erase mode OR stylus mode (to prevent selection).
            pointerEvents: (mode !== 'view' || stylusModeActive) ? 'auto' : 'none'
          }}
        />
        {/* Eraser cursor element - positioned via direct DOM manipulation.
            Sized in paper px, so it scales with zoom like the strokes. The
            point eraser's circle is exactly its cut radius: ink ends at the
            ring (see splitStrokeAtCircle). */}
        <div
          ref={eraserCursorRef}
          className="eraser-cursor"
          data-eraser-variant={eraserVariant}
          style={{
            position: 'absolute',
            display: 'none',
            boxSizing: 'border-box',
            width: isPointEraser ? `${POINT_ERASER_RADIUS * 2}px` : '20px',
            height: isPointEraser ? `${POINT_ERASER_RADIUS * 2}px` : '20px',
            borderRadius: '50%',
            backgroundColor: isPointEraser ? 'rgba(255, 255, 255, 0.5)' : 'rgba(136, 136, 136, 0.8)',
            border: isPointEraser ? '1.5px solid rgba(102, 102, 102, 0.9)' : '2px solid rgba(102, 102, 102, 0.8)',
            pointerEvents: 'none',
            transform: 'translate(-50%, -50%)',
            zIndex: 1000
          }}
        />
      </>
    )
  }
)

SimpleCanvas.displayName = 'SimpleCanvas'
