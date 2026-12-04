import type { Root, Element, ElementContent } from 'hast'
import { visit } from 'unist-util-visit'

/**
 * Group the children of each `<question-steps>` into `<question-step>` elements,
 * one per `<question>`: a step is the content before a question (intro text,
 * images, code) plus the question itself. Content after the last question
 * becomes a final step marked `data-trailing` (shown once every question is
 * done). The React side (components/markdown/question-steps.tsx) then only has
 * to reveal whole steps; it never has to tell a question apart from other nodes.
 *
 * Also sets `data-missing-ids` on the wrapper: the number of its questions
 * without an id. Those share one stored answer (componentId `quiz-`), so their
 * step progress is not reliable; the editor preview shows a warning.
 *
 * Only DIRECT children are grouped. A question nested deeper (inside a callout
 * or `<flex>`) is not a step of its own; it belongs to the step of the next
 * direct question, or to the trailing step. Nested `<question-steps>` are
 * grouped independently. Runs before sanitize, so both tags and the data
 * attributes are allowlisted in markdown-compiler.ts. O(n) in tree size.
 */
export function rehypeQuestionSteps() {
  return (tree: Root) => {
    visit(tree, 'element', (node: Element) => {
      if (node.tagName !== 'question-steps') return
      const steps: Element[] = []
      let buffer: ElementContent[] = []
      let missingIds = 0
      for (const child of node.children) {
        buffer.push(child)
        if (child.type === 'element' && child.tagName === 'question') {
          const id = child.properties?.id
          if (typeof id !== 'string' || id.trim() === '') missingIds++
          steps.push({ type: 'element', tagName: 'question-step', properties: {}, children: buffer })
          buffer = []
        }
      }
      const rest = buffer.some((c) => !(c.type === 'text' && c.value.trim() === ''))
      if (rest) steps.push({ type: 'element', tagName: 'question-step', properties: { dataTrailing: 'true' }, children: buffer })
      node.children = steps
      node.properties = { ...node.properties, dataMissingIds: String(missingIds) }
    })
  }
}
