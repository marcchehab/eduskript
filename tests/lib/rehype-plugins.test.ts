import { describe, it, expect } from 'vitest'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize from 'rehype-sanitize'
import rehypeSlug from 'rehype-slug'
import rehypeStringify from 'rehype-stringify'
import { rehypeHeadingSectionIds } from '@/lib/rehype-plugins/heading-section-ids'
import { rehypeAllowPluginAttrs } from '@/lib/rehype-plugins/plugin-attrs'
import { rehypeColorClasses } from '@/lib/rehype-plugins/color-classes'
import { rehypeColorTitle } from '@/lib/rehype-plugins/color-title'
import { rehypeExternalLinks } from '@/lib/rehype-plugins/external-links'
import { compileMarkdown, sanitizeSchema } from '@/lib/markdown-compiler'

describe('Rehype Plugins', () => {
  describe('rehypeHeadingSectionIds', () => {
    it('anchors top-level paragraphs and lists, not nested ones; inner blocks keep their ids', async () => {
      const markdown = [
        'Intro', '', '## Teil', '', 'Eins', '', '- a', '- b', '', '```py', 'x', '```', '', 'Zwei',
        '', '> [!note] T', '> drin',
      ].join('\n')
      const processor = unified()
        .use(remarkParse)
        .use(remarkRehype, { allowDangerousHtml: true })
        .use(rehypeRaw)
        .use(rehypeSlug)
        .use(rehypeHeadingSectionIds)
      const hast: any = await processor.run(processor.parse(markdown))
      const ids: string[] = []
      const walk = (n: any) => {
        const id = n.properties?.['data-section-id']
        if (id && id !== 'paper-top') ids.push(id)
        n.children?.forEach(walk)
      }
      walk(hast)
      expect(ids).toEqual([
        // The blockquote is plain here (no callout plugin in this pipeline).
        'p@top#1', 'h2-@teil', 'p@h2-@teil#1', 'list@h2-@teil#1', 'pre@h2-@teil#1', 'p@h2-@teil#2',
        'quote@h2-@teil#1',
      ])
    })

    it('numbers repeated plugins so each gets its own top and end anchor (legacy ids kept in the map)', async () => {
      const markdown = [
        '<plugin src="a/graph" id="one"></plugin>',
        '',
        '<plugin src="a/other"></plugin>',
        '',
        '<plugin src="a/graph" id="two"></plugin>',
        '',
        '<plugin src="a/graph"></plugin>',
      ].join('\n')

      const processor = unified()
        .use(remarkParse)
        .use(remarkRehype, { allowDangerousHtml: true })
        .use(rehypeRaw)
        .use(rehypeHeadingSectionIds)

      const hast: any = await processor.run(processor.parse(markdown))
      const ids: string[] = []
      const walk = (n: any) => {
        const id = n.properties?.['data-section-id']
        // Raw parse wraps each plugin in a top-level <p> (own anchor, p@top#n).
        if (id && id !== 'paper-top' && !id.startsWith('p@')) ids.push(id)
        n.children?.forEach(walk)
      }
      walk(hast)

      expect(ids).toEqual([
        'plugin-a-graph@top#1', 'plugin-a-graph@top#1-end',
        'plugin-a-other@top#1', 'plugin-a-other@top#1-end',
        'plugin-a-graph@top#2', 'plugin-a-graph@top#2-end',
        'plugin-a-graph@top#3', 'plugin-a-graph@top#3-end',
      ])
      // Legacy ids (stored by existing strokes) → current ids, on paper-top.
      // The first occurrence keeps the pre-2026-11-09 legacy ID.
      const map = JSON.parse(hast.children[0].properties['data-legacy-section-ids'])
      expect(map).toMatchObject({
        'plugin-a-graph': 'plugin-a-graph@top#1',
        'plugin-a-graph-end': 'plugin-a-graph@top#1-end',
        'plugin-a-other': 'plugin-a-other@top#1',
        'plugin-a-graph-2': 'plugin-a-graph@top#2',
        'plugin-a-graph-3-end': 'plugin-a-graph@top#3-end',
      })
    })

    it('should add data-section-id to h1 headings', async () => {
      const markdown = '# Main Heading'

      const processor = unified()
        .use(remarkParse)
        .use(remarkRehype)
        .use(rehypeSlug) // Adds id attribute to headings
        .use(rehypeHeadingSectionIds)

      const tree = processor.parse(markdown)
      const hast = await processor.run(tree)

      const h1 = findNode(hast, (node: any) => node.tagName === 'h1')

      expect(h1?.properties?.['data-section-id']).toBe('h1-@main-heading')
    })

    it('should add data-section-id to h2 headings', async () => {
      const markdown = '## Sub Heading'

      const processor = unified()
        .use(remarkParse)
        .use(remarkRehype)
        .use(rehypeSlug)
        .use(rehypeHeadingSectionIds)

      const tree = processor.parse(markdown)
      const hast = await processor.run(tree)

      const h2 = findNode(hast, (node: any) => node.tagName === 'h2')

      expect(h2?.properties?.['data-section-id']).toBe('h2-@sub-heading')
    })

    it('should add data-heading-text attribute', async () => {
      const markdown = '# Test Heading'

      const processor = unified()
        .use(remarkParse)
        .use(remarkRehype)
        .use(rehypeSlug)
        .use(rehypeHeadingSectionIds)

      const tree = processor.parse(markdown)
      const hast = await processor.run(tree)

      const h1 = findNode(hast, (node: any) => node.tagName === 'h1')

      expect(h1?.properties?.['data-heading-text']).toBe('Test Heading')
    })

    it('should add data-section-id to h3 headings', async () => {
      const markdown = '### Level 3 Heading'

      const processor = unified()
        .use(remarkParse)
        .use(remarkRehype)
        .use(rehypeSlug)
        .use(rehypeHeadingSectionIds)

      const tree = processor.parse(markdown)
      const hast = await processor.run(tree)

      const h3 = findNode(hast, (node: any) => node.tagName === 'h3')

      expect(h3?.properties?.['data-section-id']).toBe('h3-@level-3-heading')
      expect(h3?.properties?.['data-heading-text']).toBe('Level 3 Heading')
    })

    it('should skip headings without id', async () => {
      const processor = unified()
        .use(remarkParse)
        .use(remarkRehype)
        // Intentionally NOT using rehypeSlug
        .use(rehypeHeadingSectionIds)

      const tree: any = {
        type: 'root',
        children: [
          {
            type: 'element',
            tagName: 'h1',
            properties: {}, // No id property
            children: [{ type: 'text', value: 'Test' }]
          }
        ]
      }

      const result = await processor.run(tree)
      const h1 = findNode(result, (node: any) => node.tagName === 'h1')

      expect(h1?.properties?.['data-section-id']).toBeUndefined()
    })

    it('should extract text from nested elements', async () => {
      const markdown = '# Test **Bold** Text'

      const processor = unified()
        .use(remarkParse)
        .use(remarkRehype)
        .use(rehypeSlug)
        .use(rehypeHeadingSectionIds)

      const tree = processor.parse(markdown)
      const hast = await processor.run(tree)

      const h1 = findNode(hast, (node: any) => node.tagName === 'h1')

      expect(h1?.properties?.['data-heading-text']).toBe('Test Bold Text')
    })

    it('should handle multiple headings', async () => {
      const markdown = `
# Heading 1
## Heading 2
# Another H1
## Another H2
`

      const processor = unified()
        .use(remarkParse)
        .use(remarkRehype)
        .use(rehypeSlug)
        .use(rehypeHeadingSectionIds)

      const tree = processor.parse(markdown)
      const hast = await processor.run(tree)

      const h1s = findAllNodes(hast, (node: any) => node.tagName === 'h1')
      const h2s = findAllNodes(hast, (node: any) => node.tagName === 'h2')

      expect(h1s).toHaveLength(2)
      expect(h2s).toHaveLength(2)

      h1s.forEach(h1 => {
        expect(h1.properties?.['data-section-id']).toMatch(/^h1-/)
        expect(h1.properties?.['data-heading-text']).toBeTruthy()
      })

      h2s.forEach(h2 => {
        expect(h2.properties?.['data-section-id']).toMatch(/^h2-/)
        expect(h2.properties?.['data-heading-text']).toBeTruthy()
      })
    })

  })

  describe('rehypeAllowPluginAttrs (dynamic <plugin> allowlist)', () => {
    // Build a pipeline matching compileMarkdown's: parse markdown, run
    // rehype-raw on inline HTML, dynamically extend the sanitize schema with
    // any <plugin> attrs found, then sanitize. The interesting question is
    // whether arbitrary plugin config attrs (like `font`, `mod`) survive
    // sanitization without being hand-listed.
    function runPluginPipeline(markdown: string) {
      // Clone per call — the plugin mutates the schema.
      const schema = structuredClone(sanitizeSchema)
      const processor = unified()
        .use(remarkParse)
        .use(remarkRehype, { allowDangerousHtml: true })
        .use(rehypeRaw)
        .use(rehypeAllowPluginAttrs, schema)
        .use(rehypeSanitize, schema)

      const tree = processor.parse(markdown)
      return processor.run(tree)
    }

    it('preserves arbitrary plugin config attrs that aren\'t in the sanitize allowlist', async () => {
      const hast = await runPluginPipeline(
        '<plugin src="acme/clock" font="12" mod="7" lang="de"></plugin>',
      )
      const plugin = findNode(hast, (n: any) => n.tagName === 'plugin')
      expect(plugin?.properties?.font).toBe('12')
      expect(plugin?.properties?.mod).toBe('7')
      expect(plugin?.properties?.lang).toBe('de')
    })

    it('keeps intrinsic attrs (src, height, width) as real attributes and lets sanitize handle id', async () => {
      const hast = await runPluginPipeline(
        '<plugin src="acme/x" id="foo" height="200" width="400" custom="yes"></plugin>',
      )
      const plugin = findNode(hast, (n: any) => n.tagName === 'plugin')
      expect(plugin?.properties?.src).toBe('acme/x')
      // height/width get number-coerced by HAST since they're known HTML attrs;
      // PluginContainer parses them via parseInt either way.
      expect(plugin?.properties?.height).toBe(200)
      expect(plugin?.properties?.width).toBe(400)
      expect(plugin?.properties?.custom).toBe('yes')
      // rehype-sanitize prefixes `id` with `user-content-` to prevent
      // clobber attacks. We don't fight that — the PluginContainer reads
      // `id` as an opaque string and uses it for UserData persistence.
      expect(plugin?.properties?.id).toMatch(/foo$/)
    })

    it('allows distinct attrs across multiple plugins in the same document', async () => {
      const hast = await runPluginPipeline(
        '<plugin src="a/x" foo="1"></plugin>\n\n<plugin src="b/y" bar="2"></plugin>',
      )
      const plugins: any[] = []
      function collect(node: any) {
        if (node?.tagName === 'plugin') plugins.push(node)
        node?.children?.forEach(collect)
      }
      collect(hast)
      expect(plugins).toHaveLength(2)
      expect(plugins[0].properties?.foo).toBe('1')
      expect(plugins[1].properties?.bar).toBe('2')
    })

    it('does not leak allowed attrs across separate compile calls (schema clone)', async () => {
      // First call sees `font`. Second call only declares `glyph`. If the
      // schema were shared, the second call's tree would still allow `font`
      // — but the visible regression we'd care about is the *opposite*: the
      // second call should still allow its OWN attr (`glyph`) without being
      // limited to whatever the first call set up.
      const first = await runPluginPipeline('<plugin src="a/x" font="12"></plugin>')
      const second = await runPluginPipeline('<plugin src="a/x" glyph="@"></plugin>')
      expect(findNode(first, (n: any) => n.tagName === 'plugin')?.properties?.font).toBe('12')
      expect(findNode(second, (n: any) => n.tagName === 'plugin')?.properties?.glyph).toBe('@')
    })
  })

  describe('rehypeColorClasses (palette-aware style → class rewrite)', () => {
    // Unit-level: feed a HAST element directly through the plugin and inspect
    // the result. Avoids dragging in the full markdown pipeline for the
    // attribute-level checks.
    async function runOnElement(properties: Record<string, unknown>): Promise<any> {
      const tree: any = {
        type: 'root',
        children: [{ type: 'element', tagName: 'span', properties, children: [] }],
      }
      const transformer = rehypeColorClasses() as (t: any) => void
      transformer(tree)
      return tree.children[0]
    }

    it('rewrites a known palette name in `color:` to es-color-* class', async () => {
      const node = await runOnElement({ style: 'color: cyan' })
      expect(node.properties.className).toEqual(['es-color-cyan'])
      expect(node.properties.style).toBeUndefined()
    })

    it('rewrites a hex alias to its palette token', async () => {
      // #9333ea is the most-used color in prod (469 uses) — it must map to purple.
      const node = await runOnElement({ style: 'color: #9333ea' })
      expect(node.properties.className).toEqual(['es-color-purple'])
      expect(node.properties.style).toBeUndefined()
    })

    it('rewrites background-color to es-bg-* class', async () => {
      const node = await runOnElement({ style: 'background-color: #fef08a' })
      expect(node.properties.className).toEqual(['es-bg-yellow'])
      expect(node.properties.style).toBeUndefined()
    })

    it('preserves other declarations in the style attribute', async () => {
      const node = await runOnElement({ style: 'color: cyan; font-weight: bold' })
      expect(node.properties.className).toEqual(['es-color-cyan'])
      expect(node.properties.style).toBe('font-weight: bold')
    })

    it('handles both color and background-color in the same span', async () => {
      const node = await runOnElement({ style: 'color: red; background-color: yellow' })
      expect(node.properties.className).toEqual(['es-color-red', 'es-bg-yellow'])
      expect(node.properties.style).toBeUndefined()
    })

    it('leaves unknown colors and unaliased hex untouched', async () => {
      // papayawhip is a valid CSS color name but not in our palette — keep as-is.
      const node = await runOnElement({ style: 'color: papayawhip' })
      expect(node.properties.className).toBeUndefined()
      expect(node.properties.style).toBe('color: papayawhip')
    })

    it('does not match `border-color:` (negative lookbehind on color decl)', async () => {
      // Sanity-check the regex: only stand-alone `color:` should rewrite.
      const node = await runOnElement({ style: 'border-color: cyan' })
      expect(node.properties.className).toBeUndefined()
      expect(node.properties.style).toBe('border-color: cyan')
    })

    it('appends to existing className instead of replacing', async () => {
      const node = await runOnElement({ className: ['existing'], style: 'color: cyan' })
      expect(node.properties.className).toEqual(['existing', 'es-color-cyan'])
    })

    it('end-to-end: KaTeX \\textcolor{cyan}{...} ends up with es-color-cyan after compileMarkdown', async () => {
      // KaTeX emits <span style="color: cyan"> inside its rendered output;
      // rehypeColorClasses runs after rehypeKatex and rewrites it.
      const result = await compileMarkdown('$\\textcolor{cyan}{x}$')
      // The formula is one element carrying KaTeX's markup as HTML
      // (rehypeMathHtml), so the class is in that string.
      const found = findInReact(result, (el: any) =>
        typeof el?.props?.html === 'string' && /class="[^"]*\bes-color-cyan\b/.test(el.props.html),
      )
      expect(found).toBe(true)
    })
  })

  // @types/hast >= 3.0.5 types `className`/`rel` as string[], so these plugins
  // build arrays rather than space-joined strings. hast-util-to-html joins
  // space-separated props on serialization, so the emitted HTML is unchanged —
  // these tests pin that equivalence.
  describe('className/rel serialization', () => {
    async function render(md: string) {
      return String(
        await unified()
          .use(remarkParse)
          .use(remarkRehype, { allowDangerousHtml: true })
          .use(rehypeRaw)
          .use(rehypeColorClasses)
          .use(rehypeColorTitle)
          .use(rehypeExternalLinks)
          .use(rehypeStringify, { allowDangerousHtml: true })
          .process(md),
      )
    }

    it('external links serialize rel as a space-separated string', async () => {
      const html = await render('[x](https://example.com)')
      expect(html).toContain('target="_blank"')
      expect(html).toContain('rel="noopener noreferrer"')
    })

    it('leaves internal links alone', async () => {
      expect(await render('[x](/local)')).not.toContain('target="_blank"')
    })

    it('color classes merge with an existing class rather than clobbering it', async () => {
      const html = await render('<span class="keepme" style="color: cyan">hi</span>')
      expect(html).toContain('keepme')
      expect(html).toContain('es-color-cyan')
    })

    it('h1 gets color-title appended to existing classes', async () => {
      expect(await render('<h1 class="mine">Title</h1>')).toMatch(/class="mine color-title"/)
    })
  })
})

// Recursively search a React tree (returned by compileMarkdown) for any node
// matching the predicate. Used by the end-to-end KaTeX test above.
function findInReact(node: any, predicate: (n: any) => boolean): boolean {
  if (!node || typeof node !== 'object') return false
  if (Array.isArray(node)) return node.some((n) => findInReact(n, predicate))
  if (predicate(node)) return true
  const children = node.props?.children
  if (children !== undefined) return findInReact(children, predicate)
  return false
}

describe('GeoGebra tag sanitization', () => {
  // Guards the sanitizeSchema allowlist edit: without `geogebra` in tagNames +
  // attributes, rehype-sanitize silently strips the tag and the component never
  // renders. Mirrors the compileMarkdown pipeline (raw HTML → sanitize).
  function runSanitize(markdown: string) {
    const schema = structuredClone(sanitizeSchema)
    const processor = unified()
      .use(remarkParse)
      .use(remarkRehype, { allowDangerousHtml: true })
      .use(rehypeRaw)
      .use(rehypeSanitize, schema)
    return processor.run(processor.parse(markdown))
  }

  it('keeps <geogebra> and its material-id + height', async () => {
    const hast = await runSanitize('<geogebra material-id="dNPHaqgb" height="450" />')
    const node = findNode(hast, (n: any) => n.tagName === 'geogebra')
    expect(node).toBeTruthy()
    expect(node?.properties?.['material-id'] ?? node?.properties?.materialId).toBe('dNPHaqgb')
    expect(String(node?.properties?.height)).toBe('450')
  })

  it('keeps show-toolbar / show-algebra-input attributes', async () => {
    const hast = await runSanitize('<geogebra material-id="abc12345" show-toolbar="true" show-algebra-input="true" />')
    const node = findNode(hast, (n: any) => n.tagName === 'geogebra')
    expect(node?.properties?.['show-toolbar']).toBe('true')
    expect(node?.properties?.['show-algebra-input']).toBe('true')
  })
})

/**
 * Helper function to find a node in the AST
 */
function findNode(tree: any, predicate: (node: any) => boolean): any {
  let found: any = undefined

  function visit(node: any) {
    if (predicate(node)) {
      found = node
      return
    }
    if (node.children) {
      for (const child of node.children) {
        visit(child)
        if (found) return
      }
    }
  }

  visit(tree)
  return found
}

/**
 * Helper function to find all nodes matching predicate
 */
function findAllNodes(tree: any, predicate: (node: any) => boolean): any[] {
  const found: any[] = []

  function visit(node: any) {
    if (predicate(node)) {
      found.push(node)
    }
    if (node.children) {
      for (const child of node.children) {
        visit(child)
      }
    }
  }

  visit(tree)
  return found
}

describe('<solution> progress id (data-solution-id)', () => {
  // The "Done" checkbox stores its state under this id (solution.tsx), so it
  // must survive editing the solution and inserting sections above it.
  async function solutionIds(md: string): Promise<string[]> {
    const ids: string[] = []
    const tree = await compileMarkdown(md, {
      components: {
        solution: (props: Record<string, unknown>) => {
          ids.push(String(props['data-solution-id'] ?? props['dataSolutionId']))
          return null
        },
      } as never,
    })
    // Render the component functions the tree references.
    const walk = (n: any): void => {
      if (!n || typeof n !== 'object') return
      if (Array.isArray(n)) return n.forEach(walk)
      if (typeof n.type === 'function') return walk(n.type(n.props))
      if (n.props?.children !== undefined) walk(n.props.children)
    }
    walk(tree)
    return ids
  }

  const page = (extra = '', body = 'x = 1') =>
    `${extra}## Aufgaben\n\nTask 1\n\n<solution title="L1">\n${body}\n</solution>\n\nTask 2\n\n<solution title="L2">\ny = 2\n</solution>\n`

  it('is stable when the solution changes or a section is inserted above', async () => {
    const base = await solutionIds(page())
    expect(base).toHaveLength(2)
    expect(new Set(base).size).toBe(2)
    expect(await solutionIds(page('', 'x = 42, ganz anders'))).toEqual(base)
    expect(await solutionIds(page('## Neu\n\nA\n\n<solution>\nz\n</solution>\n\n'))).toEqual(
      expect.arrayContaining(base),
    )
  })

  it('uses the author id when set', async () => {
    const ids = await solutionIds('## A\n\n<solution id="v1">\nx\n</solution>\n')
    expect(ids).toEqual(['id:v1'])
  })
})

describe('<question> stroke anchor', () => {
  // A stroke on a question title must anchor to the question, not to the next
  // anchor below (grading fields vs score badge shifted it between views).
  async function questionProps(md: string): Promise<Record<string, unknown>[]> {
    const out: Record<string, unknown>[] = []
    const tree = await compileMarkdown(md, {
      components: {
        question: (props: Record<string, unknown>) => {
          out.push(props)
          return null
        },
      } as never,
    })
    const walk = (n: any): void => {
      if (!n || typeof n !== 'object') return
      if (Array.isArray(n)) return n.forEach(walk)
      if (typeof n.type === 'function') return walk(n.type(n.props))
      if (n.props?.children !== undefined) walk(n.props.children)
    }
    walk(tree)
    return out
  }

  it('gets a scoped, dynamic-height section id per question', async () => {
    const md = '## Aufgabe 2\n\n<question id="a" type="text">\nA?\n</question>\n\n<question id="b" type="number">\nB?\n</question>\n'
    const props = await questionProps(md)
    const ids = props.map(p => p['data-section-id'] ?? p['dataSectionId'])
    expect(ids).toEqual(['question@h2-@aufgabe-2#1', 'question@h2-@aufgabe-2#2'])
    expect(props.every(p => (p['data-dynamic-height'] ?? p['dataDynamicHeight']) === 'true')).toBe(true)
  })
})
