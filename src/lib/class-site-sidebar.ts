/**
 * Compact wire format for class-site sidebars (src/lib/class-sites.ts).
 * Pure, no DB — imported by the server (sidebar-items.ts) and the client
 * (components/public/layout.tsx).
 *
 * Every class-site structure is shipped in the ISR HTML of every page of the
 * site, so it must be small. A class site usually shows the same collections
 * and skripts as the default sidebar (it starts as a copy), so it is sent as
 * an ordered list of refs into the default sidebar. Only items the default
 * sidebar lacks (or has with another kind, e.g. a skript that is root in the
 * class site but inside a collection in the default) are sent in full.
 * Cost: ~30–50 B per ref + full size only for extra items.
 */
import type { SidebarItem } from '@/components/public/layout'

/** 'c:<id>' = collection, 's:<id>' = root skript. */
export type SidebarRef = string

export interface ClassSiteSidebar {
  id: string
  name: string
  /** Class-site order. */
  refs: SidebarRef[]
  /** Items not in the default sidebar; omitted when empty. */
  extra?: SidebarItem[]
}

const refOf = (item: SidebarItem): SidebarRef => `${item.kind === 'collection' ? 'c' : 's'}:${item.data.id}`

/** Server: compact a class site's full items against the default sidebar. */
export function compactClassSiteSidebar(
  classSite: { id: string; name: string; sidebarItems: SidebarItem[] },
  defaultItems: SidebarItem[],
): ClassSiteSidebar {
  const inDefault = new Set(defaultItems.map(refOf))
  const extra = classSite.sidebarItems.filter(i => !inDefault.has(refOf(i)))
  return {
    id: classSite.id,
    name: classSite.name,
    refs: classSite.sidebarItems.map(refOf),
    ...(extra.length > 0 ? { extra } : {}),
  }
}

/** Client: rebuild the class site's items. Refs found nowhere are skipped. O(n). */
export function resolveClassSiteSidebar(
  classSite: ClassSiteSidebar,
  defaultItems: SidebarItem[],
): SidebarItem[] {
  const byRef = new Map<SidebarRef, SidebarItem>()
  for (const i of defaultItems) byRef.set(refOf(i), i)
  for (const i of classSite.extra ?? []) byRef.set(refOf(i), i)
  return classSite.refs.flatMap(r => {
    const item = byRef.get(r)
    return item ? [item] : []
  })
}
