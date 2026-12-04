/**
 * Theme-aware named color palette — single source of truth shared by:
 *   - The toolbar text-color / highlight-color buttons (emit class names)
 *   - The rehypeColorClasses post-render plugin (rewrites known palette
 *     values found in inline styles to class names)
 *   - The CSS in globals.css (defines `--es-color-*` / `--es-bg-*` tokens
 *     per theme and `.es-color-*` / `.es-bg-*` class rules)
 *
 * Names + light/dark values were chosen from the prod corpus — see the
 * survey results in /home/chris/.claude/plans/. Names are lowercase so they
 * match what authors already type in `\textcolor{NAME}{…}` in KaTeX, which
 * lets legacy content auto-theme via the rewriter.
 */

/**
 * Foreground (text) palette names — class is `es-color-${name}`.
 * `text` is the page's normal text color (--foreground), for components that
 * want "whatever body text is" as a palette value (e.g. <banner text="text">).
 */
export const TEXT_COLOR_NAMES = [
  'text',
  'cyan',
  'lightgreen',
  'green',
  'orange',
  'red',
  'blue',
  'violet',
  'purple',
  'lightblue',
] as const

/**
 * Highlight (background) palette names — class is `es-bg-${name}`.
 * `paper` is the page background (--card), `muted` the UI's muted surface
 * (--muted) — theme surfaces rather than tints, for <banner color="…"> etc.
 */
export const HIGHLIGHT_COLOR_NAMES = [
  'paper',
  'muted',
  'yellow',
  'green',
  'blue',
  'pink',
  'orange',
  'red',
  'purple',
] as const

/**
 * The text colors offered in the editor (Home ribbon "Text Color" and the
 * floating selection toolbar), in display order. `cssVar` is the theme token
 * the swatch shows (globals.css). `text` is left out: it is the normal color.
 */
export const TEXT_COLOR_SWATCHES: ReadonlyArray<{ name: TextColorName; label: string; cssVar: string }> = [
  { name: 'red', label: 'Red', cssVar: '--es-color-red' },
  { name: 'orange', label: 'Orange', cssVar: '--es-color-orange' },
  { name: 'lightgreen', label: 'Light green', cssVar: '--es-color-lightgreen' },
  { name: 'green', label: 'Green', cssVar: '--es-color-green' },
  { name: 'cyan', label: 'Cyan', cssVar: '--es-color-cyan' },
  { name: 'lightblue', label: 'Light blue', cssVar: '--es-color-lightblue' },
  { name: 'blue', label: 'Blue', cssVar: '--es-color-blue' },
  { name: 'violet', label: 'Violet', cssVar: '--es-color-violet' },
  { name: 'purple', label: 'Purple', cssVar: '--es-color-purple' },
]

export type TextColorName = (typeof TEXT_COLOR_NAMES)[number]
export type HighlightColorName = (typeof HIGHLIGHT_COLOR_NAMES)[number]

/**
 * Hex aliases — old toolbar versions and ad-hoc hex usage that should map to
 * a palette token. Drives the post-render rewriter so legacy content themes
 * without a content migration. Hex keys are lowercase, no whitespace.
 */
export const TEXT_COLOR_HEX_ALIASES: Record<string, TextColorName> = {
  // Old text-color toolbar palette
  '#dc2626': 'red',
  '#2563eb': 'blue',
  '#16a34a': 'green',
  '#9333ea': 'purple', // by far the most common (469 prod uses)
  '#ea580c': 'orange',
}

export const HIGHLIGHT_COLOR_HEX_ALIASES: Record<string, HighlightColorName> = {
  // Old highlight-color toolbar palette
  '#fef08a': 'yellow',
  '#bbf7d0': 'green',
  '#bfdbfe': 'blue',
  '#fbcfe8': 'pink',
  '#fed7aa': 'orange',
  '#fff455': 'yellow', // close cousin used a couple times
  '#4ccd99': 'green',
}

const TEXT_COLOR_SET = new Set<string>(TEXT_COLOR_NAMES)
const HIGHLIGHT_COLOR_SET = new Set<string>(HIGHLIGHT_COLOR_NAMES)

/**
 * Resolve a CSS color value to a palette text-color name, or null if it isn't
 * in the palette. Accepts both bare names (`"cyan"`) and known hex aliases
 * (`"#9333ea"`).
 */
export function resolveTextColor(value: string): TextColorName | null {
  const v = value.trim().toLowerCase()
  if (TEXT_COLOR_SET.has(v)) return v as TextColorName
  if (v in TEXT_COLOR_HEX_ALIASES) return TEXT_COLOR_HEX_ALIASES[v]
  return null
}

export function resolveHighlightColor(value: string): HighlightColorName | null {
  const v = value.trim().toLowerCase()
  if (HIGHLIGHT_COLOR_SET.has(v)) return v as HighlightColorName
  if (v in HIGHLIGHT_COLOR_HEX_ALIASES) return HIGHLIGHT_COLOR_HEX_ALIASES[v]
  return null
}
