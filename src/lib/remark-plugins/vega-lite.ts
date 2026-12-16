import type { Node } from 'unist'

interface CodeNode extends Node {
  type: 'code'
  lang?: string
  meta?: string
  value?: string
}

interface ParentNode extends Node {
  children: Node[]
}

/**
 * Convert ```vega-lite fences (and ```agate fences) into <vega-lite-chart>
 * elements. Two body forms:
 *
 * - Inline JSON (```vega-lite, or ```agate with a JSON body): the Vega-Lite spec
 *   rides verbatim in `data-spec` — the same block the Obsidian plugins "Vega
 *   Visualizations" / "Agate" render.
 * - Agate's file form (```agate with `spec: charts/name.vl.json`): the file name
 *   rides in `data-src` and is resolved against the skript files in
 *   markdown-components.tsx; the component fetches it client-side.
 *
 * Rendering happens client-side in src/components/markdown/vega-lite-chart.tsx,
 * which loads vega + vega-lite + vega-embed with a dynamic import only when a
 * chart is on the page. The JSON is not validated here; a parse error shows in
 * the component. An empty fence, or an ```agate body that is neither JSON nor
 * has a `spec:` line, is left alone and ends up as a plain code block.
 *
 * Walks every container (callouts, list items, <flex-item>).
 * Must run before remarkCodeEditor / remarkCodeCopy, which claim every fence.
 * Helpers for the component: src/lib/vega-lite.ts.
 */
export function remarkVegaLite() {
  return (tree: Node) => {
    walk(tree)
  }
}

function walk(node: Node): void {
  const parent = node as ParentNode
  if (!Array.isArray(parent.children)) return

  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i] as CodeNode
    if (child.type === 'code' && (child.lang === 'vega-lite' || child.lang === 'agate')) {
      const source = (child.value || '').trim()
      if (!source) continue
      if (source.startsWith('{')) {
        parent.children[i] = {
          type: 'html',
          value: `<vega-lite-chart data-spec="${escapeAttribute(source)}"></vega-lite-chart>`,
        } as Node
        continue
      }
      // Only `spec` is used; other Agate keys (one `key: value` per line) are ignored.
      const specFile = child.lang === 'agate' ? parseAgateSpecFile(source) : undefined
      if (specFile) {
        parent.children[i] = {
          type: 'html',
          value: `<vega-lite-chart data-src="${escapeAttribute(specFile)}"></vega-lite-chart>`,
        } as Node
        continue
      }
    }
    walk(child)
  }
}

/** `spec: x.vl.json` / `spec: "x.vl.json"` → `x.vl.json`; undefined if absent or empty. */
export function parseAgateSpecFile(body: string): string | undefined {
  for (const line of body.split('\n')) {
    const m = line.match(/^\s*spec\s*:\s*(.+?)\s*$/)
    if (m) return m[1].replace(/^["']|["']$/g, '').trim() || undefined
  }
  return undefined
}

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
