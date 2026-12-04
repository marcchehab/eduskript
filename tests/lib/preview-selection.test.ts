import { describe, it, expect, beforeEach } from 'vitest'
import { resolvePreviewSelection } from '@/lib/preview-selection'

function select(startNode: Node, startOffset: number, endNode: Node, endOffset: number): Range {
  const r = document.createRange()
  r.setStart(startNode, startOffset)
  r.setEnd(endNode, endOffset)
  return r
}

const text = (sel: string) => {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const n = walker.currentNode
    const i = n.textContent!.indexOf(sel)
    if (i >= 0) return { node: n, i }
  }
  throw new Error(sel)
}

/** Select the visible text `sel` (within one text node). */
function selectText(sel: string): Range {
  const { node, i } = text(sel)
  return select(node, i, node, i + sel.length)
}

beforeEach(() => { document.body.innerHTML = '' })

describe('resolvePreviewSelection', () => {
  it('maps a word in a paragraph to its source range', () => {
    const source = 'Intro\n\nHello **bold** world'
    document.body.innerHTML = '<p data-source-line-start="1">Intro</p><p data-source-line-start="3">Hello <strong>bold</strong> world</p>'
    const r = resolvePreviewSelection(selectText('world'), source)!
    expect(source.slice(r.from, r.to)).toBe('world')
  })

  it('maps a selection across formatting', () => {
    const source = 'Hello **bold** world'
    document.body.innerHTML = '<p data-source-line-start="1">Hello <strong>bold</strong> world</p>'
    const a = text('bold'), b = text(' world')
    const r = resolvePreviewSelection(select(a.node, 2, b.node, 3), source)!
    expect(source.slice(r.from, r.to)).toBe('ld** wo')
  })

  it('maps a selection inside a formula to the formula', () => {
    const source = 'a $x$ b'
    document.body.innerHTML = '<p data-source-line-start="1">a <span class="katex" data-tex="x"><span>x</span></span> b</p>'
    const r = resolvePreviewSelection(selectText('x'), source)!
    expect(source.slice(r.from, r.to)).toBe('$x$')
  })

  it('maps display math via its wrapper line', () => {
    const source = 'p\n\n$$\nx\n$$'
    document.body.innerHTML = '<p data-source-line-start="1">p</p><div data-source-line-start="3"><span class="katex-display"><span class="katex">x</span></span></div>'
    const r = resolvePreviewSelection(selectText('x'), source)!
    expect(source.slice(r.from, r.to)).toBe('$$\nx\n$$')
  })

  it('refuses a stale render (text differs)', () => {
    document.body.innerHTML = '<p data-source-line-start="1">Hello world</p>'
    expect(resolvePreviewSelection(selectText('world'), 'Hello there world')).toBeNull()
  })

  it('refuses a selection across paragraphs', () => {
    const source = 'one\n\ntwo'
    document.body.innerHTML = '<p data-source-line-start="1">one</p><p data-source-line-start="3">two</p>'
    const a = text('one'), b = text('two')
    expect(resolvePreviewSelection(select(a.node, 1, b.node, 2), source)).toBeNull()
  })

  it('refuses blocks without their own source line', () => {
    document.body.innerHTML = '<div data-source-line-start="1"><p>Hello</p></div>'
    expect(resolvePreviewSelection(selectText('Hello'), 'Hello')).toBeNull()
  })

  it('accepts a triple-click range that ends at the next block', () => {
    const source = 'one two\n\nnext'
    document.body.innerHTML = '<p data-source-line-start="1">one two</p><p data-source-line-start="3">next</p>'
    const a = text('one two'), b = text('next')
    const r = resolvePreviewSelection(select(a.node, 0, b.node, 0), source)!
    expect(source.slice(r.from, r.to)).toBe('one two')
  })
  it('maps the body of a callout first paragraph (title rendered elsewhere)', () => {
    const source = '> [!note] Title\n> Body text'
    document.body.innerHTML = '<blockquote data-source-line-start="1"><div class="callout-title">Title</div><div class="callout-content"><p>Body text</p></div></blockquote>'
    const r = resolvePreviewSelection(selectText('text'), source)!
    expect(source.slice(r.from, r.to)).toBe('text')
  })

  it('refuses a suffix match outside callouts', () => {
    document.body.innerHTML = '<p data-source-line-start="1">world</p>'
    expect(resolvePreviewSelection(selectText('world'), 'Hello world')).toBeNull()
  })
})
