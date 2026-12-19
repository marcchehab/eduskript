/**
 * plugin.readFile(name): the host reads a file of the page's skript and hands
 * the text to the plugin iframe via postMessage. The plugin CSP stays closed
 * (no fetch to S3 from inside the iframe, see PLUGIN_CSP in plugin-sdk.ts).
 *
 * Callers:
 * - components/markdown/plugin-container.tsx — embedded plugin, files of the
 *   skript the page belongs to (the same SkriptFilesData images/vega-lite use).
 * - components/dashboard/plugin-editor.tsx — preview, test files the author
 *   picks locally (kept in memory, never uploaded).
 * The standalone /embed page has no skript: its SDK answers with an error.
 *
 * Only names in that list resolve (resolveFile, then the basename) — never an
 * arbitrary URL. Text formats only, at most PLUGIN_READ_FILE_MAX_BYTES.
 * The whole file is read into memory once per call; there is no host-side cache
 * beyond the browser's HTTP cache.
 */
import { cacheBustedUrl, resolveFile, type SkriptFile, type SkriptFilesData } from './skript-files'

export const PLUGIN_READ_FILE_MAX_BYTES = 5 * 1024 * 1024

const CONTENT_TYPES: Record<string, string> = {
  json: 'application/json',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  txt: 'text/plain',
  js: 'text/javascript',
}

export const PLUGIN_READ_FILE_EXTENSIONS = Object.keys(CONTENT_TYPES).map((e) => `.${e}`)

export type PluginReadFileResult =
  | { name: string; text: string; contentType: string; updatedAt: string | null }
  | { error: string }

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : ''
}

/**
 * The text-format files only, no videos: what a <plugin> embed gets as its
 * `files` prop, so the page payload does not carry every image of the skript
 * once per plugin. O(files).
 */
export function pluginReadableFiles(files: SkriptFilesData): SkriptFilesData {
  const out: Record<string, SkriptFile> = {}
  for (const [key, file] of Object.entries(files.files)) {
    if (CONTENT_TYPES[extensionOf(file.name)]) out[key] = file
  }
  return { env: files.env, files: out, videos: {} }
}

/** Resolve a plugin's file name against the skript files. No network. */
export function resolvePluginFile(
  files: SkriptFilesData | null | undefined,
  name: unknown,
): { file: SkriptFile; contentType: string } | { error: string } {
  if (typeof name !== 'string' || !name.trim()) return { error: 'readFile: file name missing' }
  const wanted = name.trim()
  if (/^[a-z][a-z0-9+.-]*:/i.test(wanted)) {
    return { error: `readFile: "${wanted}" is a URL; only files of this skript can be read` }
  }
  if (!files) return { error: 'readFile: no skript here (plugin not embedded on a skript page)' }
  const file = resolveFile(files, wanted) ?? resolveFile(files, wanted.split('/').pop() ?? wanted)
  if (!file) return { error: `readFile: file "${wanted}" not found in this skript` }
  const contentType = CONTENT_TYPES[extensionOf(file.name)]
  if (!contentType) {
    return { error: `readFile: "${file.name}" is not a text file (allowed: ${PLUGIN_READ_FILE_EXTENSIONS.join(', ')})` }
  }
  return { file, contentType }
}

function tooLarge(name: string, bytes: number): { error: string } {
  const mb = (n: number) => (n / 1024 / 1024).toFixed(1)
  return { error: `readFile: "${name}" is ${mb(bytes)} MB, limit is ${mb(PLUGIN_READ_FILE_MAX_BYTES)} MB` }
}

/** Resolve, fetch (cache-busted by updatedAt) and decode as UTF-8. Never throws. */
export async function readPluginFile(
  files: SkriptFilesData | null | undefined,
  name: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<PluginReadFileResult> {
  const resolved = resolvePluginFile(files, name)
  if ('error' in resolved) return resolved
  const { file, contentType } = resolved
  try {
    const res = await fetchImpl(cacheBustedUrl(file))
    if (!res.ok) return { error: `readFile: "${file.name}" could not be loaded (HTTP ${res.status})` }
    const declared = Number(res.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > PLUGIN_READ_FILE_MAX_BYTES) return tooLarge(file.name, declared)
    const buf = await res.arrayBuffer()
    if (buf.byteLength > PLUGIN_READ_FILE_MAX_BYTES) return tooLarge(file.name, buf.byteLength)
    const updatedAt = file.updatedAt ? new Date(file.updatedAt) : null
    return {
      name: file.name,
      text: new TextDecoder('utf-8').decode(buf),
      contentType,
      updatedAt: updatedAt && !Number.isNaN(updatedAt.getTime()) ? updatedAt.toISOString() : null,
    }
  } catch (e) {
    return { error: `readFile: "${file.name}" could not be loaded (${e instanceof Error ? e.message : String(e)})` }
  }
}
