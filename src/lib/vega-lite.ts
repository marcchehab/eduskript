/**
 * Pure helpers for Vega-Lite charts (```vega-lite / ```agate fences).
 * Pipeline: src/lib/remark-plugins/vega-lite.ts → <vega-lite-chart> →
 * markdown-components.tsx (file lookup) → src/components/markdown/vega-lite-chart.tsx.
 * No vega import here: this module is in the common bundle.
 */
import { cacheBustedUrl, type SkriptFilesData } from './skript-files'

/** Skript files a spec can load as `data.url` (vega's loader parses csv/tsv/json). */
const DATA_FILE = /\.(csv|tsv|json)$/i

/** `http:`, `https:`, `data:`, `blob:`, `/abs`, `//host` — left as they are. */
const ABSOLUTE_URL = /^([a-z][a-z0-9+.-]*:|\/)/i

/**
 * Data files of the skript by name → cache-busted URL (see cacheBustedUrl).
 * With `onlyIn`, keeps the files whose basename occurs in that text: an inline
 * spec then ships only the files it can reference instead of every csv/json of
 * the skript. A spec file is fetched later, so its caller passes no filter.
 * O(files).
 */
export function vegaDataFiles(files: SkriptFilesData | undefined, onlyIn?: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const f of Object.values(files?.files ?? {})) {
    if (!DATA_FILE.test(f.name)) continue
    if (onlyIn !== undefined && !onlyIn.includes(basename(f.name))) continue
    out[f.name] = cacheBustedUrl(f)
  }
  return out
}

/**
 * Replace relative `url` strings (e.g. `"data": {"url": "bevoelkerung.csv"}`)
 * with the matching skript file URL, looked up by full name, then by basename
 * (`data/x.csv` → `x.csv`). Absolute URLs stay. A relative URL with no match is
 * kept and its name pushed to `missing`, so the component can report it instead
 * of letting vega fetch it relative to the page URL (a 404).
 *
 * Walks the whole spec (layers, concat, lookup `from.data`), O(spec size). Any
 * string-valued `url` key counts, also inside `usermeta`; an image mark's
 * `{"url": {"value": "x.png"}}` is not resolved (object value).
 */
export function resolveDataUrls(node: unknown, dataFiles: Record<string, string>, missing: string[] = []): unknown {
  if (Array.isArray(node)) return node.map((n) => resolveDataUrls(n, dataFiles, missing))
  if (!node || typeof node !== 'object') return node
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (k === 'url' && typeof v === 'string' && !ABSOLUTE_URL.test(v)) {
      const hit = dataFiles[v] ?? dataFiles[basename(v)]
      if (hit === undefined) missing.push(v)
      out[k] = hit ?? v
    } else {
      out[k] = resolveDataUrls(v, dataFiles, missing)
    }
  }
  return out
}

/**
 * A spec without a top-level `width` is drawn at the container width. Not for
 * composite views (concat/facet/repeat): vega-lite ignores a top-level
 * "container" width there and warns, so they keep their own sizing.
 */
export function withContainerWidth(spec: Record<string, unknown>): Record<string, unknown> {
  if (spec.width !== undefined) return spec
  if (['concat', 'hconcat', 'vconcat', 'facet', 'repeat'].some((k) => k in spec)) return spec
  return { autosize: { type: 'fit-x', contains: 'padding' }, ...spec, width: 'container' }
}

function basename(path: string): string {
  return path.split('/').pop() ?? path
}
