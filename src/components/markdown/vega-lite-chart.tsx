'use client'

import { useEffect, useRef, useState } from 'react'
import { useTheme } from 'next-themes'
import { resolveDataUrls, withContainerWidth } from '@/lib/vega-lite'

/**
 * Renders a ```vega-lite / ```agate fence (see src/lib/remark-plugins/vega-lite.ts,
 * helpers in src/lib/vega-lite.ts).
 *
 * Bundle: vega 6 + vega-lite 6 + vega-embed 7 come in through a dynamic import,
 * so they land in separate chunks that only pages with a chart request
 * (Turbopack build 2026-12: ~875 KB minified / ~297 KB gzip over three chunks,
 * the vega one alone 770 KB / 264 KB).
 * This file itself is small and statically imported by markdown-components.tsx,
 * like MermaidDiagram.
 *
 * Expressions: embedded with `ast: true`, so vega evaluates spec expressions
 * with vega-interpreter (shipped inside vega-embed) instead of compiling them
 * with `new Function`. Spec text is author content shown to other users; the
 * interpreter keeps a crafted expression from turning into script. Slower than
 * codegen, irrelevant at worksheet data sizes.
 *
 * Theme: in dark mode vega-embed's "dark" theme (vega-themes) is applied, the
 * background is forced transparent. Explicit colours in the spec (e.g. a scale
 * range) win over the theme, so a spec should pick series colours that read on
 * both backgrounds. A theme switch re-embeds the chart.
 *
 * Width: see withContainerWidth (container width unless the spec sets `width`).
 *
 * Files: `srcUrl` (an ```agate `spec:` file) is fetched here; relative `data.url`
 * entries are swapped for the skript file URLs in `dataFiles` before vega sees
 * the spec. Both URLs are cache-busted by markdown-components (cacheBustedUrl).
 * The fetches go to the public S3 bucket, cross-origin: they rely on its CORS
 * rule, like every other client-side file fetch (SQL databases, code assets).
 *
 * Limitations: not SSR-rendered. Server HTML holds an empty placeholder; the
 * chart appears after hydration + chunk load (+ fetches). The print view
 * paginates the live DOM and re-runs when the content height changes, so a
 * loaded chart prints (as SVG); printing before it loaded prints the empty box.
 * <ai-feedback> only captures <img> elements (ai-feedback.tsx), so a vega chart
 * is invisible to it — use ```plot or an uploaded image for tasks graded on a
 * figure. Rendering a static <img> from view.toSVG() would fix both but drops
 * the hover tooltips; not done.
 */
export function VegaLiteChart({ spec, srcUrl, srcName, dataFiles }: {
  spec: string
  /** URL of a .vl.json skript file (```agate `spec:` form); fetched client-side. */
  srcUrl?: string
  /** Name as written in the markdown; set means "spec comes from a file". */
  srcName?: string
  /** Skript data files by name → URL, for relative `data.url` entries. */
  dataFiles?: Record<string, string>
}) {
  const { resolvedTheme: themeResolved, forcedTheme } = useTheme()
  const resolvedTheme = forcedTheme ?? themeResolved
  const ref = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  // markdown-components builds a new dataFiles object per render; key on content
  // so the chart is not re-embedded on every parent render.
  const dataKey = dataFiles ? JSON.stringify(dataFiles) : ''

  useEffect(() => {
    let cancelled = false
    let finalize: (() => void) | undefined
    const dark = resolvedTheme === 'dark'

    // Own tooltip instead of vega-tooltip: moving between adjacent marks makes vega
    // call hide (value null) and then show. vega-tooltip empties and hides its box in
    // between, which blinks. Here a hide is deferred 120 ms and cancelled by the next
    // show, so the box keeps its content while the pointer moves along the chart.
    const tip = document.createElement('div')
    tip.className = 'vega-lite-tooltip'
    Object.assign(tip.style, {
      position: 'fixed', zIndex: '1000', pointerEvents: 'none', display: 'none',
      padding: '6px 8px', borderRadius: '4px', font: '12px/1.4 system-ui, sans-serif',
      boxShadow: '0 2px 8px rgba(0,0,0,.25)', whiteSpace: 'nowrap',
      background: dark ? '#1f2937' : '#ffffff', color: dark ? '#f3f4f6' : '#111827',
      border: `1px solid ${dark ? '#374151' : '#d1d5db'}`,
    })
    document.body.appendChild(tip)
    let hideTimer: ReturnType<typeof setTimeout> | undefined
    const esc = (v: unknown) =>
      String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
    const tooltip = (_h: unknown, event: MouseEvent, _item: unknown, value: unknown) => {
      if (value == null || value === '') {
        clearTimeout(hideTimer)
        hideTimer = setTimeout(() => { tip.style.display = 'none' }, 120)
        return
      }
      clearTimeout(hideTimer)
      if (typeof value === 'object') {
        const { title, ...rest } = value as Record<string, unknown>
        tip.innerHTML = (title != null ? `<div style="font-weight:600;margin-bottom:2px">${esc(title)}</div>` : '') +
          Object.entries(rest).map(([k, v]) =>
            `<div><span style="opacity:.7">${esc(k)}:</span> ${esc(v)}</div>`).join('')
      } else {
        tip.textContent = String(value)
      }
      tip.style.display = 'block'
      const pad = 12, w = tip.offsetWidth, h = tip.offsetHeight
      const x = event.clientX + pad + w > window.innerWidth ? event.clientX - pad - w : event.clientX + pad
      const y = event.clientY + pad + h > window.innerHeight ? event.clientY - pad - h : event.clientY + pad
      tip.style.left = `${Math.max(0, x)}px`
      tip.style.top = `${Math.max(0, y)}px`
    }

    const loadSpec = async (): Promise<Record<string, unknown>> => {
      let text = spec
      if (srcName !== undefined) {
        if (!srcUrl) throw new Error(`Vega-Lite: file not found in skript files — ${srcName}`)
        const res = await fetch(srcUrl)
        if (!res.ok) throw new Error(`Vega-Lite: could not load ${srcName} (HTTP ${res.status})`)
        text = await res.text()
      }
      let parsed: unknown
      try {
        parsed = JSON.parse(text)
      } catch (e) {
        throw new Error(`Vega-Lite: invalid JSON${srcName ? ` in ${srcName}` : ''} — ${e instanceof Error ? e.message : String(e)}`)
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(`Vega-Lite: the spec${srcName ? ` in ${srcName}` : ''} must be a JSON object`)
      }
      const missing: string[] = []
      const resolved = resolveDataUrls(parsed, dataKey ? JSON.parse(dataKey) : {}, missing) as Record<string, unknown>
      if (missing.length) {
        throw new Error(`Vega-Lite: data file not found in skript files — ${[...new Set(missing)].join(', ')}`)
      }
      return withContainerWidth(resolved)
    }

    const fail = (e: unknown) => {
      if (cancelled) return
      ref.current?.replaceChildren()
      setReady(false)
      setError(e instanceof Error ? e.message : String(e))
    }

    Promise.all([import('vega-embed'), loadSpec()]).then(async ([{ default: embed }, finalSpec]) => {
      if (cancelled || !ref.current) return
      try {
        const result = await embed(ref.current, finalSpec as never, {
          actions: false,
          renderer: 'svg',
          ast: true,
          theme: dark ? 'dark' : undefined,
          config: { background: 'transparent' },
          tooltip: tooltip as never,
        })
        if (cancelled) {
          result.finalize()
          return
        }
        finalize = result.finalize
        setError(null)
        setReady(true)
      } catch (e) {
        fail(e)
      }
    }).catch(fail)

    return () => {
      cancelled = true
      clearTimeout(hideTimer)
      tip.remove()
      finalize?.()
    }
  }, [spec, srcUrl, srcName, dataKey, resolvedTheme])

  // The chart container stays mounted (collapsed, not display:none) in the error
  // state: the effect embeds into it, so a fixed spec in the live preview renders
  // again without a remount, and a "container" width is measured correctly.
  return (
    <>
      {error && (
        <pre className="vega-lite-error text-sm text-red-600 dark:text-red-400 whitespace-pre-wrap border border-red-200 dark:border-red-900 rounded p-3 my-4">
          {error}
        </pre>
      )}
      <div
        ref={ref}
        className="vega-lite-chart not-prose w-full"
        style={error ? { height: 0, overflow: 'hidden' } : ready ? { margin: '1rem 0' } : { margin: '1rem 0', minHeight: '6rem' }}
        aria-busy={!ready && !error}
      />
    </>
  )
}
