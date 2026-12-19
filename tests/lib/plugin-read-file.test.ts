import { describe, it, expect, vi } from 'vitest'
import {
  PLUGIN_READ_FILE_MAX_BYTES,
  pluginReadableFiles,
  readPluginFile,
  resolvePluginFile,
} from '@/lib/plugin-read-file'
import { createSkriptFiles } from '@/lib/skript-files'
import { PLUGIN_SDK_SOURCE, PLUGIN_STANDALONE_SDK_SOURCE } from '@/lib/plugin-sdk'

const files = createSkriptFiles([
  { id: 'f1', name: 'lustrum-data.json', url: 'https://s3.example/abc.json', updatedAt: '2026-12-01T10:00:00.000Z' },
  { id: 'f2', name: 'werte.csv', url: 'https://s3.example/def.csv' },
  { id: 'f3', name: 'bild.png', url: 'https://s3.example/ghi.png' },
  { id: 'f4', name: 'Daten Ä.TSV' },
])

function response(body: string, headers: Record<string, string> = {}, status = 200) {
  return new Response(body, { status, headers })
}

describe('resolvePluginFile', () => {
  it('resolves by exact name and by basename', () => {
    const a = resolvePluginFile(files, 'lustrum-data.json')
    const b = resolvePluginFile(files, 'some/dir/lustrum-data.json')
    expect('file' in a && a.file.id).toBe('f1')
    expect('file' in b && b.file.id).toBe('f1')
  })

  it('resolves percent-encoded names and upper-case extensions', () => {
    const r = resolvePluginFile(files, 'Daten%20%C3%84.TSV')
    expect('file' in r && r.file.id).toBe('f4')
    expect('contentType' in r && r.contentType).toBe('text/tab-separated-values')
  })

  it('errors on a missing file, naming it', () => {
    expect(resolvePluginFile(files, 'nope.json')).toEqual({ error: 'readFile: file "nope.json" not found in this skript' })
  })

  it('refuses non-text formats', () => {
    const r = resolvePluginFile(files, 'bild.png')
    expect('error' in r && r.error).toMatch(/not a text file/)
  })

  it('refuses URLs, even when the basename exists in the skript', () => {
    for (const name of ['https://evil.example/lustrum-data.json', 'data:application/json,{}', 'blob:x']) {
      const r = resolvePluginFile(files, name)
      expect('error' in r && r.error).toMatch(/is a URL/)
    }
  })

  it('errors without a skript and on bad names', () => {
    expect('error' in resolvePluginFile(undefined, 'a.json')).toBe(true)
    expect('error' in resolvePluginFile(files, '')).toBe(true)
    expect('error' in resolvePluginFile(files, 42)).toBe(true)
  })
})

describe('readPluginFile', () => {
  it('returns text, content type and updatedAt; cache-busts by updatedAt', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response('{"a":1}'))
    const r = await readPluginFile(files, 'lustrum-data.json', fetchImpl)
    expect(r).toEqual({ name: 'lustrum-data.json', text: '{"a":1}', contentType: 'application/json', updatedAt: '2026-12-01T10:00:00.000Z' })
    expect(fetchImpl).toHaveBeenCalledWith(`https://s3.example/abc.json?v=${Date.parse('2026-12-01T10:00:00.000Z')}`)
  })

  it('updatedAt is null when the file list has none (SSR)', async () => {
    const r = await readPluginFile(files, 'werte.csv', vi.fn().mockResolvedValue(response('a,b')))
    expect(r).toMatchObject({ text: 'a,b', contentType: 'text/csv', updatedAt: null })
  })

  it('falls back to /api/files/{id} when the file has no URL', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response('x\ty'))
    await readPluginFile(files, 'Daten Ä.TSV', fetchImpl)
    expect(fetchImpl).toHaveBeenCalledWith('/api/files/f4')
  })

  it('decodes UTF-8', async () => {
    const r = await readPluginFile(files, 'werte.csv', vi.fn().mockResolvedValue(response('Zürich,ü')))
    expect('text' in r && r.text).toBe('Zürich,ü')
  })

  it('refuses a declared Content-Length above the limit without reading the body', async () => {
    const res = response('{}', { 'content-length': String(PLUGIN_READ_FILE_MAX_BYTES + 1) })
    const spy = vi.spyOn(res, 'arrayBuffer')
    const r = await readPluginFile(files, 'lustrum-data.json', vi.fn().mockResolvedValue(res))
    expect('error' in r && r.error).toMatch(/limit is 5\.0 MB/)
    expect(spy).not.toHaveBeenCalled()
  })

  it('refuses a body above the limit when no Content-Length is sent', async () => {
    const big = 'x'.repeat(PLUGIN_READ_FILE_MAX_BYTES + 1)
    const r = await readPluginFile(files, 'lustrum-data.json', vi.fn().mockResolvedValue(response(big)))
    expect('error' in r && r.error).toMatch(/limit/)
  })

  it('accepts exactly the limit', async () => {
    const r = await readPluginFile(files, 'lustrum-data.json', vi.fn().mockResolvedValue(response('x'.repeat(PLUGIN_READ_FILE_MAX_BYTES))))
    expect('text' in r && r.text.length).toBe(PLUGIN_READ_FILE_MAX_BYTES)
  })

  it('turns HTTP and network failures into { error }', async () => {
    const r1 = await readPluginFile(files, 'werte.csv', vi.fn().mockResolvedValue(response('', {}, 404)))
    expect('error' in r1 && r1.error).toMatch(/HTTP 404/)
    const r2 = await readPluginFile(files, 'werte.csv', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    expect('error' in r2 && r2.error).toMatch(/Failed to fetch/)
  })

  it('does not fetch when resolution fails', async () => {
    const fetchImpl = vi.fn()
    await readPluginFile(files, 'bild.png', fetchImpl)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('pluginReadableFiles', () => {
  it('keeps only text formats and drops videos', () => {
    const out = pluginReadableFiles({ ...files, videos: { 'v.mp4': { id: 'v', filename: 'v.mp4', provider: 'x', metadata: {} } } })
    expect(Object.keys(out.files).sort()).toEqual(['Daten Ä.TSV', 'lustrum-data.json', 'werte.csv'])
    expect(out.videos).toEqual({})
  })
})

describe('SDK', () => {
  it('iframe SDK sends plugin:readFile with the name', () => {
    expect(PLUGIN_SDK_SOURCE).toContain("request('plugin:readFile', { name: name })")
  })

  it('standalone SDK answers readFile with an error', async () => {
    // Run the standalone SDK against a minimal window stub.
    const stub: Record<string, unknown> = {
      location: { href: 'https://eduskript.org/embed/a/b', pathname: '/embed/a/b' },
      top: null as unknown, self: null as unknown,
      addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    }
    stub.top = stub; stub.self = stub
    const doc = { readyState: 'complete', documentElement: { style: {}, setAttribute() {}, }, addEventListener() {}, createElement: () => ({ setAttribute() {}, getAttribute() { return '' }, addEventListener() {} }), body: { appendChild() {} } }
    const storage = { getItem: () => null, setItem() {} }
    new Function('window', 'document', 'localStorage', 'URL', PLUGIN_STANDALONE_SDK_SOURCE)(stub, doc, storage, URL)
    const sdk = stub.eduskript as { init(): { readFile(n: string): Promise<unknown> } }
    const r = await sdk.init().readFile('lustrum-data.json')
    expect(r).toMatchObject({ error: expect.stringMatching(/standalone embed/) })
  })
})
