import type { Root, Element } from 'hast'

/**
 * `<lock page requires="…" />` locks the whole page: move every other
 * top-level node of the document into that lock, so the React side
 * (components/markdown/lock.tsx) treats it like any `<lock>` container.
 *
 * Only a top-level `<lock page>` counts (the self-closing form becomes an
 * empty `<lock page></lock>` in expandSelfClosingTags); the first one wins,
 * further ones stay where they are. Content before the tag is moved too: the
 * whole page is locked, wherever the tag sits. O(n) in top-level nodes.
 */
export function rehypeLockPage() {
  return (tree: Root) => {
    const lock = tree.children.find(
      (c): c is Element => c.type === 'element' && c.tagName === 'lock' && c.properties?.page !== undefined,
    )
    if (!lock) return
    const rest = tree.children.filter(c => c !== lock)
    lock.children = [...lock.children, ...(rest as Element['children'])]
    tree.children = [lock]
  }
}
