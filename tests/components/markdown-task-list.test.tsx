import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import type { ReactNode } from 'react'
import { compileMarkdown } from '@/lib/markdown-compiler'
import { createMarkdownComponents } from '@/lib/markdown-components'
import { createEmptySkriptFiles } from '@/lib/skript-files'

const store = new Map<string, unknown>()
const writes: [string, unknown][] = []
vi.mock('@/lib/userdata', () => ({
  useSyncedUserData: (_page: string, id: string) => ({
    data: store.get(id) ?? null,
    updateData: vi.fn(async (d: unknown) => { writes.push([id, d]) }),
    isLoading: false,
  }),
}))

async function renderMd(md: string) {
  const components = createMarkdownComponents(createEmptySkriptFiles(), { pageId: 'p1' })
  const tree = (await compileMarkdown(md, { components })) as ReactNode
  return render(<>{tree}</>)
}

describe('GFM task lists', () => {
  beforeEach(() => { store.clear(); writes.length = 0 })

  it('renders clickable boxes instead of the disabled native input', async () => {
    const { container } = await renderMd('- [ ] Eins\n- [x] Zwei\n')
    expect(container.querySelector('input')).toBeNull()
    const boxes = container.querySelectorAll('[role="checkbox"]')
    expect(boxes.length).toBe(2)
    expect(boxes[0].getAttribute('aria-checked')).toBe('false')
    expect(boxes[1].getAttribute('aria-checked')).toBe('true')
    expect(container.querySelector('li.task-list-item')!.textContent).toBe('Eins')
  })

  it('persists a toggle per item text', async () => {
    const { container } = await renderMd('- [ ] Eins\n- [ ] Zwei\n')
    fireEvent.click(container.querySelectorAll('[role="checkbox"]')[1])
    expect(writes).toHaveLength(1)
    expect(writes[0][0]).toMatch(/^task-/)
    expect(writes[0][1]).toEqual({ checked: true })
  })

  it('shows the saved state over the markdown default', async () => {
    const { container: c1 } = await renderMd('- [ ] Eins\n')
    fireEvent.click(c1.querySelector('[role="checkbox"]')!)
    store.set(writes[0][0], writes[0][1])
    const { container } = await renderMd('- [ ] Eins\n')
    expect(container.querySelector('[role="checkbox"]')!.getAttribute('aria-checked')).toBe('true')
  })

  it('leaves normal lists alone', async () => {
    const { container } = await renderMd('- a\n- b\n')
    expect(container.querySelector('[role="checkbox"]')).toBeNull()
    expect(container.querySelectorAll('li').length).toBe(2)
  })
})
