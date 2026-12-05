'use client'

import {
  createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState,
  type HTMLAttributes, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent, type ReactNode,
} from 'react'
import {
  AlignCenter, AlignLeft, AlignRight, PanelTop, Table2, TableCellsMerge, TableCellsSplit, Trash2,
} from 'lucide-react'
import {
  cellAt, cellCovering, cellDisplayText, deleteColumn, deleteRow, findTable, insertColumn, insertRow, layout,
  mergeCells, mergeRect, setCellText, setCellsAlign, setColumnAlign, setColumnWidths, setHeader, splitCell, writeTable,
  type Align, type PlacedCell, type TableModel,
} from '@/lib/table-source'
import { InsertRowAbove, InsertRowBelow, InsertColumnLeft, InsertColumnRight } from './table-icons'
import type { SourceRewrite } from './question-gizmo'
import { TextareaSelectionToolbar } from '@/components/dashboard/selection-format-toolbar'

/** Source position of a cell: row in the model, index within the row's cells. */
interface Pos { row: number; index: number }

const samePos = (a: Pos | null | undefined, b: Pos | null | undefined) => !!a && !!b && a.row === b.row && a.index === b.index

interface CellApi {
  table: HTMLTableElement | null
  /** DOM (tr.rowIndex, td.cellIndex) → model position, or null (no such cell in the source). */
  toPos: (domRow: number, cellIndex: number) => Pos | null
  editing: Pos | null
  isSelected: (pos: Pos) => boolean
  draft: string
  /** Select the whole text when the textarea opens (Tab), else caret at the end (click). */
  selectAll: boolean
  setDraft: (text: string) => void
  onCellMouseDown: (e: ReactMouseEvent, pos: Pos) => void
  onCellMouseEnter: (e: ReactMouseEvent, pos: Pos) => void
  onKeyDown: (e: ReactKeyboardEvent<HTMLTextAreaElement>, pos: Pos) => void
  onBlur: (e: React.FocusEvent<HTMLTextAreaElement>, pos: Pos) => void
}

const CellContext = createContext<CellApi | null>(null)

/**
 * `td` / `th` in the editor preview. Inside an editable table (TableGizmo) it
 * reports clicks with its source position and swaps its content for a textarea
 * while it is the cell being edited. Its position comes from the DOM
 * (tr.rowIndex, td.cellIndex), read after mount: the rendered table and the
 * source agree on rows and cell order unless the preview is stale (then the
 * lookups find nothing or another cell of the same table; the next render fixes it).
 * Outside an editable table it renders the plain element.
 */
export function EditableCell({ tag, children, ...props }: HTMLAttributes<HTMLTableCellElement> & { tag: 'td' | 'th'; children?: ReactNode }) {
  const api = useContext(CellContext)
  const ref = useRef<HTMLTableCellElement>(null)
  const [dom, setDom] = useState<[number, number] | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !api) return
    // A table nested in a cell has no gizmo of its own; its cells are not ours.
    const own = el.closest('table') === api.table
    const tr = el.parentElement as HTMLTableRowElement | null
    const next: [number, number] | null = own && tr ? [tr.rowIndex, el.cellIndex] : null
    // DOM-derived, stored only when it changed: converges after one extra render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (next?.[0] !== dom?.[0] || next?.[1] !== dom?.[1]) setDom(next)
  }, [api, dom])

  const Tag = tag
  const pos = api && dom ? api.toPos(dom[0], dom[1]) : null
  if (!api || !pos) return <Tag {...props} ref={ref}>{children}</Tag>

  const editing = samePos(api.editing, pos)
  const selected = api.isSelected(pos)
  const className = [
    props.className,
    'cursor-text',
    editing ? 'outline-2 -outline-offset-2 outline-primary' : '',
    selected && !editing ? 'bg-primary/15' : '',
  ].filter(Boolean).join(' ')

  return (
    <Tag
      {...props}
      ref={ref}
      className={className}
      data-table-cell=""
      onMouseDown={(e) => api.onCellMouseDown(e, pos)}
      onMouseEnter={(e) => api.onCellMouseEnter(e, pos)}
    >
      {editing ? <CellTextarea api={api} pos={pos} /> : children}
    </Tag>
  )
}

function CellTextarea({ api, pos }: { api: CellApi; pos: Pos }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    if (api.selectAll) el.select()
    else el.setSelectionRange(el.value.length, el.value.length)
    // Only on open: later renders must not move the caret.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [api.draft])
  return (
    <>
    <textarea
      ref={ref}
      value={api.draft}
      rows={1}
      cols={1}
      // w-0 + min-w-full: the textarea adds no width of its own to the column
      // (raw markdown is usually longer than the rendered text), it fills the
      // cell as rendered and wraps.
      aria-label="Cell text (markdown)"
      onChange={(e) => api.setDraft(e.target.value)}
      onKeyDown={(e) => api.onKeyDown(e, pos)}
      onBlur={(e) => api.onBlur(e, pos)}
      className="block w-0 min-w-full [text-align:inherit] resize-none overflow-hidden border-0 bg-transparent p-0 font-mono text-[0.9em] leading-snug text-foreground outline-none"
    />
    {/* Bold/italic/text color for the selected cell text; edits the draft. */}
    <TextareaSelectionToolbar textarea={ref} value={api.draft} onChange={api.setDraft} />
    </>
  )
}

interface TableGizmoProps extends HTMLAttributes<HTMLTableElement> {
  /** 1-based source line of the table (data-source-line-start). */
  line: number
  rewrite: SourceRewrite
  getSource: () => string
  children?: ReactNode
}

type RunResult = { content: string | null; active?: Pos | null; select?: boolean }

/**
 * Editor-only table editing (dashboard preview, never for students): click a
 * cell to edit its markdown in place, Tab / Shift+Tab move between cells (Tab
 * in the last cell adds a row), drag or Shift+click to select several cells.
 * While a cell is active a bar above the table inserts/deletes rows and
 * columns, aligns the column, toggles the header row, merges/splits cells, and
 * the column borders can be dragged. Every write goes through
 * lib/table-source.ts: leaving a cell rewrites only that cell's text; the
 * other operations rewrite the table, as a pipe table when possible and as an
 * HTML <table> when merges or widths need it.
 *
 * Reads the current source through getSource(); a rewrite that finds no table
 * on `line` (stale preview) does nothing.
 */
export function TableGizmo({ line, rewrite, getSource, children, ...tableProps }: TableGizmoProps) {
  const wrapperRef = useRef<HTMLDivElement>(null)
  const [tableEl, setTableEl] = useState<HTMLTableElement | null>(null)
  const [active, setActive] = useState<Pos | null>(null)
  const [selEnd, setSelEnd] = useState<Pos | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [original, setOriginal] = useState('')
  const [converted, setConverted] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [selectAll, setSelectAll] = useState(false)
  // Mirrors of state for event handlers that run between renders.
  const activeRef = useRef<Pos | null>(null)
  const editingRef = useRef(false)
  useEffect(() => {
    activeRef.current = active
    editingRef.current = editing
  })

  const source = getSource()
  const model = findTable(source, line)
  // A pipe table without a header row renders an empty header row first.
  const rowOffset = model && model.kind === 'markdown' && !model.header ? 1 : 0

  const toPos = useCallback((domRow: number, cellIndex: number): Pos | null => {
    const row = domRow - rowOffset
    return model?.rows[row]?.[cellIndex] ? { row, index: cellIndex } : null
  }, [model, rowOffset])

  // Selection rectangle on the grid (grown to whole cells), when more than one cell.
  const anchorCell = model && active ? cellAt(model, active.row, active.index) : null
  const endCell = model && selEnd ? cellAt(model, selEnd.row, selEnd.index) : null
  const rect = model && anchorCell && endCell && !samePos(active, selEnd)
    ? mergeRect(model, anchorCell.r, anchorCell.c, endCell.r, endCell.c)
    : null

  const isSelected = useCallback((pos: Pos) => {
    if (!model || !rect) return false
    const x = cellAt(model, pos.row, pos.index)
    return !!x && x.r >= rect[0] && x.r <= rect[2] && x.c >= rect[1] && x.c <= rect[3]
  }, [model, rect])

  /** Apply the draft of the cell being edited to `content`. */
  const withDraft = useCallback((content: string): string => {
    const pos = activeRef.current
    if (!pos || !editingRef.current || draft === original) return content
    return setCellText(content, line, pos.row, pos.index, draft) ?? content
  }, [draft, original, line])

  /** Open `pos` for editing, its text read from `content`. */
  const openCell = useCallback((pos: Pos | null, content: string, select = false) => {
    const m = findTable(content, line)
    const cell = pos && m?.rows[pos.row]?.[pos.index]
    if (!pos || !m || !cell) {
      setActive(null); setSelEnd(null); setEditing(false)
      activeRef.current = null; editingRef.current = false
      return
    }
    const text = cellDisplayText(m, cell)
    setActive(pos); setSelEnd(pos); setEditing(true); setDraft(text); setOriginal(text); setSelectAll(select)
    activeRef.current = pos; editingRef.current = true
  }, [line])

  /**
   * Run one rewrite (draft commit + operation in a single write, so the
   * second never runs on content the editor has not seen yet), then move the
   * active cell. `active: undefined` keeps the current one.
   */
  const run = useCallback((fn: (content: string) => RunResult) => {
    let result: RunResult = { content: null }
    let base = ''
    rewrite((c) => {
      base = c
      result = fn(c)
      return result.content
    })
    if (result.active !== undefined) openCell(result.active, result.content ?? base, result.select)
  }, [rewrite, openCell])

  const close = useCallback(() => {
    run((c) => {
      const next = withDraft(c)
      return { content: next === c ? null : next, active: null }
    })
  }, [run, withDraft])

  /** Apply a structural operation on the active cell; keep editing the cell now at grid slot `slot`. */
  const applyOp = useCallback((
    op: (m: TableModel, cell: PlacedCell) => TableModel | null,
    slot: (cell: PlacedCell, before: TableModel, after: TableModel) => [number, number],
    refusal?: string,
  ) => {
    const pos = activeRef.current
    if (!pos) return
    run((c) => {
      const base = withDraft(c)
      const m = findTable(base, line)
      const cell = m && cellAt(m, pos.row, pos.index)
      const next = m && cell ? op(m, cell) : null
      if (!m || !cell || !next) {
        if (refusal) setNotice(refusal)
        return { content: base === c ? null : base }
      }
      if (m.kind === 'markdown' && next.kind === 'html') setConverted(true)
      setNotice(null)
      const out = writeTable(base, next)
      const after = findTable(out, line)
      const [r, col] = slot(cell, m, next)
      const target = after && cellCovering(after, Math.min(r, after.rows.length - 1), col)
      return { content: out, active: target ? { row: target.r, index: target.index } : null }
    })
  }, [run, withDraft, line])

  const move = useCallback((dir: 1 | -1) => {
    const pos = activeRef.current
    if (!pos) return
    run((c) => {
      const base = withDraft(c)
      const m = findTable(base, line)
      if (!m) return { content: base === c ? null : base, active: null }
      const order = m.rows.flatMap((row, r) => row.map((_, index) => ({ row: r, index })))
      const i = order.findIndex((p) => samePos(p, pos))
      if (dir === 1 && i === order.length - 1) {
        // Tab in the last cell: new row below, like Word.
        const last = cellAt(m, pos.row, pos.index)!
        const out = writeTable(base, insertRow(m, last, 'below'))
        return { content: out, active: { row: m.rows.length, index: 0 }, select: true }
      }
      const next = order[Math.max(0, i + dir)] ?? pos
      return { content: base === c ? null : base, active: next, select: true }
    })
  }, [run, withDraft, line])

  /**
   * Mouse-down on a cell only records where the press started; what it means
   * is decided later, so a text selection inside a rendered cell (for the
   * selection format toolbar) is not swallowed by opening the cell:
   * - mouse-up in the same cell without selected text: open the cell (a click);
   * - mouse-up in the same cell with selected text: leave the selection alone;
   * - entering another cell while the button is down: cell range selection.
   */
  const pressed = useRef<{ pos: Pos; cells: boolean; last: Pos } | null>(null)
  const [cellDrag, setCellDrag] = useState(false)

  const onCellMouseDown = useCallback((e: ReactMouseEvent, pos: Pos) => {
    if (e.button !== 0) return
    if (editingRef.current && samePos(activeRef.current, pos) && (e.target as HTMLElement).tagName === 'TEXTAREA') return
    setNotice(null)
    if (e.shiftKey && activeRef.current) {
      e.preventDefault()
      run((c) => {
        const next = withDraft(c)
        return { content: next === c ? null : next }
      })
      setEditing(false)
      editingRef.current = false
      setSelEnd(pos)
      return
    }
    // The cell being edited keeps its textarea; elsewhere the native text
    // selection may start (no preventDefault).
    if (samePos(activeRef.current, pos) && editingRef.current) {
      e.preventDefault()
      return
    }
    pressed.current = { pos, cells: false, last: pos }
  }, [run, withDraft])

  const onCellMouseEnter = useCallback((e: ReactMouseEvent, pos: Pos) => {
    const p = pressed.current
    if (!p || !(e.buttons & 1)) return
    if (!p.cells) {
      if (samePos(pos, p.pos)) return
      // Left the start cell: a cell range, not a text selection.
      p.cells = true
      setCellDrag(true)
      window.getSelection()?.removeAllRanges()
      run((c) => {
        const next = withDraft(c)
        return { content: next === c ? null : next, active: p.pos }
      })
      setEditing(false)
      editingRef.current = false
    }
    p.last = pos
    setSelEnd(pos)
  }, [run, withDraft])

  useEffect(() => {
    const up = () => {
      const p = pressed.current
      pressed.current = null
      setCellDrag(false)
      if (!p) return
      if (p.cells) {
        // Back in the start cell: edit it, as a click would.
        if (samePos(p.last, p.pos)) run(() => ({ content: null, active: p.pos }))
        return
      }
      const sel = window.getSelection()
      if (sel && !sel.isCollapsed && sel.toString().trim() !== '') return
      run((c) => {
        const next = withDraft(c)
        return { content: next === c ? null : next, active: p.pos }
      })
    }
    window.addEventListener('mouseup', up)
    return () => window.removeEventListener('mouseup', up)
  }, [run, withDraft])

  const onKeyDown = useCallback((e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault()
      move(e.shiftKey ? -1 : 1)
    } else if (e.key === 'Escape') {
      // Only closes the cell (the page editor would also leave fullscreen).
      e.preventDefault()
      e.stopPropagation()
      openCell(null, '')
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      // Save shortcut while typing in a cell: the page editor (page-editor.tsx,
      // a document keydown listener) saves its content state, which only sees
      // the draft after a re-render. So hold the key back (stopPropagation
      // stops it at React's root, before document), commit the draft, and
      // send the shortcut again 100 ms later.
      e.preventDefault()
      e.stopPropagation()
      run((c) => {
        const next = withDraft(c)
        return { content: next === c ? null : next }
      })
      setOriginal(draft)
      const init = { key: 's', ctrlKey: e.ctrlKey, metaKey: e.metaKey, bubbles: true }
      setTimeout(() => document.dispatchEvent(new KeyboardEvent('keydown', init)), 100)
    }
  }, [move, openCell, run, withDraft, draft])

  const onBlur = useCallback((e: React.FocusEvent<HTMLTextAreaElement>, pos: Pos) => {
    // Ignore the blur of a cell that is no longer the active one (it was
    // committed by the move), and focus moving within the gizmo.
    if (!samePos(activeRef.current, pos) || !editingRef.current) return
    if (e.relatedTarget && wrapperRef.current?.contains(e.relatedTarget as Node)) return
    close()
  }, [close])

  // Links in cells would navigate away from the editor.
  const onClickCapture = (e: ReactMouseEvent) => {
    if ((e.target as HTMLElement).closest('[data-table-cell] a')) e.preventDefault()
  }

  const api: CellApi | null = model ? {
    table: tableEl,
    toPos,
    editing: editing ? active : null,
    isSelected,
    draft,
    selectAll,
    setDraft,
    onCellMouseDown,
    onCellMouseEnter,
    onKeyDown,
    onBlur,
  } : null

  const showBar = !!model && !!active && !!anchorCell

  return (
    <div ref={wrapperRef} className={`group/table relative ${cellDrag ? 'select-none' : ''}`} data-table-gizmo="" data-interactive="" onClickCapture={onClickCapture}>
      {showBar && (
        <TableBar
          model={model!}
          cell={anchorCell!}
          rect={rect}
          converted={converted}
          notice={notice}
          applyOp={applyOp}
        />
      )}
      <CellContext.Provider value={api}>
        <table ref={setTableEl} {...tableProps}>{children}</table>
      </CellContext.Provider>
      {/* Column resize handles: on every editable table, also before a cell
          was clicked (visible on hover). A resize without an active cell
          targets the first cell, so the bar opens there afterwards. */}
      {!!model && tableEl && (
        <ColumnResizer
          table={tableEl}
          model={model}
          rowOffset={rowOffset}
          onResize={(widths, tableWidth) => {
            // With a cell open: commit its draft in the same write and keep it open.
            if (activeRef.current) {
              applyOp(
                (m) => setColumnWidths(m, widths, tableWidth),
                (cell) => [cell.r, cell.c],
              )
              return
            }
            // Otherwise only the widths change; no cell opens.
            run((c) => {
              const m = findTable(c, line)
              const next = m && setColumnWidths(m, widths, tableWidth)
              if (!m || !next) return { content: null }
              if (m.kind === 'markdown' && next.kind === 'html') setConverted(true)
              return { content: writeTable(c, next) }
            })
          }}
        />
      )}
    </div>
  )
}

// Buttons must not take focus: the cell's textarea keeps it, so its draft is
// committed together with the operation (one rewrite) instead of on blur.
const keepFocus = (e: ReactMouseEvent) => e.preventDefault()

function BarButton({ label, onClick, disabled, active, children, title }: {
  label: string
  onClick: () => void
  disabled?: boolean
  active?: boolean
  children: ReactNode
  title?: string
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={title ?? label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={keepFocus}
      onClick={onClick}
      className={`${btn} ${active ? pressed : ''}`}
    >
      {children}
    </button>
  )
}

const btn = 'inline-flex h-6 min-w-6 items-center justify-center gap-1 rounded px-1 text-xs hover:bg-accent disabled:pointer-events-none disabled:opacity-40'
const pressed = 'bg-primary/15 text-primary'

function TableBar({ model, cell, rect, converted, notice, applyOp }: {
  model: TableModel
  cell: PlacedCell
  rect: [number, number, number, number] | null
  converted: boolean
  notice: string | null
  applyOp: (
    op: (m: TableModel, cell: PlacedCell) => TableModel | null,
    slot: (cell: PlacedCell, before: TableModel, after: TableModel) => [number, number],
    refusal?: string,
  ) => void
}) {
  const { nRows, nCols } = layout(model)
  const merged = cell.rowspan > 1 || cell.colspan > 1
  const crossesHeader = !!rect && model.header && rect[0] === 0 && rect[2] > 0
  const headerBlocked = !model.header && layout(model).cells.some((x) => x.r === 0 && x.rowspan > 1)
  const align: Align = cell.align
  const sep = <span className="mx-0.5 h-4 w-px bg-border" />

  return (
    <div
      className="not-prose absolute bottom-full left-0 z-20 mb-1 flex flex-wrap items-center gap-0.5 rounded-md border border-border bg-background px-1.5 py-0.5 font-sans text-xs! text-muted-foreground shadow-sm"
      data-table-bar=""
      onMouseDown={keepFocus}
    >
      <Table2 className="mr-0.5 h-3.5 w-3.5 shrink-0" />
      <BarButton label="Insert row above" onClick={() => applyOp((m, x) => insertRow(m, x, 'above'), (x) => [x.r + 1, x.c])}>
        <InsertRowAbove className="h-[18px] w-[18px]" />
      </BarButton>
      <BarButton label="Insert row below" onClick={() => applyOp((m, x) => insertRow(m, x, 'below'), (x) => [x.r, x.c])}>
        <InsertRowBelow className="h-[18px] w-[18px]" />
      </BarButton>
      <BarButton label="Delete row" disabled={nRows <= cell.rowspan} onClick={() => applyOp(deleteRow, (x) => [x.r, x.c])}>
        <Trash2 className="h-3.5 w-3.5" /><span>Row</span>
      </BarButton>
      {sep}
      <BarButton label="Insert column left" onClick={() => applyOp((m, x) => insertColumn(m, x, 'left'), (x) => [x.r, x.c + 1])}>
        <InsertColumnLeft className="h-[18px] w-[18px]" />
      </BarButton>
      <BarButton label="Insert column right" onClick={() => applyOp((m, x) => insertColumn(m, x, 'right'), (x) => [x.r, x.c])}>
        <InsertColumnRight className="h-[18px] w-[18px]" />
      </BarButton>
      <BarButton label="Delete column" disabled={nCols <= cell.colspan} onClick={() => applyOp(deleteColumn, (x, _b, after) => [x.r, Math.min(x.c, layout(after).nCols - 1)])}>
        <Trash2 className="h-3.5 w-3.5" /><span>Column</span>
      </BarButton>
      {sep}
      {(['left', 'center', 'right'] as const).map((a) => {
        const Icon = a === 'left' ? AlignLeft : a === 'center' ? AlignCenter : AlignRight
        const on = align === a
        // Pipe tables align whole columns (all markdown can express); HTML
        // tables align the selected cells, or the active cell (Word's behavior).
        const perCell = model.kind === 'html'
        const what = perCell ? (rect ? 'cells' : 'cell') : 'column'
        return (
          <BarButton
            key={a}
            label={`Align ${what} ${a}`}
            title={on ? `Aligned ${a}. Click to reset.` : `Align ${what} ${a}`}
            active={on}
            onClick={() => applyOp(
              (m, x) => perCell
                ? setCellsAlign(m, rect ?? [x.r, x.c, x.r, x.c], on ? null : a)
                : setColumnAlign(m, x, on ? null : a),
              (x) => [x.r, x.c],
            )}
          >
            <Icon className="h-3.5 w-3.5" />
          </BarButton>
        )
      })}
      {sep}
      <BarButton
        label="Header row"
        title={headerBlocked ? 'A cell of the first row spans into the second: split it first.' : model.header ? 'Header row on. Click to turn off.' : 'Header row off. Click to turn on.'}
        active={model.header}
        disabled={headerBlocked}
        onClick={() => applyOp((m) => setHeader(m, !m.header), (x) => [x.r, x.c])}
      >
        <PanelTop className="h-3.5 w-3.5" /><span>Header</span>
      </BarButton>
      {sep}
      <BarButton
        label="Merge cells"
        title={!rect ? 'Select several cells first (drag, or Shift+click).' : crossesHeader ? 'The header row cannot be merged with the rows below.' : 'Merge the selected cells (converts to an HTML table)'}
        disabled={!rect || crossesHeader}
        onClick={() => rect && applyOp((m) => mergeCells(m, rect[0], rect[1], rect[2], rect[3]), () => [rect[0], rect[1]])}
      >
        <TableCellsMerge className="h-3.5 w-3.5" /><span>Merge</span>
      </BarButton>
      <BarButton label="Split cell" disabled={!merged || !!rect} onClick={() => applyOp(splitCell, (x) => [x.r, x.c])}>
        <TableCellsSplit className="h-3.5 w-3.5" /><span>Split</span>
      </BarButton>
      {model.kind === 'html' && (
        <span className="ml-1 text-amber-600 dark:text-amber-400" title="Merged cells and column widths need an HTML table. Cell text is still markdown.">
          {converted ? 'Converted to HTML table' : 'HTML table'}
        </span>
      )}
      {notice && <span className="ml-1 text-amber-600 dark:text-amber-400">{notice}</span>}
    </div>
  )
}

/**
 * Drag handles on every column border, the outer right one included. A border
 * sets the width of the column to its left; columns to its right keep their
 * width, so the table's width changes (Word's behavior); once the table fills
 * its container, the column to the right gives up the space instead. On drop every column
 * width is written as % of the table and the table width as % of its
 * container (measured from the rendered cells); a pipe table becomes HTML.
 */
function ColumnResizer({ table, model, rowOffset, onResize }: {
  table: HTMLTableElement
  model: TableModel
  rowOffset: number
  /** tableWidth: the table's width as % of its container (`80%`). */
  onResize: (widths: string[], tableWidth?: string) => void
}) {
  const [edges, setEdges] = useState<number[] | null>(null)
  const [box, setBox] = useState<{ top: number; height: number; left: number; width: number } | null>(null)
  const [drag, setDrag] = useState<{ index: number; startX: number; dx: number } | null>(null)

  const measure = useCallback(() => {
    const { cells, nCols } = layout(model)
    const t = table.getBoundingClientRect()
    const wrapper = table.parentElement!.getBoundingClientRect()
    // Right edge of each column, from a single-column cell that ends there.
    const rights: number[] = []
    for (let c = 0; c < nCols; c++) {
      const x = cells.find((cell) => cell.c + cell.colspan - 1 === c && cell.colspan === 1)
        ?? cells.find((cell) => cell.c + cell.colspan - 1 === c)
      const el = x ? table.rows[x.r + rowOffset]?.cells[x.index] : null
      if (!el) { setEdges(null); return }
      rights.push(el.getBoundingClientRect().right - t.left)
    }
    const nextBox = { top: t.top - wrapper.top, height: t.height, left: t.left - wrapper.left, width: t.width }
    // Only store real changes: this runs after every render.
    setEdges((prev) => (prev && prev.length === rights.length && prev.every((v, i) => v === rights[i]) ? prev : rights))
    setBox((prev) => (prev && JSON.stringify(prev) === JSON.stringify(nextBox) ? prev : nextBox))
  }, [table, model, rowOffset])

  // After every render (cell text changes column widths without resizing the
  // table) and on resize.
  useLayoutEffect(measure)
  useEffect(() => {
    const ro = new ResizeObserver(measure)
    ro.observe(table)
    return () => ro.disconnect()
  }, [measure, table])

  if (!edges || !box) return null
  const MIN = 24

  const onPointerDown = (index: number) => (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ index, startX: e.clientX, dx: 0 })
  }
  const last = edges.length - 1
  // The outer right border may move up to the container's right edge.
  const containerWidth = () => table.parentElement!.getBoundingClientRect().width - box.left
  // Word-like: a border sets the width of the column to its left; the columns
  // to its right keep their width and move, so the table grows or shrinks.
  // Limits: the column stays >= MIN, the table stays within its container.
  // Once the table fills its container, widening a column takes the space
  // from the column to its right (down to MIN); the outer border then stops.
  const colWidths = edges.map((x, i) => x - (i === 0 ? 0 : edges[i - 1]))
  const room = () => Math.max(0, containerWidth() - edges[last])
  const clampDx = (index: number, dx: number) => {
    const fromRight = index < last ? colWidths[index + 1] - MIN : 0
    return Math.max(MIN - colWidths[index], Math.min(room() + Math.max(0, fromRight), dx))
  }
  /** Column widths after moving border `index` by (clamped) `dx`. */
  const resized = (index: number, dx: number) => {
    const grow = dx > 0 ? Math.min(dx, room()) : dx
    return colWidths.map((w, i) => (i === index ? w + dx : i === index + 1 ? w - (dx - grow) : w))
  }
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag) return
    setDrag({ ...drag, dx: clampDx(drag.index, e.clientX - drag.startX) })
  }
  const onPointerUp = () => {
    if (!drag) return
    const { index, dx } = drag
    setDrag(null)
    if (Math.abs(dx) < 2) return
    const widths = resized(index, dx)
    const total = widths.reduce((a, b) => a + b, 0)
    const pct = (v: number, of: number) => `${Math.round((v / of) * 1000) / 10}%`
    // Column widths are % of the table, the table's width is % of its container.
    onResize(widths.map((w) => pct(w, total)), pct(total, containerWidth()))
  }

  return (
    <>
      {(drag ? resized(drag.index, drag.dx).reduce<number[]>((acc, w) => [...acc, (acc.at(-1) ?? 0) + w], []) : edges).map((at, i) => {
        return (
          <div
            key={i}
            role="separator"
            aria-orientation="vertical"
            aria-label={i === last ? 'Resize table' : `Resize column ${i + 1}`}
            title="Drag to set the width of the column to the left (converts to an HTML table)"
            onPointerDown={onPointerDown(i)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onMouseDown={(e) => e.preventDefault()}
            className="group absolute z-10 w-2 -translate-x-1/2 cursor-col-resize touch-none"
            style={{ top: box.top, height: box.height, left: box.left + at }}
            data-column-resizer=""
          >
            {/* Hovering the table hints every handle as a thin dashed line
                (not part of the table's own borders); the handle under the
                pointer and the one being dragged are solid. */}
            <div className={`mx-auto h-full w-0 border-l-2 ${drag?.index === i ? 'border-solid border-primary' : 'border-dashed border-transparent group-hover/table:border-primary/30 group-hover:border-solid group-hover:border-primary/60'}`} />
          </div>
        )
      })}
    </>
  )
}
