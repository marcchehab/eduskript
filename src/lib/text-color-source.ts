/**
 * Text color as a source edit: the pure logic behind the editor's text-color
 * commands (Home ribbon "Text Color" and the floating selection toolbar,
 * components/dashboard/selection-format-toolbar.tsx), for the markdown editor
 * and the editable preview. No DOM.
 *
 * Syntax (unchanged from the ribbon): `<span class="es-color-NAME">…</span>`
 * with NAME from TEXT_COLOR_SWATCHES (color-palette.ts). A selection that lies
 * inside formulas only (`$…$`, `$$…$$`) colors each WHOLE formula with
 * `\textcolor{NAME}{…}`, except a selection inside one formula that covers
 * only part of its TeX: that part is colored (tex-color.ts), falling back to
 * the whole formula where the part cannot be cut out safely.
 *
 * `applyTextColor(doc, from, to, color)`:
 * 1. Parses the document (remark-parse + GFM + math, after the same blank-line
 *    normalization the renderer applies, see normalizeBlankLines) and finds the
 *    paragraph / heading / table cell that contains the selection. A selection
 *    across blocks, inside raw HTML blocks, code or anything else without such
 *    a container returns null: no edit rather than a guess.
 * 2. Snaps the selection to positions where a span can be inserted without
 *    breaking markdown: a boundary inside **bold**, a link, `code`, a formula or
 *    a non-color HTML element moves out to include that whole element. Text can
 *    be split anywhere (not inside a `\x` escape or an `&entity;`).
 * 3. Color spans (`<span class="es-color-…">` and the custom-picker form
 *    `<span style="color: …">`) touched by the selection are flattened and
 *    re-emitted, so recoloring replaces the color instead of nesting: coloring
 *    the middle of a red span yields red / new / red siblings. Color spans and
 *    `\textcolor` wrappers nested inside selected bold/links/formulas are
 *    removed.
 * `color = null` removes the color from the selection the same way.
 *
 * Known limits:
 * - A color span OUTSIDE a bold/link whose inside is partly selected is not
 *   split (the selection is colored inside the bold, so two colors nest).
 * - Raw HTML blocks (e.g. a `<question>` prompt, an HTML `<table>`) have no
 *   markdown container: null. The ribbon falls back to a plain wrap there.
 * - Display math: `\textcolor{…}{` goes at the start of the first content line
 *   and `}` at the end of the last; `\color{…}` switches are not recognized.
 * - O(n) in document length per call (one full parse).
 */
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import type { Root, RootContent, PhrasingContent } from 'mdast'
import { normalizeBlankLines } from '@/lib/markdown-compiler'
import { stripSlideDirectives } from '@/lib/markdown-slides'
import { colorTexRange } from '@/lib/tex-color'

export interface SourceEdit {
  changes: { from: number; to: number; insert: string }
  selection: { anchor: number; head: number }
}

// ---------------------------------------------------------------------------
// Parsing with an offset map back to the original document

interface Parsed {
  /** Processed text (blank lines normalized); all tree offsets refer to it. */
  text: string
  tree: Root
  toOrig: (p: number) => number
  toProc: (o: number) => number
  /** 1-based original line of an original offset. */
  origLine: (o: number) => number
}

const processor = unified().use(remarkParse).use(remarkGfm).use(remarkMath)

function lineStarts(s: string): number[] {
  const starts = [0]
  for (let i = 0; i < s.length; i++) if (s[i] === '\n') starts.push(i + 1)
  return starts
}

/** Index of the last start <= pos (binary search). */
function lineIndex(starts: number[], pos: number): number {
  let lo = 0, hi = starts.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (starts[mid] <= pos) lo = mid
    else hi = mid - 1
  }
  return lo
}

function parse(doc: string): Parsed {
  // Same line structure the renderer parses (markdown-compiler.ts
  // preprocessMarkdown), minus the column-changing transforms (self-closing
  // tag expansion, file-ref repair) that do not affect paragraphs.
  const { text, lineMap } = normalizeBlankLines(stripSlideDirectives(doc))
  const origStarts = lineStarts(doc)
  const origLine = (o: number) => lineIndex(origStarts, o) + 1
  const tree = processor.parse(text) as Root
  if (text === doc) {
    return { text, tree, toOrig: (p) => p, toProc: (o) => o, origLine }
  }
  const procStarts = lineStarts(text)
  // Original line (0-based) → first non-blank processed line mapping to it.
  const procOf = new Map<number, number>()
  for (let i = 0; i < lineMap.length; i++) {
    const o = lineMap[i] - 1
    const blank = text.slice(procStarts[i], (procStarts[i + 1] ?? text.length + 1) - 1).trim() === ''
    if (!blank && !procOf.has(o)) procOf.set(o, i)
  }
  const toOrig = (p: number) => {
    const i = lineIndex(procStarts, p)
    return Math.min(origStarts[lineMap[i] - 1] + (p - procStarts[i]), doc.length)
  }
  const toProc = (o: number) => {
    const j = lineIndex(origStarts, o)
    let i = procOf.get(j)
    if (i === undefined) {
      // Blank original line (may have been removed): the first processed line after it.
      i = lineMap.findIndex((l) => l - 1 >= j)
      if (i < 0) return text.length
      return procStarts[i]
    }
    return Math.min(procStarts[i] + (o - origStarts[j]), text.length)
  }
  return { text, tree, toOrig, toProc, origLine }
}

const startOf = (n: { position?: { start: { offset?: number } } }) => n.position?.start.offset ?? 0
const endOf = (n: { position?: { end: { offset?: number } } }) => n.position?.end.offset ?? 0

type ContainerNode = Extract<RootContent, { type: 'paragraph' | 'heading' | 'tableCell' }>
const CONTAINERS = new Set(['paragraph', 'heading', 'tableCell'])

/** Deepest paragraph / heading / table cell containing [from, to]. */
function findContainer(tree: Root, from: number, to: number): ContainerNode | null {
  let found: ContainerNode | null = null
  const visit = (node: Root | RootContent) => {
    if ('children' in node) {
      for (const child of node.children as RootContent[]) {
        if (!child.position || startOf(child) > from || endOf(child) < to) continue
        if (CONTAINERS.has(child.type)) found = child as ContainerNode
        visit(child)
      }
    }
  }
  visit(tree)
  return found
}

// ---------------------------------------------------------------------------
// Inline structure with HTML tag pairs as parents

type VNode =
  | { kind: 'text'; start: number; end: number }
  | { kind: 'atom'; start: number; end: number; math?: boolean }
  | { kind: 'parent'; start: number; end: number; cStart: number; cEnd: number; children: VNode[] }
  | { kind: 'color'; start: number; end: number; cStart: number; cEnd: number; open: string; children: VNode[] }

const OPEN_TAG = /^<([a-zA-Z][\w-]*)(?:\s[^>]*)?>$/
const CLOSE_TAG = /^<\/([a-zA-Z][\w-]*)\s*>$/
const VOID_TAGS = new Set(['br', 'img', 'hr', 'wbr', 'input', 'source', 'col', 'area', 'embed', 'meta', 'link'])
const COLOR_OPEN = /^<span\s+(?:class="es-color-[a-z]+"|style="\s*color\s*:\s*[^";]+;?\s*")\s*>$/i

/** The opening tag the toolbar writes for a palette color. */
export const colorOpenTag = (name: string) => `<span class="es-color-${name}">`

function buildInline(children: PhrasingContent[], text: string): VNode[] {
  interface Frame { tag: string; open: { start: number; end: number; value: string }; items: VNode[] }
  const root: VNode[] = []
  const stack: Frame[] = []
  const out = () => (stack.length ? stack[stack.length - 1].items : root)

  for (const child of children) {
    const start = startOf(child), end = endOf(child)
    if (child.type === 'text') { out().push({ kind: 'text', start, end }); continue }
    if (child.type === 'html') {
      const value = text.slice(start, end)
      const open = OPEN_TAG.exec(value)
      if (open && !value.endsWith('/>') && !VOID_TAGS.has(open[1].toLowerCase())) {
        stack.push({ tag: open[1].toLowerCase(), open: { start, end, value }, items: [] })
        continue
      }
      const close = CLOSE_TAG.exec(value)
      if (close && stack.length && stack[stack.length - 1].tag === close[1].toLowerCase()) {
        const f = stack.pop()!
        const cStart = f.open.end, cEnd = start
        const node: VNode = COLOR_OPEN.test(f.open.value)
          ? { kind: 'color', start: f.open.start, end, cStart, cEnd, open: f.open.value, children: f.items }
          : { kind: 'parent', start: f.open.start, end, cStart, cEnd, children: f.items }
        out().push(node)
        continue
      }
      out().push({ kind: 'atom', start, end })
      continue
    }
    if ('children' in child && child.children.length > 0) {
      const kids = buildInline(child.children as PhrasingContent[], text)
      out().push({ kind: 'parent', start, end, cStart: startOf(child.children[0]), cEnd: endOf(child.children[child.children.length - 1]), children: kids })
      continue
    }
    out().push({ kind: 'atom', start, end, math: child.type === 'inlineMath' })
  }
  // Unclosed tags: the open tag becomes an atom, its items stay in place.
  while (stack.length) {
    const f = stack.pop()!
    out().push({ kind: 'atom', start: f.open.start, end: f.open.end }, ...f.items)
  }
  return root
}

// ---------------------------------------------------------------------------
// TeX color wrapper

/** Index of the brace closing the one opening at `open`, honoring `\{` `\}`; -1 if unbalanced. */
function matchBrace(s: string, open: number): number {
  let depth = 0
  for (let i = open; i < s.length; i++) {
    const ch = s[i]
    if (ch === '\\') { i++; continue }
    if (ch === '{') depth++
    else if (ch === '}' && --depth === 0) return i
  }
  return -1
}

/**
 * Recolor TeX: replace or remove an outer `\textcolor{…}{…}` spanning the
 * whole (trimmed) formula, or wrap the formula in one.
 */
export function recolorTex(tex: string, color: string | null): string {
  const lead = tex.length - tex.trimStart().length
  const body = tex.trim()
  const m = /^\\textcolor\s*\{([^{}]*)\}\s*\{/.exec(body)
  if (m) {
    const open = m[0].length - 1
    const close = matchBrace(body, open)
    if (close === body.length - 1) {
      const inner = body.slice(open + 1, close)
      const rebuilt = color ? `\\textcolor{${color}}{${inner}}` : inner
      return tex.slice(0, lead) + rebuilt + tex.slice(lead + body.length)
    }
  }
  if (!color || body === '') return tex
  return tex.slice(0, lead) + `\\textcolor{${color}}{${body}}` + tex.slice(lead + body.length)
}

const PREFIX_RE = /^[ \t]*(?:>[ \t]?)*/

/** [start, end) of a formula's TeX inside its delimiters, or null (empty display block). */
export function mathInner(text: string, start: number, end: number, display: boolean): [number, number] | null {
  const src = text.slice(start, end)
  if (!display) {
    let k = 0
    while (src[k] === '$') k++
    let j = 0
    while (j < k && src[src.length - 1 - j] === '$') j++
    return start + k < end - j ? [start + k, end - j] : null
  }
  const firstNl = src.indexOf('\n')
  if (firstNl < 0) return null
  const lastNl = src.lastIndexOf('\n')
  const lastLine = src.slice(lastNl + 1)
  const closed = lastNl > firstNl && /^[ \t]*(?:>[ \t]?)*\$\$+[ \t]*$/.test(lastLine)
  const contentEnd = closed ? lastNl : src.length
  const secondLine = src.slice(firstNl + 1)
  const prefix = PREFIX_RE.exec(secondLine)?.[0].length ?? 0
  const contentStart = firstNl + 1 + prefix
  return contentStart < contentEnd ? [start + contentStart, start + contentEnd] : null
}

// ---------------------------------------------------------------------------
// Snapping and flattening

const isEscaped = (s: string, pos: number) => {
  let n = 0
  while (pos - 1 - n >= 0 && s[pos - 1 - n] === '\\') n++
  return n % 2 === 1
}

/** Move a split point inside text off an escape or entity. */
function safeTextSplit(text: string, pos: number, min: number): number {
  if (isEscaped(text, pos)) return Math.max(min, pos - 1)
  const before = /&#?\w*$/.exec(text.slice(Math.max(min, pos - 12), pos))
  if (before && /^\w*;/.test(text.slice(pos))) return pos - before[0].length
  return pos
}

function snap(nodes: VNode[], pos: number, dir: 'start' | 'end', text: string): number {
  const c = nodes.find((n) => n.start < pos && pos < n.end)
  if (!c) return pos
  if (c.kind === 'text') return safeTextSplit(text, pos, c.start)
  if (c.kind === 'color') {
    if (pos <= c.cStart) return c.start
    if (pos >= c.cEnd) return c.end
    return snap(c.children, pos, dir, text)
  }
  return dir === 'start' ? c.start : c.end
}

/** Source of a selected atom/parent with nested color spans and outer `\textcolor` removed. */
function stripped(node: VNode, text: string): string {
  const edits: Array<[number, number, string]> = []
  const walk = (n: VNode) => {
    if (n.kind === 'color') {
      edits.push([n.start, n.cStart, ''], [n.cEnd, n.end, ''])
    }
    if (n.kind === 'atom' && n.math) {
      const inner = mathInner(text, n.start, n.end, false)
      if (inner) edits.push([inner[0], inner[1], recolorTex(text.slice(inner[0], inner[1]), null)])
    }
    if ('children' in n) n.children.forEach(walk)
  }
  walk(node)
  edits.sort((a, b) => a[0] - b[0])
  let out = '', cur = node.start
  for (const [s, e, ins] of edits) {
    out += text.slice(cur, s) + ins
    cur = e
  }
  return out + text.slice(cur, node.end)
}

interface Snapped { level: VNode[]; from: number; to: number }

/** Steps 1–2 of the header, in processed coordinates. */
function snapInContainer(p: Parsed, from: number, to: number): Snapped | null {
  const container = findContainer(p.tree, from, to)
  if (!container) return null
  let level = buildInline(container.children as PhrasingContent[], p.text)
  // Descend into bold/links/non-color tags that strictly contain the selection;
  // a selection covering a node's whole content takes the whole node instead.
  for (;;) {
    const c = level.find((n) => (n.kind === 'parent' || n.kind === 'color') && n.cStart <= from && to <= n.cEnd)
    if (!c || c.kind === 'text' || c.kind === 'atom') break
    if (from === c.cStart && to === c.cEnd) {
      from = c.start
      to = c.end
      break
    }
    if (c.kind === 'color') break
    level = c.children
  }
  from = snap(level, from, 'start', p.text)
  to = snap(level, to, 'end', p.text)
  if (from >= to) return null
  return { level, from, to }
}

function trimRange(doc: string, from: number, to: number): [number, number] {
  if (from > to) [from, to] = [to, from]
  while (from < to && /\s/.test(doc[from])) from++
  while (to > from && /\s/.test(doc[to - 1])) to--
  return [from, to]
}

/** Map a processed-text edit back to the original document; null if the slices differ. */
function toOrigEdit(doc: string, p: Parsed, s: number, e: number, insert: string, selStart: number, selEnd: number): SourceEdit | null {
  const os = p.toOrig(s), oe = p.toOrig(e)
  if (doc.slice(os, oe) !== p.text.slice(s, e)) return null
  return { changes: { from: os, to: oe, insert }, selection: { anchor: os + selStart, head: os + selEnd } }
}

type MathNode = { start: number; end: number; display: boolean }

function mathNodes(tree: Root, from: number, to: number): MathNode[] {
  const out: MathNode[] = []
  const visit = (node: Root | RootContent) => {
    if ((node.type === 'math' || node.type === 'inlineMath') && startOf(node) < to && endOf(node) > from) {
      out.push({ start: startOf(node), end: endOf(node), display: node.type === 'math' })
    }
    if ('children' in node) (node.children as RootContent[]).forEach(visit)
  }
  visit(tree)
  return out.sort((a, b) => a.start - b.start)
}

/** Whether every non-space character of [from, to) lies in one of the formulas. */
function onlyMath(text: string, from: number, to: number, nodes: MathNode[]): boolean {
  let cur = from
  for (const n of nodes) {
    if (text.slice(cur, Math.max(cur, n.start)).trim() !== '') return false
    cur = Math.max(cur, n.end)
  }
  return text.slice(cur, Math.max(cur, to)).trim() === ''
}

function colorMath(doc: string, p: Parsed, nodes: MathNode[], color: string | null): SourceEdit | null {
  const s = nodes[0].start, e = nodes[nodes.length - 1].end
  let out = '', cur = s
  for (const n of nodes) {
    const inner = mathInner(p.text, n.start, n.end, n.display)
    if (!inner) continue
    out += p.text.slice(cur, inner[0]) + recolorTex(p.text.slice(inner[0], inner[1]), color)
    cur = inner[1]
  }
  out += p.text.slice(cur, e)
  if (out === p.text.slice(s, e)) return null
  return toOrigEdit(doc, p, s, e, out, 0, out.length)
}

/**
 * A selection strictly inside one formula that does not cover all of its TeX:
 * color just that part (tex-color.ts). null → the caller colors the whole formula.
 */
function colorMathPart(doc: string, p: Parsed, n: MathNode, pf: number, pt: number, color: string | null): SourceEdit | null {
  const inner = mathInner(p.text, n.start, n.end, n.display)
  if (!inner || pf < inner[0] || pt > inner[1]) return null
  const tex = p.text.slice(inner[0], inner[1])
  if (tex.slice(0, pf - inner[0]).trim() === '' && tex.slice(pt - inner[0]).trim() === '') return null
  const edit = colorTexRange(tex, pf - inner[0], pt - inner[0], color)
  if (!edit) return null
  return toOrigEdit(doc, p, inner[0], inner[1], edit.tex, edit.selStart, edit.selEnd)
}

/**
 * Color [from, to) of `doc` with palette color `color` (null: remove color).
 * Returns the edit (selection = the colored text, inside the span) or null
 * when the selection cannot be colored safely (see file header).
 */
export function applyTextColor(doc: string, from: number, to: number, color: string | null): SourceEdit | null {
  ;[from, to] = trimRange(doc, from, to)
  if (from === to) {
    if (!color) return null
    const open = colorOpenTag(color)
    return { changes: { from, to, insert: `${open}</span>` }, selection: { anchor: from + open.length, head: from + open.length } }
  }
  const p = parse(doc)
  let pf = p.toProc(from), pt = p.toProc(to)

  const math = mathNodes(p.tree, pf, pt)
  if (math.length === 1) {
    const part = colorMathPart(doc, p, math[0], pf, pt, color)
    if (part) return part
  }
  if (math.length && onlyMath(p.text, pf, pt, math)) return colorMath(doc, p, math, color)

  const snapped = snapInContainer(p, pf, pt)
  if (!snapped) return null
  const { level } = snapped
  pf = snapped.from
  pt = snapped.to

  // Region: the selection plus every color span at this level it touches.
  let rs = pf, re = pt
  for (const n of level) {
    if (n.kind === 'color' && n.start < pt && n.end > pf) {
      rs = Math.min(rs, n.start)
      re = Math.max(re, n.end)
    }
  }

  // Pieces of the region with the color tag in effect; color tags themselves are dropped.
  interface Piece { start: number; end: number; tag: string | null; node?: VNode }
  const pieces: Piece[] = []
  const walk = (nodes: VNode[], tag: string | null, lo: number, hi: number) => {
    let cur = lo
    for (const n of nodes) {
      if (n.end <= lo || n.start >= hi) continue
      if (n.start > cur) pieces.push({ start: cur, end: n.start, tag })
      if (n.kind === 'color') walk(n.children, n.open, n.cStart, n.cEnd)
      else if (n.kind === 'text') pieces.push({ start: Math.max(n.start, lo), end: Math.min(n.end, hi), tag })
      else pieces.push({ start: n.start, end: n.end, tag, node: n })
      cur = Math.min(n.end, hi)
    }
    if (cur < hi) pieces.push({ start: cur, end: hi, tag })
  }
  walk(level, null, rs, re)

  const newTag = color ? colorOpenTag(color) : null
  const parts: Array<{ text: string; tag: string | null; selected: boolean }> = []
  for (const pc of pieces) {
    for (const [a, b] of [[pc.start, Math.min(pc.end, pf)], [Math.max(pc.start, pf), Math.min(pc.end, pt)], [Math.max(pc.start, pt), pc.end]]) {
      if (a >= b) continue
      const selected = a >= pf && b <= pt
      const whole = pc.node && a === pc.start && b === pc.end
      const text = selected && whole ? stripped(pc.node!, p.text) : p.text.slice(a, b)
      parts.push({ text, tag: selected ? newTag : pc.tag, selected })
    }
  }

  let out = '', selStart = -1, selEnd = -1
  for (let i = 0; i < parts.length;) {
    const tag = parts[i].tag
    let j = i, body = ''
    const bodyStart = out.length + (tag ? tag.length : 0)
    while (j < parts.length && parts[j].tag === tag) {
      if (parts[j].selected && selStart < 0) selStart = bodyStart + body.length
      body += parts[j].text
      if (parts[j].selected) selEnd = bodyStart + body.length
      j++
    }
    out += tag ? `${tag}${body}</span>` : body
    i = j
  }
  if (out === p.text.slice(rs, re)) return null
  return toOrigEdit(doc, p, rs, re, out, Math.max(selStart, 0), Math.max(selEnd, 0))
}

/**
 * Whether applyTextColor can color [from, to) at all (false: the toolbar is
 * not shown). Unlike applyTextColor this is also true when the text already
 * has the color in question.
 */
export function canApplyTextColor(doc: string, from: number, to: number): boolean {
  ;[from, to] = trimRange(doc, from, to)
  if (from === to) return false
  const p = parse(doc)
  const pf = p.toProc(from), pt = p.toProc(to)
  const math = mathNodes(p.tree, pf, pt)
  if (math.length && onlyMath(p.text, pf, pt, math)) return math.some((n) => mathInner(p.text, n.start, n.end, n.display))
  const s = snapInContainer(p, pf, pt)
  return !!s && doc.slice(p.toOrig(s.from), p.toOrig(s.to)) === p.text.slice(s.from, s.to)
}

/**
 * Whether [from, to) lies in formulas only. Bold and italic have no effect
 * there (KaTeX ignores the surrounding markdown emphasis), so the toolbar
 * disables them.
 */
export function selectionIsMathOnly(doc: string, from: number, to: number): boolean {
  ;[from, to] = trimRange(doc, from, to)
  if (from === to) return false
  const p = parse(doc)
  const pf = p.toProc(from), pt = p.toProc(to)
  const math = mathNodes(p.tree, pf, pt)
  return math.length > 0 && onlyMath(p.text, pf, pt, math)
}

/**
 * The range a span-wrapping command (bold, italic) can wrap safely for the
 * selection [from, to) of `doc`: snapped out of formulas, code, links and
 * HTML elements the selection only partly covers. null when the selection
 * has no single paragraph / heading / table cell (see applyTextColor).
 */
export function safeInlineRange(doc: string, from: number, to: number): { from: number; to: number } | null {
  ;[from, to] = trimRange(doc, from, to)
  if (from === to) return null
  const p = parse(doc)
  const s = snapInContainer(p, p.toProc(from), p.toProc(to))
  if (!s) return null
  const os = p.toOrig(s.from), oe = p.toOrig(s.to)
  return doc.slice(os, oe) === p.text.slice(s.from, s.to) ? { from: os, to: oe } : null
}

// ---------------------------------------------------------------------------
// Preview → source: visible characters of a block

/** Placeholder character for one formula in a CharMap. */
export const MATH_CHAR = '￼'

/**
 * The visible non-whitespace characters of a rendered block and, per
 * character, its [start, end) in the original source (-1: not mappable, e.g.
 * text with an entity). A formula is one MATH_CHAR spanning the whole formula.
 * The preview compares `chars` with the same walk over the DOM; if they differ
 * (stale render, footnotes, components that add text) nothing is written.
 */
export interface CharMap {
  chars: string
  starts: number[]
  ends: number[]
}

/** Whether src[j] is part of a continuation line's blockquote prefix (`> `). */
function inLinePrefix(src: string, j: number): boolean {
  const nl = src.lastIndexOf('\n', j - 1)
  return nl >= 0 && /^[ \t>]*$/.test(src.slice(nl + 1, j))
}

/** Text value → source alignment; null when a source character cannot be explained (entities). */
function alignText(value: string, src: string, base: number): Array<[number, number]> | null {
  const out: Array<[number, number]> = []
  let j = 0
  for (const ch of value) {
    if (/\s/.test(ch)) {
      if (/\s/.test(src[j] ?? '')) j++
      continue
    }
    while (j < src.length && src[j] !== ch) {
      if (/\s/.test(src[j]) || src[j] === '\\' || (src[j] === '>' && inLinePrefix(src, j))) j++
      else return null
    }
    if (j >= src.length) return null
    out.push([base + j, base + j + 1])
    j++
  }
  return out
}

function pushInline(nodes: PhrasingContent[], p: Parsed, map: { chars: string[]; starts: number[]; ends: number[] }) {
  const add = (ch: string, s: number, e: number) => {
    map.chars.push(ch)
    map.starts.push(s < 0 ? -1 : p.toOrig(s))
    map.ends.push(e < 0 ? -1 : p.toOrig(e))
  }
  for (const n of nodes) {
    const s = startOf(n), e = endOf(n)
    if (n.type === 'text') {
      const aligned = alignText(n.value, p.text.slice(s, e), s)
      const visible = [...n.value].filter((c) => !/\s/.test(c))
      visible.forEach((ch, i) => (aligned ? add(ch, aligned[i][0], aligned[i][1]) : add(ch, -1, -1)))
    } else if (n.type === 'inlineCode') {
      for (const ch of n.value) if (!/\s/.test(ch)) add(ch, s, e)
    } else if (n.type === 'inlineMath') {
      add(MATH_CHAR, s, e)
    } else if ('children' in n) {
      pushInline(n.children as PhrasingContent[], p, map)
    }
    // html, break, image, footnoteReference: no visible text of their own here.
  }
}

/**
 * CharMap of the paragraph or heading starting on 1-based original `line`, or
 * with `cell` of that table cell (row and column index, header row = 0) of the
 * markdown table starting on `line`. null when there is none.
 */
export function sourceCharMap(doc: string, line: number, cell?: { row: number; col: number }): CharMap | null {
  const p = parse(doc)
  let block: ContainerNode | null = null
  const visit = (node: Root | RootContent) => {
    if (block || !('children' in node)) return
    for (const child of node.children as RootContent[]) {
      if (p.origLine(p.toOrig(startOf(child))) === line) {
        if (!cell && (child.type === 'paragraph' || child.type === 'heading')) {
          block = child
          return
        }
        if (cell && child.type === 'table') {
          block = child.children[cell.row]?.children[cell.col] ?? null
          if (block) return
        }
      }
      visit(child)
    }
  }
  visit(p.tree)
  if (!block) return null
  const map = { chars: [] as string[], starts: [] as number[], ends: [] as number[] }
  pushInline((block as ContainerNode).children as PhrasingContent[], p, map)
  return { chars: map.chars.join(''), starts: map.starts, ends: map.ends }
}

/** Original [from, to) of the display formula starting on 1-based `line`, or null. */
export function sourceDisplayMathAt(doc: string, line: number): { from: number; to: number } | null {
  const p = parse(doc)
  let found: { from: number; to: number } | null = null
  const visit = (node: Root | RootContent) => {
    if (found) return
    if (node.type === 'math' && p.origLine(p.toOrig(startOf(node))) === line) {
      found = { from: p.toOrig(startOf(node)), to: p.toOrig(endOf(node)) }
      return
    }
    if ('children' in node) (node.children as RootContent[]).forEach(visit)
  }
  visit(p.tree)
  return found
}
