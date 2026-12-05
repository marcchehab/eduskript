import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/prisma', () => ({ prisma: {} }))

import { selectClassSite, DEFAULT_STRUCTURE_NAME } from '@/lib/class-sites'

// Which structure a viewer sees (src/lib/class-sites.ts selectClassSite).

const A = { id: 'cs-a', name: 'A', order: 0 }
const B = { id: 'cs-b', name: 'B', order: 1 }
const C = { id: 'cs-c', name: 'C', order: 2 }

describe('selectClassSite', () => {
  it('no classes → default, nothing to choose', () => {
    expect(selectClassSite([A, B], [])).toEqual({ selectedId: null, options: [] })
  })

  it('only classes without class site → default, nothing to choose', () => {
    expect(selectClassSite([A, B], [null, null])).toEqual({ selectedId: null, options: [] })
  })

  it('one class with a class site → that class site, single option', () => {
    expect(selectClassSite([A, B], ['cs-b'])).toEqual({
      selectedId: 'cs-b',
      options: [{ id: 'cs-b', name: 'B' }],
    })
  })

  it('several class sites → the first in Site Builder order, regardless of membership order', () => {
    const sel = selectClassSite([C, B, A], ['cs-c', 'cs-b'])
    expect(sel.selectedId).toBe('cs-b')
    expect(sel.options.map(o => o.id)).toEqual(['cs-b', 'cs-c'])
  })

  it('a class without class site adds the default as an option (last), but does not win', () => {
    const sel = selectClassSite([A, B], [null, 'cs-b'])
    expect(sel.selectedId).toBe('cs-b')
    expect(sel.options).toEqual([
      { id: 'cs-b', name: 'B' },
      { id: null, name: DEFAULT_STRUCTURE_NAME },
    ])
  })

  it('a stored choice wins when it is still an option', () => {
    expect(selectClassSite([A, B], ['cs-a', 'cs-b'], { classSiteId: 'cs-b' }).selectedId).toBe('cs-b')
  })

  it('a stored default choice wins when a class without class site remains', () => {
    expect(selectClassSite([A], ['cs-a', null], { classSiteId: null }).selectedId).toBeNull()
  })

  it('a stale choice (class left / reassigned) falls back to the first candidate', () => {
    expect(selectClassSite([A, B], ['cs-a'], { classSiteId: 'cs-b' }).selectedId).toBe('cs-a')
    // default chosen earlier, but every class now has a class site
    expect(selectClassSite([A, B], ['cs-a', 'cs-b'], { classSiteId: null }).selectedId).toBe('cs-a')
  })

  it('a class site of ANOTHER site counts as default on this site', () => {
    expect(selectClassSite([A], ['cs-other'])).toEqual({ selectedId: null, options: [] })
    expect(selectClassSite([A], ['cs-other', 'cs-a']).options.map(o => o.id)).toEqual(['cs-a', null])
  })

  it('duplicate memberships of the same class site produce one option', () => {
    expect(selectClassSite([A], ['cs-a', 'cs-a']).options).toEqual([{ id: 'cs-a', name: 'A' }])
  })

  it('equal order ties break by name, then id (deterministic)', () => {
    const x = { id: 'x', name: 'Same', order: 0 }
    const y = { id: 'a', name: 'Same', order: 0 }
    expect(selectClassSite([x, y], ['x', 'a']).selectedId).toBe('a')
  })
})
