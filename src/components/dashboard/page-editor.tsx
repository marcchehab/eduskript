'use client'

import { Fragment, useState, useEffect, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { AlertDialogModal } from '@/components/ui/alert-dialog-modal'
import { useAlertDialog } from '@/hooks/use-alert-dialog'
import { useUnsavedChangesGuard } from '@/components/dashboard/unsaved-changes-guard'
import { PublishToggle, VisibilityDot, getVisibilityState, visibilityConfig } from '@/components/dashboard/publish-toggle'
import { SaveWithHistory, PageFolderLabel, FULLSCREEN_ROOT_CLASS } from '@/components/dashboard/page-card-parts'
import { EditModal } from '@/components/dashboard/edit-modal'
import { ExportSkriptPanel } from '@/components/dashboard/export-skript-panel'
import { CreatePageModal } from '@/components/dashboard/create-page-modal'
import { SkriptAccessManager } from '@/components/permissions/SkriptAccessManager'
import { EditorWithMedia, type ExtraManageTab } from '@/components/dashboard/editor-with-media'
import { AIEditChatModal } from '@/components/ai/ai-edit-chat-modal'
import { useIsFreeTeacher } from '@/hooks/use-billing'
import { RibbonGroup, RibbonBigButton } from '@/components/dashboard/editor-ribbon'
import { AlertCircle, ArrowLeft, ArrowRightLeft, Save, Check, Shield, Globe, BookA, BookOpen, FileText, FilePenLine, GripVertical, Trash2, Users, Loader2, Presentation, Link2, GraduationCap, Wand2, HardDriveDownload, Pencil, Eye } from 'lucide-react'
import { PageCog } from '@/components/icons/settings-icons'
import { ExamStateStepper } from '@/components/exam/exam-state-stepper'
import type { ExamLifecycleState } from '@/lib/exam-state'
import { assessmentKind, type ExamSettings } from '@/lib/seb'
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useSession } from 'next-auth/react'
import { usePublicUrl } from '@/hooks/use-public-url'
import { useQuestStep } from '@/lib/onboarding-quest/use-quest-step'
import { QuestSpotlight } from '@/components/onboarding/quest-spotlight'
import type { Skript, SkriptAuthor, User, Collection, CollectionSkript } from '@prisma/client'
import type { UserPermissions } from '@/types'

interface PageVersion {
  id: string
  content: string
  version: number
  changeLog?: string
  createdAt: string
  // null once the author deleted their account (PageVersion.authorId SetNull)
  author: {
    name?: string
    email: string
  } | null
}

interface SkriptPage {
  id: string
  title: string
  slug: string
  isPublished: boolean
  isUnlisted?: boolean
  pageType?: string
}

type SkriptAuthorWithUser = SkriptAuthor & { user: Pick<User, 'id' | 'name' | 'email' | 'image' | 'title'> }
type CollectionSkriptWithCollection = CollectionSkript & { collection: Collection | null }

interface SkriptWithData extends Skript {
  authors: SkriptAuthorWithUser[]
  collectionSkripts: CollectionSkriptWithCollection[]
}

interface PageEditorProps {
  skript: {
    id: string
    slug: string
    title: string
    description: string | null
    isPublished: boolean
    isUnlisted?: boolean
    pages?: SkriptPage[]
    authors: SkriptAuthorWithUser[]
    collectionSkripts: CollectionSkriptWithCollection[]
  }
  page: {
    id: string
    title: string
    slug: string
    description?: string | null
    content: string
    isPublished: boolean
    isUnlisted?: boolean
    currentVersion?: number
    pageType?: string
    examSettings?: Partial<ExamSettings> | null
    presentationPublic?: boolean
  }
  canEdit: boolean
  userPermissions: UserPermissions
  currentUserId: string
  /** Skript is on some site's page (directly or via a collection); see edit/page.tsx. */
  placed: boolean
  /** Site the skript is shown on (placement, else its collection's site); null if neither. */
  site: { id: string; slug: string; organizationId: string | null; ownedByViewer?: boolean } | null
  /** Latest PageVersion number the initial content corresponds to (stale-save guard). */
  baseVersion: number
  /** Front-page mode: edit the skript's front page in this editor (see
   *  skripts/[skriptSlug]/frontpage/page.tsx). id null = not created yet. */
  frontPage?: { id: string | null }
  /** The skript's front page state, for its entry at the top of the Pages list. */
  skriptFrontPage?: { isPublished: boolean } | null
}

// The whole-skript AI Edit chat (skript header) is hidden for now — the
// in-editor AI Edit tab covers the page. Kept, not deleted (2026-10-04).
const SHOW_SKRIPT_AI_EDIT = false

const STALE_MESSAGE = 'This page was changed elsewhere since this editor loaded. Copy any unsaved text, then reload to get the latest version.'

// Shown when the skript isn't placed on one of the viewer's own sites: exam
// assignments (ExamState) are stored per site, so Assign/Open can't work.
const EXAM_NOT_PLACED_MESSAGE = 'Place this skript on your site first (Site Builder). Assignments belong to a site, so nothing can be opened until it is placed.'

export function PageEditor({ skript, page, canEdit, userPermissions, currentUserId, placed, site, baseVersion, frontPage, skriptFrontPage }: PageEditorProps) {
  const isFrontPage = !!frontPage
  // Front page: created on first save, so the id can appear later.
  const [frontPageId, setFrontPageId] = useState<string | null>(frontPage?.id ?? null)
  const [title, setTitle] = useState(page.title || '')
  const [slug, setSlug] = useState(page.slug || '')
  const [description, setDescription] = useState(page.description || '')
  const [content, setContent] = useState(page.content || '')
  // Whole-skript AI Edit chat (skript header). Per-page editing is the
  // AI Edit ribbon tab inside the editor.
  const [skriptAiOpen, setSkriptAiOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const isFreePlan = useIsFreeTeacher()

  const [isSaving, setIsSaving] = useState(false)
  // Brief "Saved ✓" on the Save button after a successful save (also gives
  // Ctrl+S visible feedback when nothing had changed).
  const [justSaved, setJustSaved] = useState(false)
  const justSavedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [lastSaved, setLastSaved] = useState<Date | null>(null)
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)
  const [versions, setVersions] = useState<PageVersion[]>([])
  const contentRef = useRef(content)
  // PageVersion the editor content is based on; sent with every save so the
  // server rejects (409) a save from an outdated editor instead of
  // overwriting newer content.
  const baseVersionRef = useRef(baseVersion)
  const staleRef = useRef(false)
  const [isStale, setIsStale] = useState(false)
  const router = useRouter()
  const { data: session, status: sessionStatus } = useSession()
  const sessionPageSlug = (session?.user as { pageSlug?: string })?.pageSlug
  // Public URLs use the slug of the site the skript is shown on, not the
  // user's primary site (which rendered it under the wrong site and served a
  // stale cache there). Org sites: the default org's content lives under /c/
  // on eduskript.org; other orgs' custom domains aren't handled here.
  const publicSiteSlug = site && !site.organizationId ? site.slug : sessionPageSlug
  const publicUrl = usePublicUrl(publicSiteSlug)
  const buildPageUrl = (skriptSlug: string, pageSlug: string) =>
    site?.organizationId ? `/c/${skriptSlug}/${pageSlug}` : publicUrl.buildPageUrl(skriptSlug, pageSlug)
  const buildSkriptUrl = (skriptSlug: string) =>
    site?.organizationId ? `/c/${skriptSlug}` : publicUrl.buildSkriptUrl(skriptSlug)
  // Back link / "place it" link: the builder of that same site.
  const siteBuilderHref = !site
    ? '/dashboard/site-builder'
    : site.organizationId
      ? `/dashboard/org/${site.organizationId}/site-builder`
      : `/dashboard/site/${site.id}/site-builder`
  const alert = useAlertDialog()
  const { completeStep } = useQuestStep()

  // Exam settings state
  const [pageType, setPageType] = useState(page.pageType || 'normal')
  const [examSettings, setExamSettings] = useState<Partial<ExamSettings>>(
    page.examSettings || { requireSEB: false }
  )
  const kind = assessmentKind(examSettings)
  const [presentationPublic, setPresentationPublic] = useState(page.presentationPublic ?? false)
  const [teacherClasses, setTeacherClasses] = useState<Array<{ id: string; name: string }>>([])
  const [examStates, setExamStates] = useState<Record<string, ExamLifecycleState>>({})
  const [sebLinkCopied, setSebLinkCopied] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)

  // Move page dialog state
  const [movePageId, setMovePageId] = useState<string | null>(null)
  const [moveSkripts, setMoveSkripts] = useState<Array<{ id: string; title: string; slug: string }>>([])
  const [moveLoading, setMoveLoading] = useState(false)
  const [moveInFlight, setMoveInFlight] = useState(false)

  // Pages list with local reordering
  const [pages, setPages] = useState<SkriptPage[]>(skript.pages || [])
  const dragIdxRef = useRef<number | null>(null)
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null)

  // Keep pages in sync when skript.pages changes (e.g. after creating a new page)
  useEffect(() => {
    setPages(skript.pages || [])
  }, [skript.pages])

  // Update ref when content changes
  useEffect(() => {
    contentRef.current = content
  }, [content])

  // Skript-level handlers
  const handleSkriptUpdated = (newSlug?: string) => {
    completeStep('rename_skript')
    if (newSlug) {
      router.replace(`/dashboard/skripts/${newSlug}/pages/${page.slug}/edit`)
    } else {
      router.refresh()
    }
  }

  const handleDeleteSkript = async () => {
    alert.showConfirm(
      `Delete "${skript.title}" and all its pages?`,
      async () => {
        setIsDeleting(true)
        try {
          const response = await fetch(`/api/skripts/${skript.id}`, {
            method: 'DELETE'
          })
          if (response.ok) {
            router.push(siteBuilderHref)
          } else {
            alert.showError('Failed to delete skript')
          }
        } catch (error) {
          console.error('Error deleting skript:', error)
          alert.showError('Failed to delete skript')
        } finally {
          setIsDeleting(false)
        }
      },
      { destructive: true, title: 'Delete skript', confirmText: 'Delete' }
    )
  }

  const handleDeletePage = async (pageId: string, pageTitle: string) => {
    alert.showConfirm(
      `Delete "${pageTitle}"?`,
      async () => {
        try {
          const res = await fetch(`/api/pages/${pageId}`, { method: 'DELETE' })
          if (res.ok) {
            if (pageId === page.id) {
              router.push(`/dashboard/skripts/${skript.slug}`)
            } else {
              router.refresh()
            }
          } else {
            alert.showError('Failed to delete page')
          }
        } catch (error) {
          console.error('Error deleting page:', error)
          alert.showError('Failed to delete page')
        }
      },
      { destructive: true, title: 'Delete page', confirmText: 'Delete' }
    )
  }

  // The shell handles file/Excalidraw/PDF state. Track shell-driven content
  // changes so we can flip the dirty flag without the shell knowing about it.
  const handleShellContentChange = useCallback((next: string) => {
    setContent(next)
    setHasUnsavedChanges(true)
  }, [])

  const handlePageReorder = async (newPages: SkriptPage[]) => {
    const oldPages = pages
    setPages(newPages)
    try {
      const response = await fetch(`/api/skripts/${skript.id}/reorder-pages`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pageIds: newPages.map((p) => p.id) }),
      })
      if (!response.ok) setPages(oldPages)
    } catch {
      setPages(oldPages)
    }
  }

  const handleOpenMoveDialog = async (pageId: string) => {
    setMovePageId(pageId)
    setMoveLoading(true)
    try {
      const res = await fetch('/api/skripts/list')
      if (res.ok) {
        const data = await res.json()
        // Exclude the current skript
        setMoveSkripts(data.filter((s: { id: string }) => s.id !== skript.id))
      }
    } catch (error) {
      console.error('Error fetching skripts:', error)
    } finally {
      setMoveLoading(false)
    }
  }

  const handleMovePage = async (targetSkriptId: string) => {
    if (!movePageId) return
    setMoveInFlight(true)
    try {
      const res = await fetch('/api/pages/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pageId: movePageId, targetSkriptId }),
      })
      if (res.ok) {
        const data = await res.json()
        setMovePageId(null)
        // If we moved the currently-viewed page, navigate to it in the target skript
        if (movePageId === page.id) {
          router.replace(`/dashboard/skripts/${data.targetSkriptSlug}/pages/${data.pageSlug}/edit`)
        } else {
          router.refresh()
        }
      } else {
        const data = await res.json()
        alert.showError(data.error || 'Failed to move page')
      }
    } catch (error) {
      console.error('Error moving page:', error)
      alert.showError('Failed to move page')
    } finally {
      setMoveInFlight(false)
    }
  }

  // Load version history
  const loadVersions = useCallback(async () => {
    if (isFrontPage && !frontPageId) return
    try {
      const response = await fetch(isFrontPage ? `/api/frontpage/${frontPageId}/versions` : `/api/pages/${page.id}/versions`)
      if (response.ok) {
        const data = await response.json()
        setVersions(data.versions || [])
      }
      // Non-OK is expected during navigation/unmount — don't log
    } catch {
      // Fetch aborted during navigation — expected, ignore
    }
  }, [page.id, isFrontPage, frontPageId])

  // Fetch teacher's classes for exam unlock checkboxes
  useEffect(() => {
    const fetchClasses = async () => {
      try {
        const response = await fetch('/api/classes')
        if (response.ok) {
          const data = await response.json()
          setTeacherClasses(data.classes || [])
        }
      } catch (error) {
        console.error('Error fetching classes:', error)
      }
    }
    fetchClasses()
  }, [])

  // Fetch the per-class exam lifecycle state for this page (the single source of
  // truth — see lib/exam-state). One request per class; teachers have few.
  const loadExamStates = useCallback(async () => {
    if (pageType !== 'exam' || teacherClasses.length === 0) return
    // Exam assignments live on the viewer's OWN placing site (bughunt #8);
    // without one there is nothing to show or set here.
    if (!site?.ownedByViewer) return
    const entries = await Promise.all(
      teacherClasses.map(async (cls): Promise<[string, ExamLifecycleState]> => {
        try {
          // Site scoping: assignments live on the site the editor is for.
          const r = await fetch(`/api/exams/${page.id}/state?classId=${cls.id}${site ? `&siteId=${encodeURIComponent(site.id)}` : ''}`)
          if (!r.ok) return [cls.id, 'hidden']
          const j = await r.json()
          return [cls.id, (j.state ?? 'hidden') as ExamLifecycleState]
        } catch {
          return [cls.id, 'hidden']
        }
      })
    )
    setExamStates(Object.fromEntries(entries))
  }, [page.id, pageType, teacherClasses, site])

  useEffect(() => {
    loadExamStates()
  }, [loadExamStates])

  // Set a class's exam state. 'hidden' un-assigns; closed/lobby/open assign +
  // control entry. Optimistic, reverts on failure.
  const handleExamStateChange = async (classId: string, state: ExamLifecycleState) => {
    const prev = examStates[classId] ?? 'hidden'
    if (!site?.ownedByViewer) {
      // The stepper is disabled in this case; this guards any other caller.
      alert.showError(EXAM_NOT_PLACED_MESSAGE, 'Cannot assign')
      return
    }
    setExamStates(s => ({ ...s, [classId]: state }))
    try {
      const r = await fetch(`/api/exams/${page.id}/state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId, state, siteId: site?.id }),
      })
      if (!r.ok) {
        const j = await r.json().catch(() => null)
        throw new Error(j?.error || 'Could not change the assessment state.')
      }
    } catch (error) {
      console.error('Error setting exam state:', error)
      setExamStates(s => ({ ...s, [classId]: prev }))
      alert.showError(error instanceof Error ? error.message : 'Could not change the assessment state.')
    }
  }

  // Copy exam link to clipboard. The exam lives under the /exam/ route
  // (/exam/{site}/{skript}/{page}), not the regular page path — students log in
  // there, then SEB opens via the download button.
  const handleCopySebLink = async () => {
    const examSiteSlug = site?.slug ?? sessionPageSlug
    if (!examSiteSlug) return

    const examUrl = `https://${window.location.host}/exam/${examSiteSlug}/${skript.slug}/${page.slug}`
    await navigator.clipboard.writeText(examUrl)
    setSebLinkCopied(true)
    setTimeout(() => setSebLinkCopied(false), 2000)
  }

  // Resolves true when the page was saved (used by the unsaved-changes guard).
  // stayOnPage: save without following a slug change (used when leaving via Back).
  const handleSave = useCallback(async (opts?: { stayOnPage?: boolean }): Promise<boolean> => {
    if (staleRef.current) {
      alert.showError(STALE_MESSAGE)
      return false
    }
    if (isFrontPage) {
      setIsSaving(true)
      try {
        const response = await fetch(`/api/frontpage/skript/${skript.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: contentRef.current }),
        })
        const data = await response.json().catch(() => null)
        if (!response.ok) {
          alert.showError(data?.error || 'Failed to save front page')
          setIsSaving(false)
          return false
        }
        if (data?.frontPage?.id && !frontPageId) setFrontPageId(data.frontPage.id)
        setLastSaved(new Date())
        setHasUnsavedChanges(false)
        setJustSaved(true)
        if (justSavedTimer.current) clearTimeout(justSavedTimer.current)
        justSavedTimer.current = setTimeout(() => setJustSaved(false), 1500)
        loadVersions()
      } catch (error) {
        console.error('Error saving front page:', error)
        alert.showError('Failed to save front page')
        setIsSaving(false)
        return false
      }
      setIsSaving(false)
      return true
    }
    if (!title.trim() || !slug.trim()) {
      alert.showError('Title and slug are required')
      return false
    }

    setIsSaving(true)
    const originalSlug = page.slug
    try {
      const response = await fetch(`/api/pages/${page.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          slug: slug.trim(),
          // Empty string now means "no change" service-side; send null
          // so clearing the input in the UI clears the DB column.
          description: description.trim() || null,
          content: contentRef.current,
          pageType,
          examSettings: pageType === 'exam' ? examSettings : null,
          presentationPublic,
          baseVersion: baseVersionRef.current,
        })
      })

      if (response.ok) {
        const saved = await response.json().catch(() => null)
        if (typeof saved?.version === 'number') baseVersionRef.current = saved.version
        setLastSaved(new Date())
        setHasUnsavedChanges(false)
        setJustSaved(true)
        if (justSavedTimer.current) clearTimeout(justSavedTimer.current)
        justSavedTimer.current = setTimeout(() => setJustSaved(false), 1500)
        // Keep the Pages tab list in sync (it's seeded from server props once)
        setPages(prev => prev.map(p => p.id === page.id ? { ...p, title: title.trim(), slug: slug.trim(), pageType } : p))
        completeStep('edit_page_content')
        // Reload versions to show the new version
        loadVersions()
        // Update URL if slug changed
        // replace, not push: the old-slug URL must not stay in history (Back
        // would land on a dead URL and a save there would revert the slug).
        if (slug !== originalSlug && !opts?.stayOnPage) {
          const newUrl = `/dashboard/skripts/${skript.slug}/pages/${slug}/edit`
          router.replace(newUrl)
          return true // Don't continue with other updates since we're navigating
        }
        setIsSaving(false)
        return true
      } else {
        const data = await response.json()
        if (response.status === 409 && data.stale) {
          // Stop autosave from retrying; the user has to reload.
          staleRef.current = true
          setIsStale(true)
        }
        alert.showError(data.error || 'Failed to save page')
      }
    } catch (error) {
      console.error('Error saving page:', error)
      alert.showError('Failed to save page')
    }
    setIsSaving(false)
    return false
  }, [title, slug, description, pageType, examSettings, presentationPublic, page.id, page.slug, skript.id, skript.slug, router, loadVersions, alert, completeStep, isFrontPage, frontPageId])

  // Handle version restoration
  const handleRestoreVersion = async (versionId: string, versionContent: string) => {
    try {
      const response = await fetch(isFrontPage
        ? `/api/frontpage/${frontPageId}/versions/${versionId}/restore`
        : `/api/pages/${page.id}/versions/${versionId}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      })

      if (response.ok) {
        // Update the editor content with restored content
        setContent(versionContent)
        setHasUnsavedChanges(false)
        setLastSaved(new Date())
        // Reload versions to show the new restoration entry
        loadVersions()
        // The restore created a new version; base further saves on it.
        const fresh = isFrontPage ? null : await fetch(`/api/pages/${page.id}`).then(r => (r.ok ? r.json() : null)).catch(() => null)
        if (typeof fresh?.version === 'number') baseVersionRef.current = fresh.version
      } else {
        const data = await response.json()
        alert.showError(data.error || 'Failed to restore version')
      }
    } catch (error) {
      console.error('Error restoring version:', error)
      alert.showError('Failed to restore version')
    }
  }

  // Ask Save / Discard / Cancel on in-app link clicks, browser warning on unload.
  const unsavedGuard = useUnsavedChangesGuard({ isDirty: hasUnsavedChanges, onSave: handleSave })

  // Leaving without the guard (browser Back/Forward, programmatic router.push):
  // save on unmount instead of losing the typing. The request outlives the
  // unmount since App Router navigations don't unload the page. A popstate
  // listener didn't work: Next's own listener (registered first) unmounts the
  // editor synchronously before ours runs. Skipped after Discard in the guard
  // dialog and for a stale editor.
  const hasUnsavedRef = useRef(hasUnsavedChanges)
  const handleSaveRef = useRef(handleSave)
  const guardRef = useRef(unsavedGuard)
  useEffect(() => {
    hasUnsavedRef.current = hasUnsavedChanges
    handleSaveRef.current = handleSave
    guardRef.current = unsavedGuard
  }, [hasUnsavedChanges, handleSave, unsavedGuard])
  useEffect(() => {
    return () => {
      if (hasUnsavedRef.current && !staleRef.current && !guardRef.current.wasBypassed()) {
        void handleSaveRef.current({ stayOnPage: true })
      }
    }
  }, [])

  // Freshness check on mount: Back/Forward re-mounts the editor from the
  // router cache, i.e. with the content of the FIRST visit. Compare with the
  // server and load the newer state (or mark the editor stale if the user
  // already typed). Without this, saving there overwrote newer content.
  useEffect(() => {
    if (isFrontPage) return
    let cancelled = false
    fetch(`/api/pages/${page.id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((fresh: { title: string; slug: string; description: string | null; content: string; version: number } | null) => {
        if (cancelled || !fresh || fresh.version === baseVersionRef.current) return
        if (hasUnsavedRef.current) {
          staleRef.current = true
          setIsStale(true)
          return
        }
        setTitle(fresh.title)
        setSlug(fresh.slug)
        setDescription(fresh.description || '')
        setContent(fresh.content)
        contentRef.current = fresh.content
        baseVersionRef.current = fresh.version
        setHasUnsavedChanges(false)
        if (fresh.slug !== page.slug) {
          router.replace(`/dashboard/skripts/${skript.slug}/pages/${fresh.slug}/edit`)
        }
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [page.id, page.slug, skript.slug, router, isFrontPage])

  // Auto-save every 30 seconds if there are unsaved changes
  useEffect(() => {
    if (hasUnsavedChanges && !isStale) {
      const timer = setTimeout(() => {
        handleSave()
      }, 30000)
      return () => clearTimeout(timer)
    }
  }, [hasUnsavedChanges, isStale, handleSave])

  // Save with Ctrl+S and Escape to exit fullscreen
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault()
        handleSave()
      }
      if (e.key === 'Escape' && isFullscreen) {
        e.preventDefault()
        setIsFullscreen(false)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [handleSave, isFullscreen])

  // Load version history on mount
  useEffect(() => {
    loadVersions()
  }, [page.id, loadVersions])

  // Build the skript object needed by SkriptAccessManager (needs full Skript model shape)
  const skriptForAccessManager: SkriptWithData = {
    id: skript.id,
    slug: skript.slug,
    title: skript.title,
    description: skript.description,
    isPublished: skript.isPublished,
    isUnlisted: skript.isUnlisted ?? false,
    authors: skript.authors,
    collectionSkripts: skript.collectionSkripts,
    // Fill in required Skript model fields with reasonable defaults
    createdAt: new Date(),
    updatedAt: new Date(),
    order: 0,
    skriptType: 'normal',
  } as SkriptWithData

  // Pages tab content (drag-to-reorder list of pages with the current one
  // highlighted) — passed to the shared shell as an extra "Pages" tab.
  const pagesTabContent = (
    <div className="p-3 max-w-3xl">
      {/* The skript's front page, edited in this same editor. Same row
          structure as the page rows below (grip-width spacer instead of the
          drag handle, since the front page isn't reorderable). */}
      <div className="h-0.5 mx-2" />
      <div className={`flex items-center gap-1 rounded-md text-sm transition-colors ${isFrontPage ? 'bg-orange-500/10' : 'hover:bg-muted'}`}>
        <span className="w-4 h-4 shrink-0 ml-1" aria-hidden />
        <Link
          href={`/dashboard/skripts/${skript.slug}/frontpage`}
          className={`flex items-center gap-2 flex-1 min-w-0 px-1 py-1.5 ${
            isFrontPage
              ? 'text-orange-600 dark:text-orange-400 font-medium'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <BookA className="w-4 h-4 shrink-0" />
          <span className="truncate">Skript front page</span>
          {(() => {
            const state = getVisibilityState(isFrontPage ? page.isPublished : !!skriptFrontPage?.isPublished, false)
            const label = visibilityConfig[state].label
            return (
              <span className="shrink-0 px-0.5" title={label} aria-label={label}>
                <VisibilityDot state={state} />
              </span>
            )
          })()}
        </Link>
      </div>
      {pages.map((p, idx) => (
        <Fragment key={p.id}>
          <div className={`h-0.5 mx-2 rounded transition-colors ${dragOverIdx === idx ? 'bg-primary' : 'bg-transparent'}`} />
          <div
            draggable
            onDragStart={() => { dragIdxRef.current = idx }}
            onDragOver={(e) => {
              e.preventDefault()
              const rect = e.currentTarget.getBoundingClientRect()
              setDragOverIdx(e.clientY < rect.top + rect.height / 2 ? idx : idx + 1)
            }}
            onDragLeave={() => setDragOverIdx(null)}
            onDrop={(e) => {
              e.preventDefault()
              const fromIdx = dragIdxRef.current
              const toIdx = dragOverIdx
              dragIdxRef.current = null
              setDragOverIdx(null)
              if (fromIdx === null || toIdx === null || toIdx === fromIdx || toIdx === fromIdx + 1) return
              const newPages = [...pages]
              const [moved] = newPages.splice(fromIdx, 1)
              newPages.splice(toIdx > fromIdx ? toIdx - 1 : toIdx, 0, moved)
              handlePageReorder(newPages)
            }}
            onDragEnd={() => { dragIdxRef.current = null; setDragOverIdx(null) }}
            className={`group flex items-center gap-1 rounded-md text-sm transition-colors ${
              p.id === page.id ? 'bg-orange-500/10' : 'hover:bg-muted'
            }`}
          >
            <GripVertical className="w-4 h-4 shrink-0 text-muted-foreground opacity-40 hover:opacity-80 cursor-grab ml-1" />
            <Link
              href={`/dashboard/skripts/${skript.slug}/pages/${p.slug}/edit`}
              className={`flex items-center gap-2 flex-1 min-w-0 px-1 py-1.5 ${
                p.id === page.id
                  ? 'text-orange-600 dark:text-orange-400 font-medium'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {p.pageType === 'exam'
                ? <FilePenLine className="w-4 h-4 shrink-0" />
                : <FileText className="w-4 h-4 shrink-0" />}
              <span className="truncate">
                {p.title}
                {p.pageType === 'exam' && <span className="text-muted-foreground font-normal"> (assessment)</span>}
              </span>
              {/* Visibility marker — same dot as PublishToggle. */}
              {(() => {
                const state = getVisibilityState(p.isPublished, !!p.isUnlisted)
                const label = visibilityConfig[state].label
                return (
                  <span className="shrink-0 px-0.5" title={label} aria-label={label}>
                    <VisibilityDot state={state} />
                  </span>
                )
              })()}
            </Link>
            {canEdit && (
              <>
                <button
                  onClick={(e) => { e.stopPropagation(); handleOpenMoveDialog(p.id) }}
                  className="p-1 rounded text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground hover:bg-muted transition-all shrink-0"
                  title="Move to another skript"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); handleDeletePage(p.id, p.title) }}
                  className="p-1 rounded text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-destructive hover:bg-muted transition-all shrink-0"
                  title="Delete page"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </Fragment>
      ))}
      <div className={`h-0.5 mx-2 rounded transition-colors ${dragOverIdx === pages.length ? 'bg-primary' : 'bg-transparent'}`} />
      <CreatePageModal
        skriptId={skript.id}
        onPageCreated={() => router.refresh()}
      />
    </div>
  )

  // Access tab content — skript-level permission management.
  const accessTabContent = canEdit && userPermissions.canManageAuthors ? (
    <SkriptAccessManager
      skript={skriptForAccessManager}
      userPermissions={userPermissions}
      currentUserId={currentUserId}
      onPermissionChange={() => router.refresh()}
      compact
    />
  ) : (
    <p className="text-sm text-muted-foreground p-3">Only skript owners can manage access.</p>
  )

  const extraTabs: ExtraManageTab[] = [
    { id: 'pages', label: 'Pages', icon: <FileText className="w-3.5 h-3.5" />, content: pagesTabContent, position: 'start', title: 'View and reorder this skript\'s pages, or switch to another one' },
    { id: 'access', label: 'Access', icon: <Users className="w-3.5 h-3.5" />, content: accessTabContent, title: 'Manage access of other teachers to this skript' },
    { id: 'export', label: 'Export', icon: <HardDriveDownload className="w-3.5 h-3.5" />, content: <ExportSkriptPanel skriptId={skript.id} />, title: 'Download this skript (markdown + attachments) as a folder or zip' },
  ]

  // Skript-level header, handed to EditorWithMedia as `headerContent` so it
  // shares one bordered card with the manage tab strip below (both are
  // skript-scoped, unlike the page-specific editor further down).
  const skriptHeaderContent = (
    <div>
      <div className="flex items-center gap-2 px-3 py-1.5">
        <Link href={siteBuilderHref} className="shrink-0">
          <Button variant="ghost" size="sm" title="Back to site builder">
            <ArrowLeft className="w-4 h-4" />
          </Button>
        </Link>
        <div className="flex flex-col min-w-0 flex-1">
          <span className="text-xl font-semibold truncate leading-tight">{skript.title}</span>
          {skript.description && (
            <span className="text-xs text-muted-foreground truncate leading-snug">{skript.description}</span>
          )}
        </div>
        {canEdit && (
          <div className="flex items-center gap-1 ml-auto shrink-0">
            <PublishToggle
              type="skript"
              itemId={skript.id}
              isPublished={skript.isPublished}
              isUnlisted={skript.isUnlisted}
              onToggle={() => router.refresh()}
              size="sm"
              publicUrl={sessionPageSlug ? buildSkriptUrl(skript.slug) : null}
            />
            <QuestSpotlight step="rename_skript" label="Try this!">
              <EditModal
                type="skript"
                item={skript}
                onItemUpdated={handleSkriptUpdated}
                onDelete={isDeleting ? undefined : handleDeleteSkript}
              />
            </QuestSpotlight>
            {SHOW_SKRIPT_AI_EDIT && <Button
              variant="ghost"
              size="sm"
              onClick={() => setSkriptAiOpen(true)}
              title="AI Edit for the whole skript (several pages, new pages)"
              className="gap-1.5 text-blue-600 hover:text-blue-700 dark:text-blue-400"
            >
              <Wand2 className="w-4 h-4" />
              <span className="hidden sm:inline text-xs">AI Edit</span>
            </Button>}
          </div>
        )}
      </div>

      {/* A new skript starts unpublished but its first page is created
          published (dashboard/skripts/[skriptSlug]/page.tsx), so this is
          the state every teacher lands in — not an edge case. The only
          previous signal was a tooltip on a disabled eye icon, which
          nobody sees. */}
      {page.isPublished && !skript.isPublished && (
        <div className="mt-3 mx-3 mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            This page is published, but the skript <strong>{skript.title}</strong> is not —
            so nobody can see it yet.
          </span>
          {canEdit && (
            <PublishToggle
              type="skript"
              itemId={skript.id}
              isPublished={skript.isPublished}
              isUnlisted={skript.isUnlisted}
              onToggle={() => router.refresh()}
              showText
              size="sm"
            />
          )}
        </div>
      )}
      {/* Published but not placed: reachable by URL, but missing from the
          site's sidebar, so students don't find it. Shown only once the
          skript is published, so it never stacks with the banner above. */}
      {skript.isPublished && !placed && (
        <div className="mt-3 mx-3 mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            The skript <strong>{skript.title}</strong> is not on your site yet — students only reach it with a direct link.
          </span>
          <Link href={siteBuilderHref} className="underline underline-offset-2">
            Place it in the site builder
          </Link>
        </div>
      )}
    </div>
  )

  // Title row actions: visibility, then Save. The version history popover is
  // anchored here (opened from the Page settings tab).
  const titleRowActions = (
    <div className="flex shrink-0 items-center gap-1 md:gap-2">
                  {/* Quick preview: open the public page when it's reachable. */}
                  {page.isPublished && skript.isPublished && sessionPageSlug && (
                    <QuestSpotlight step="view_via_eye_icon" label="Try this!">
                    <a
                      href={isFrontPage ? buildSkriptUrl(skript.slug) : buildPageUrl(skript.slug, page.slug)}
                      target="_blank"
                      rel="noopener"
                      onClick={() => { if (!isFrontPage) completeStep('view_via_eye_icon') }}
                      title="View page"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-foreground hover:bg-muted"
                    >
                      <Eye className="h-4 w-4" />
                    </a>
                    </QuestSpotlight>
                  )}
                  {isFrontPage ? (
                    <PublishToggle
                      type="frontpage"
                      itemId={skript.id}
                      endpoint={`/api/frontpage/skript/${skript.id}`}
                      isPublished={page.isPublished}
                      onToggle={() => router.refresh()}
                      size="sm"
                      publicUrl={sessionPageSlug ? buildSkriptUrl(skript.slug) : null}
                      viewBlockedReason={skript.isPublished ? null : 'The skript is a draft, so its front page is not reachable yet. Publish the skript first.'}
                      hideOpenLink
                    />
                  ) : (
                    <PublishToggle
                      type="page"
                      itemId={page.id}
                      isPublished={page.isPublished}
                      isUnlisted={page.isUnlisted}
                      onToggle={() => router.refresh()}
                      size="sm"
                      publicUrl={sessionPageSlug ? buildPageUrl(skript.slug, page.slug) : null}
                      viewBlockedReason={skript.isPublished ? null : 'The skript is a draft, so this page is not reachable yet. Publish the skript first.'}
                      hideOpenLink
                    />
                  )}
                  {/* Page settings: same modal as the skript's settings. Saves
                      title/slug/description directly; the editor state follows. */}
                  {canEdit && !isFrontPage && (
                    <EditModal
                      type="page"
                      item={{ id: page.id, title, slug, description, pageType }}
                      onSaved={(v) => {
                        if (v.pageType) setPageType(v.pageType)
                        setTitle(v.title)
                        setSlug(v.slug)
                        setDescription(v.description ?? '')
                        setPages(prev => prev.map(p => p.id === page.id ? { ...p, title: v.title, slug: v.slug } : p))
                      }}
                      onItemUpdated={(newSlug) => {
                        if (newSlug) router.replace(`/dashboard/skripts/${skript.slug}/pages/${newSlug}/edit`)
                      }}
                    />
                  )}
                  <QuestSpotlight step="edit_page_content" label="Try this!">
                    <SaveWithHistory
                      onSave={() => void handleSave()}
                      isSaving={isSaving}
                      hasUnsavedChanges={hasUnsavedChanges}
                      justSaved={justSaved}
                      versions={versions}
                      currentContent={content}
                      onRestoreVersion={handleRestoreVersion}
                      historyOpen={historyOpen}
                      onHistoryOpenChange={setHistoryOpen}
                    />
                  </QuestSpotlight>
    </div>
  )

  // Scope labels, rendered by EditorWithMedia as folder-tab notches at the top
  // of the blue skript card and the orange page card, so the two scopes read
  // apart at a glance without a label row above each card.
  const pageLabelContent = (
    <PageFolderLabel
      icon={isFrontPage ? <BookA className="w-3.5 h-3.5" /> : <FilePenLine className="w-3.5 h-3.5" />}
      label={isFrontPage ? 'Skript front page' : 'Page'}
      isFullscreen={isFullscreen}
      onToggleFullscreen={() => setIsFullscreen(!isFullscreen)}
    />
  )
  const skriptLabelContent = (
    <>
      <BookOpen className="w-3.5 h-3.5" />
      Skript
    </>
  )

  return (
    <div
      className={
        isFullscreen
          // Flex column locks the layout to viewport height so the editor card
          // can flex-1 into the remaining space and let its internal panes
          // (CodeMirror scroller + preview pane) handle their own scroll.
          // No `overflow-auto` here — that would push the toolbar offscreen.
          ? FULLSCREEN_ROOT_CLASS
          // Fills the dashboard's scroll area so the page card (and its
          // editor) take all remaining height — no page scroll, no resize bar.
          : 'flex h-full flex-col gap-4'
      }
    >

      {/* Shared editor shell — owns the skript header + manage tabs
          (Files/Videos + Pages/Access via extraTabs) in one card, the
          markdown editor, drag-drop / insertion menu, Excalidraw, PDF
          extraction, and the AI Edit modal. Header is hidden in fullscreen. */}
      <EditorWithMedia
        content={content}
        onChange={handleShellContentChange}
        onSave={handleSave}
        skriptId={skript.id}
        pageId={isFrontPage ? frontPageId ?? undefined : page.id}
        domain={(session?.user as { pageSlug?: string })?.pageSlug || undefined}
        headerContent={skriptHeaderContent}
        headerLabel={skriptLabelContent}
        fillHeight
        description={null}
        manageLabel="Manage:"
        extraTabs={extraTabs}
        tabStorageKey="eduskript:page-editor-tab"
        aiEdit={isFrontPage
          ? (frontPageId ? { target: { mode: 'frontpage', frontPageId }, targetTitle: skript.title } : undefined)
          : {
              target: { mode: 'page', skriptId: skript.id, pageId: page.id },
              targetTitle: page.title,
              targetSubtitle: skript.title,
            }}
        onAIInlineAccepted={() => completeStep('use_ai_edit')}
        onAIEditApplied={async (newContent) => {
          completeStep('use_ai_edit')
          // Front-page AI flow doesn't save server-side: drop the content in
          // as unsaved (same as FrontPageEditor).
          if (isFrontPage) {
            if (newContent !== undefined) {
              setContent(newContent)
              setHasUnsavedChanges(true)
            }
            return
          }
          if (newContent !== undefined) {
            setContent(newContent)
            setHasUnsavedChanges(false)
            setLastSaved(new Date())
          }
          await loadVersions()
          router.refresh()
        }}
        fullscreen={isFullscreen}
        pageLabel={pageLabelContent}
        layoutRibbonExtra={pageType !== 'exam' && !isFrontPage && (
          <RibbonGroup caption="Slides">
            <RibbonBigButton
              icon={<Presentation />}
              label="Public slides"
              active={presentationPublic}
              // `!`: override the button's own text-foreground / bg-accent.
              className={presentationPublic ? 'bg-blue-500/15! text-blue-600! dark:text-blue-400!' : undefined}
              title={presentationPublic
                ? 'On: all viewers can open this page as slides. Click to turn off.'
                : 'Off: only teachers can open this page as slides. Click to turn on.'}
              onClick={() => {
                setPresentationPublic(!presentationPublic)
                setHasUnsavedChanges(true)
              }}
            />
          </RibbonGroup>
        )}
        metadataSlot={
          <div className="space-y-3">
            {/* Page title row: title → visibility → Save. Everything else
                about the page is in the ribbon's "Page settings" tab. */}
            {isStale && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                <span className="min-w-0 flex-1">{STALE_MESSAGE}</span>
                <Button size="sm" variant="outline" onClick={() => window.location.reload()}>Reload</Button>
              </div>
            )}
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {/* Faint pencil before the title: signals it's editable in place
                    without looking like a separate button. */}
                {isFrontPage ? (
                  <h2 className="min-w-0 flex-1 truncate px-3 text-lg md:text-xl font-semibold">
                    {skript.title} <span className="font-normal text-muted-foreground">· front page</span>
                  </h2>
                ) : (
                <label className="group flex min-w-0 flex-1 items-center gap-1 cursor-text">
                  <Pencil className="h-3.5 w-3.5 shrink-0 text-muted-foreground/40 group-hover:text-muted-foreground" />
                  <Input
                    type="text"
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value)
                      setHasUnsavedChanges(true)
                    }}
                    placeholder="Page title"
                    title="Click to edit the page title"
                    className="field-sizing-content min-w-[8ch] max-w-full h-9 text-lg md:text-xl font-semibold border-transparent hover:border-border focus:border-border"
                  />
                </label>
                )}
                {titleRowActions}
              </div>

            </div>

            {pageType === 'exam' && !isFullscreen && (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3 p-4 border rounded-lg bg-muted/30">
                {/* Assignment vs Exam: stored as examSettings.kind (no schema
                    column). Only changes wording and whether SEB can be
                    required; hand-in and grading are the same. */}
                <div className="flex overflow-hidden rounded-md border text-sm" role="radiogroup" aria-label="Assessment kind">
                  {(['assignment', 'exam'] as const).map((k, i) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={kind === k}
                      onClick={() => {
                        if (kind === k) return
                        // An assignment can't require SEB; clear the flag so it
                        // doesn't silently come back when switching to Exam.
                        setExamSettings(prev => ({ ...prev, kind: k, ...(k === 'assignment' ? { requireSEB: false } : {}) }))
                        setHasUnsavedChanges(true)
                      }}
                      className={`px-3 py-1 ${i > 0 ? 'border-l' : ''} ${
                        kind === k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'
                      }`}
                    >
                      {k === 'exam' ? 'Exam' : 'Assignment'}
                    </button>
                  ))}
                </div>
                {kind === 'exam' && (
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="require-seb"
                    checked={examSettings.requireSEB || false}
                    onCheckedChange={(checked) => {
                      setExamSettings(prev => ({ ...prev, requireSEB: !!checked }))
                      setHasUnsavedChanges(true)
                    }}
                  />
                  <Label htmlFor="require-seb" className="text-sm flex items-center gap-1.5 cursor-pointer">
                    <Shield className="w-4 h-4 text-muted-foreground" />
                    Require Safe Exam Browser
                  </Label>
                </div>
                )}
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="unlock-for-all"
                    checked={examSettings.unlockForAll || false}
                    onCheckedChange={(checked) => {
                      setExamSettings(prev => ({ ...prev, unlockForAll: !!checked }))
                      setHasUnsavedChanges(true)
                    }}
                  />
                  <Label htmlFor="unlock-for-all" className="text-sm flex items-center gap-1.5 cursor-pointer">
                    <Globe className="w-4 h-4 text-muted-foreground" />
                    Unlock for all
                  </Label>
                </div>
                {teacherClasses.length === 0 && (
                  <span className="text-sm text-muted-foreground italic">
                    No classes yet. Create a class to unlock assessments for students.
                  </span>
                )}

                {/* Actions, pushed to the right */}
                <div className="flex items-center gap-2 ml-auto">
                  {teacherClasses.length > 0 && (() => {
                    const assignedCount = teacherClasses.filter(
                      (cls) => (examStates[cls.id] ?? 'hidden') !== 'hidden',
                    ).length
                    return (
                      <Dialog>
                        <DialogTrigger asChild>
                          <Button variant="outline" size="sm" className="gap-1.5">
                            <Users className="w-4 h-4" />
                            Assign to classes
                            {assignedCount > 0 && (
                              <span className="ml-0.5 rounded-full bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary tabular-nums">
                                {assignedCount}
                              </span>
                            )}
                          </Button>
                        </DialogTrigger>
                        <DialogContent className="sm:max-w-md">
                          <DialogHeader>
                            <DialogTitle>Assign to classes</DialogTitle>
                            <DialogDescription>
                              Hidden = not assigned · Closed = visible, no entry yet · Lobby = waiting room · Open = students can take it.
                            </DialogDescription>
                          </DialogHeader>
                          {/* Assignments are stored per site (ExamState.siteId), so
                              nothing can be assigned until the skript is on one of the
                              teacher's own sites. We don't auto-place: that would need
                              a site choice. Draft page/skript: the /exam route only
                              serves published pages (getPublishedPage), hence the 404 hint. */}
                          {!site?.ownedByViewer ? (
                            <p className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
                              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                              <span>
                                {EXAM_NOT_PLACED_MESSAGE}{' '}
                                <Link href={siteBuilderHref} className="underline underline-offset-2">Open the site builder</Link>
                              </span>
                            </p>
                          ) : (!page.isPublished || !skript.isPublished) && (
                            <p className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
                              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                              <span>
                                This {!skript.isPublished ? 'skript' : 'page'} is a draft. Students will get a 404 until you publish it.
                              </span>
                            </p>
                          )}
                          <div className="flex flex-col gap-2">
                            {teacherClasses.map((cls) => (
                              <div key={cls.id} className="flex items-center justify-between gap-3">
                                <span className="text-sm">{cls.name}</span>
                                <ExamStateStepper
                                  value={examStates[cls.id] ?? 'hidden'}
                                  onChange={(state) => handleExamStateChange(cls.id, state)}
                                  disabled={!site?.ownedByViewer}
                                />
                              </div>
                            ))}
                          </div>
                        </DialogContent>
                      </Dialog>
                    )
                  })()}
                  <Button variant="outline" size="sm" className="gap-1.5" asChild>
                    <Link href={`/dashboard/exams/${page.id}/grading`}>
                      <GraduationCap className="w-4 h-4" />
                      Grading
                    </Link>
                  </Button>
                  {sessionStatus === 'authenticated' && (session?.user as { pageSlug?: string })?.pageSlug && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={handleCopySebLink}
                      title="Copy assessment link"
                    >
                      {sebLinkCopied ? (
                        <Check className="w-4 h-4 text-green-600" />
                      ) : (
                        <Link2 className="w-4 h-4" />
                      )}
                    </Button>
                  )}
                </div>
              </div>
            )}

          </div>
        }
      />

      <AlertDialogModal
        open={alert.open}
        onOpenChange={alert.setOpen}
        type={alert.type}
        title={alert.title}
        message={alert.message}
        onConfirm={alert.onConfirm}
        showCancel={alert.showCancel}
        confirmText={alert.confirmText}
        cancelText={alert.cancelText}
        destructive={alert.destructive}
      />

      {unsavedGuard.dialog}

      {/* Whole-skript AI Edit chat (several pages / new pages). Writes pages
          directly, unlike the in-editor AI Edit tab. */}
      <AIEditChatModal
        open={skriptAiOpen}
        onOpenChange={setSkriptAiOpen}
        target={{ mode: 'page', skriptId: skript.id, pageId: page.id }}
        targetTitle={skript.title}
        targetSubtitle={skript.title}
        currentContent={content}
        locked={isFreePlan}
        skriptScope={{ openPageTitle: page.title }}
        onEditsApplied={async (newContent) => {
          completeStep('use_ai_edit')
          if (newContent !== undefined) {
            setContent(newContent)
            setHasUnsavedChanges(false)
            setLastSaved(new Date())
          }
          await loadVersions()
          router.refresh()
        }}
      />

      {/* Move page to another skript dialog */}
      <Dialog open={movePageId !== null} onOpenChange={(open) => { if (!open) setMovePageId(null) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Move page to another skript</DialogTitle>
            <DialogDescription>
              Referenced files will be copied to the target skript.
            </DialogDescription>
          </DialogHeader>
          {moveLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
            </div>
          ) : moveSkripts.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4">No other skripts available.</p>
          ) : (
            <div className="max-h-64 overflow-y-auto -mx-2">
              {moveSkripts.map((s) => (
                <button
                  key={s.id}
                  disabled={moveInFlight}
                  onClick={() => handleMovePage(s.id)}
                  className="w-full flex items-center gap-2 px-4 py-2 text-sm text-left hover:bg-muted rounded-md transition-colors disabled:opacity-50"
                >
                  <BookOpen className="w-4 h-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{s.title}</span>
                  {moveInFlight && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin ml-auto shrink-0" />
                  )}
                </button>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
