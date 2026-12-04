/**
 * Editable preview: map a DOM selection to a source range [from, to) of the
 * page markdown, for the selection format toolbar
 * (components/dashboard/selection-format-toolbar.tsx). Returns null whenever
 * the mapping is not exact; the caller then writes nothing.
 *
 * How: both ends must lie in the same rendered paragraph / heading / list item
 * that carries its own `data-source-line-start` (rehypeSourceLine). Its visible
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
import { MATH_CHAR, sourceCharMap, sourceDisplayMathAt } from '@/lib/text-color-source'

const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li'

interface Entry {
  ch: string
  /** Boundary before the character / formula. */
  before: [Node, number]
  /** Boundary after it. */
  after: [Node, number]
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
          out.push({ ch: MATH_CHAR, before: [el.parentNode!, i], after: [el.parentNode!, i + 1] })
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

  // Inside one display formula: the whole $$…$$ block.
  const display = startEl.closest('.katex-display')
  if (display && display === endEl.closest('.katex-display')) {
    const line = Number(display.closest('[data-source-line-start]')?.getAttribute('data-source-line-start'))
    return line ? sourceDisplayMathAt(source, line) : null
  }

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
  let line = Number(block.getAttribute('data-source-line-start'))
  // remarkCallouts builds a callout's first body paragraph anew (no position);
  // it is the source paragraph that starts on the callout's line.
  if (!line && block.matches('.callout-content > p:first-child')) {
    line = Number(block.closest('blockquote[data-source-line-start]')?.getAttribute('data-source-line-start'))
  }
  if (!line) return null
  const map = sourceCharMap(source, line)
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
