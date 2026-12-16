import { describe, it, expect } from 'vitest'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement, type ReactNode } from 'react'
import { remarkVegaLite, parseAgateSpecFile } from '@/lib/remark-plugins/vega-lite'
import { resolveDataUrls, vegaDataFiles, withContainerWidth } from '@/lib/vega-lite'
import { compileMarkdown } from '@/lib/markdown-compiler'
import { createSkriptFiles } from '@/lib/skript-files'

// The remark plugin alone: returns the html values it produced, or the leftover code fences.
function transform(md: string) {
  const tree = unified().use(remarkParse).use(remarkVegaLite).runSync(unified().use(remarkParse).parse(md))
  const html: string[] = []
  const code: string[] = []
  const visit = (n: { type: string; value?: string; lang?: string; children?: unknown[] }) => {
    if (n.type === 'html' && n.value?.includes('vega-lite-chart')) html.push(n.value)
    if (n.type === 'code') code.push(n.lang ?? '')
    for (const c of (n.children ?? []) as typeof n[]) visit(c)
  }
  visit(tree as never)
  return { html, code }
}

const SPEC = '{"mark": "bar", "data": {"values": [{"a": 1}]}, "encoding": {"x": {"field": "a"}}}'
const quoted = (text: string) => text.split('\n').map((line) => `> ${line}`).join('\n')

describe('remarkVegaLite', () => {
  it('turns a ```vega-lite fence into <vega-lite-chart data-spec>', () => {
    const { html, code } = transform('```vega-lite\n' + SPEC + '\n```')
    expect(code).toEqual([])
    expect(html).toHaveLength(1)
    expect(html[0]).toMatch(/^<vega-lite-chart data-spec="\{&quot;mark&quot;: &quot;bar&quot;/)
  })

  it('escapes <, > and & in the spec', () => {
    const { html } = transform('```vega-lite\n{"title": "a < b && c > d"}\n```')
    expect(html[0]).toContain('a &lt; b &amp;&amp; c &gt; d')
    expect(html[0]).not.toContain('a < b')
  })

  it('accepts inline JSON in an ```agate fence', () => {
    const { html } = transform('```agate\n' + SPEC + '\n```')
    expect(html[0]).toContain('data-spec=')
  })

  it.each([
    ['spec: chart.vl.json', 'chart.vl.json'],
    ['spec: "chart.vl.json"', 'chart.vl.json'],
    ["spec: 'chart.vl.json'", 'chart.vl.json'],
    ['spec: charts/bevoelkerung.vl.json', 'charts/bevoelkerung.vl.json'],
    ['title: X\nspec:   charts/a b.vl.json  \nheight: 300', 'charts/a b.vl.json'],
  ])('turns ```agate `%s` into data-src', (body, file) => {
    const { html } = transform('```agate\n' + body + '\n```')
    expect(html).toEqual([`<vega-lite-chart data-src="${file}"></vega-lite-chart>`])
  })

  it('ignores an empty fence', () => {
    expect(transform('```vega-lite\n\n```')).toEqual({ html: [], code: ['vega-lite'] })
    expect(transform('```agate\n```')).toEqual({ html: [], code: ['agate'] })
  })

  it('leaves an ```agate body without JSON or spec: as code', () => {
    expect(transform('```agate\ntitle: X\n```')).toEqual({ html: [], code: ['agate'] })
  })

  it('does not read a `spec:` line in a ```vega-lite fence (JSON only)', () => {
    expect(transform('```vega-lite\nspec: a.vl.json\n```').html).toEqual([])
  })

  it('leaves other fences alone', () => {
    expect(transform('```json\n' + SPEC + '\n```')).toEqual({ html: [], code: ['json'] })
  })

  it.each([
    ['in a callout', `> [!example] Chart\n${quoted('```vega-lite\n' + SPEC + '\n```')}`],
    ['in a nested callout', `> [!note] A\n> > [!tip] B\n${quoted(quoted('```agate\nspec: a.vl.json\n```'))}`],
    ['in a list item', `- Punkt\n\n  \`\`\`vega-lite\n  ${SPEC}\n  \`\`\``],
  ])('converts a fence %s', (_where, md) => {
    expect(transform(md).html).toHaveLength(1)
  })
})

describe('parseAgateSpecFile', () => {
  it('returns undefined without a spec line', () => {
    expect(parseAgateSpecFile('title: x\nheight: 3')).toBeUndefined()
  })
  it('returns undefined for an empty value', () => {
    expect(parseAgateSpecFile('spec: ""')).toBeUndefined()
  })
  it('takes the first spec line', () => {
    expect(parseAgateSpecFile('spec: a.vl.json\nspec: b.vl.json')).toBe('a.vl.json')
  })
  it('does not match keys that merely end in spec', () => {
    expect(parseAgateSpecFile('myspec: a.vl.json')).toBeUndefined()
  })
})

describe('resolveDataUrls', () => {
  const files = { 'bevoelkerung.csv': 'https://s3/abc.csv?v=1', 'b.json': 'https://s3/def.json' }

  it('replaces a relative url by full name', () => {
    expect(resolveDataUrls({ data: { url: 'bevoelkerung.csv' } }, files)).toEqual({ data: { url: 'https://s3/abc.csv?v=1' } })
  })

  it('falls back to the basename for a folder path', () => {
    expect(resolveDataUrls({ data: { url: 'data/bevoelkerung.csv' } }, files)).toEqual({ data: { url: 'https://s3/abc.csv?v=1' } })
  })

  it.each(['https://example.org/x.csv', 'http://x/y.csv', 'data:text/csv,a%0A1', '/api/files/1', '//cdn/x.csv'])(
    'keeps the absolute url %s', (url) => {
      const missing: string[] = []
      expect(resolveDataUrls({ data: { url } }, files, missing)).toEqual({ data: { url } })
      expect(missing).toEqual([])
    })

  it('resolves in layers, concat and lookup.from', () => {
    const spec = {
      layer: [{ data: { url: 'b.json' } }, { mark: 'line' }],
      hconcat: [{ transform: [{ lookup: 'id', from: { data: { url: 'bevoelkerung.csv' }, key: 'id' } }] }],
    }
    expect(resolveDataUrls(spec, files)).toEqual({
      layer: [{ data: { url: 'https://s3/def.json' } }, { mark: 'line' }],
      hconcat: [{ transform: [{ lookup: 'id', from: { data: { url: 'https://s3/abc.csv?v=1' }, key: 'id' } }] }],
    })
  })

  it('reports unmatched relative urls and keeps them', () => {
    const missing: string[] = []
    expect(resolveDataUrls({ data: { url: 'nope.csv' } }, files, missing)).toEqual({ data: { url: 'nope.csv' } })
    expect(missing).toEqual(['nope.csv'])
  })

  it('leaves non-string url values and other keys alone', () => {
    const spec = { encoding: { url: { field: 'img' } }, description: 'bevoelkerung.csv', values: [1, null, 'x'] }
    expect(resolveDataUrls(spec, files)).toEqual(spec)
  })
})

describe('vegaDataFiles', () => {
  const files = createSkriptFiles([
    { id: '1', name: 'bevoelkerung.csv', url: 'https://s3/a.csv', updatedAt: '2026-12-01T00:00:00Z' },
    { id: '2', name: 'chart.vl.json', url: 'https://s3/b.json' },
    { id: '3', name: 'rows.tsv', url: 'https://s3/c.tsv?x=1', updatedAt: '2026-12-02T00:00:00Z' },
    { id: '4', name: 'photo.png', url: 'https://s3/d.png' },
  ])

  it('lists csv/tsv/json with cache-busted urls', () => {
    expect(vegaDataFiles(files)).toEqual({
      'bevoelkerung.csv': `https://s3/a.csv?v=${Date.parse('2026-12-01T00:00:00Z')}`,
      'chart.vl.json': 'https://s3/b.json',
      'rows.tsv': `https://s3/c.tsv?x=1&v=${Date.parse('2026-12-02T00:00:00Z')}`,
    })
  })

  it('filters to the names a spec text mentions', () => {
    expect(Object.keys(vegaDataFiles(files, '{"data":{"url":"data/bevoelkerung.csv"}}'))).toEqual(['bevoelkerung.csv'])
  })

  it('handles missing files data', () => {
    expect(vegaDataFiles(undefined)).toEqual({})
  })
})

describe('withContainerWidth', () => {
  it('adds container width and fit-x autosize when width is absent', () => {
    expect(withContainerWidth({ mark: 'bar' })).toEqual({
      mark: 'bar', width: 'container', autosize: { type: 'fit-x', contains: 'padding' },
    })
  })
  it('keeps a fixed width', () => {
    expect(withContainerWidth({ mark: 'bar', width: 300 })).toEqual({ mark: 'bar', width: 300 })
  })
  it('keeps the author autosize', () => {
    expect(withContainerWidth({ autosize: 'pad' })).toMatchObject({ autosize: 'pad', width: 'container' })
  })
  it.each(['hconcat', 'vconcat', 'concat', 'facet', 'repeat'])('leaves a %s spec alone', (k) => {
    expect(withContainerWidth({ [k]: [] })).toEqual({ [k]: [] })
  })
})

describe('sanitizer + pipeline', () => {
  // Stand-in component: shows what reaches markdown-components after rehype-sanitize.
  const components = {
    'vega-lite-chart': (props: Record<string, unknown>) =>
      createElement('out', { 'data-got': JSON.stringify({ spec: props['data-spec'] ?? props.dataSpec, src: props['data-src'] ?? props.dataSrc }) }),
  }
  const got = async (md: string) => {
    const html = renderToStaticMarkup((await compileMarkdown(md, { components })) as ReactNode)
    const m = html.match(/data-got="([^"]*)"/)
    return m ? JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')) : null
  }

  it('keeps data-spec, decoded once', async () => {
    expect(await got('```vega-lite\n{"title": "a < b & \\"c\\""}\n```')).toEqual({ spec: '{"title": "a < b & \\"c\\""}' })
  })

  it('keeps data-src', async () => {
    expect(await got('```agate\nspec: charts/x.vl.json\n```')).toEqual({ src: 'charts/x.vl.json' })
  })

  it('works inside a callout', async () => {
    expect(await got(`> [!example] Chart\n${quoted('```agate\nspec: x.vl.json\n```')}`)).toEqual({ src: 'x.vl.json' })
  })

  it('strips attributes that are not allow-listed', async () => {
    const html = renderToStaticMarkup((await compileMarkdown('<vega-lite-chart data-src="a.vl.json" onclick="x()" data-evil="1"></vega-lite-chart>', {})) as ReactNode)
    expect(html).toContain('data-src="a.vl.json"')
    expect(html).not.toContain('onclick')
    expect(html).not.toContain('data-evil')
  })
})
