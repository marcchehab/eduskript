'use client'

/**
 * Site Builder with Class Sites (src/lib/class-sites.ts).
 *
 * Top: the existing SiteBuilderInterface, editing either the site's default
 * structure or one class site's structure (picked via the switcher; the pick
 * lives in the `?classSite=` query param so a reload keeps it). Below: the
 * Class Sites list — create, rename, reorder, delete, assign classes.
 *
 * Personal sites only (needs a siteId); org site builders don't render this.
 */

import { useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams, usePathname } from 'next/navigation'
import { ArrowDown, ArrowUp, Layers, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { SiteBuilderInterface, type SiteBuilderContext } from './site-builder-interface'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog'
import { cn } from '@/lib/utils'

interface ClassSiteRow {
  id: string
  name: string
  order: number
  classIds: string[]
}

interface TeacherClassRow {
  id: string
  name: string
  memberCount: number
  classSiteId: string | null
  classSiteName: string | null
  onOtherSite: boolean
}

export function SiteBuilderWithClassSites({ context }: { context: SiteBuilderContext }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const selectedId = searchParams.get('classSite')
  const siteId = context.siteId!

  const [classSites, setClassSites] = useState<ClassSiteRow[]>([])
  const [classes, setClasses] = useState<TeacherClassRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch(`/api/sites/${siteId}/class-sites`)
    if (!res.ok) {
      setError('Could not load class sites.')
      return
    }
    const data = await res.json()
    setClassSites(data.classSites)
    setClasses(data.classes)
    setLoaded(true)
  }, [siteId])

  useEffect(() => {
    // Initial fetch; load() only sets state after the await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  const select = (id: string | null) => {
    const params = new URLSearchParams(searchParams.toString())
    if (id) params.set('classSite', id)
    else params.delete('classSite')
    const qs = params.toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }

  const selected = classSites.find(cs => cs.id === selectedId) ?? null
  // A stale ?classSite= (deleted class site) falls back to the default.
  const editingContext: SiteBuilderContext = selected
    ? { ...context, classSiteId: selected.id, classSiteName: selected.name }
    : context

  return (
    <div className="space-y-6">
      {classSites.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" data-testid="structure-switcher">
          <span className="text-sm text-muted-foreground mr-1">Editing:</span>
          <Button
            size="sm"
            variant={selected ? 'outline' : 'default'}
            onClick={() => select(null)}
          >
            Default structure
          </Button>
          {classSites.map(cs => (
            <Button
              key={cs.id}
              size="sm"
              variant={selected?.id === cs.id ? 'default' : 'outline'}
              onClick={() => select(cs.id)}
              className="max-w-64"
              title={cs.name}
            >
              <Layers className="w-4 h-4 mr-1 shrink-0" />
              <span className="truncate">{cs.name}</span>
            </Button>
          ))}
        </div>
      )}

      {/* key: remount on switch so the builder reloads the other layout */}
      <SiteBuilderInterface
        key={selected?.id ?? 'default'}
        context={editingContext}
        belowBuilder={
          <ClassSitesCard
            siteId={siteId}
            classSites={classSites}
            classes={classes}
            loaded={loaded}
            error={error}
            selectedId={selected?.id ?? null}
            onSelect={select}
            onChanged={load}
          />
        }
      />
    </div>
  )
}

function ClassSitesCard({
  siteId,
  classSites,
  classes,
  loaded,
  error,
  selectedId,
  onSelect,
  onChanged,
}: {
  siteId: string
  classSites: ClassSiteRow[]
  classes: TeacherClassRow[]
  loaded: boolean
  error: string | null
  selectedId: string | null
  onSelect: (id: string | null) => void
  onChanged: () => Promise<void> | void
}) {
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const create = async () => {
    const name = newName.trim()
    if (!name) return
    setBusy(true)
    setMessage(null)
    const res = await fetch(`/api/sites/${siteId}/class-sites`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    })
    setBusy(false)
    if (!res.ok) {
      setMessage(res.status === 409 ? 'A class site with this name already exists.' : 'Could not create the class site.')
      return
    }
    const data = await res.json()
    setNewName('')
    await onChanged()
    onSelect(data.classSite.id)
  }

  const move = async (index: number, delta: -1 | 1) => {
    const ids = classSites.map(cs => cs.id)
    const target = index + delta
    if (target < 0 || target >= ids.length) return
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    await fetch(`/api/sites/${siteId}/class-sites`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order: ids }),
    })
    await onChanged()
  }

  return (
    <Card data-testid="class-sites-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Layers className="w-5 h-5" />
          Class Sites
        </CardTitle>
        <CardDescription>
          Give some classes their own structure on this site. Logged-in students of an assigned
          class see the class site&apos;s sidebar; everyone else sees the default structure above.
          URLs, the frontpage, annotations and answers stay the same. Pages that are not in a
          class site stay reachable by their URL. A class can have at most one class site. If a
          student is in several classes with different class sites, the first one in this list
          applies — students can switch under «My Classes».
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <p className="text-sm text-destructive">{error}</p>}
        {loaded && classSites.length === 0 && (
          <p className="text-sm text-muted-foreground">No class sites yet.</p>
        )}

        {classSites.map((cs, index) => (
          <ClassSiteItem
            key={cs.id}
            siteId={siteId}
            classSite={cs}
            classes={classes}
            isSelected={cs.id === selectedId}
            isFirst={index === 0}
            isLast={index === classSites.length - 1}
            onEdit={() => onSelect(cs.id)}
            onMove={delta => move(index, delta)}
            onDeleted={async () => {
              if (cs.id === selectedId) onSelect(null)
              await onChanged()
            }}
            onChanged={onChanged}
          />
        ))}

        <form
          className="flex gap-2"
          onSubmit={e => {
            e.preventDefault()
            create()
          }}
        >
          <Input
            value={newName}
            onChange={e => setNewName(e.target.value)}
            placeholder="New class site name, e.g. «4a Basics»"
            maxLength={100}
            aria-label="New class site name"
          />
          <Button type="submit" disabled={busy || !newName.trim()}>
            <Plus className="w-4 h-4 mr-1" />
            Add class site
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">
          A new class site starts as a copy of the default structure.
        </p>
        {message && <p className="text-sm text-destructive">{message}</p>}
      </CardContent>
    </Card>
  )
}

function ClassSiteItem({
  siteId,
  classSite,
  classes,
  isSelected,
  isFirst,
  isLast,
  onEdit,
  onMove,
  onDeleted,
  onChanged,
}: {
  siteId: string
  classSite: ClassSiteRow
  classes: TeacherClassRow[]
  isSelected: boolean
  isFirst: boolean
  isLast: boolean
  onEdit: () => void
  onMove: (delta: -1 | 1) => void
  onDeleted: () => Promise<void> | void
  onChanged: () => Promise<void> | void
}) {
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(classSite.name)
  const [saving, setSaving] = useState(false)
  const [renameError, setRenameError] = useState<string | null>(null)
  const endpoint = `/api/sites/${siteId}/class-sites/${classSite.id}`

  /** null when saved, else an error message. */
  const patch = async (body: Record<string, unknown>) => {
    setSaving(true)
    const res = await fetch(endpoint, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    setSaving(false)
    await onChanged()
    return res.ok ? null : res.status === 409 ? 'A class site with this name already exists.' : 'Could not save.'
  }

  const toggleClass = (classId: string, checked: boolean) => {
    const next = checked
      ? [...new Set([...classSite.classIds, classId])]
      : classSite.classIds.filter(id => id !== classId)
    patch({ classIds: next })
  }

  return (
    <div
      className={cn('rounded-lg border p-4 space-y-3', isSelected && 'border-primary')}
      data-testid="class-site-item"
    >
      <div className="flex items-center gap-2">
        {renaming ? (
          <form
            className="flex gap-2 flex-1"
            onSubmit={async e => {
              e.preventDefault()
              if (!name.trim()) return
              const err = await patch({ name })
              setRenameError(err)
              if (!err) setRenaming(false)
            }}
          >
            <Input value={name} onChange={e => { setName(e.target.value); setRenameError(null) }} maxLength={100} autoFocus aria-label="Class site name" />
            <Button type="submit" size="sm" disabled={saving}>Save</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => { setName(classSite.name); setRenameError(null); setRenaming(false) }}>
              Cancel
            </Button>
          </form>
        ) : (
          <>
            <span className="font-medium flex-1 min-w-0 truncate" title={classSite.name}>{classSite.name}</span>
            <Button size="sm" variant={isSelected ? 'default' : 'outline'} onClick={onEdit}>
              <Pencil className="w-4 h-4 mr-1" />
              {isSelected ? 'Editing structure' : 'Edit structure'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setRenaming(true)}>Rename</Button>
            <Button size="icon" variant="ghost" disabled={isFirst} onClick={() => onMove(-1)} aria-label="Move up" title="Move up (higher priority)">
              <ArrowUp className="w-4 h-4" />
            </Button>
            <Button size="icon" variant="ghost" disabled={isLast} onClick={() => onMove(1)} aria-label="Move down" title="Move down">
              <ArrowDown className="w-4 h-4" />
            </Button>
            <ConfirmationDialog
              title={`Delete class site «${classSite.name}»?`}
              description="Its classes fall back to the default structure. No content is deleted."
              confirmText="Delete"
              variant="destructive"
              onConfirm={async () => {
                await fetch(endpoint, { method: 'DELETE' })
                await onDeleted()
              }}
              trigger={
                <Button size="icon" variant="ghost" aria-label="Delete class site" title="Delete class site">
                  <Trash2 className="w-4 h-4" />
                </Button>
              }
            />
          </>
        )}
      </div>
      {renaming && renameError && <p className="text-sm text-destructive">{renameError}</p>}

      <div>
        <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1">
          <Users className="w-3 h-3" /> Classes
        </div>
        {classes.length === 0 ? (
          <p className="text-sm text-muted-foreground">You have no classes yet. Create them under Classes.</p>
        ) : (
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {classes.map(c => {
              const checked = classSite.classIds.includes(c.id)
              const elsewhere = !checked && c.classSiteId
              return (
                <label key={c.id} className="flex items-center gap-2 text-sm cursor-pointer">
                  <Checkbox
                    checked={checked}
                    disabled={saving}
                    onCheckedChange={v => toggleClass(c.id, v === true)}
                  />
                  <span>{c.name}</span>
                  {elsewhere && (
                    <span className="text-xs text-muted-foreground" title="Checking it moves the class here (a class has at most one class site)">
                      (now: {c.classSiteName}{c.onOtherSite ? ', other site' : ''})
                    </span>
                  )}
                </label>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
