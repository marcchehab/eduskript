/**
 * Coloring PART of a formula: `\textcolor{NAME}{…}` around the TeX that a
 * selection covers, used by text-color-source.ts (applyTextColor) for
 * selections inside one formula, and by preview-selection.ts to map a
 * selection in rendered KaTeX back to TeX offsets. No DOM here.
 *
 * The TeX is split into items per brace level (parseLevel): single characters,
 * `{…}` groups, commands with the `{…}`/`[…]` groups that directly follow them
 * (`\frac{a}{b}`, `\sqrt[3]{x}`), and scripts (`^2`, `_{i}`). A selection is
 * widened to whole items at the deepest level containing it, e.g. selecting
 * `c` in `c^2` gives `\textcolor{green}{c}^2`, selecting the `2` gives
 * `c^{\textcolor{green}{2}}`, selecting `b` in `\frac{a}{b}` gives
 * `\frac{a}{\textcolor{green}{b}}`.
 *
 * Returns null (caller colors the whole formula instead) when the range would
 * cut `\left…\right`, `\begin…\end`, `&`, `\\`, infix `\over`-style commands
 * or comments. Greedy argument parsing is a heuristic: a command followed by
 * an unrelated `{…}` group (`\alpha{x}`) is treated as one item, and commands
 * whose arguments are not braced (`\frac12`, `\vec v`) are split wrongly; both
 * only make the colored part larger or smaller, KaTeX still parses the result
 * in the cases covered by tests. O(n²) worst case for deeply nested groups
 * (each recursion re-parses its level), n = formula length.
 */

export interface TexItem {
  kind: 'char' | 'group' | 'cmd' | 'script'
  start: number
  end: number
  /** Command name without backslash. */
  name?: string
  /** Content ranges of the argument groups ({…} and […]) / of a group / of a script argument. */
  args: Array<[number, number]>
  /** Script argument without braces (`^2`, `^\alpha`). */
  bareArg?: boolean
  /** Cutting around this item is unsafe. */
  unsafe?: boolean
}

const UNSAFE_CMDS = new Set(['left', 'right', 'middle', 'begin', 'end', 'over', 'choose', 'atop', 'above', 'brace', 'brack', '\\', 'cr', 'newline', 'hline'])

/** Index of the `}` / `]` matching the opener at `open`, or -1. */
function matchClose(s: string, open: number): number {
  const o = s[open], c = o === '{' ? '}' : ']'
  let depth = 0
  for (let i = open; i < s.length; i++) {
    const ch = s[i]
    if (ch === '\\') { i++; continue }
    if (ch === o) depth++
    else if (ch === c && --depth === 0) return i
  }
  return -1
}

/** One item starting at i (no whitespace), or null when the TeX is malformed. */
function readItem(tex: string, i: number, hi: number): TexItem | null {
  const ch = tex[i]
  if (ch === '{') {
    const close = matchClose(tex, i)
    if (close < 0 || close >= hi) return null
    return { kind: 'group', start: i, end: close + 1, args: [[i + 1, close]] }
  }
  if (ch === '\\') {
    let j = i + 1
    if (/[a-zA-Z]/.test(tex[j] ?? '')) while (j < hi && /[a-zA-Z]/.test(tex[j])) j++
    else j++
    const name = tex.slice(i + 1, j)
    const item: TexItem = { kind: 'cmd', start: i, end: j, name, args: [], unsafe: UNSAFE_CMDS.has(name) }
    // \left( / \right. take the delimiter with them.
    if ((name === 'left' || name === 'right' || name === 'middle') && j < hi) {
      while (j < hi && /\s/.test(tex[j])) j++
      if (tex[j] === '\\') { j++; while (j < hi && /[a-zA-Z]/.test(tex[j])) j++ } else j++
      item.end = j
      return item
    }
    while (j < hi && (tex[j] === '{' || tex[j] === '[')) {
      const close = matchClose(tex, j)
      if (close < 0 || close >= hi) return null
      item.args.push([j + 1, close])
      j = close + 1
    }
    item.end = j
    return item
  }
  if (ch === '^' || ch === '_') {
    let j = i + 1
    while (j < hi && /\s/.test(tex[j])) j++
    if (j >= hi) return null
    const arg = readItem(tex, j, hi)
    if (!arg || arg.kind === 'script') return null
    if (arg.kind === 'group') return { kind: 'script', start: i, end: arg.end, args: arg.args, unsafe: arg.unsafe }
    return { kind: 'script', start: i, end: arg.end, args: [[arg.start, arg.end]], bareArg: true, unsafe: arg.unsafe }
  }
  if (ch === '}' || ch === ']') return null
  const cp = tex.codePointAt(i)!
  const len = cp > 0xffff ? 2 : 1
  return { kind: 'char', start: i, end: i + len, args: [], unsafe: ch === '&' || ch === '%' || ch === '#' }
}

/** Items of the brace level [lo, hi), or null when it does not parse. */
export function parseLevel(tex: string, lo: number, hi: number): TexItem[] | null {
  const items: TexItem[] = []
  let i = lo
  while (i < hi) {
    if (/\s/.test(tex[i])) { i++; continue }
    const it = readItem(tex, i, hi)
    if (!it) return null
    items.push(it)
    i = it.end
  }
  return items
}

const isColorCmd = (it: TexItem) => it.kind === 'cmd' && it.name === 'textcolor' && it.args.length === 2

/** Body text of `\textcolor{…}{body}` items replaced into their range. */
function stripColors(tex: string, items: TexItem[], a: number, b: number): string {
  let out = '', cur = a
  for (const it of items) {
    if (it.start < a || it.end > b || !isColorCmd(it)) continue
    out += tex.slice(cur, it.start) + tex.slice(it.args[1][0], it.args[1][1])
    cur = it.end
  }
  return out + tex.slice(cur, b)
}

export interface TexColorEdit {
  /** The new formula TeX. */
  tex: string
  /** Offsets of the colored part in the new TeX. */
  selStart: number
  selEnd: number
}

function trimIn(tex: string, s: number, e: number): [number, number] {
  while (s < e && /\s/.test(tex[s])) s++
  while (e > s && /\s/.test(tex[e - 1])) e--
  return [s, e]
}

function colorLevel(tex: string, lo: number, hi: number, s: number, e: number, color: string | null): TexColorEdit | null {
  const items = parseLevel(tex, lo, hi)
  if (!items) return null
  const hit = items.filter((it) => it.start < e && it.end > s)
  if (!hit.length) return null
  const replace = (a: number, b: number, insert: string, bodyFrom: number, bodyLen: number): TexColorEdit => ({
    tex: tex.slice(0, a) + insert + tex.slice(b),
    selStart: a + bodyFrom,
    selEnd: a + bodyFrom + bodyLen,
  })
  const wrap = (body: string) => (color ? `\\textcolor{${color}}{${body}}` : body)
  const bodyOffset = color ? `\\textcolor{${color}}{`.length : 0

  if (hit.length === 1) {
    const it = hit[0]
    const argIdx = it.args.findIndex(([as, ae]) => as <= s && e <= ae)
    if (argIdx >= 0) {
      const [as, ae] = it.args[argIdx]
      const [ts, te] = trimIn(tex, as, ae)
      const whole = s <= ts && e >= te
      // Inside the body of a \textcolor: recolor it when the whole body is selected.
      if (isColorCmd(it) && argIdx === 1 && whole) {
        const body = tex.slice(as, ae)
        return replace(it.start, it.end, wrap(body), bodyOffset, body.length)
      }
      if (isColorCmd(it) && argIdx === 0) return null
      if (it.kind === 'script' && it.bareArg) {
        // ^2 → ^{\textcolor{…}{2}}: a script needs a braced argument.
        if (!color) return null
        const arg = tex.slice(as, ae)
        return replace(as, ae, `{${wrap(arg)}}`, 1 + bodyOffset, arg.length)
      }
      if (!whole || it.kind === 'cmd' || it.kind === 'script' || it.kind === 'group') {
        const inner = colorLevel(tex, as, ae, s, e, color)
        if (inner) return inner
      }
    }
  }

  // Whole items: widen a leading script to its base.
  let first = items.indexOf(hit[0])
  const last = items.indexOf(hit[hit.length - 1])
  while (first > 0 && items[first].kind === 'script') first--
  if (items[first].kind === 'script') return null
  const span = items.slice(first, last + 1)
  if (span.some((it) => it.unsafe)) return null
  const a = items[first].start, b = items[last].end
  if (span.length === 1 && isColorCmd(span[0])) {
    const [bs, be] = span[0].args[1]
    const body = tex.slice(bs, be)
    return replace(a, b, wrap(body), bodyOffset, body.length)
  }
  const body = stripColors(tex, span, a, b)
  if (!color && body === tex.slice(a, b)) return null
  return replace(a, b, wrap(body), bodyOffset, body.length)
}

/**
 * Color [s, e) of the formula TeX `tex` (offsets into tex), null color removes.
 * null when the range cannot be colored on its own (see file header).
 */
export function colorTexRange(tex: string, s: number, e: number, color: string | null): TexColorEdit | null {
  ;[s, e] = trimIn(tex, s, e)
  if (s >= e) return null
  return colorLevel(tex, 0, tex.length, s, e, color)
}

// ---------------------------------------------------------------------------
// Instrumentation for the preview

/** Commands whose arguments are text, names or options, not math to split. */
const OPAQUE = new Set(['text', 'textrm', 'textbf', 'textit', 'mathrm', 'operatorname', 'ce', 'pu', 'color', 'htmlClass', 'htmlId', 'htmlData', 'htmlStyle', 'label', 'tag', 'begin', 'end'])

export interface InstrumentedTex {
  tex: string
  /** [start, end) in the original TeX of the token with class `es-tok-<index>`. */
  tokens: Array<[number, number]>
}

/**
 * The formula with each leaf token wrapped in `\htmlClass{es-tok-N}{…}`, so a
 * KaTeX render (trust: htmlClass) tells which rendered glyph comes from which
 * TeX range. With `wrapCommands = false` only single characters are wrapped
 * (fallback when a wrapped command breaks KaTeX, e.g. `\vec v`). null when the
 * TeX does not parse.
 */
export function instrumentTex(tex: string, wrapCommands = true): InstrumentedTex | null {
  const tokens: Array<[number, number]> = []
  const tok = (a: number, b: number) => {
    tokens.push([a, b])
    return `\\htmlClass{es-tok-${tokens.length - 1}}{${tex.slice(a, b)}}`
  }
  const level = (lo: number, hi: number): string | null => {
    const items = parseLevel(tex, lo, hi)
    if (!items) return null
    let out = '', cur = lo
    for (const it of items) {
      out += tex.slice(cur, it.start)
      let piece: string | null
      if (it.kind === 'char') {
        piece = it.unsafe || /[~'{}]/.test(tex[it.start]) ? tex.slice(it.start, it.end) : tok(it.start, it.end)
      } else if (it.kind === 'group') {
        const inner = level(it.args[0][0], it.args[0][1])
        piece = inner === null ? null : `{${inner}}`
      } else if (it.kind === 'script') {
        const [as, ae] = it.args[0]
        if (it.bareArg) {
          const sub = level(as, ae)
          piece = sub === null ? null : `${tex[it.start]}{${sub}}`
        } else {
          const sub = level(as, ae)
          piece = sub === null ? null : `${tex.slice(it.start, as)}${sub}}`
        }
      } else if (it.unsafe || OPAQUE.has(it.name!)) {
        piece = tex.slice(it.start, it.end)
      } else if (!it.args.length) {
        piece = wrapCommands ? tok(it.start, it.end) : tex.slice(it.start, it.end)
      } else {
        // Command with arguments: keep the command, instrument the arguments.
        let p = '', c = it.start
        for (const [k, [as, ae]] of it.args.entries()) {
          const keep = it.name === 'textcolor' && k === 0
          const sub = keep ? tex.slice(as, ae) : level(as, ae)
          if (sub === null) return null
          p += tex.slice(c, as) + sub
          c = ae
        }
        piece = p + tex.slice(c, it.end)
      }
      if (piece === null) return null
      out += piece
      cur = it.end
    }
    return out + tex.slice(cur, hi)
  }
  const out = level(0, tex.length)
  return out === null ? null : { tex: out, tokens }
}
