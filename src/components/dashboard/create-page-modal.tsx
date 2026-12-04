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
import { Plus, FileText, ClipboardCheck, Shield } from 'lucide-react'

interface CreatePageModalProps {
  skriptId: string
  onPageCreated: () => void
  /** Create an assignment (no SEB) or an exam (Safe Exam Browser) instead of a page. */
  kind?: 'assignment' | 'exam'
}

export function CreatePageModal({ skriptId, onPageCreated, kind }: CreatePageModalProps) {
  const noun = kind === 'exam' ? 'exam' : kind === 'assignment' ? 'assignment' : 'page'
  const label = `New ${noun}`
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
          ...(kind ? { kind } : {})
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
            {kind === 'exam' ? <Shield className="w-4 h-4 shrink-0" /> : kind === 'assignment' ? <ClipboardCheck className="w-4 h-4 shrink-0" /> : <FileText className="w-4 h-4 shrink-0" />}
            <span className="truncate">{label}</span>
          </button>
        </DialogTrigger>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>
            {kind === 'exam'
              ? 'Students take it in Safe Exam Browser and hand it in for scoring.'
              : kind === 'assignment'
                ? 'Students hand it in for scoring. No Safe Exam Browser needed.'
                : 'Add a new page to this skript.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit}>
          <div className="grid gap-4 py-4">
            <div className="space-y-2">
              <Label htmlFor={`${noun}-title`}>Page Title *</Label>
              <Input
                id={`${noun}-title`}
                name="title"
                placeholder="Enter page title"
                value={formData.title}
                onChange={handleChange}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${noun}-slug`}>URL Slug *</Label>
              <Input
                id={`${noun}-slug`}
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
              {isLoading ? 'Creating...' : `Create ${noun}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
      </Dialog>
  )
}
