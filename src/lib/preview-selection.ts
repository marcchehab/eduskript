/**
 * Editable preview: map a DOM selection to a source range [from, to) of the
 * page markdown, for the selection format toolbar
 * (components/dashboard/selection-format-toolbar.tsx). Returns null whenever
 * the mapping is not exact; the caller then writes nothing.
 *
 * How: both ends must lie in the same rendered paragraph / heading / list item
 * that carries its own `data-source-line-start` (rehypeSourceLine), or in one
 * cell of a markdown table (line from the table, row/column from the DOM;
 * HTML tables have no markdown cells and get no toolbar). Its visible
 * characters (whitespace ignored, each KaTeX formula = one MATH_CHAR) must
 * equal those of the source block on that line (sourceCharMap in
 * text-color-source.ts); the n-th visible DOM character then is the n-th
 * source character. A difference means a stale render or rendered text the
 * source does not contain (footnote numbers, callout titles, components), so
 * no toolbar there. A selection within one display formula maps to the whole
 * `$$…$$` block via its wrapper div's line.
 *
 * Exception: a callout's first paragraph renders without its `[!type] Title`
 * line, so it may match the END of the source characters if those start with
 * `[!`.
 *
 * Known limits: text that a remark plugin rewrites (flag shortcodes) or that
 * the page adds (footnote numbers, the page title h1) never matches and gets
 * no toolbar. O(n) range comparisons
 * per call for a block of n characters.
 */
import { MATH_CHAR, mathInner, sourceCharMap, sourceDisplayMathAt } from '@/lib/text-color-source'
import { instrumentTex } from '@/lib/tex-color'

type Katex = typeof import('katex').default
let katex: Katex | null = null

/**
 * Load KaTeX (and mhchem, as the renderer does) for the formula-part mapping.
 * Until it is loaded, a selection inside a formula maps to the whole formula.
 */
export function preloadKatex(): void {
  if (katex) return
  void import('katex').then(async (m) => {
    // @ts-expect-error -- side-effect module without type declarations
    await import('katex/contrib/mhchem')
    katex = m.default
  })
}

const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li, td, th'

interface Entry {
  ch: string
  /** Boundary before the character / formula. */
  before: [Node, number]
  /** Boundary after it. */
  after: [Node, number]
  /** The .katex element of a MATH_CHAR entry. */
  math?: Element
}

const elementOf = (n: Node): Element | null => (n.nodeType === Node.ELEMENT_NODE ? (n as Element) : n.parentElement)

function childIndex(n: Node): number {
  return Array.prototype.indexOf.call(n.parentNode!.childNodes, n)
}

function collect(block: Element): Entry[] {
  const out: Entry[] = []
  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.textContent ?? ''
        for (let i = 0; i < text.length; i++) {
          if (!/\s/.test(text[i])) out.push({ ch: text[i], before: [child, i], after: [child, i + 1] })
        }
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as Element
        if (el.classList.contains('katex')) {
          const i = childIndex(el)
          out.push({ ch: MATH_CHAR, before: [el.parentNode!, i], after: [el.parentNode!, i + 1], math: el })
        } else if (!el.matches('ul, ol, [aria-hidden="true"]')) {
          walk(el)
        }
      }
    }
  }
  walk(block)
  return out
}

/** -1 / 0 / 1: boundary point a is before / equal to / after b. */
function compare(a: [Node, number], b: [Node, number]): number {
  const r = document.createRange()
  r.setStart(a[0], a[1])
  // comparePoint: -1 when b is before the (collapsed) range at a, 1 when after.
  return -r.comparePoint(b[0], b[1])
}

export function resolvePreviewSelection(range: Range, source: string): { from: number; to: number } | null {
  const startEl = elementOf(range.startContainer)
  const endEl = elementOf(range.endContainer)
  if (!startEl || !endEl) return null

  // Inside one display formula: the selected part, else the whole $$…$$ block.
  const display = startEl.closest('.katex-display')
  if (display && display === endEl.closest('.katex-display')) {
    const line = Number(display.closest('[data-source-line-start]')?.getAttribute('data-source-line-start'))
    const block = line ? sourceDisplayMathAt(source, line) : null
    const k = display.querySelector('.katex')
    return block && k ? (formulaPart(k, range, source, block.from, block.to, true) ?? block) : block
  }
  const katexEl = startEl.closest('.katex')
  const inFormula = katexEl && katexEl === endEl.closest('.katex') ? katexEl : null

  const block = startEl.closest(BLOCKS)
  if (!block) return null
  let end: [Node, number] = [range.endContainer, range.endOffset]
  if (endEl.closest(BLOCKS) !== block) {
    // Triple-click ends the range at the start of the next block: accept when
    // nothing visible lies between this block's end and the range end.
    const rest = document.createRange()
    rest.setStartAfter(block)
    rest.setEnd(range.endContainer, range.endOffset)
    if (rest.toString().trim() !== '') return null
    end = [block, block.childNodes.length]
  }
  // A cell of a markdown table: the table carries the line, the DOM the row/column.
  const cell = block.matches('td, th') && block.parentElement instanceof HTMLTableRowElement
    ? { row: block.parentElement.rowIndex, col: (block as HTMLTableCellElement).cellIndex }
    : undefined
  let line = Number((cell ? block.closest('table') : block)?.getAttribute('data-source-line-start'))
  // remarkCallouts builds a callout's first body paragraph anew (no position);
  // it is the source paragraph that starts on the callout's line.
  if (!line && block.matches('.callout-content > p:first-child')) {
    line = Number(block.closest('blockquote[data-source-line-start]')?.getAttribute('data-source-line-start'))
  }
  if (!line) return null
  const map = sourceCharMap(source, line, cell)
  if (!map) return null
  const entries = collect(block)
  const domChars = entries.map((e) => e.ch).join('')
  // A callout's first paragraph renders without its `[!type] Title` part
  // (remarkCallouts moves it to the title bar): match the rest of the source.
  let skip = 0
  if (domChars !== map.chars) {
    skip = map.chars.length - domChars.length
    if (skip <= 0 || !map.chars.endsWith(domChars) || !map.chars.startsWith('[!')) return null
  }

  if (inFormula) {
    const i = entries.findIndex((e) => e.math === inFormula)
    const from = map.starts[i + skip], to = map.ends[i + skip]
    if (i < 0 || from < 0 || to < 0) return null
    return formulaPart(inFormula, range, source, from, to, false) ?? { from, to }
  }

  const start: [Node, number] = [range.startContainer, range.startOffset]
  const first = entries.findIndex((e) => compare(e.after, start) > 0)
  let last = -1
  for (let i = entries.length - 1; i >= 0; i--) {
    if (compare(entries[i].before, end) < 0) { last = i; break }
  }
  if (first < 0 || last < first) return null
  const from = map.starts[first + skip], to = map.ends[last + skip]
  if (from < 0 || to < 0 || from >= to) return null
  return { from, to }
}

/** Visible glyphs of a KaTeX render (.katex-html only; MathML is hidden). */
function glyphs(katexEl: Element): Entry[] {
  const html = katexEl.querySelector('.katex-html')
  if (!html) return []
  const out: Entry[] = []
  const walker = document.createTreeWalker(html, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n.textContent ?? ''
    for (let i = 0; i < t.length; i++) {
      if (!/[\s\u200b]/.test(t[i])) out.push({ ch: t[i], before: [n, i], after: [n, i + 1] })
    }
  }
  return out
}

/**
 * Source range of the selected part of one formula whose delimiters span
 * [from, to) of `source`, or null (caller uses the whole formula).
 *
 * The formula is rendered again with every TeX token wrapped in
 * `\htmlClass{es-tok-N}` (tex-color.ts instrumentTex); its glyph sequence must
 * equal the page's render, then the n-th selected glyph belongs to token N.
 * Differences (other KaTeX options, macros, a stale render) give null.
 * O(g) for g glyphs plus one KaTeX render per call.
 */
function formulaPart(katexEl: Element, range: Range, source: string, from: number, to: number, display: boolean): { from: number; to: number } | null {
  if (!katex) return null
  const inner = mathInner(source, from, to, display)
  if (!inner) return null
  const tex = source.slice(inner[0], inner[1])
  const real = glyphs(katexEl)
  const start: [Node, number] = [range.startContainer, range.startOffset]
  const end: [Node, number] = [range.endContainer, range.endOffset]
  const first = real.findIndex((e) => compare(e.after, start) > 0)
  let last = -1
  for (let i = real.length - 1; i >= 0; i--) {
    if (compare(real[i].before, end) < 0) { last = i; break }
  }
  if (first < 0 || last < first) return null

  for (const wrapCommands of [true, false]) {
    const inst = instrumentTex(tex, wrapCommands)
    if (!inst) return null
    let html: string
    try {
      html = katex.renderToString(inst.tex, {
        displayMode: display,
        throwOnError: true,
        strict: 'ignore',
        trust: (ctx) => ctx.command === '\\htmlClass',
      })
    } catch {
      continue
    }
    const box = document.createElement('div')
    box.innerHTML = html
    const k = box.querySelector('.katex')
    if (!k) return null
    const mine = glyphs(k)
    if (mine.map((e) => e.ch).join('') !== real.map((e) => e.ch).join('')) return null
    let a = Infinity, b = -1
    for (let i = first; i <= last; i++) {
      const el = elementOf(mine[i].before[0])?.closest('[class*="es-tok-"]')
      const m = el && /es-tok-(\d+)/.exec(el.getAttribute('class') ?? '')
      if (!m) continue
      const [s, e] = inst.tokens[Number(m[1])]
      a = Math.min(a, s)
      b = Math.max(b, e)
    }
    if (b < 0) return null
    return { from: inner[0] + a, to: inner[0] + b }
  }
  return null
}
