'use client'

import { Children, isValidElement, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { useSyncedUserData } from '@/lib/userdata'

/**
 * GFM task list item (`- [ ] text`), clickable for every visitor.
 *
 * remark-gfm emits `<li class="task-list-item"><input type="checkbox" disabled> text</li>`.
 * We drop the native input and render our own toggle. The state is stored per
 * item in user data under `task-<hash of item text>`, so it survives a reload
 * and syncs across devices when logged in (IndexedDB only when anonymous).
 *
 * Limitations: keyed by text, so editing an item's wording resets its state,
 * and two items with identical text on one page share one state. Without a
 * pageId (e.g. editor preview without page) the box toggles nothing.
 */
export function TaskListItem({
  pageId,
  children,
  ...props
}: React.LiHTMLAttributes<HTMLLIElement> & { pageId?: string; children?: ReactNode }) {
  let defaultChecked = false
  const rest: ReactNode[] = []
  for (const child of Children.toArray(children)) {
    if (isValidElement<{ type?: string; checked?: boolean }>(child) && child.type === 'input' && child.props.type === 'checkbox') {
      defaultChecked = !!child.props.checked
      continue
    }
    rest.push(child)
  }
  // Leading space after the removed <input>.
  if (typeof rest[0] === 'string') rest[0] = rest[0].replace(/^\s+/, '')

  const componentId = `task-${hash(textOf(rest).trim())}`
  const { data, updateData } = useSyncedUserData<{ checked: boolean }>(pageId ?? '', componentId, null)
  const checked = data?.checked ?? defaultChecked

  const toggle = () => {
    if (!pageId) return
    void updateData({ checked: !checked }, { immediate: true })
  }

  return (
    <li {...props}>
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        onClick={toggle}
        className={`task-list-box ${checked ? 'is-checked' : ''}`}
      >
        {checked && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
      </button>
      <span className={checked ? 'task-list-text is-checked' : 'task-list-text'} onClick={(e) => { if (!(e.target as HTMLElement).closest('a')) toggle() }}>
        {rest}
      </span>
    </li>
  )
}

function textOf(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
  return ''
}

// djb2, base36. Short and stable; collisions only matter within one page.
function hash(s: string): string {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}
