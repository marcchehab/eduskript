"use client"

/**
 * Sortable list for `<question type="order">` (quiz.tsx). The caller owns the
 * order (item ids in display order) and gets `onMove(from, to)` (display
 * positions) for every change.
 *
 * Ways to reorder:
 *   - Pointer drag (mouse anywhere on an item; touch and pen only on the grip
 *     handle, so a finger swipe over the text still scrolls the page). Pointer
 *     events, not HTML5 drag and drop (which does not fire on touch). The grip
 *     has `touch-action: none` and touchmove is cancelled while it is held.
 *     While dragging, the other items take their new places at once and the
 *     dragged item follows the pointer; the drop commits one onMove.
 *   - Keyboard: Space/Enter on an item picks it up, ArrowUp/ArrowDown move it,
 *     Space/Enter/Escape put it down. Alt+ArrowUp/Down moves without picking
 *     up. Moves are announced in a polite live region.
 *   - The up/down buttons on each item (not in the tab order; the keyboard
 *     path above covers keyboard users).
 *
 * Positions while dragging come from the item rects measured at drag start
 * (O(items) per pointer move), divided by the list's CSS scale (the paper's
 * --paper-scale transform on narrow screens). Known limits: no auto-scroll
 * when dragging past the edge of the viewport (the up/down buttons work for
 * long lists); items that change height during a drag keep their start size.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Check, GripVertical, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { moveItem } from '@/lib/order-question'

export interface OrderListItem {
  /** Item id (authored index); used as React key and data attribute. */
  id: number
  label: ReactNode
  /** Plain text, for announcements. */
  text: string
  /** Result mark: true = in order, false = has to move, undefined = no mark. */
  result?: boolean
}

interface Props {
  items: OrderListItem[]
  disabled: boolean
  onMove: (from: number, to: number) => void
  labelledBy?: string
  /** Printed blank worksheet: an empty box to write the position in, instead of the number. */
  printBlank?: boolean
}

// Pointer travel (px) that turns a press into a drag.
const DRAG_THRESHOLD = 5
// Vertical gap between items (Tailwind gap-2).
const GAP = 8

interface DragState {
  from: number
  pointerId: number
  startY: number
  /** Unscaled px the pointer moved. */
  dy: number
  moved: boolean
  /** Item tops/heights (unscaled, list-relative) at drag start, by position. */
  tops: number[]
  heights: number[]
  scale: number
}

/** Position the dragged item would take, from its current centre. */
function targetIndex(d: DragState): number {
  const center = d.tops[d.from] + d.heights[d.from] / 2 + d.dy
  let to = 0
  for (let p = 0; p < d.tops.length; p++) {
    if (p === d.from) continue
    if (d.tops[p] + d.heights[p] / 2 < center) to++
  }
  return to
}

export function OrderList({ items, disabled, onMove, labelledBy, printBlank }: Props) {
  const listRef = useRef<HTMLOListElement>(null)
  const itemRefs = useRef(new Map<number, HTMLLIElement>())
  const [drag, setDrag] = useState<DragState | null>(null)
  // Keyboard pick-up: id of the item being moved.
  const [grabbedState, setGrabbed] = useState<number | null>(null)
  const [announcement, setAnnouncement] = useState('')
  // A pick-up does not survive the list becoming disabled (checked/locked).
  const grabbed = disabled ? null : grabbedState

  const startDrag = (e: React.PointerEvent, position: number, fromHandle: boolean) => {
    if (disabled || e.button > 0) return
    // Touch/pen: only the grip starts a drag, so the text area scrolls.
    if (e.pointerType !== 'mouse' && !fromHandle) return
    const list = listRef.current
    if (!list) return
    const rect = list.getBoundingClientRect()
    const scale = list.offsetWidth > 0 ? rect.width / list.offsetWidth : 1
    const tops: number[] = []
    const heights: number[] = []
    items.forEach((item) => {
      const r = itemRefs.current.get(item.id)?.getBoundingClientRect()
      tops.push(r ? (r.top - rect.top) / scale : 0)
      heights.push(r ? r.height / scale : 0)
    })
    setDrag({ from: position, pointerId: e.pointerId, startY: e.clientY, dy: 0, moved: false, tops, heights, scale })
  }

  useEffect(() => {
    if (!drag) return
    const onMovePointer = (e: PointerEvent) => {
      if (e.pointerId !== drag.pointerId) return
      const dy = (e.clientY - drag.startY) / drag.scale
      const moved = drag.moved || Math.abs(e.clientY - drag.startY) > DRAG_THRESHOLD
      setDrag({ ...drag, dy, moved })
    }
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== drag.pointerId) return
      setDrag(null)
      if (!drag.moved) return
      const to = targetIndex({ ...drag, dy: (e.clientY - drag.startY) / drag.scale })
      if (to !== drag.from) onMove(drag.from, to)
    }
    const onCancel = () => setDrag(null)
    const onTouchMove = (e: TouchEvent) => { if (e.cancelable) e.preventDefault() }
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    window.addEventListener('pointermove', onMovePointer)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    return () => {
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('pointermove', onMovePointer)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
    }
  }, [drag, onMove])

  // Display order while dragging: the dragged item already in its new slot.
  const dragTo = drag?.moved ? targetIndex(drag) : null
  const shown = drag && dragTo != null ? moveItem(items.map((_, p) => p), drag.from, dragTo).map((p) => items[p]) : items

  // Offset that keeps the dragged item under the pointer: its start top + dy,
  // minus the top of the slot it is rendered in.
  let dragOffset = 0
  if (drag && dragTo != null) {
    const order = moveItem(items.map((_, p) => p), drag.from, dragTo)
    let slotTop = drag.tops[0] ?? 0
    for (let p = 0; p < dragTo; p++) slotTop += drag.heights[order[p]] + GAP
    dragOffset = drag.tops[drag.from] + drag.dy - slotTop
  }

  const announce = (id: number, to: number) => {
    const item = items.find((i) => i.id === id)
    setAnnouncement(`${item?.text ?? 'Item'}: position ${to + 1} of ${items.length}`)
  }

  const move = (position: number, to: number) => {
    if (disabled || to < 0 || to >= items.length || to === position) return
    const id = items[position].id
    onMove(position, to)
    announce(id, to)
    // Keep focus on the moved item after the re-render.
    requestAnimationFrame(() => itemRefs.current.get(id)?.focus())
  }

  const onKeyDown = (e: React.KeyboardEvent, position: number) => {
    if (disabled) return
    const id = items[position].id
    const delta = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    if (delta && (grabbed === id || e.altKey)) {
      e.preventDefault()
      move(position, position + delta)
      return
    }
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      if (grabbed === id) {
        setGrabbed(null)
        setAnnouncement(`${items[position].text}: dropped at position ${position + 1} of ${items.length}`)
      } else {
        setGrabbed(id)
        setAnnouncement(`${items[position].text}: picked up. Use the arrow keys to move, Space to drop.`)
      }
    } else if (e.key === 'Escape' && grabbed === id) {
      e.preventDefault()
      setGrabbed(null)
    }
  }

  return (
    <div>
      <ol
        ref={listRef}
        aria-labelledby={labelledBy}
        className="relative m-0! flex list-none flex-col gap-2 p-0!"
        data-order-list=""
      >
        {shown.map((item) => {
          const position = items.indexOf(item)
          const shownPosition = shown.indexOf(item)
          const isDragged = drag?.moved && drag.from === position
          return (
            <li
              key={item.id}
              ref={(el) => {
                if (el) itemRefs.current.set(item.id, el)
                else itemRefs.current.delete(item.id)
              }}
              data-order-item={item.id}
              tabIndex={disabled ? -1 : 0}
              aria-roledescription="sortable item"
              onPointerDown={(e) => startDrag(e, position, false)}
              onKeyDown={(e) => onKeyDown(e, position)}
              style={isDragged ? { transform: `translateY(${dragOffset}px)` } : undefined}
              className={cn(
                'm-0! flex items-start gap-2 rounded-lg border bg-card p-2 text-sm outline-none sm:p-3 sm:text-base',
                'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                !disabled && 'cursor-grab select-none hover:bg-accent/50',
                isDragged && 'relative z-10 cursor-grabbing shadow-lg',
                grabbed === item.id && 'border-primary bg-primary/5',
                item.result === true && 'border-green-600 dark:border-green-500 bg-green-500/10',
                item.result === false && 'border-red-600 dark:border-red-500 bg-red-500/10'
              )}
            >
              {!disabled && (
                <span
                  aria-hidden="true"
                  data-order-handle=""
                  onPointerDown={(e) => { e.stopPropagation(); startDrag(e, position, true) }}
                  className="-my-1 -ml-1 flex shrink-0 touch-none items-center self-stretch rounded px-1 text-muted-foreground"
                >
                  <GripVertical className="h-4 w-4" />
                </span>
              )}
              {printBlank ? (
                <span aria-hidden="true" className="mt-0.5 h-6 w-7 shrink-0 rounded border border-muted-foreground/60" />
              ) : (
                <span className="mt-px w-5 shrink-0 text-right tabular-nums text-muted-foreground">{shownPosition + 1}.</span>
              )}
              <div className="min-w-0 flex-1 wrap-break-word [&_.katex-display]:overflow-x-auto">{item.label}</div>
              {item.result === true && <Check className="mt-0.5 h-4 w-4 shrink-0 text-green-600 dark:text-green-400" aria-label="In order" />}
              {item.result === false && <X className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" aria-label="Out of place" />}
              {!disabled && (
                <span className="-my-0.5 flex shrink-0 flex-col">
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label="Move up"
                    title="Move up"
                    disabled={shownPosition === 0}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => move(position, position - 1)}
                    className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label="Move down"
                    title="Move down"
                    disabled={shownPosition === items.length - 1}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => move(position, position + 1)}
                    className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </span>
              )}
            </li>
          )
        })}
      </ol>
      <div className="sr-only" aria-live="polite">{announcement}</div>
    </div>
  )
}
