import { describe, it, expect } from 'vitest'
import type { SidebarItem } from '@/components/public/layout'
import { compactClassSiteSidebar, resolveClassSiteSidebar } from '@/lib/class-site-sidebar'

const col = (id: string): SidebarItem => ({ kind: 'collection', data: { id, title: id, skripts: [] } as never })
const sk = (id: string): SidebarItem => ({ kind: 'skript', data: { id, title: id, slug: id, pages: [] } as never })

describe('class-site sidebar wire format', () => {
  const defaults = [col('c1'), sk('s1'), col('c2')]

  it('sends refs only for items of the default sidebar, in class-site order', () => {
    const cs = compactClassSiteSidebar({ id: 'cs', name: 'A', sidebarItems: [col('c2'), sk('s1')] }, defaults)
    expect(cs).toEqual({ id: 'cs', name: 'A', refs: ['c:c2', 's:s1'] })
    expect(resolveClassSiteSidebar(cs, defaults)).toEqual([defaults[2], defaults[1]])
  })

  it('sends items missing from the default sidebar in full', () => {
    const cs = compactClassSiteSidebar({ id: 'cs', name: 'A', sidebarItems: [sk('s9'), col('c1')] }, defaults)
    expect(cs.refs).toEqual(['s:s9', 'c:c1'])
    expect(cs.extra).toEqual([sk('s9')])
    expect(resolveClassSiteSidebar(cs, defaults)).toEqual([sk('s9'), defaults[0]])
  })

  it('treats the same id with another kind as missing', () => {
    const cs = compactClassSiteSidebar({ id: 'cs', name: 'A', sidebarItems: [sk('c1')] }, defaults)
    expect(cs.extra).toEqual([sk('c1')])
  })

  it('skips refs that resolve to nothing', () => {
    expect(resolveClassSiteSidebar({ id: 'cs', name: 'A', refs: ['c:gone', 'c:c1'] }, defaults)).toEqual([defaults[0]])
  })
})
