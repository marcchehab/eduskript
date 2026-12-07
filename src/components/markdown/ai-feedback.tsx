'use client'

/**
 * <assess> / <ai-feedback> — the answer to an exercise (handwriting/drawings
 * on the page since the previous h1/h2/h3, or a photo/screenshot), with optional
 * student-triggered AI feedback. `<ai-feedback …>` = `<assess ai …>`
 * (markdown-components.tsx passes `ai`). Without `ai` there is no AI button;
 * students can still attach a photo/screenshot, and their strokes are the
 * answer.
 *
 * Answer = the saved record (see Persistence). It is written when the student
 * sends an image (before the AI answers, so it survives an AI failure), when
 * they attach one without AI, and on hand-in: hand-in-button.tsx dispatches
 * `eduskript:assess-capture`, and every tag renders its section's strokes to
 * an image and saves it — unless the record holds an attached photo/screenshot
 * (imageSource 'upload') or a received AI feedback; then the record stays as
 * is (overwriting it would drop the feedback the teacher should see, and its
 * marks belong to the image that was sent). Strokes drawn after that feedback
 * are only in the annotation layer, not in the attached image. No strokes =
 * nothing saved on hand-in.
 *
 * Grading (`<assess points>`, scoring/components.ts kind 'assess'): in the
 * teacher's grade view this shows the student's saved image + AI feedback
 * (answerPayload), the section's <solution> blocks (review route) and the
 * ScoreBadge; the student's strokes are also on the page (annotation layer).
 * The AI's suggested points are stored server-side (api/ai/feedback).
 *
 * Three input paths:
 * 1. Button: collects the student's own annotation strokes (and content
 *    images) that currently sit between the previous h1/h2/h3 and this component
 *    (live DOM positions; nothing below the component), renders them to a PNG
 *    (render-strokes-to-png.ts) and sends it.
 * 2. Paste zone: hover/focus the dashed box and press Ctrl+V with a screenshot
 *    in the clipboard — sends the pasted image instead. Covers work on top of
 *    tables/SVG/plugins where we can't rasterize the underlying DOM.
 * 3. Camera/file: pick or shoot a photo (capture="environment" opens the rear
 *    camera on mobile). Same normalize path as paste — for work done on paper.
 *
 * The server re-derives the exercise text, teacher prompt and reference
 * solution (solution="...") from page content; the client only sends pageId,
 * feedbackId and the image, and never receives the prompt or solution attrs.
 *
 * Persistence: the answer image (a small JPEG thumbnail) and the last
 * successful feedback text are saved per tag via useSyncedUserData under
 * `ai-feedback-<id>` (or `ai-feedback-idx<n>` by DOM order when the tag has no
 * id), so it survives a reload and syncs like other student data. A failed
 * request keeps the new image with empty feedback.
 * Index-keyed records drift if the teacher inserts another tag above.
 *
 * Attempts (`attempts="N"`, like a quiz in check mode): a send that got AI
 * feedback, or an attached image without `ai`, uses one attempt; a failed AI
 * request does not. With all attempts used the controls disappear and the
 * last answer + feedback stay. Client-side only (the count lives in the
 * student's record, the route does not enforce it), like the quiz lock.
 *
 * Collapse: the header of a received feedback toggles its body. The state is
 * stored in the same record (`collapsed`), so it survives a reload; a new
 * request opens the box again.
 *
 * Print: nothing; every printout carries a QR code to the page on its
 * first page (print-page-qr.tsx). A link with `?fb=<id or index>` still scrolls to
 * this tag and highlights the "take a picture" button (the camera itself
 * can't open without a tap); no printed code links there any more.
 * Index links drift like index-keyed records (see above).
 *
 * Section scoping duplicates the live-position math of
 * section-anchored-strokes.tsx in read-only form: a stroke's current y =
 * stored y + (live section top − stored sectionOffsetY).
 *
 * @see src/app/api/ai/feedback/route.ts
 * @see src/lib/ai/feedback-context.ts
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { Sparkles, Loader2, AlertCircle, ClipboardPaste, Camera, ChevronRight, ImageIcon } from 'lucide-react'
import { PrintFallback } from '@/components/print/print-fallback'
import { userDataService, useSyncedUserData } from '@/lib/userdata'
import type { AIFeedbackData, AnnotationData } from '@/lib/userdata/types'
import { parseStrokes } from '@/hooks/use-stroke-animation'
import {
  renderStrokesToPng,
  type RenderableImage,
  type RenderableStroke,
} from '@/lib/annotations/render-strokes-to-png'
import type { ChatStreamEvent } from '@/lib/ai/types'
import { feedbackText, type FeedbackMark } from '@/lib/ai/feedback-marks'
import { AIFeedbackMarks } from './ai-feedback-marks'
import { reportScore } from '@/lib/plugin-share'
import { findSectionElement, readLegacySectionIds } from '@/lib/annotations/reposition-strokes'
import { currentSiteId } from '@/lib/site-scope-client'
import { useComponentReview } from '@/contexts/exam-review-context'
import { ScoreBadge } from '@/components/exam/score-badge'
import { ASSESS_CAPTURE_EVENT, type AssessCaptureDetail } from '@/lib/assess-capture'

interface AIFeedbackProps {
  pageId?: string
  feedbackId?: string
  label?: string
  /** AI button + feedback (`<assess ai>`, `<ai-feedback>`). Default true. */
  ai?: boolean
  /** `attempts="N"`: sends allowed; absent or invalid = unlimited. */
  attempts?: string
}

/** Cap pasted screenshots to this edge length (px) before upload. */
const MAX_PASTE_EDGE = 2000

/** Above this, pasted/photo images go as JPEG; the route caps at 6M chars. */
const MAX_PNG_CHARS = 5_500_000

/** Ignore images smaller than this (paper px) — inline icons, emoji. */
const MIN_IMAGE_EDGE = 32

/**
 * Reload an image with crossOrigin="anonymous" so drawing it can never taint
 * the capture canvas. Same-origin (/api/files/…) always succeeds; S3 images
 * succeed only if the bucket sends CORS headers. Returns null on failure —
 * the caller skips that image rather than losing the whole capture.
 */
function loadCorsSafeImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = corsCacheKey(src)
  })
}

/**
 * S3 (Infomaniak Swift) sends Access-Control-Allow-Origin only when the
 * request carries an Origin, without `Vary: Origin`, and with a one-year
 * immutable cache. The page's own <img> (no crossorigin) caches the response
 * WITHOUT the header; Chrome and Safari then reuse that entry for the CORS
 * load, it fails, and the image silently dropped out of the capture (Firefox
 * keys the two separately, so it worked there). A distinct query string gives
 * the CORS load its own cache entry. Swift ignores unknown query params.
 */
function corsCacheKey(src: string): string {
  try {
    const url = new URL(src, window.location.href)
    if (url.origin === window.location.origin || !/^https?:$/.test(url.protocol)) return src
    url.searchParams.set('cors', '1')
    return url.toString()
  } catch {
    return src
  }
}

/**
 * Max edge (px) of the persisted image. Large enough to read the work under
 * the AI's marks (display is max-h-[32rem]); ~100–250 KB as JPEG q0.7.
 */
const THUMB_EDGE = 1200

/**
 * Downscale the sent image to a small JPEG for persistence (the full PNG can
 * be MBs). White background because stroke PNGs are transparent. Returns null
 * when canvas/image decoding is unavailable — feedback text is saved anyway.
 */
async function makeThumbnail(dataUrl: string): Promise<string | null> {
  const canvas = document.createElement('canvas')
  let ctx: CanvasRenderingContext2D | null = null
  try {
    ctx = canvas.getContext('2d')
  } catch {
    return null
  }
  if (!ctx) return null
  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => resolve(null)
    el.src = dataUrl
  })
  if (!img || !img.naturalWidth || !img.naturalHeight) return null
  const scale = Math.min(1, THUMB_EDGE / Math.max(img.naturalWidth, img.naturalHeight))
  canvas.width = Math.round(img.naturalWidth * scale)
  canvas.height = Math.round(img.naturalHeight * scale)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.7)
}

type Status = 'idle' | 'preparing' | 'streaming'

export function AIFeedback({ pageId, feedbackId, label, ai = true, attempts }: AIFeedbackProps) {
  const maxAttempts = attempts && /^\d+$/.test(attempts.trim()) && Number(attempts) > 0 ? Number(attempts) : null
  const containerRef = useRef<HTMLDivElement>(null)
  // Paste is armed while the paste box is hovered OR focused (two flags, so
  // leaving with the mouse doesn't disarm a focused box).
  const pasteHoverRef = useRef(false)
  const pasteFocusRef = useRef(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<Status>('idle')
  const [feedback, setFeedback] = useState('')
  // Shown while the server continues an answer that hit the token limit
  // (route.ts sends `continuing`); cleared when text resumes.
  const [continuing, setContinuing] = useState(false)
  const [sentImage, setSentImage] = useState<string | null>(null)
  const [liveMarks, setLiveMarks] = useState<FeedbackMark[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  // null = follow the saved record; set by a header click or a new request.
  const [collapsedOverride, setCollapsedOverride] = useState<boolean | null>(null)

  // Storage key: the author's id, else this tag's DOM index (resolved after
  // mount, when all sibling tags exist). Until then the hook stays dormant
  // (pageId '' sentinel).
  const [storageKey, setStorageKey] = useState<string | null>(
    feedbackId ? `ai-feedback-${feedbackId}` : null
  )
  // Link target of the printed QR code (`?fb=`): the id, else the DOM index.
  const [linkKey, setLinkKey] = useState<string | null>(feedbackId ?? null)
  const [linked, setLinked] = useState(false)
  useEffect(() => {
    const index = containerRef.current
      ? [...document.querySelectorAll('[data-ai-feedback]')].indexOf(containerRef.current)
      : -1
    const key = feedbackId ?? (index >= 0 ? String(index) : null)
    setLinkKey(key)
    setStorageKey(feedbackId ? `ai-feedback-${feedbackId}` : index >= 0 ? `ai-feedback-idx${index}` : null)
    // Opened from the printed QR code: bring this tag into view.
    const fb = new URLSearchParams(window.location.search).get('fb')
    if (key !== null && fb === key && !new URLSearchParams(window.location.search).has('print')) {
      setLinked(true)
      // After layout settles (images, editors above may still grow).
      const t = window.setTimeout(() => containerRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 600)
      return () => window.clearTimeout(t)
    }
  }, [feedbackId])
  const { data: saved, updateData: saveFeedback } = useSyncedUserData<AIFeedbackData>(
    storageKey && pageId ? pageId : '',
    storageKey ?? 'ai-feedback',
    null
  )
  // Exam review: 'grade' = a teacher viewing a student (show THAT student's
  // record, no controls); 'review' = the student's returned work (own record,
  // no controls). `review` is null unless the tag is gradable (points).
  const { active: reviewActive, mode: reviewMode, review } = useComponentReview(storageKey ?? '')
  const grading = reviewActive && reviewMode === 'grade'
  const readOnly = reviewActive
  const record = grading ? ((review?.answerPayload as AIFeedbackData | null) ?? null) : saved
  const savedRef = useRef(saved)
  useEffect(() => { savedRef.current = saved })

  // The "nothing written" error goes stale once the student draws; the
  // annotation layer announces every stroke change. Listens for the whole
  // lifetime: attaching only while `error` is set left a gap between the error
  // rendering and the effect running, in which a stroke event was lost.
  // setError(null) without an error is a no-op re-render bail-out.
  // @see src/components/annotations/annotation-layer.tsx (eduskript:annotations-changed)
  useEffect(() => {
    const clear = () => setError(null)
    window.addEventListener('eduskript:annotations-changed', clear)
    return () => window.removeEventListener('eduskript:annotations-changed', clear)
  }, [])

  const busy = status !== 'idle'
  const attemptsUsed = saved?.attempts ?? 0
  const attemptsLeft = maxAttempts == null ? null : Math.max(0, maxAttempts - attemptsUsed)
  const locked = attemptsLeft === 0 && !busy

  // Live request wins; otherwise fall back to the persisted last feedback.
  const showLive = busy || !!feedback
  const shownFeedback = showLive ? feedback : record?.feedback ?? ''
  const shownImage = showLive ? sentImage : record?.image ?? null
  // The answer ends in a ```marks block of quotes (feedback-marks.ts); it is
  // hidden here. The text streams as usual; the located marks arrive as a
  // separate event about 1 s after it.
  const shownText = feedbackText(shownFeedback, status !== 'streaming')
  const marks = (showLive ? liveMarks : record?.marks) ?? []
  const collapsed = !busy && (collapsedOverride ?? (grading ? false : saved?.collapsed) ?? false)

  const toggleCollapsed = () => {
    const next = !collapsed
    setCollapsedOverride(next)
    // Persist only onto an existing record; a failed write keeps the local state.
    if (saved && !grading) {
      saveFeedback({ ...saved, collapsed: next }).catch((err) =>
        console.warn('[ai-feedback] could not save collapsed state:', err)
      )
    }
  }

  /** Save `image` as the answer (thumbnail), with no feedback yet. Returns the thumbnail. */
  const saveAnswerImage = async (image: string, imageSource: 'strokes' | 'upload', attemptsSoFar: number): Promise<string | null> => {
    if (!storageKey || !pageId) return null
    try {
      const thumb = await makeThumbnail(image)
      await saveFeedback({ feedback: '', image: thumb, marks: [], savedAt: Date.now(), imageSource, attempts: attemptsSoFar }, { immediate: true })
      return thumb
    } catch (saveErr) {
      console.warn('[ai-feedback] could not save the answer image:', saveErr)
      return null
    }
  }

  const sendImage = async (image: string, imageSource: 'strokes' | 'upload') => {
    if (!pageId) {
      setError('AI feedback needs a saved page context.')
      return
    }
    setError(null)
    setFeedback('')
    setContinuing(false)
    setLiveMarks(null)
    setCollapsedOverride(false)
    setSentImage(image)
    setStatus('streaming')
    // Counted only once feedback arrives (below), so a failed request is free.
    const attemptsBefore = savedRef.current?.attempts ?? 0
    // The answer is kept even if the AI fails below.
    const thumb = await saveAnswerImage(image, imageSource, attemptsBefore)

    // Which <ai-feedback> tag on the page is this? DOM order matches source
    // order, so the server can pick the right prompt/section without the
    // teacher having to assign ids.
    const feedbackIndex = containerRef.current
      ? [...document.querySelectorAll('[data-ai-feedback]')].indexOf(containerRef.current)
      : -1

    try {
      const response = await fetch('/api/ai/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // siteId: where an assessment's AI score is stored (route.ts).
        body: JSON.stringify({ pageId, feedbackId, feedbackIndex, image, siteId: currentSiteId() }),
      })
      if (!response.ok) {
        const data = await response.json().catch(() => null)
        throw new Error(data?.error || 'Request failed')
      }
      const reader = response.body?.getReader()
      if (!reader) throw new Error('No response stream')

      const decoder = new TextDecoder()
      let buffer = ''
      let accumulated = ''
      let located: FeedbackMark[] = []
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? '' // keep incomplete line for next chunk
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          let event: ChatStreamEvent
          try {
            event = JSON.parse(line.slice(6)) as ChatStreamEvent
          } catch {
            continue
          }
          if (event.type === 'content' && event.content) {
            accumulated += event.content
            setFeedback(accumulated)
            setContinuing(false)
          } else if (event.type === 'marks' && event.marks) {
            located = event.marks
            setLiveMarks(located)
            if (event.score != null && storageKey) reportScore({ componentId: storageKey, earned: event.score })
          } else if (event.type === 'continuing') {
            setContinuing(true)
          } else if (event.type === 'truncated') {
            // Retrying wouldn't help: the same drawing needs the same budget.
            accumulated += "…\n\n*Even my spare tokens ran out, this one's too much for me. Sorry!*"
            setFeedback(accumulated)
          } else if (event.type === 'error') {
            throw new Error(event.error || 'AI error')
          }
        }
      }
      if (!accumulated) {
        setError('The AI returned no feedback. Please try again.')
      } else if (storageKey && pageId) {
        try {
          await saveFeedback(
            { feedback: feedbackText(accumulated, true), image: thumb, marks: located, savedAt: Date.now(), imageSource, attempts: attemptsBefore + 1 },
            { immediate: true }
          )
        } catch (saveErr) {
          // Feedback is on screen; losing persistence shouldn't surface as an error.
          console.warn('[ai-feedback] could not save feedback:', saveErr)
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error')
    } finally {
      setStatus('idle')
      setContinuing(false)
    }
  }

  /** Button path: strokes between the previous h1/h2/h3 and this component → PNG → send. */
  const handleFeedbackClick = async () => {
    if (busy) return
    if (!pageId) {
      setError('AI feedback needs a saved page context.')
      return
    }
    setError(null)
    setStatus('preparing')
    try {
      const png = await captureSection()
      if (png === undefined) {
        setError('Could not locate the page content.')
        return
      }
      if (!png) {
        setError(
          'Nothing written in this section yet. Write your solution on the page first, or paste a screenshot into the box instead.'
        )
        return
      }
      await sendImage(png, 'strokes')
    } finally {
      setStatus((s) => (s === 'preparing' ? 'idle' : s))
    }
  }

  /**
   * The student's strokes and images between the previous h1/h2/h3 and this
   * component, rendered to a PNG data URL. null = nothing drawn; undefined =
   * no page/paper element (or no pageId).
   */
  const captureSection = async (): Promise<string | null | undefined> => {
    const paperEl = document.getElementById('paper')
    const hostEl = containerRef.current
    if (!paperEl || !hostEl || !pageId) return undefined

    const paperRect = paperEl.getBoundingClientRect()
    // Strokes are stored in unscaled layout px; divide client coords by the
    // current zoom/pan scale to compare against them (see POSITIONING.md).
    const scale = paperRect.width / paperEl.offsetWidth || 1
    const toPaperY = (clientY: number) => (clientY - paperRect.top) / scale

    // Capture bounds: previous h1/h2/h3 (or paper top) → top of this component.
    // Nothing below the component is included, so an example answer or the
    // next exercise placed after the button stays out. h3 is a bound so that
    // `### a)` + `<assess>` and `### b)` + `<assess>` under one h2 don't
    // capture each other's strokes. h4+ are not bounds. The exercise TEXT the
    // model gets still starts at the previous h1/h2 (feedback-context.ts
    // HEADING_RE); the route names the h3 part (`part`) so the model knows the
    // image only covers it. Headings inside a <flex> get no data-section-id
    // (heading-section-ids.ts) and are therefore no bound.
    const componentTop = toPaperY(hostEl.getBoundingClientRect().top)
    let yTop = 0
    const yBottom = componentTop
    for (const el of paperEl.querySelectorAll('[data-section-id^="h1-"], [data-section-id^="h2-"], [data-section-id^="h3-"]')) {
      const top = toPaperY(el.getBoundingClientRect().top)
      if (top <= componentTop && top > yTop) yTop = top
    }

    // The annotation layer autosaves 2s after the last stroke; without this
    // flush a student who writes and clicks immediately reads a stale record
    // and gets the misleading "nothing written here yet" error.
    // @see src/components/annotations/annotation-layer.tsx (eduskript:flush-annotations)
    const flush: { waitFor: Promise<void>[] } = { waitFor: [] }
    window.dispatchEvent(new CustomEvent('eduskript:flush-annotations', { detail: flush }))
    await Promise.allSettled(flush.waitFor)

    const record = await userDataService.get<AnnotationData>(pageId, 'annotations')
    const strokes = parseStrokes(record?.data?.canvasData)

    const included: RenderableStroke[] = []
    const legacySectionIds = readLegacySectionIds(paperEl)
    for (const stroke of strokes) {
      if (stroke.mode !== 'draw' || stroke.points.length < 2) continue
      // Current or legacy (pre-2026-11-19) section id.
      const sectionEl = stroke.sectionId
        ? findSectionElement(stroke.sectionId, paperEl, legacySectionIds)
        : null
      // Orphaned sections render at stored coords (annotation-svg-layer
      // fallback), so shift 0 matches what the student sees.
      const yShift = sectionEl
        ? toPaperY(sectionEl.getBoundingClientRect().top) - (stroke.sectionOffsetY ?? 0)
        : 0
      let sum = 0
      for (const p of stroke.points) sum += p.y
      const liveAvgY = sum / stroke.points.length + yShift
      if (liveAvgY >= yTop && liveAvgY < yBottom) {
        included.push({
          points: stroke.points,
          mode: stroke.mode,
          // Theme ink: the capture is drawn on white (light paper), so
          // ink is black there, also when the student sees it white.
          color: stroke.color === 'currentColor' ? '#000000' : stroke.color,
          width: stroke.width,
          tool: stroke.tool,
          yShift,
        })
      }
    }

    // Composite images (content images, excalidraw SVGs) that sit in the
    // section, so drawing ON an image needs no screenshot. Live rects from
    // the same instant as the stroke shifts keep both aligned.
    const toPaperX = (clientX: number) => (clientX - paperRect.left) / scale
    const imageCandidates: Array<{ src: string; x: number; y: number; w: number; h: number }> = []
    for (const el of paperEl.querySelectorAll('img')) {
      if (el.closest('[data-ai-feedback]')) continue // thumbnails of any ai-feedback block
      const r = el.getBoundingClientRect()
      const w = r.width / scale
      const h = r.height / scale
      if (w < MIN_IMAGE_EDGE || h < MIN_IMAGE_EDGE) continue // hidden or icon-sized
      const centerY = toPaperY(r.top) + h / 2
      if (centerY < yTop || centerY >= yBottom) continue
      // The capture is drawn on white, so use the light variant of themed
      // images (plot/molecule/excalidraw render a -light and a -dark <img>;
      // in dark mode only the dark one has a size).
      const darkClass = [...el.classList].find((c) => /^(plot|molecule|excalidraw)-dark$/.test(c))
      const light = darkClass
        ? el.parentElement?.querySelector<HTMLImageElement>(`img.${darkClass.replace(/-dark$/, '-light')}`)
        : null
      const src = light ? light.currentSrc || light.src : el.currentSrc || el.src
      imageCandidates.push({ src, x: toPaperX(r.left), y: toPaperY(r.top), w, h })
    }
    const images: RenderableImage[] = []
    for (const cand of imageCandidates) {
      const source = await loadCorsSafeImage(cand.src)
      if (source) {
        images.push({ source, x: cand.x, y: cand.y, w: cand.w, h: cand.h })
      } else {
        console.warn('[ai-feedback] skipping non-CORS image in capture:', cand.src)
      }
    }

    // null without strokes: images alone are not an answer.
    return renderStrokesToPng(included, images)?.dataUrl ?? null
  }

  // Hand-in: save this section's strokes as the answer (see header). Bound
  // once; calls the latest render's capture through a ref (same reason as
  // pasteRef below).
  const handInCaptureRef = useRef<() => Promise<void>>(async () => {})
  useEffect(() => {
    handInCaptureRef.current = async () => {
      if (!storageKey || !pageId) return
      if (savedRef.current?.imageSource === 'upload' || savedRef.current?.feedback) return
      const png = await captureSection()
      if (png) await saveAnswerImage(png, 'strokes', savedRef.current?.attempts ?? 0)
    }
  })
  useEffect(() => {
    const onCapture = (e: Event) => {
      const detail = (e as CustomEvent<AssessCaptureDetail>).detail
      const job = handInCaptureRef.current().catch((err) => console.warn('[ai-feedback] hand-in capture failed:', err))
      detail?.waitFor?.push(job)
    }
    window.addEventListener(ASSESS_CAPTURE_EVENT, onCapture)
    return () => window.removeEventListener(ASSESS_CAPTURE_EVENT, onCapture)
  }, [])

  /** No-AI path: an attached photo/screenshot becomes the answer as is. */
  const attachImage = async (image: string) => {
    if (!storageKey || !pageId) {
      setError('Attaching needs a saved page context.')
      return
    }
    setError(null)
    setFeedback('')
    setSentImage(null)
    setCollapsedOverride(false)
    if (!(await saveAnswerImage(image, 'upload', (savedRef.current?.attempts ?? 0) + 1))) setError('Could not save the image. Please try again.')
  }

  /**
   * Paste/camera path: normalize the image to a capped PNG data URL.
   *
   * Phone camera photos carry an EXIF orientation flag; canvas drawImage does
   * NOT apply it, so a portrait shot lands sideways. createImageBitmap with
   * `imageOrientation: 'from-image'` bakes the rotation into the bitmap's
   * pixels (and its width/height come out already-oriented). Fall back to
   * <img> (which some browsers auto-orient, some don't) if the bitmap path is
   * unavailable.
   */
  const handlePastedBlob = async (blob: Blob) => {
    try {
      let source: ImageBitmap | HTMLImageElement
      let srcW: number
      let srcH: number
      try {
        source = await createImageBitmap(blob, { imageOrientation: 'from-image' })
        srcW = source.width
        srcH = source.height
      } catch {
        const url = URL.createObjectURL(blob)
        try {
          source = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image()
            el.onload = () => resolve(el)
            el.onerror = () => reject(new Error('Could not read the image'))
            el.src = url
          })
          srcW = source.naturalWidth
          srcH = source.naturalHeight
        } finally {
          URL.revokeObjectURL(url)
        }
      }

      const scale = Math.min(1, MAX_PASTE_EDGE / Math.max(srcW, srcH))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(srcW * scale)
      canvas.height = Math.round(srcH * scale)
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Could not process the image')
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
      if (source instanceof ImageBitmap) source.close()
      // Photos with sensor noise compress badly as PNG (a 1500×2000 phone
      // photo came to 7.3M chars, over the route's 6M cap); JPEG then.
      let dataUrl = canvas.toDataURL('image/png')
      if (dataUrl.length > MAX_PNG_CHARS) dataUrl = canvas.toDataURL('image/jpeg', 0.85)
      if (ai) await sendImage(dataUrl, 'upload')
      else await attachImage(dataUrl)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read the image')
    }
  }

  // Document-level paste listener, only active while the drop zone is
  // hovered or focused (pasteHoverRef/pasteFocusRef) — same scoping idea as the snap paste
  // handler, but per-component so multiple <ai-feedback> tags don't all fire.
  // The listener is bound once and calls the latest render's handler through
  // this ref; binding it with a stale closure lost the first paste's save
  // (storageKey was still null in the first render).
  const pasteRef = useRef<(blob: Blob) => void>(() => {})
  useEffect(() => {
    pasteRef.current = (blob) => { if (!busy && !locked) void handlePastedBlob(blob) }
  })
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!pasteHoverRef.current && !pasteFocusRef.current) return
      const items = e.clipboardData?.items
      if (!items) return
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile()
          if (blob) {
            // Swallowed even while busy (then ignored): otherwise it reaches
            // the snap paste handler (paste-snap-handler.tsx, document,
            // bubble phase; we listen in capture) and opens the snap dialog.
            e.preventDefault()
            e.stopImmediatePropagation()
            pasteRef.current(blob)
            return
          }
        }
      }
    }
    document.addEventListener('paste', onPaste, true)
    return () => document.removeEventListener('paste', onPaste, true)
  }, [])

  const hasFeedback = !!shownFeedback || status === 'streaming'
  const solutions = grading ? review?.solutions ?? [] : []

  // The wrapper with data-ai-feedback renders in print too, so the DOM index
  // (request routing, storage key, QR link) is the same in both modes.
  return (
    <div ref={containerRef} data-ai-feedback={feedbackId || true}>
    {/* Prints nothing: the printout's page QR code links here (print-page-qr.tsx). */}
    <PrintFallback label={ai ? 'AI feedback' : 'Answer'} empty>
    <div className="my-6 not-prose">
      {grading && review && (
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Student&apos;s answer{record ? '' : ': nothing attached (strokes, if any, are on the page above)'}
        </p>
      )}
      {linked && !readOnly && (
        <p className="mb-2 flex items-center gap-2 text-sm font-medium text-primary">
          <Camera className="h-4 w-4" /> Take a picture of your solution on paper:
        </p>
      )}
      {!ai && !readOnly && !locked && (
        <p className="mb-2 text-sm text-muted-foreground">
          Write your answer in this section with the pen, or attach a photo or screenshot.
        </p>
      )}
      {!readOnly && attemptsLeft != null && (
        <p className="mb-2 text-sm text-muted-foreground">
          {locked
            ? 'Submitted. No attempts left.'
            : attemptsLeft === 1
              ? 'One attempt: once you send it, your answer is final.'
              : `${attemptsLeft} attempts left.`}
        </p>
      )}
      {!readOnly && !locked && (
      <div className="flex flex-wrap items-stretch gap-3">
        {ai && (
        <button
          type="button"
          onClick={handleFeedbackClick}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {status === 'streaming' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          {label || 'Get AI feedback'}
        </button>
        )}

        <div
          tabIndex={0}
          role="button"
          aria-label={ai ? 'Paste a screenshot for AI feedback' : 'Paste a screenshot of your answer'}
          onMouseEnter={() => { pasteHoverRef.current = true }}
          onMouseLeave={() => { pasteHoverRef.current = false }}
          onFocus={() => { pasteFocusRef.current = true }}
          onBlur={() => { pasteFocusRef.current = false }}
          className="inline-flex items-center gap-2 rounded-md border border-dashed border-muted-foreground/40 px-4 py-2 text-sm text-muted-foreground hover:border-muted-foreground hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <ClipboardPaste className="h-4 w-4" />
          {ai ? '…or paste a screenshot' : 'Paste a screenshot (Ctrl+V)'}
        </div>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
          aria-label={ai ? 'Take a picture for AI feedback' : 'Take a picture of your answer'}
          className={`inline-flex items-center gap-2 rounded-md border px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50 ${linked ? 'border-primary bg-primary/10 font-medium text-primary ring-2 ring-primary/40' : 'border-dashed border-muted-foreground/40 text-muted-foreground hover:border-muted-foreground hover:text-foreground'}`}
        >
          <Camera className="h-4 w-4" />
          {ai ? '…or take a picture' : 'Take a picture'}
        </button>
        {/* capture="environment" opens the rear camera on phones/tablets; on
            desktop it falls back to the file picker (webcam via the OS). */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = '' // allow re-selecting the same file
            if (file && !busy) void handlePastedBlob(file)
          }}
        />
      </div>
      )}

      {error && (
        <div className="mt-3 flex items-start gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {(hasFeedback || shownImage) && (
        <div className="mt-3 rounded-md border border-border bg-muted/30 p-4">
          <button
            type="button"
            onClick={toggleCollapsed}
            disabled={busy}
            aria-expanded={!collapsed}
            className="flex w-full items-center gap-2 text-left text-sm font-medium text-muted-foreground hover:text-foreground disabled:hover:text-muted-foreground"
          >
            <ChevronRight className={`h-4 w-4 transition-transform ${collapsed ? '' : 'rotate-90'}`} />
            {hasFeedback ? <Sparkles className="h-4 w-4" /> : <ImageIcon className="h-4 w-4" />}
            {hasFeedback ? 'AI feedback' : grading ? 'Attached answer' : 'Your answer'}
            {status === 'streaming' && <Loader2 className="h-3 w-3 animate-spin" />}
          </button>
          {!collapsed && (
            <div className="mt-2">
              {/* What was actually sent, so misreadings are visible, with the
                  AI's marks on top */}
              {shownImage && <AIFeedbackMarks image={shownImage} marks={marks} />}
              {hasFeedback && (
              <div className="prose prose-sm dark:prose-invert max-w-none">
                <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
                  {shownText}
                </ReactMarkdown>
              </div>
              )}
              {continuing && (
                <p className="mt-2 text-sm italic text-muted-foreground">
                  Phew, overheated a little… grabbing more grey matter! (We AIs call it &ldquo;tokens&rdquo;.)
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Grade view: the section's reference solutions, as markdown text.
          Images inside them (<excali>, ![](file)) are not rendered here;
          visible solutions are also on the page above. */}
      {solutions.map((sol, i) => (
        <SolutionPreview key={i} title={sol.title} hidden={sol.hidden}>{sol.markdown}</SolutionPreview>
      ))}

      <ScoreBadge componentId={storageKey ?? ''} />
    </div>
    </PrintFallback>
    </div>
  )
}

function SolutionPreview({ title, hidden, children }: { title: string | null; hidden: boolean; children: string }): ReactNode {
  return (
    <div className="mt-3 rounded-md border border-emerald-500/40 bg-emerald-50/40 p-4 dark:bg-emerald-950/20">
      <p className="mb-2 text-sm font-medium text-emerald-700 dark:text-emerald-400">
        {title || 'Solution'}{hidden ? ' (hidden from students)' : ''}
      </p>
      <div className="prose prose-sm dark:prose-invert max-w-none">
        <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
          {children}
        </ReactMarkdown>
      </div>
    </div>
  )
}
