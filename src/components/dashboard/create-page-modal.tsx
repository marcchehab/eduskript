'use client'

import { useState } from 'react'
import { generateSlug } from '@/lib/markdown'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Plus, FileText, ClipboardCheck } from 'lucide-react'

interface CreatePageModalProps {
  skriptId: string
  onPageCreated: () => void
  /** Create an Assessment of kind "assignment" instead of a normal page. */
  assignment?: boolean
}

export function CreatePageModal({ skriptId, onPageCreated, assignment = false }: CreatePageModalProps) {
  const [open, setOpen] = useState(false)
  const [formData, setFormData] = useState({
    title: '',
    slug: ''
  })
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target
    setFormData(prev => ({
      ...prev,
      [name]: value,
      // Auto-generate slug from title if title is being changed
      ...(name === 'title' ? { slug: generateSlug(value) } : {})
    }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setError('')

    try {
      const response = await fetch('/api/pages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          skriptId,
          ...(assignment ? { assignment: true } : {})
        })
      })

      if (response.ok) {
        setFormData({ title: '', slug: '' })
        setOpen(false)
        onPageCreated()
      } else {
        const data = await response.json()
        setError(data.error || 'Failed to create page')
      }
    } catch {
      setError('An error occurred. Please try again.')
    }

    setIsLoading(false)
  }

  return (
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <button className="flex items-center gap-2 px-2 py-1.5 rounded-md text-sm text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer">
            <Plus className="w-4 h-4 shrink-0" />
            {assignment ? <ClipboardCheck className="w-4 h-4 shrink-0" /> : <FileText className="w-4 h-4 shrink-0" />}
            <span className="truncate">{assignment ? 'Add assignment' : 'Add page'}</span>
          </button>
        </DialogTrigger>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{assignment ? 'Create New Assignment' : 'Create New Page'}</DialogTitle>
          <DialogDescription>
            {assignment
              ? 'Add an assignment page to this skript. Students hand it in for scoring.'
              : 'Add a new page to this skript.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit}>
          <div className="grid gap-4 py-4">
            <div className="space-y-2">
              <Label htmlFor={assignment ? "assignment-title" : "title"}>Page Title *</Label>
              <Input
                id={assignment ? "assignment-title" : "title"}
                name="title"
                placeholder="Enter page title"
                value={formData.title}
                onChange={handleChange}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={assignment ? "assignment-slug" : "slug"}>URL Slug *</Label>
              <Input
                id={assignment ? "assignment-slug" : "slug"}
                name="slug"
                placeholder="url-friendly-name"
                value={formData.slug}
                onChange={handleChange}
                required
              />
            </div>
            {error && (
              <div className="text-destructive text-sm">{error}</div>
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isLoading || !formData.title.trim() || !formData.slug.trim()}
            >
              {isLoading ? 'Creating...' : assignment ? 'Create Assignment' : 'Create Page'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
      </Dialog>
  )
}
