import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { compileMarkdown } from '@/lib/markdown-compiler'
import { editTable, mergeCells, setColumnWidths } from '@/lib/table-source'

async function html(md: string): Promise<string> {
  return renderToStaticMarkup((await compileMarkdown(md)) as ReactNode)
}

// The HTML the table gizmo writes must render: spans, column widths, and
// markdown inside the cells (rehypeMarkdownChildren re-parses raw-HTML text).
describe('HTML tables written by the table gizmo render', () => {
  const PIPE = '| **A** | B |\n| --- | :-: |\n| *x* | $y^2$ |\n| [l](https://example.org) | 2 |'

  it('keeps colgroup/col widths and colspan/rowspan', async () => {
    let src = editTable(PIPE, 1, (m) => setColumnWidths(m, ['30%', '70%']))!
    src = editTable(src, 1, (m) => mergeCells(m, 1, 0, 2, 0))!
    const out = await html(src)
    expect(out).toContain('<colgroup><col style="width:30%"/><col style="width:70%"/></colgroup>')
    expect(out).toMatch(/<td rowSpan="2"[^>]*>/)
    expect(out).toMatch(/data-source-line-start="1"/)
  })

  it('renders markdown, math and links inside the cells', async () => {
    const src = editTable(PIPE, 1, (m) => mergeCells(m, 1, 0, 1, 1))!
    const out = await html(src)
    expect(out).toContain('<th><strong>A</strong></th>')
    expect(out).toContain('<em>x</em><br/>')
    expect(out).toContain('class="katex"')
    const linked = await html(editTable(PIPE, 1, (m) => setColumnWidths(m, ['50%', '50%']))!)
    expect(linked).toMatch(/<a href="https:\/\/example.org"[^>]*>l<\/a>/)
  })

  it('a headerless pipe table renders an all-empty header row (hidden by CSS)', async () => {
    const out = await html('| | |\n| --- | --- |\n| 1 | 2 |')
    expect(out).toContain('<thead><tr><th></th><th></th></tr></thead>')
  })
})
