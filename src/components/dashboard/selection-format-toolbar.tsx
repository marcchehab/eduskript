'use client'

/**
 * Word-style mini toolbar that floats above a text selection in the page
 * editor: bold, italic, the ribbon's text colors and "No color".
 *
 * Three hosts, one look:
 * - `EditorSelectionToolbar`: the CodeMirror markdown editor (codemirror-editor.tsx).
 * - `PreviewSelectionToolbar`: the editable preview (markdown-renderer.client.tsx);
 *   DOM selection → source range through lib/preview-selection.ts.
 * - `TextareaSelectionToolbar`: a table cell being edited in the preview
 *   (table-gizmo.tsx), working on the cell's draft text.
 *
 * Every write goes through lib/text-color-source.ts (colors) and
 * markdown-format-commands.ts (bold/italic). The toolbar only appears when
 * canApplyTextColor accepts the selection; selections it refuses (across
 * blocks, inside code, components, raw HTML) get no toolbar. Mouse-down on the
 * toolbar is prevented, so the selection and focus stay where they are.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Ban, Bold, Italic } from 'lucide-react'
import type { EditorView } from '@codemirror/view'
import { TEXT_COLOR_SWATCHES } from '@/lib/color-palette'
import { applyTextColor, canApplyTextColor, safeInlineRange, selectionIsMathOnly, type SourceEdit } from '@/lib/text-color-source'
import { preloadKatex, resolvePreviewSelection } from '@/lib/preview-selection'
import { toggleInline } from './markdown-format-commands'

/**
 * Viewport position of the selection: horizontal center, top and bottom edge.
 * `math`: the selection lies in formulas only (bold/italic disabled).
 */
export interface ToolbarAnchor { x: number; top: number; bottom: number; math?: boolean }

export type FormatAction = { kind: 'color'; color: string | null } | { kind: 'bold' } | { kind: 'italic' }

const GAP = 6

export function SelectionFormatToolbar({ anchor, onAction }: { anchor: ToolbarAnchor; onAction: (a: FormatAction) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    let top = anchor.top - height - GAP
    if (top < 4) top = anchor.bottom + GAP
    const left = Math.min(Math.max(4, anchor.x - width / 2), window.innerWidth - width - 4)
    // Measured from the DOM, so set after layout.
    setPos({ left, top })
  }, [anchor.x, anchor.top, anchor.bottom])

  const button = 'flex items-center justify-center w-6 h-6 rounded hover:bg-accent [&>svg]:w-3.5 [&>svg]:h-3.5'
  return createPortal(
    <div
      ref={ref}
      role="toolbar"
      aria-label="Format selection"
      data-format-toolbar=""
      // Keep selection and focus; stop React propagation through the portal
      // (table cells and the preview react to mouse-down / click otherwise).
      onMouseDown={(e) => { e.preventDefault(); e.stopPropagation() }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="fixed z-[60] flex items-center gap-0.5 rounded-md border border-border bg-popover p-0.5 shadow-md"
      style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}
    >
      <button type="button" className={`${button} disabled:pointer-events-none disabled:opacity-40`} disabled={anchor.math} title={anchor.math ? 'Bold has no effect in formulas' : 'Bold'} aria-label="Bold" onClick={() => onAction({ kind: 'bold' })}><Bold /></button>
      <button type="button" className={`${button} disabled:pointer-events-none disabled:opacity-40`} disabled={anchor.math} title={anchor.math ? 'Italic has no effect in formulas' : 'Italic'} aria-label="Italic" onClick={() => onAction({ kind: 'italic' })}><Italic /></button>
      <span className="mx-0.5 h-4 w-px bg-border" />
      {TEXT_COLOR_SWATCHES.map(({ name, label, cssVar }) => (
        <button key={name} type="button" className={button} title={label} aria-label={`Text color ${label}`} onClick={() => onAction({ kind: 'color', color: name })}>
          <span className="block w-3.5 h-3.5 rounded-full" style={{ backgroundColor: `var(${cssVar})` }} />
        </button>
      ))}
      <button type="button" className={`${button} text-muted-foreground`} title="No color" aria-label="No color" onClick={() => onAction({ kind: 'color', color: null })}><Ban /></button>
    </div>,
    document.body,
  )
}

/** The edit for an action on [from, to) of `doc`, or null. */
export function formatEdit(doc: string, from: number, to: number, action: FormatAction): SourceEdit | null {
  if (action.kind === 'color') return applyTextColor(doc, from, to, action.color)
  const range = safeInlineRange(doc, from, to)
  if (!range) return null
  return toggleInline(doc, range.from, range.to, action.kind === 'bold' ? 'strong' : 'emphasis')
}

const applyEdit = (doc: string, e: SourceEdit) => doc.slice(0, e.changes.from) + e.changes.insert + doc.slice(e.changes.to)

const isInsideToolbar = (t: EventTarget | null) => t instanceof Element && !!t.closest('[data-format-toolbar]')

/**
 * Shared show/hide wiring: `measure()` returns the anchor for the current
 * selection or null. Runs after mouse-up and (debounced) after keyboard
 * selection; hides on mouse-down outside the toolbar, Escape and scrolling.
 */
function useSelectionAnchor(target: RefObject<HTMLElement | null>, measure: () => ToolbarAnchor | null) {
  const [anchor, setAnchor] = useState<ToolbarAnchor | null>(null)
  const measureRef = useRef(measure)
  useEffect(() => { measureRef.current = measure })
  const update = useCallback(() => setAnchor(measureRef.current()), [])

  useEffect(() => {
    const el = target.current
    if (!el) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const later = (ms: number) => { clearTimeout(timer); timer = setTimeout(update, ms) }
    const onUp = () => later(0)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setAnchor(null); return }
      later(250)
    }
    const onDown = (e: PointerEvent) => { if (!isInsideToolbar(e.target)) setAnchor(null) }
    // Like Word's mini toolbar: scrolling dismisses it (re-measuring would
    // re-parse the page on every scroll event).
    const onScroll = (e: Event) => { if (!isInsideToolbar(e.target)) setAnchor(null) }
    el.addEventListener('mouseup', onUp)
    el.addEventListener('keyup', onKey)
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      clearTimeout(timer)
      el.removeEventListener('mouseup', onUp)
      el.removeEventListener('keyup', onKey)
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [target, update])

  return { anchor, update, hide: useCallback(() => setAnchor(null), []) }
}

// ---------------------------------------------------------------------------
// CodeMirror

/**
 * Mini toolbar for the CodeMirror editor. `container` is the element the
 * editor view lives in (events bubble to it); `run` applies an action to the
 * editor's main selection (the editor's own ribbon helpers for bold/italic).
 */
export function EditorSelectionToolbar({ container, getView, run }: {
  container: RefObject<HTMLElement | null>
  getView: () => EditorView | null
  run: (action: FormatAction) => void
}) {
  const measure = useCallback((): ToolbarAnchor | null => {
    const view = getView()
    if (!view || !view.hasFocus) return null
    const { from, to, empty } = view.state.selection.main
    if (empty || !canApplyTextColor(view.state.doc.toString(), from, to)) return null
    const a = view.coordsAtPos(from, 1)
    const b = view.coordsAtPos(to, -1)
    if (!a || !b) return null
    const sameLine = Math.abs(a.top - b.top) < 2
    const math = selectionIsMathOnly(view.state.doc.toString(), from, to)
    return { x: sameLine ? (a.left + b.right) / 2 : a.left, top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom), math }
  }, [getView])
  const { anchor, update } = useSelectionAnchor(container, measure)
  if (!anchor) return null
  return <SelectionFormatToolbar anchor={anchor} onAction={(a) => { run(a); setTimeout(update, 0) }} />
}

// ---------------------------------------------------------------------------
// Editable preview

/**
 * Mini toolbar for the editable preview (editor only). Resolves the DOM
 * selection to a source range against the CURRENT source inside `rewrite`, so
 * a stale render writes nothing.
 */
export function PreviewSelectionToolbar({ root, getSource, rewrite }: {
  root: RefObject<HTMLElement | null>
  getSource: () => string
  rewrite: (fn: (content: string) => string | null) => void
}) {
  // KaTeX for mapping a selection inside a formula to part of its TeX.
  useEffect(() => preloadKatex(), [])
  const currentRange = () => {
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null
    const range = sel.getRangeAt(0)
    const el = root.current
    if (!el || !el.contains(range.startContainer) || !el.contains(range.endContainer)) return null
    return range
  }
  const measure = (): ToolbarAnchor | null => {
    const range = currentRange()
    if (!range) return null
    const source = getSource()
    const r = resolvePreviewSelection(range, source)
    if (!r || !canApplyTextColor(source, r.from, r.to)) return null
    const rect = range.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, top: rect.top, bottom: rect.bottom, math: selectionIsMathOnly(source, r.from, r.to) }
  }
  const { anchor, hide } = useSelectionAnchor(root, measure)
  if (!anchor) return null
  return (
    <SelectionFormatToolbar
      anchor={anchor}
      onAction={(action) => {
        const range = currentRange()
        if (!range) return hide()
        rewrite((content) => {
          const r = resolvePreviewSelection(range, content)
          const edit = r && formatEdit(content, r.from, r.to, action)
          return edit ? applyEdit(content, edit) : null
        })
        window.getSelection()?.removeAllRanges()
        hide()
      }}
    />
  )
}

// ---------------------------------------------------------------------------
// Textarea (table cell editing in the preview)

/** Mini toolbar for a textarea holding markdown (`value`); writes through `onChange`. */
export function TextareaSelectionToolbar({ textarea, value, onChange }: {
  textarea: RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: (next: string) => void
}) {
  const measure = (): ToolbarAnchor | null => {
    const el = textarea.current
    if (!el || document.activeElement !== el) return null
    const { selectionStart: s, selectionEnd: e } = el
    if (s === e || !canApplyTextColor(el.value, s, e)) return null
    const rect = el.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, top: rect.top, bottom: rect.bottom, math: selectionIsMathOnly(el.value, s, e) }
  }
  const { anchor, update } = useSelectionAnchor(textarea, measure)
  if (!anchor) return null
  return (
    <SelectionFormatToolbar
      anchor={anchor}
      onAction={(action) => {
        const el = textarea.current
        if (!el) return
        const edit = formatEdit(value, el.selectionStart, el.selectionEnd, action)
        if (!edit) return
        onChange(applyEdit(value, edit))
        requestAnimationFrame(() => {
          el.setSelectionRange(Math.min(edit.selection.anchor, edit.selection.head), Math.max(edit.selection.anchor, edit.selection.head))
          update()
        })
      }}
    />
  )
}
