/**
 * Source model + rewrites for the editor's table gizmo
 * (components/markdown/table-gizmo.tsx). Pure string functions, no DOM.
 *
 * A table is addressed by its 1-based source line (data-source-line-start on
 * the rendered <table>): either a GFM pipe table whose header row is on that
 * line, or an HTML `<table …>` whose opening tag starts on that line. Lines may
 * carry a blockquote/indent prefix (`> ` in callouts); it is kept on rewrite.
 *
 * Two kinds of edits:
 * 1. `setCellText` replaces only the text of one cell (the segment between two
 *    pipes, or the inner HTML of one <td>/<th>). Nothing else in the source moves.
 * 2. Structural operations (rows, columns, alignment, header, merge/split,
 *    widths) work on a `TableModel` and `writeTable` re-serializes the whole
 *    table. A pipe table stays a pipe table (padded again if the source was
 *    padded, else minimal `| a | b |`). When the model needs something pipe
 *    tables cannot express (merged cells, column widths, cell attributes,
 *    header cells outside the first row) it is written as an HTML <table>.
 *    That conversion is one way: splitting all merged cells does not turn the
 *    table back into a pipe table.
 *
 * Cell text is kept as SOURCE text (markdown/HTML as the author wrote it).
 * `cellDisplayText` / `cellSourceText` convert to and from what the author
 * edits in the preview: `\|` ↔ `|` (pipe tables only) and `<br>` ↔ newline.
 *
 * Known limits (string scan, not a parse):
 * - Pipe tables: a row ends at the first line without a `|`. GFM would still
 *   count such a line as a row; it is left outside the model (edits never
 *   touch it). Rows with more cells than the header lose the extra cells on a
 *   structural rewrite (GFM does not render them either). Outer pipes are
 *   always written, also when the source omitted them.
 * - HTML tables: nested tables and <tfoot> are not supported (findTable
 *   returns null, no gizmo). <caption> is kept. A structural rewrite
 *   normalizes the layout to one row per line and drops <col> attributes other
 *   than the width. Alignment is read from and written to the `align`
 *   attribute only (a `text-align` in a cell's style is left alone).
 *   A raw newline inside an HTML cell becomes `<br>` once that cell is edited.
 * - O(n) in content length per call; the grid operations are O(rows × cols).
 */

import { fencedRanges } from '@/lib/markdown-fences'

export type Align = 'left' | 'center' | 'right' | null

export interface TableCell {
  /** Source text: markdown (pipe cells, `|` escaped) or inner HTML. */
  text: string
  colspan: number
  rowspan: number
  align: Align
  /** HTML only: a <th> outside the header row (row headers). */
  th?: boolean
  /** HTML only: other attributes of the cell tag, verbatim (` class="x"`). */
  attrs?: string
  /** Absolute [start, end) of the cell's text in the content it was parsed from. */
  range?: [number, number]
}

export interface TableModel {
  kind: 'markdown' | 'html'
  /** Row 0 is the header row. Pipe tables without a header are written with an empty header row. */
  header: boolean
  /** Cells per row in source order; slots covered by a span have no cell. */
  rows: TableCell[][]
  /** Width per column (`30%`), null = auto. Only HTML tables carry widths. */
  widths: (string | null)[]
  /** Offset of the table's first character (after the line prefix). */
  start: number
  /** Offset after the table's last character. */
  end: number
  /** Prefix of every table line (blockquote markers, indentation). */
  prefix: string
  /** Pipe tables: columns were padded to equal width in the source. */
  padded: boolean
  /** HTML: attributes of the <table> tag, verbatim. */
  tableAttrs: string
  /** HTML: the whole <caption>…</caption>, verbatim. */
  caption: string | null
}

/** A cell with its grid position (top-left slot). */
export interface PlacedCell extends TableCell {
  r: number
  c: number
  /** Index within its source row. */
  index: number
}

// ---------------------------------------------------------------------------
// Lines and prefixes

const PREFIX_RE = /^[ \t]*(?:>[ \t]?)*/

function lineBounds(content: string, line: number): [number, number] | null {
  if (line < 1) return null
  let start = 0
  for (let l = 1; l < line; l++) {
    const nl = content.indexOf('\n', start)
    if (nl === -1) return null
    start = nl + 1
  }
  const nl = content.indexOf('\n', start)
  return [start, nl === -1 ? content.length : nl]
}

const inFence = (pos: number, fences: Array<[number, number]>) => fences.some(([s, e]) => pos >= s && pos <= e)

// ---------------------------------------------------------------------------
// Pipe tables

const DELIM_CELL = /^\s*(:?)-+(:?)\s*$/

/** Cell segments of a pipe-table row: absolute [start, end) between the pipes. */
function splitRow(content: string, from: number, to: number): Array<[number, number]> {
  const pipes: number[] = []
  for (let i = from; i < to; i++) {
    const ch = content[i]
    if (ch === '\\') { i++; continue }
    if (ch === '|') pipes.push(i)
  }
  const text = content.slice(from, to)
  const lead = text.search(/\S/)
  const leading = lead !== -1 && content[from + lead] === '|'
  const lastNonSpace = from + text.trimEnd().length - 1
  const trailing = pipes.length > 0 && pipes[pipes.length - 1] === lastNonSpace && (!leading || pipes.length > 1)
  const bounds: number[] = []
  bounds.push(leading ? pipes[0] + 1 : from)
  const inner = pipes.slice(leading ? 1 : 0, trailing ? -1 : undefined)
  for (const p of inner) { bounds.push(p); bounds.push(p + 1) }
  bounds.push(trailing ? pipes[pipes.length - 1] : to)
  const segs: Array<[number, number]> = []
  for (let i = 0; i < bounds.length; i += 2) segs.push([bounds[i], bounds[i + 1]])
  return segs
}

function parsePipeTable(content: string, lineStart: number, lineEnd: number): TableModel | null {
  const prefix = content.slice(lineStart, lineEnd).match(PREFIX_RE)![0]
  const headerFrom = lineStart + prefix.length
  if (!content.slice(headerFrom, lineEnd).includes('|')) return null

  // Collect the table's lines: header, delimiter, rows (same prefix, contain a pipe).
  const lines: Array<[number, number]> = [[headerFrom, lineEnd]]
  let pos = lineEnd
  while (pos < content.length) {
    const s = pos + 1
    const nl = content.indexOf('\n', s)
    const e = nl === -1 ? content.length : nl
    const p = content.slice(s, e).match(PREFIX_RE)![0]
    if (p.trimEnd() !== prefix.trimEnd()) break
    const body = content.slice(s + p.length, e)
    if (!body.trim() || !body.includes('|')) break
    lines.push([s + p.length, e])
    pos = e
  }
  if (lines.length < 2) return null

  const headerSegs = splitRow(content, ...lines[0])
  const delimSegs = splitRow(content, ...lines[1])
  if (delimSegs.length !== headerSegs.length) return null
  const align: Align[] = []
  for (const [s, e] of delimSegs) {
    const m = content.slice(s, e).match(DELIM_CELL)
    if (!m) return null
    align.push(m[1] && m[2] ? 'center' : m[2] ? 'right' : m[1] ? 'left' : null)
  }
  const nCols = headerSegs.length

  const toCells = (segs: Array<[number, number]>): TableCell[] => {
    const cells: TableCell[] = []
    for (let c = 0; c < nCols; c++) {
      const seg = segs[c]
      if (seg) {
        const raw = content.slice(seg[0], seg[1])
        const lead = raw.length - raw.trimStart().length
        const text = raw.trim()
        const s = seg[0] + lead
        cells.push({ text, colspan: 1, rowspan: 1, align: align[c], range: [s, s + text.length] })
      } else {
        cells.push({ text: '', colspan: 1, rowspan: 1, align: align[c] })
      }
    }
    return cells
  }

  const header = toCells(headerSegs)
  const body = lines.slice(2).map((l) => toCells(splitRow(content, ...l)))
  const hasHeader = header.some((c) => c.text !== '')
  const rows = hasHeader ? [header, ...body] : body
  if (rows.length === 0) return null

  // Padded: all lines equally long and some cell carries extra spaces.
  const lens = lines.map(([s, e]) => content.slice(s, e).trimEnd().length)
  const padded = lens.every((l) => l === lens[0]) &&
    [headerSegs, ...lines.slice(2).map((l) => splitRow(content, ...l))].some((segs) =>
      segs.some(([s, e]) => e - s - content.slice(s, e).trim().length > 2))

  return {
    kind: 'markdown',
    header: hasHeader,
    rows,
    widths: new Array(nCols).fill(null),
    start: headerFrom,
    end: lines[lines.length - 1][1],
    prefix,
    padded,
    tableAttrs: '',
    caption: null,
  }
}

// ---------------------------------------------------------------------------
// HTML tables

const ATTRS = `(?:[^>"']|"[^"]*"|'[^']*')*`
const TABLE_TAG = new RegExp(`<(/?)(table|thead|tbody|tfoot|tr|td|th|colgroup|col|caption)(?=[\\s>/])(${ATTRS})>`, 'gi')
const ATTR_RE = /\s+([^\s=>/"']+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g

interface Attr { name: string; value: string | null; raw: string }

function parseAttrs(s: string): Attr[] {
  const out: Attr[] = []
  for (const m of s.matchAll(ATTR_RE)) {
    let v = m[2] ?? null
    if (v && /^["']/.test(v)) v = v.slice(1, -1)
    out.push({ name: m[1].toLowerCase(), value: v, raw: m[0] })
  }
  return out
}

function toAlign(v: string | null | undefined): Align {
  const a = (v ?? '').toLowerCase()
  return a === 'left' || a === 'center' || a === 'right' ? a : null
}

function parseHtmlTable(content: string, tableStart: number, lineStart: number): TableModel | null {
  const prefix = content.slice(lineStart, tableStart).match(PREFIX_RE)![0]
  TABLE_TAG.lastIndex = tableStart
  const first = TABLE_TAG.exec(content)
  if (!first || first.index !== tableStart || first[1] || first[2].toLowerCase() !== 'table') return null

  const rows: TableCell[][] = []
  const widths: (string | null)[] = []
  let caption: string | null = null
  let header = false
  let headerSection = false
  let section = ''
  let open: { cell: TableCell; contentStart: number } | null = null
  let end = -1

  const closeCell = (at: number) => {
    if (!open) return
    const raw = content.slice(open.contentStart, at)
    const lead = raw.length - raw.trimStart().length
    const text = raw.trim()
    open.cell.text = text
    open.cell.range = [open.contentStart + lead, open.contentStart + lead + text.length]
    open = null
  }

  const fences = fencedRanges(content)
  let m: RegExpExecArray | null
  while ((m = TABLE_TAG.exec(content))) {
    const closing = m[1] === '/'
    const tag = m[2].toLowerCase()
    if (inFence(m.index, fences)) continue
    if (tag === 'table') {
      if (!closing) return null // nested table: unsupported
      closeCell(m.index)
      end = m.index + m[0].length
      break
    }
    if (tag === 'tfoot') return null
    if (tag === 'caption') {
      if (closing) continue
      const close = content.slice(m.index).search(/<\/caption\s*>/i)
      if (close === -1) return null
      const closeEnd = content.indexOf('>', m.index + close) + 1
      caption = content.slice(m.index, closeEnd)
      TABLE_TAG.lastIndex = closeEnd
      continue
    }
    if (tag === 'td' || tag === 'th') {
      closeCell(m.index)
      if (closing) continue
      if (rows.length === 0) rows.push([])
      const attrs = parseAttrs(m[3])
      const get = (n: string) => attrs.find((a) => a.name === n)?.value
      const span = (v: string | null | undefined) => Math.max(1, parseInt(v ?? '1', 10) || 1)
      const extra = attrs.filter((a) => !['colspan', 'rowspan', 'align'].includes(a.name)).map((a) => a.raw).join('')
      const cell: TableCell = {
        text: '',
        colspan: span(get('colspan')),
        rowspan: get('rowspan') === '0' ? 0 : span(get('rowspan')),
        align: toAlign(get('align')),
        th: tag === 'th',
        attrs: extra,
      }
      rows[rows.length - 1].push(cell)
      open = { cell, contentStart: m.index + m[0].length }
      continue
    }
    closeCell(m.index)
    if (tag === 'tr') {
      if (!closing) {
        rows.push([])
        if (rows.length === 1) headerSection = section === 'thead'
      }
      continue
    }
    if (tag === 'thead' || tag === 'tbody') { section = closing ? '' : tag; continue }
    if (tag === 'col' && !closing) {
      const attrs = parseAttrs(m[3])
      const style = attrs.find((a) => a.name === 'style')?.value ?? ''
      const w = style.match(/(?:^|;)\s*width\s*:\s*([^;]+)/i)?.[1].trim() ?? attrs.find((a) => a.name === 'width')?.value ?? null
      const n = Math.max(1, parseInt(attrs.find((a) => a.name === 'span')?.value ?? '1', 10) || 1)
      for (let i = 0; i < n; i++) widths.push(w)
    }
  }
  if (end === -1) return null
  const nonEmpty = rows.filter((r) => r.length > 0)
  if (nonEmpty.length === 0) return null
  header = headerSection || nonEmpty[0].every((c) => c.th)
  if (header) nonEmpty[0].forEach((c) => { c.th = false })

  const model: TableModel = {
    kind: 'html',
    header,
    rows: nonEmpty,
    widths,
    start: tableStart,
    end,
    prefix,
    padded: false,
    tableAttrs: first[3],
    caption,
  }
  const { nCols } = layout(model)
  model.widths = Array.from({ length: nCols }, (_, i) => widths[i] ?? null)
  return model
}

// ---------------------------------------------------------------------------
// Lookup

/** The table whose header row / opening tag is on `line` (1-based), or null. */
export function findTable(content: string, line: number): TableModel | null {
  const b = lineBounds(content, line)
  if (!b) return null
  const [ls, le] = b
  const fences = fencedRanges(content)
  if (inFence(ls, fences)) return null
  const text = content.slice(ls, le)
  const prefix = text.match(PREFIX_RE)![0]
  if (/^<table(?=[\s>])/i.test(text.slice(prefix.length))) return parseHtmlTable(content, ls + prefix.length, ls)
  return parsePipeTable(content, ls, le)
}

// ---------------------------------------------------------------------------
// Grid

/** Place every cell on the grid (HTML table algorithm, simplified). */
export function layout(model: TableModel): { cells: PlacedCell[]; nCols: number; nRows: number } {
  const nRows = model.rows.length
  const occupied: boolean[][] = Array.from({ length: nRows }, () => [])
  const cells: PlacedCell[] = []
  let nCols = 0
  model.rows.forEach((row, r) => {
    let c = 0
    row.forEach((cell, index) => {
      while (occupied[r][c]) c++
      const rowspan = cell.rowspan === 0 ? nRows - r : Math.min(cell.rowspan, nRows - r)
      for (let rr = r; rr < r + rowspan; rr++) {
        for (let cc = c; cc < c + cell.colspan; cc++) occupied[rr][cc] = true
      }
      cells.push({ ...cell, rowspan, r, c, index })
      c += cell.colspan
      nCols = Math.max(nCols, c)
    })
  })
  return { cells, nCols: Math.max(nCols, model.widths.length), nRows }
}

/** Placed cell at source position (row, index within the row), or null. */
export function cellAt(model: TableModel, row: number, index: number): PlacedCell | null {
  return layout(model).cells.find((c) => c.r === row && c.index === index) ?? null
}

/** Placed cell covering grid slot (r, c), or null. */
export function cellCovering(model: TableModel, r: number, c: number): PlacedCell | null {
  return layout(model).cells.find((x) => r >= x.r && r < x.r + x.rowspan && c >= x.c && c < x.c + x.colspan) ?? null
}

/** Rebuild source-order rows from placed cells, filling uncovered slots with empty cells. */
function fromPlaced(model: TableModel, cells: PlacedCell[], nRows: number, nCols: number): TableModel {
  const covered: boolean[][] = Array.from({ length: nRows }, () => new Array(nCols).fill(false))
  for (const x of cells) {
    for (let r = x.r; r < Math.min(nRows, x.r + x.rowspan); r++) {
      for (let c = x.c; c < Math.min(nCols, x.c + x.colspan); c++) covered[r][c] = true
    }
  }
  const all = [...cells]
  for (let r = 0; r < nRows; r++) {
    for (let c = 0; c < nCols; c++) {
      if (!covered[r][c]) all.push({ text: '', colspan: 1, rowspan: 1, align: columnAlign(cells, c), r, c, index: 0 })
    }
  }
  all.sort((a, b) => a.r - b.r || a.c - b.c)
  const rows: TableCell[][] = Array.from({ length: nRows }, () => [])
  for (const x of all) {
    if (x.r >= nRows || x.c >= nCols) continue
    const cell: TableCell = { text: x.text, colspan: Math.min(x.colspan, nCols - x.c), rowspan: Math.min(x.rowspan, nRows - x.r), align: x.align }
    if (x.th) cell.th = true
    if (x.attrs) cell.attrs = x.attrs
    rows[x.r].push(cell)
  }
  const widths = Array.from({ length: nCols }, (_, i) => model.widths[i] ?? null)
  return { ...model, rows, widths }
}

function columnAlign(cells: PlacedCell[], c: number): Align {
  return cells.find((x) => x.c === c && x.colspan === 1)?.align ?? null
}

// ---------------------------------------------------------------------------
// Operations (model → model, or null when not possible)

/** Insert an empty row above or below `cell` (below = after its last spanned row). */
export function insertRow(model: TableModel, cell: PlacedCell, where: 'above' | 'below'): TableModel {
  const { cells, nRows, nCols } = layout(model)
  const at = where === 'above' ? cell.r : cell.r + cell.rowspan
  const ref = where === 'above' ? cell.r : cell.r + cell.rowspan - 1
  const moved = cells.map((x) => {
    if (x.r >= at) return { ...x, r: x.r + 1 }
    if (x.r + x.rowspan > at) return { ...x, rowspan: x.rowspan + 1 }
    return x
  })
  const extended = new Set(moved.filter((x) => x.r < at && x.r + x.rowspan > at).flatMap((x) => range(x.c, x.colspan)))
  for (let c = 0; c < nCols; c++) {
    if (extended.has(c)) continue
    const above = cells.find((x) => ref >= x.r && ref < x.r + x.rowspan && c >= x.c && c < x.c + x.colspan)
    const added: PlacedCell = { text: '', colspan: 1, rowspan: 1, align: above?.align ?? null, r: at, c, index: 0 }
    if (above?.th && !(model.header && ref === 0)) added.th = true
    moved.push(added)
  }
  return fromPlaced(model, moved, nRows + 1, nCols)
}

/** Delete the row(s) `cell` spans. Null when no row would be left. */
export function deleteRow(model: TableModel, cell: PlacedCell): TableModel | null {
  let next = model
  for (let r = cell.r + cell.rowspan - 1; r >= cell.r; r--) {
    const { cells, nRows, nCols } = layout(next)
    if (nRows <= 1) return null
    const kept: PlacedCell[] = []
    for (const x of cells) {
      if (x.r === r) {
        if (x.rowspan > 1) kept.push({ ...x, rowspan: x.rowspan - 1 })
      } else if (x.r < r && x.r + x.rowspan > r) kept.push({ ...x, rowspan: x.rowspan - 1 })
      else if (x.r > r) kept.push({ ...x, r: x.r - 1 })
      else kept.push(x)
    }
    next = fromPlaced(next, kept, nRows - 1, nCols)
  }
  return next
}

/** Insert an empty column left or right of `cell`. Percent widths are rescaled to keep 100%. */
export function insertColumn(model: TableModel, cell: PlacedCell, where: 'left' | 'right'): TableModel {
  const { cells, nRows, nCols } = layout(model)
  const at = where === 'left' ? cell.c : cell.c + cell.colspan
  const moved = cells.map((x) => {
    if (x.c >= at) return { ...x, c: x.c + 1 }
    if (x.c + x.colspan > at) return { ...x, colspan: x.colspan + 1 }
    return x
  })
  const extended = new Set(moved.filter((x) => x.c < at && x.c + x.colspan > at).flatMap((x) => range(x.r, x.rowspan)))
  for (let r = 0; r < nRows; r++) {
    if (!extended.has(r)) moved.push({ text: '', colspan: 1, rowspan: 1, align: null, r, c: at, index: 0 })
  }
  const widths = [...model.widths]
  widths.splice(at, 0, null)
  return fromPlaced({ ...model, widths: rescaleWidths(widths, at) }, moved, nRows, nCols + 1)
}

/** Delete the column(s) `cell` spans. Null when no column would be left. */
export function deleteColumn(model: TableModel, cell: PlacedCell): TableModel | null {
  let next = model
  for (let c = cell.c + cell.colspan - 1; c >= cell.c; c--) {
    const { cells, nRows, nCols } = layout(next)
    if (nCols <= 1) return null
    const kept: PlacedCell[] = []
    for (const x of cells) {
      if (x.c === c) {
        if (x.colspan > 1) kept.push({ ...x, colspan: x.colspan - 1 })
      } else if (x.c < c && x.c + x.colspan > c) kept.push({ ...x, colspan: x.colspan - 1 })
      else if (x.c > c) kept.push({ ...x, c: x.c - 1 })
      else kept.push(x)
    }
    const widths = [...next.widths]
    widths.splice(c, 1)
    next = fromPlaced({ ...next, widths: rescaleWidths(widths, -1) }, kept, nRows, nCols - 1)
  }
  return next
}

/**
 * When every width is a percentage (or the one at `fresh` is new), scale them
 * to sum to 100%; the new column at `fresh` gets 100/n %. Otherwise (no widths,
 * or other units) the widths are returned unchanged.
 */
function rescaleWidths(widths: (string | null)[], fresh: number): (string | null)[] {
  const pct = widths.map((w) => (w && /^\s*[\d.]+%\s*$/.test(w) ? parseFloat(w) : null))
  const others = pct.filter((_, i) => i !== fresh)
  if (others.length === 0 || others.some((p) => p === null)) return widths
  const n = widths.length
  const freshShare = fresh >= 0 ? 100 / n : 0
  const sum = (others as number[]).reduce((a, b) => a + b, 0)
  return pct.map((p, i) => i === fresh ? fmtPct(freshShare) : fmtPct(((p as number) / sum) * (100 - freshShare)))
}

const fmtPct = (p: number) => `${Math.round(p * 10) / 10}%`

/**
 * HTML tables: set the alignment of the cells that start inside the grid
 * rectangle [r0, c0, r1, c1] (inclusive). Other cells keep theirs — unlike
 * pipe tables, where alignment exists per column only (setColumnAlign).
 */
export function setCellsAlign(model: TableModel, rect: [number, number, number, number], align: Align): TableModel {
  const { cells, nRows, nCols } = layout(model)
  const [r0, c0, r1, c1] = rect
  const inside = (x: PlacedCell) => x.r >= r0 && x.r <= r1 && x.c >= c0 && x.c <= c1
  return fromPlaced(model, cells.map((x) => (inside(x) ? { ...x, align } : x)), nRows, nCols)
}

/** Set the alignment of every cell that starts in the column(s) of `cell`. */
export function setColumnAlign(model: TableModel, cell: PlacedCell, align: Align): TableModel {
  const { cells, nRows, nCols } = layout(model)
  const cols = new Set(range(cell.c, cell.colspan))
  return fromPlaced(model, cells.map((x) => (cols.has(x.c) ? { ...x, align } : x)), nRows, nCols)
}

/**
 * Header row on/off: row 0 becomes (or stops being) the header; no content
 * moves. Null when row 0 has a cell spanning into row 1 (a header cell cannot
 * span into the body).
 */
export function setHeader(model: TableModel, on: boolean): TableModel | null {
  if (model.header === on) return model
  if (on && layout(model).cells.some((x) => x.r === 0 && x.rowspan > 1)) return null
  const rows = model.rows.map((row, r) => (r === 0 ? row.map((c) => ({ ...c, th: false })) : row))
  return { ...model, header: on, rows }
}

/** The rectangle r0..r1 × c0..c1 grown until no cell sticks out of it. */
export function mergeRect(model: TableModel, r0: number, c0: number, r1: number, c1: number): [number, number, number, number] {
  let [a, b, c, d] = [Math.min(r0, r1), Math.min(c0, c1), Math.max(r0, r1), Math.max(c0, c1)]
  const { cells } = layout(model)
  let grown = true
  while (grown) {
    grown = false
    for (const x of cells) {
      const xr1 = x.r + x.rowspan - 1
      const xc1 = x.c + x.colspan - 1
      const overlaps = x.r <= c && xr1 >= a && x.c <= d && xc1 >= b
      if (!overlaps) continue
      if (x.r < a) { a = x.r; grown = true }
      if (x.c < b) { b = x.c; grown = true }
      if (xr1 > c) { c = xr1; grown = true }
      if (xc1 > d) { d = xc1; grown = true }
    }
  }
  return [a, b, c, d]
}

/**
 * Merge the cells in the rectangle (grown to whole cells) into its top-left
 * cell. Texts of non-empty cells are joined with `<br>`. Null when the
 * rectangle is one cell or crosses the header/body boundary.
 */
export function mergeCells(model: TableModel, r0: number, c0: number, r1: number, c1: number): TableModel | null {
  const [a, b, c, d] = mergeRect(model, r0, c0, r1, c1)
  if (model.header && a === 0 && c > 0) return null
  const { cells, nRows, nCols } = layout(model)
  const inside = cells.filter((x) => x.r >= a && x.r <= c && x.c >= b && x.c <= d)
  if (inside.length < 2) return null
  const topLeft = inside.find((x) => x.r === a && x.c === b)!
  const text = inside.map((x) => x.text).filter((t) => t.trim() !== '').join('<br>')
  const merged: PlacedCell = { ...topLeft, text, rowspan: c - a + 1, colspan: d - b + 1 }
  const rest = cells.filter((x) => !inside.includes(x))
  return toHtml(fromPlaced(model, [...rest, merged], nRows, nCols))
}

/** Split a merged cell back into single cells; the text stays in the top-left one. Null when not merged. */
export function splitCell(model: TableModel, cell: PlacedCell): TableModel | null {
  if (cell.rowspan === 1 && cell.colspan === 1) return null
  const { cells, nRows, nCols } = layout(model)
  const next = cells.map((x) => (x.r === cell.r && x.c === cell.c ? { ...x, rowspan: 1, colspan: 1 } : x))
  return fromPlaced(model, next, nRows, nCols) // fromPlaced fills the freed slots
}

/** Set all column widths (e.g. after dragging a border); converts to HTML. */
export function setColumnWidths(model: TableModel, widths: (string | null)[], tableWidth?: string): TableModel {
  const next = toHtml({ ...model, widths: [...widths] })
  return tableWidth === undefined ? next : { ...next, tableAttrs: withStyleWidth(next.tableAttrs, tableWidth) }
}

/**
 * `<table>` attributes with `width: …` set in the style attribute (other
 * declarations and attributes kept). Only handles a double-quoted style.
 */
export function withStyleWidth(attrs: string, width: string): string {
  const m = attrs.match(/\sstyle="([^"]*)"/i)
  if (!m) return `${attrs} style="width: ${width}"`
  const decls = m[1].split(';').map((d) => d.trim()).filter((d) => d && !/^width\s*:/i.test(d))
  decls.push(`width: ${width}`)
  return attrs.replace(m[0], ` style="${decls.join('; ')}"`)
}

/** Does the model need an HTML table? */
export function needsHtml(model: TableModel): boolean {
  if (model.kind === 'html') return true
  return model.widths.some(Boolean) || model.rows.some((row) => row.some((c) => c.colspan > 1 || c.rowspan > 1 || c.th || c.attrs))
}

/** Convert a pipe-table model to HTML (cell texts unescaped: `\|` → `|`). */
export function toHtml(model: TableModel): TableModel {
  if (model.kind === 'html') return model
  return {
    ...model,
    kind: 'html',
    rows: model.rows.map((row) => row.map((c) => ({ ...c, text: c.text.replace(/\\\|/g, '|') }))),
  }
}

function range(from: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => from + i)
}

// ---------------------------------------------------------------------------
// Serialization

/** The table as source text (lines after the first carry the model's prefix). */
export function serializeTable(model: TableModel): string {
  const m = needsHtml(model) ? toHtml(model) : model
  const lines = m.kind === 'html' ? serializeHtml(m) : serializePipe(m)
  return lines.join('\n' + m.prefix)
}

function serializePipe(model: TableModel): string[] {
  const { nCols } = layout(model)
  const align: Align[] = range(0, nCols).map((c) => model.rows.map((row) => row[c]?.align).find((a) => a !== undefined) ?? null)
  const rows = model.rows.map((row) => range(0, nCols).map((c) => row[c]?.text ?? ''))
  const all = model.header ? rows : [new Array(nCols).fill(''), ...rows]
  const colons = (a: Align) => (a === 'center' ? 2 : a ? 1 : 0)
  const delim = (a: Align, w: number) => {
    const dashes = '-'.repeat(Math.max(3, w - colons(a)))
    return a === 'center' ? `:${dashes}:` : a === 'left' ? `:${dashes}` : a === 'right' ? `${dashes}:` : dashes
  }
  if (!model.padded) {
    const line = (cells: string[]) => `| ${cells.join(' | ')} |`.replace(/ {2}\|/g, ' |')
    return [line(all[0]), `| ${align.map((a) => delim(a, 0)).join(' | ')} |`, ...all.slice(1).map(line)]
  }
  const widths = range(0, nCols).map((c) => Math.max(3 + colons(align[c]), ...all.map((r) => r[c].length)))
  const line = (cells: string[]) => `| ${cells.map((t, c) => t.padEnd(widths[c])).join(' | ')} |`
  return [line(all[0]), `| ${align.map((a, c) => delim(a, widths[c])).join(' | ')} |`, ...all.slice(1).map(line)]
}

function serializeHtml(model: TableModel): string[] {
  const out = [`<table${model.tableAttrs}>`]
  if (model.caption) out.push(model.caption)
  if (model.widths.some(Boolean)) {
    // One line: whitespace text inside <colgroup> reaches React as a text
    // child, which React reports as invalid DOM nesting.
    out.push(`<colgroup>${model.widths.map((w) => (w ? `<col style="width: ${w}">` : '<col>')).join('')}</colgroup>`)
  }
  const cell = (c: TableCell, th: boolean) => {
    const tag = th ? 'th' : 'td'
    let attrs = c.attrs ?? ''
    if (c.colspan > 1) attrs += ` colspan="${c.colspan}"`
    if (c.rowspan > 1) attrs += ` rowspan="${c.rowspan}"`
    if (c.align) attrs += ` align="${c.align}"`
    return `<${tag}${attrs}>${c.text}</${tag}>`
  }
  const row = (cells: TableCell[], header: boolean) => `<tr>${cells.map((c) => cell(c, header || !!c.th)).join('')}</tr>`
  const body = model.header ? model.rows.slice(1) : model.rows
  if (model.header) out.push('<thead>', row(model.rows[0], true), '</thead>')
  out.push('<tbody>', ...body.map((r) => row(r, false)), '</tbody>', '</table>')
  return out
}

/**
 * Replace the table in `content` with the serialized model. Adds a blank line
 * after an HTML table when the next line has text: an HTML block only ends at a
 * blank line, so that text would otherwise become part of it.
 */
export function writeTable(content: string, model: TableModel): string {
  let text = serializeTable(model)
  const after = content.slice(model.end)
  if (needsHtml(model)) {
    const restOfLine = after.match(/^[^\n]*/)![0]
    const nextLine = after.slice(restOfLine.length + 1).match(/^[^\n]*/)?.[0] ?? ''
    const nextBody = nextLine.slice(nextLine.match(PREFIX_RE)![0].length)
    if (restOfLine.trim() === '' && after.startsWith('\n') && nextBody.trim() !== '') text += '\n' + model.prefix.trimEnd()
  }
  return content.slice(0, model.start) + text + after
}

/** Find the table on `line`, apply `op`, write it back. Null when the table or the op fails. */
export function editTable(content: string, line: number, op: (model: TableModel) => TableModel | null): string | null {
  const model = findTable(content, line)
  if (!model) return null
  const next = op(model)
  return next ? writeTable(content, next) : null
}

// ---------------------------------------------------------------------------
// Cell text

/** What the author edits: `\|` → `|` (pipe tables), `<br>` → newline. */
export function cellDisplayText(model: TableModel, cell: TableCell): string {
  const t = cell.text.replace(/[ \t]*<br\s*\/?>[ \t]*\n?/gi, '\n')
  return model.kind === 'markdown' ? t.replace(/\\\|/g, '|') : t
}

/** Back to source: newline → `<br>`, and in pipe tables `|` → `\|`. */
export function cellSourceText(model: TableModel, text: string): string {
  const t = text.trim().replace(/\r?\n/g, '<br>')
  return model.kind === 'markdown' ? t.replace(/(?<!\\)\|/g, '\\|') : t
}

/**
 * Replace the text of the cell at (row, index) — only that cell's text in the
 * source changes. Padded pipe tables keep their column width when the new text
 * fits. Null when the table or cell is not found.
 */
export function setCellText(content: string, line: number, row: number, index: number, text: string): string | null {
  const model = findTable(content, line)
  if (!model) return null
  const cell = model.rows[row]?.[index]
  if (!cell) return null
  const src = cellSourceText(model, text)
  if (src === cell.text) return content
  if (!cell.range) {
    // Pipe row shorter than the header: rewrite the table with the cell filled.
    const rows = model.rows.map((r) => r.map((c) => ({ ...c })))
    rows[row][index].text = src
    return writeTable(content, { ...model, rows })
  }
  const [s, e] = cell.range
  if (model.kind === 'html') return content.slice(0, s) + src + content.slice(e)
  // Pipe cell: [L, R) is the whole segment between the pipes.
  let L = s
  while (content[L - 1] === ' ' || content[L - 1] === '\t') L--
  let R = e
  while (content[R] === ' ' || content[R] === '\t') R++
  const framed = content[L - 1] === '|' && content[R] === '|'
  if (model.padded && framed) {
    const w = R - L - 2
    return content.slice(0, L) + ' ' + (src.length <= w ? src.padEnd(w) : src) + ' ' + content.slice(R)
  }
  if (cell.text === '') {
    const before = content[L - 1] === '|' ? ' ' : ''
    const after = content[R] === '|' ? ' ' : ''
    return content.slice(0, L) + before + src + after + content.slice(R)
  }
  return content.slice(0, s) + src + content.slice(e)
}
