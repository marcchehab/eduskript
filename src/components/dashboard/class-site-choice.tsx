'use client'

/**
 * «My Classes»: lets a student in several classes with different Class Sites
 * pick which structure they see on a teacher's site (src/lib/class-sites.ts).
 * Renders nothing when there is no choice to make.
 */

import { useEffect, useState } from 'react'
import { Layers } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { clearClassSiteChoiceCache } from '@/hooks/use-class-site-structure'

interface SiteChoice {
  siteId: string
  siteName: string
  siteSlug: string
  options: Array<{ id: string | null; name: string }>
  selectedId: string | null
}

export function ClassSiteChoice() {
  const [sites, setSites] = useState<SiteChoice[]>([])
  const [saving, setSaving] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch('/api/class-sites/mine')
      .then(res => (res.ok ? res.json() : { sites: [] }))
      .then(data => {
        if (!cancelled) setSites(data.sites ?? [])
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  if (sites.length === 0) return null

  const choose = async (siteId: string, classSiteId: string | null) => {
    setSaving(siteId)
    setError(null)
    const res = await fetch('/api/class-sites/mine', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ siteId, classSiteId }),
    })
    setSaving(null)
    if (!res.ok) {
      setError('Could not save your choice.')
      return
    }
    clearClassSiteChoiceCache()
    setSites(prev => prev.map(s => (s.siteId === siteId ? { ...s, selectedId: classSiteId } : s)))
  }

  return (
    <Card className="mt-6" data-testid="class-site-choice">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Layers className="w-5 h-5" />
          Site structure
        </CardTitle>
        <CardDescription>
          Your classes use different structures on these sites. Choose the one you want to see in the sidebar.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {sites.map(site => (
          <fieldset key={site.siteId} className="space-y-2" disabled={saving === site.siteId}>
            <legend className="text-sm font-medium mb-1">{site.siteName}</legend>
            {site.options.map(option => (
              <label key={option.id ?? 'default'} className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="radio"
                  name={`class-site-${site.siteId}`}
                  checked={site.selectedId === option.id}
                  onChange={() => choose(site.siteId, option.id)}
                  className="accent-primary"
                />
                {option.name}
              </label>
            ))}
          </fieldset>
        ))}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  )
}
