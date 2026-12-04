import type { Root, Element, ElementContent, Text } from 'hast'
import { visit, SKIP } from 'unist-util-visit'
import { CLOZE_TOKEN_RE, decodeGapToken } from '../cloze-question'

/**
 * Cloze questions, step 2 (step 1 = expandClozeGaps, lib/cloze-question.ts):
 * inside every `<question type="cloze">`, split the text nodes at the gap
 * tokens and insert one `<cloze-gap data-gap="i">` element per token (dense
 * index in tree order, which is source order). The accepted answers of all
 * gaps go onto the question as `data-cloze` (encodeURIComponent'd JSON
 * string[][]), so quiz.tsx gets the key as a prop instead of walking the
 * rendered tree. Inline code counts too: a gap in `code` becomes an input
 * there.
 *
 * Runs after rehypeMarkdownChildren (the prompt is re-parsed by then) and
 * before sanitize: `cloze-gap` and both data attributes are allowlisted in
 * markdown-compiler.ts. O(n) in the question's subtree size.
 */
export function rehypeClozeGaps() {
  return (tree: Root) => {
    visit(tree, 'element', (node: Element) => {
      if (node.tagName !== 'question') return
      const type = node.properties?.type
      if (typeof type !== 'string' || type.trim().toLowerCase() !== 'cloze') return
      const key: string[][] = []
      replaceTokens(node, key)
      node.properties = { ...node.properties, dataCloze: encodeURIComponent(JSON.stringify(key)) }
      return SKIP
    })
  }
}

function replaceTokens(parent: Element, key: string[][]): void {
  const out: ElementContent[] = []
  for (const child of parent.children) {
    if (child.type === 'element') {
      replaceTokens(child, key)
      out.push(child)
      continue
    }
    if (child.type !== 'text' || !child.value.includes('ESGAP')) {
      out.push(child)
      continue
    }
    let last = 0
    const value = child.value
    for (const m of value.matchAll(CLOZE_TOKEN_RE)) {
      const at = m.index ?? 0
      if (at > last) out.push({ type: 'text', value: value.slice(last, at) } as Text)
      out.push({
        type: 'element',
        tagName: 'cloze-gap',
        properties: { dataGap: String(key.length) },
        children: [],
      })
      key.push(decodeGapToken(m[1]))
      last = at + m[0].length
    }
    if (last < value.length) out.push({ type: 'text', value: value.slice(last) } as Text)
  }
  parent.children = out
}
