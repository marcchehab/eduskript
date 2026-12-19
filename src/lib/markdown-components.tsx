/**
 * Markdown Components Factory
 *
 * Creates React components for markdown rendering with SkriptFiles bound for file resolution.
 * This is the single source of truth for component definitions.
 */

import React, { type ComponentType, type CSSProperties, type ReactNode, Children, isValidElement } from 'react'
import Image from 'next/image'
import type { SkriptFilesData } from './skript-files'
import { resolveFile, resolveUrl, resolveExcalidraw, cacheBustedUrl } from './skript-files'
import { CodeEditor } from '@/components/public/code-editor'
import { TaskListItem } from '@/components/markdown/task-list-item'
import { parseLockedLines } from '@/lib/code-editor/locked-lines'
import { HtmlPreviewEditor } from '@/components/public/code-editor/html-preview-editor'
import { DeferredMount } from '@/components/public/code-editor/deferred-mount'
import { EditorPrintFrame, PrintCode } from '@/components/public/code-editor/print-code'
import { CodeEditorPlaceholder } from '@/components/public/code-editor/code-editor-placeholder'
import { parseToolboxName } from '@/components/public/code-editor/file-scopes'
import { Tabs, TabItem } from '@/components/markdown/tabs'
import { Youtube } from '@/components/markdown/youtube'
import { MuxVideo } from '@/components/markdown/mux-video'
import { ExcalidrawImage } from '@/components/markdown/excalidraw-image'
import { ContentSpacer, type SpacerPattern } from '@/components/markdown/content-spacer'
import { ResizableWrapper } from '@/components/markdown/resizable-wrapper'
import { MuxVideoOptions, buildMuxVideoTag } from '@/components/markdown/mux-video-options'
import { parseMediaWidth, parseMediaAlign, parseMediaFlag, buildYoutubeTag, type MediaLayout } from '@/lib/media-layout'
import { ContentImage } from '@/components/markdown/content-image'
import { Question, Option, StaticQuestion } from '@/components/markdown/quiz'
import { Survey } from '@/components/markdown/survey'
import { Callout } from '@/components/markdown/callout'
import { CodeBlock } from '@/components/markdown/code-block'
import { InlineCodeHighlighted } from '@/components/markdown/inline-code-highlighted'
import { OurTeachers } from '@/components/markdown/our-teachers'
import { DemoEditor } from '@/components/demo/demo-editor'
import { StickMe } from '@/components/markdown/stick-me'
import { ColorTitleHeading } from '@/components/markdown/color-title-heading'
import { YT } from '@/components/markdown/youtube'
import { Flex, FlexItem } from '@/components/markdown/flex'
import { ImporterButton } from '@/components/markdown/importer-button'
import { CtaButton, type CtaVariant, type CtaSize, type CtaAlign } from '@/components/markdown/cta-button'
import { NewsletterBox } from '@/components/markdown/newsletter-box'
import { PageBanner } from '@/components/markdown/page-banner'
import { PageEffect } from '@/components/markdown/page-effect-lazy'
import { HelpVideoLink } from '@/components/help-video/help-video-link'
import { PluginContainer } from '@/components/markdown/plugin-container'
import { pluginReadableFiles } from './plugin-read-file'
import { Leaderboard } from '@/components/markdown/leaderboard'
import { ShareListOptions } from '@/components/markdown/share-list-options'
import { HiddenSolutionMarker, Solution } from '@/components/markdown/solution'
import { BlankLine, TeacherSolutionSlot } from '@/components/markdown/teacher-content'
import { TEACHER_SLOT_ATTR } from '@/lib/teacher-content'
import { PageBreak } from '@/components/print/page-break'
import { PrintFallback } from '@/components/print/print-fallback'
import { parsePrintLength } from '@/lib/print/geometry'
import { MediaOnly } from '@/components/print/media-only'
import { Fullwidth } from '@/components/markdown/fullwidth'
import { PdfEmbed } from '@/components/markdown/pdf-embed'
import { Geogebra } from '@/components/markdown/geogebra'
import { PhetSim } from '@/components/markdown/phet-sim'
import { PricingTable } from '@/components/markdown/pricing-table'
import { PingTerminal } from '@/components/markdown/ping-terminal'
import { MermaidDiagram } from '@/components/markdown/mermaid-diagram'
import { FunctionPlot } from '@/components/markdown/function-plot'
import { VegaLiteChart } from '@/components/markdown/vega-lite-chart'
import { vegaDataFiles } from '@/lib/vega-lite'
import { TikzServerFigure } from '@/components/markdown/tikz-image'
import { TikzFigureClient } from '@/components/markdown/tikz-figure.client'
import { TIKZ_PREAMBLE_FILE } from '@/lib/tikz/document'
import type { TikzResult } from '@/lib/tikz/render.server'
import { MoleculeDiagram } from '@/components/markdown/molecule'
import { LoginCodes } from '@/components/markdown/login-codes'
import { SensorLab } from '@/components/markdown/sensor-lab'
import { OnlyFor } from '@/components/markdown/only-for'
import { AIFeedback } from '@/components/markdown/ai-feedback'
import { AiFeedbackSolutionGizmo, type AiFeedbackSolutionApi } from '@/components/markdown/ai-feedback-solution-gizmo'
import { QuestionGizmo, type SourceRewrite } from '@/components/markdown/question-gizmo'
import { ClozeGap } from '@/components/markdown/cloze-gap'
import { TableGizmo, EditableCell } from '@/components/markdown/table-gizmo'
import { QuestionSteps } from '@/components/markdown/question-steps'
import { Lock, KeyInput } from '@/components/markdown/lock'
import { parseKaraLevel, karaAssetNames, karaSpeakers } from '@/lib/kara/world'
import { EvidenceBoard } from '@/components/markdown/evidence-board'
import type { KaraPageClue } from '@/lib/kara/world'
import { KaraArchive } from '@/components/markdown/kara-archive'
import { PublicThemeToggle } from '@/components/public/theme-toggle'
import { PageNav } from '@/components/markdown/page-nav'
import type { PageNavLink } from '@/lib/page-nav.server'
import { normalizeQuestionType } from '@/lib/question-type'

// Simple hash function for generating stable IDs
function hashCode(str: string): string {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i)
    hash = ((hash << 5) - hash) + char
    hash = hash & hash
  }
  return Math.abs(hash).toString(36)
}

function decodeHtmlEntities(text: string): string {
  const map: Record<string, string> = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#039;': "'"
  }
  let result = text
  for (const [entity, char] of Object.entries(map)) {
    result = result.replace(new RegExp(entity, 'g'), char)
  }
  return result
}

// Pre component - passes through code children
function PreComponent({ children, ...props }: React.HTMLAttributes<HTMLPreElement>) {
  const codeChild = Array.isArray(children) ? children[0] : children
  const childProps = typeof codeChild === 'object' && codeChild !== null && 'props' in codeChild
    ? codeChild.props as Record<string, unknown>
    : null
  if (childProps?.className && typeof childProps.className === 'string' && childProps.className.startsWith('language-')) {
    // Language code blocks render via CodeBlock (the <pre> is dropped). Wrap in
    // a thin div carrying the attrs rehype put on the <pre> that we'd otherwise
    // discard:
    // - data-section-id (rehypeHeadingSectionIds): the code block is its own
    //   annotation section. Its font size doesn't follow the user font-size
    //   control, so strokes inside it must anchor to the block itself, not to
    //   the preceding heading whose offset shifts when prose is resized.
    // - data-source-line-* (rehypeSourceLine): editor↔preview cursor sync.
    const dataProps = props as Record<string, unknown>
    const sectionId = (dataProps['data-section-id'] ?? dataProps['dataSectionId']) as string | undefined
    const sourceLineStart = (dataProps['data-source-line-start'] ?? dataProps['dataSourceLineStart']) as string | undefined
    const sourceLineEnd = (dataProps['data-source-line-end'] ?? dataProps['dataSourceLineEnd']) as string | undefined
    return sectionId != null || sourceLineStart != null
      ? <div data-section-id={sectionId} data-source-line-start={sourceLineStart} data-source-line-end={sourceLineEnd}>{children}</div>
      : <>{children}</>
  }
  return <pre {...props}>{children}</pre>
}

// Code component - renders inline code or code blocks with CodeMirror.
// `isExam` flips the copy-button default OFF (threaded from the page, server-
// side, to avoid a hydration mismatch — code blocks render during SSR).
function CodeComponent({ children, className, isExam, ...props }: React.HTMLAttributes<HTMLElement> & { className?: string; isExam?: boolean }) {
  const match = /language-(\w+)/.exec(className || '')
  const language = match ? match[1] : undefined

  // `` `code`{:python} `` — remarkInlineCodeLang carries the language through
  // as data-lang (rehype-react keys it either way depending on renderer).
  const inlineLangProps = props as Record<string, unknown>
  const inlineLang = (inlineLangProps['data-lang'] ?? inlineLangProps['dataLang']) as string | undefined

  if (!language && inlineLang) {
    const code = typeof children === 'string' ? children : String(children ?? '')
    return <InlineCodeHighlighted code={code} lang={inlineLang} />
  }

  if (!language) {
    // Inline code
    return (
      <code className="px-[0.4em] py-[0.2em] rounded bg-muted font-mono text-[0.9em]" {...props}>
        {children}
      </code>
    )
  }

  // Extract code string from children
  const extractCode = (node: ReactNode): string => {
    if (typeof node === 'string') return node
    if (typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(extractCode).join('')
    if (isValidElement(node)) {
      const nodeProps = node.props as { children?: ReactNode }
      if (nodeProps.children) {
        return extractCode(nodeProps.children)
      }
    }
    return ''
  }

  const code = extractCode(children)

  // Copy button: explicit `copy`/`no-copy` directive wins (carried as dataCopy
  // by remarkCodeCopy); otherwise shown, except hidden by default on exams.
  const dataProps = props as Record<string, unknown>
  const copyAttr = (dataProps['dataCopy'] ?? dataProps['data-copy']) as string | undefined
  const showCopy = copyAttr != null ? copyAttr !== 'false' : !isExam
  const filename = (dataProps['dataFilename'] ?? dataProps['data-filename']) as string | undefined

  // Diff / highlight / focus line marks (remarkCodeAnnotations), as "1,4,5".
  const lineList = (a: string, b: string): number[] | undefined => {
    const raw = (dataProps[a] ?? dataProps[b]) as string | undefined
    if (!raw) return undefined
    const nums = raw.split(',').map(Number).filter((n) => Number.isInteger(n) && n >= 1)
    return nums.length ? nums : undefined
  }
  // Colour tints as "2:red,3:green" → { 2: 'red', 3: 'green' }.
  const tintList = (raw: string | undefined): Record<number, string> | undefined => {
    if (!raw) return undefined
    const out: Record<number, string> = {}
    for (const part of raw.split(',')) {
      const [n, color] = part.split(':')
      const line = Number(n)
      if (Number.isInteger(line) && line >= 1 && /^[a-z]+$/.test(color ?? '')) out[line] = color
    }
    return Object.keys(out).length ? out : undefined
  }
  const marks = {
    add: lineList('dataAdd', 'data-add'),
    del: lineList('dataDel', 'data-del'),
    highlight: lineList('dataHighlight', 'data-highlight'),
    focus: lineList('dataFocus', 'data-focus'),
    tint: tintList((dataProps['dataTint'] ?? dataProps['data-tint']) as string | undefined),
  }
  const hasMarks = Boolean(marks.add || marks.del || marks.highlight || marks.focus || marks.tint)

  // Use CodeMirror-based CodeBlock for syntax highlighting
  return <CodeBlock code={code} language={language} filename={filename} showCopy={showCopy} marks={hasMarks ? marks : undefined} />
}

// Heading factory
function createHeading(level: 1 | 2 | 3 | 4 | 5 | 6) {
  const Tag = `h${level}` as const
  return function HeadingComponent({ children, id, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
    // Use ColorTitleHeading for h1 to handle inline code elements correctly
    if (level === 1) {
      return <ColorTitleHeading id={id}>{children}</ColorTitleHeading>
    }

    return (
      <Tag id={id} {...props}>
        {id ? (
          <a href={`#${id}`} className="heading-link no-underline hover:underline">
            {children}
          </a>
        ) : (
          children
        )}
      </Tag>
    )
  }
}

/** Watch URL for the printed QR code of a <youtube> embed; undefined → the page URL. */
/** Same thumbnail the online embed shows (youtube.tsx); playlists have none. */
function youtubeThumb(props: Record<string, unknown>): string | undefined {
  const custom = (props['data-thumbnail'] ?? props['dataThumbnail']) as string | undefined
  const id = (props['data-id'] ?? props['dataId']) as string | undefined
  return custom || (id ? `https://img.youtube.com/vi/${encodeURIComponent(id)}/hqdefault.jpg` : undefined)
}

function youtubeUrl(props: Record<string, unknown>): string | undefined {
  const id = (props['data-id'] ?? props['dataId']) as string | undefined
  const playlist = (props['data-playlist'] ?? props['dataPlaylist']) as string | undefined
  if (id) return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`
  if (playlist) return `https://www.youtube.com/playlist?list=${encodeURIComponent(playlist)}`
  return undefined
}

// Blockquote component - uses client Callout for interactive callouts
function BlockquoteComponent({ children, className, ...props }: React.HTMLAttributes<HTMLQuoteElement>) {
  const isCallout = className?.includes('callout')

  if (!isCallout) {
    return <blockquote className={className} {...props}>{children}</blockquote>
  }

  const calloutTypeMatch = className?.match(/callout-(\w+)/)
  const calloutType = calloutTypeMatch?.[1]
  const isFoldable = className?.includes('callout-foldable')
  const initiallyFolded = className?.includes('callout-folded')

  // Extract data-section-id from props (added by rehype plugin for annotation alignment)
  const dataProps = props as Record<string, unknown>
  const sectionId = dataProps['data-section-id'] as string | undefined
  const sourceLineStart = (dataProps['data-source-line-start'] ?? dataProps['dataSourceLineStart']) as string | undefined
  const sourceLineEnd = (dataProps['data-source-line-end'] ?? dataProps['dataSourceLineEnd']) as string | undefined

  return (
    <Callout
      className={className}
      type={calloutType}
      isFoldable={isFoldable}
      initiallyFolded={initiallyFolded}
      sectionId={sectionId}
      sourceLineStart={sourceLineStart}
      sourceLineEnd={sourceLineEnd}
    >
      {children}
    </Callout>
  )
}

interface CreateMarkdownComponentsOptions {
  pageId?: string
  ownerPageSlug?: string  // Page owner's pageSlug — scopes <onlyfor students|class>
  skriptId?: string  // For Python global imports (shared across editors in a skript)
  pageNav?: { prev: PageNavLink | null; next: PageNavLink | null }  // <page-nav> neighbours (server renderer only)
  karaClues?: KaraPageClue[]  // <evidence-board>: clue definitions of the page's Kara levels (pageKaraClues)
  lockPageIds?: Record<string, string>  // <lock requires="slug/id">: page slug → id in this skript (server renderer only)
  onImageWidthChange?: (srcForMatching: string, newMarkdown: string, line?: number) => void  // Stable callback for image resize; line = data-source-line-start, picks the right one of several same-src images
  organizationSlug?: string  // For organization pages (OurTeachers component)
  onExcalidrawEdit?: (filename: string, fileId: string) => void  // Callback to edit Excalidraw drawings
  onSpacerChange?: (id: string | undefined, newMarkdown: string) => void  // Stable callback for <spacer> resize/pattern/delete
  onMuxVideoChange?: (src: string, newMarkdown: string, line?: number) => void  // Stable callback for the <muxvideo> options toolbar
  onYoutubeStartTimeChange?: (id: string, startTime: number | null, line?: number, nth?: number) => void  // Stable callback for the <youtube> start-time gizmo; line + nth = data-source-line-start / data-source-nth
  onYoutubeLayoutChange?: (id: string, layout: MediaLayout, shorthandTag: string, line?: number, nth?: number) => void  // Stable callback for the <youtube> resize/align gizmo; line + nth as above
  onTagAttributeChange?: (tag: string, line: number, attr: string, value: string | null) => void  // Stable callback for gizmos that set one attribute
  onMoleculeChange?: (smiles: string, newMarkdown: string, line?: number) => void  // Stable callback for the <molecule> resize/align gizmos
  aiFeedbackSolution?: AiFeedbackSolutionApi  // Editor only: "Provide solution" gizmo on <ai-feedback>
  onSourceRewrite?: SourceRewrite  // Editor only: apply a rewrite to the page source (quiz gizmo on <question>, table gizmo)
  getSource?: () => string  // Editor only: current page source (table gizmo reads cell text and structure from it)
  optimizeImages?: boolean  // Enable Next.js Image optimization (only safe for public pages)
  isExam?: boolean  // Exam page: hide code-block copy buttons by default
  pageLanguage?: string | null  // Site language (e.g. "de-CH"); default language of <newsletter>
  tikzRender?: (source: string) => Promise<TikzResult>  // Server renderer only: runs TeX during the render; without it ```tikz blocks go through /api/tikz
}

/**
 * Create markdown components with SkriptFilesData bound for file resolution.
 *
 * @param files - The SkriptFilesData object (serializable) for resolving file URLs
 * @param options - Optional settings like pageId for interactive components
 */
/** Slot number of a stripped teacher placeholder (lib/teacher-content.ts), else null. */
function teacherSlot(props: Record<string, unknown>): number | null {
  const v = props[TEACHER_SLOT_ATTR] ?? props.dataTeacherSlot
  const n = typeof v === 'string' || typeof v === 'number' ? Number(v) : NaN
  return Number.isInteger(n) && n >= 0 ? n : null
}

/** data-source-line-start (string or number) → 1-based line, or undefined. */
function toLine(value: unknown): number | undefined {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : undefined
}

export function createMarkdownComponents(
  files: SkriptFilesData,
  options?: CreateMarkdownComponentsOptions
): Record<string, ComponentType<any>> {
  const { pageId, ownerPageSlug, skriptId, onImageWidthChange, organizationSlug, onExcalidrawEdit, onSpacerChange, onMuxVideoChange, onYoutubeStartTimeChange, onYoutubeLayoutChange, onTagAttributeChange, onMoleculeChange, aiFeedbackSolution, onSourceRewrite, getSource, optimizeImages, isExam, pageNav, karaClues, lockPageIds, pageLanguage, tikzRender } = options ?? {}

  // Text files for plugin.readFile, built on first <plugin> (plugin-read-file.ts).
  let pluginFiles: SkriptFilesData | undefined
  const getPluginFiles = () => (pluginFiles ??= pluginReadableFiles(files))

  // Shared by <assess> and its alias <ai-feedback>.
  const renderAssess = (props: Record<string, unknown>, ai: boolean) => {
    const str = (k: string): string | undefined =>
      typeof props[k] === 'string' ? (props[k] as string) : undefined
    const sourceLine = Number(props['data-source-line-start'] ?? props['dataSourceLineStart'])
    return (
      <>
        <AIFeedback
          pageId={pageId}
          feedbackId={str('id')}
          label={str('label')}
          ai={ai}
          attempts={str('attempts')}
        />
        {aiFeedbackSolution && Number.isFinite(sourceLine) && (
          <AiFeedbackSolutionGizmo
            api={aiFeedbackSolution}
            sourceLine={sourceLine}
            files={files}
            skriptId={skriptId}
          />
        )}
      </>
    )
  }

  // Img element handler - handles <img> elements from markdown with data-* attributes
  function ImgElementComponent({ src, alt, title, style, ...props }: React.ImgHTMLAttributes<HTMLImageElement>) {
    const dataProps = props as Record<string, unknown>

    // Extract source line tracking for editor highlight sync
    // Check both kebab-case (from HTML) and camelCase formats
    const sourceLineStart = (dataProps['data-source-line-start'] as string) || (dataProps['dataSourceLineStart'] as string) || undefined
    const sourceLineEnd = (dataProps['data-source-line-end'] as string) || (dataProps['dataSourceLineEnd'] as string) || undefined

    // Check for excalidraw-image custom element
    const dataExcalidraw = dataProps['data-excalidraw'] as string | undefined
    if (dataExcalidraw) {
      const dataAlign = (dataProps['data-align'] as string) || 'center'
      const dataWrap = dataProps['data-wrap'] as string
      const dataNozoom = dataProps['data-nozoom'] as string

      return (
        <ExcalidrawImage
          key={`excalidraw-${dataExcalidraw}`}
          src={dataExcalidraw}
          alt={alt}
          style={style}
          align={dataAlign as 'left' | 'center' | 'right'}
          wrap={dataWrap === 'true'}
          nozoom={dataNozoom === 'true'}
          files={files}
          onWidthChange={onImageWidthChange ? (markdown) => onImageWidthChange(dataExcalidraw, markdown, toLine(sourceLineStart)) : undefined}
          onEdit={onExcalidrawEdit}
          sourceLineStart={sourceLineStart}
          sourceLineEnd={sourceLineEnd}
        />
      )
    }

    // Regular image — check data- prefixed, camelCase, and bare attribute names
    const originalSrc = (dataProps['data-original-src'] as string) || (dataProps['dataOriginalSrc'] as string)
    const dataAlign = (dataProps['data-align'] as string) || (dataProps['dataAlign'] as string) || (dataProps['align'] as string) || 'center'
    const dataWrap = (dataProps['data-wrap'] as string) || (dataProps['dataWrap'] as string) || (dataProps['wrap'] as string)
    const dataInvert = (dataProps['data-invert'] as string) || (dataProps['dataInvert'] as string) || (dataProps['invert'] as string)
    const dataSaturate = (dataProps['data-saturate'] as string) || (dataProps['dataSaturate'] as string) || (dataProps['saturate'] as string)
    const dataInline = (dataProps['data-inline'] as string) || (dataProps['dataInline'] as string) || (dataProps['inline'] as string)
    const dataNozoom = (dataProps['data-nozoom'] as string) || (dataProps['dataNozoom'] as string) || (dataProps['nozoom'] as string)
    const dataPrintWidth = (dataProps['data-print-width'] as string) || (dataProps['dataPrintWidth'] as string) || (dataProps['print-width'] as string) || (dataProps['printWidth'] as string)

    const srcStr = typeof src === 'string' ? src : ''

    return (
      <ContentImage
        key={`image-${originalSrc || src}`}
        src={srcStr}
        alt={alt}
        title={title}
        style={style}
        originalSrc={originalSrc}
        align={dataAlign as 'left' | 'center' | 'right'}
        wrap={dataWrap === 'true'}
        inline={dataInline === 'true'}
        invert={dataInvert as 'dark' | 'light' | 'always' | undefined}
        saturate={dataSaturate}
        nozoom={dataNozoom === 'true'}
        files={files}
        optimizeImages={optimizeImages}
        onWidthChange={onImageWidthChange ? (markdown) => onImageWidthChange(originalSrc || srcStr, markdown, toLine(sourceLineStart)) : undefined}
        sourceLineStart={sourceLineStart}
        sourceLineEnd={sourceLineEnd}
        printWidth={dataPrintWidth || undefined}
      />
    )
  }

  // Code editor component
  function CodeEditorComponent({ children, ...props }: React.HTMLAttributes<HTMLElement> & Record<string, unknown>) {

    const language = (props['dataLanguage'] as string) || (props['data-language'] as string) || 'python'
    const code = (props['dataCode'] as string) || (props['data-code'] as string) || ''
    const filesJson = (props['dataFiles'] as string) || (props['data-files'] as string)
    const providedId = (props['dataId'] as string) || (props['data-id'] as string)
    const showCanvas = (props['dataShowCanvas'] as string) || (props['data-show-canvas'] as string)
    const db = (props['dataDb'] as string) || (props['data-db'] as string)
    const schemaImage = (props['dataSchemaImage'] as string) || (props['data-schema-image'] as string)
    const single = (props['dataSingle'] as string) || (props['data-single'] as string)
    const solution = (props['dataSolution'] as string) || (props['data-solution'] as string)
    const exam = (props['dataExam'] as string) || (props['data-exam'] as string)
    const checkCode = (props['dataCheckCode'] as string) || (props['data-check-code'] as string)
    const checkStagesJson = (props['dataCheckStages'] as string) || (props['data-check-stages'] as string)
    const checkPoints = (props['dataCheckPoints'] as string) || (props['data-check-points'] as string)
    const maxChecks = (props['dataMaxChecks'] as string) || (props['data-max-checks'] as string)
    const heightAttr = (props['dataHeight'] as string) || (props['data-height'] as string)
    const assetsAttr = (props['dataAssets'] as string) || (props['data-assets'] as string)
    const allowUploadAttr = (props['dataAllowUpload'] as string) || (props['data-allow-upload'] as string)
    const acceptAttr = (props['dataAccept'] as string) || (props['data-accept'] as string)
    const outputOnly = (props['dataOutputOnly'] as string) || (props['data-output-only'] as string)
    const karaWorldAttr = (props['dataKaraWorld'] as string) || (props['data-kara-world'] as string)
    const karaTileAttr = (props['dataKaraTile'] as string) || (props['data-kara-tile'] as string)
    const karaCodeWidthAttr = (props['dataKaraCodeWidth'] as string) || (props['data-kara-code-width'] as string)
    const toolboxAttr = (props['dataToolbox'] as string) || (props['data-toolbox'] as string)
    const lockedAttr = (props['dataLocked'] as string) || (props['data-locked'] as string)

    // Parse multi-file data if present, otherwise fall back to single-file initialCode
    let initialFiles: { name: string; content: string }[] | undefined
    let decodedCode: string

    if (filesJson) {
      try {
        const parsed = JSON.parse(decodeHtmlEntities(filesJson)) as { name: string; content: string }[]
        initialFiles = parsed
        decodedCode = parsed[0]?.content || ''
      } catch {
        decodedCode = decodeHtmlEntities(code)
      }
    } else {
      decodedCode = decodeHtmlEntities(code)
    }

    const id = providedId || `editor-${hashCode(code + (filesJson || '') + (solution || ''))}-${language}`
    const decodedSolution = solution ? decodeHtmlEntities(solution).replace(/\\n/g, '\n') : undefined

    // Staged checks: one or more <python-check> blocks become ordered stages.
    // Decoded + parsed like data-files (whole-array JSON, then per-field).
    let checkStages: Array<{ code: string; points?: number; maxChecks?: number; gateAt?: string; label?: string }> | undefined
    if (checkStagesJson) {
      try {
        const parsed = JSON.parse(decodeHtmlEntities(checkStagesJson)) as Array<{ code: string; points?: string; maxChecks?: string; gateAt?: string; label?: string }>
        checkStages = parsed.map((s) => ({
          code: s.code,
          points: s.points ? parseInt(s.points, 10) : undefined,
          maxChecks: s.maxChecks ? parseInt(s.maxChecks, 10) : undefined,
          gateAt: s.gateAt,
          label: s.label,
        }))
      } catch {
        // Malformed stages JSON — fall back to the single checkCode path below.
      }
    }

    // Resolve database file URL
    let dbUrl: string | undefined
    let schemaImageUrl: string | undefined
    let schemaImageDarkUrl: string | undefined

    if (db && language === 'sql') {
      // Try to find file with this name (with or without extension)
      const dbBasename = db.replace(/\.(sqlite|db)$/i, '')
      const dbFile = resolveFile(files, db) || resolveFile(files, `${dbBasename}.db`) || resolveFile(files, `${dbBasename}.sqlite`)
      if (dbFile?.url) {
        dbUrl = dbFile.url
      }

      // Auto-detect schema image (Excalidraw with light/dark variants)
      if (!schemaImage && db) {
        // Pattern: database-schema.excalidraw
        const excalidraw = resolveExcalidraw(files, `${dbBasename}-schema.excalidraw`)
        if (excalidraw) {
          schemaImageUrl = excalidraw.lightUrl
          schemaImageDarkUrl = excalidraw.darkUrl
        }
      } else if (schemaImage) {
        // Manual schema-image attribute - try to find Excalidraw or plain SVG
        const excalidraw = resolveExcalidraw(files, `${schemaImage}.excalidraw`)
        if (excalidraw) {
          schemaImageUrl = excalidraw.lightUrl
          schemaImageDarkUrl = excalidraw.darkUrl
        } else {
          // Fallback to plain SVG (no dark variant)
          const schemaFile = resolveFile(files, `${schemaImage}.svg`) || resolveFile(files, schemaImage)
          schemaImageUrl = schemaFile?.url
        }
      }
    }

    // Resolve teacher-attached binary assets (Python only) against skript file storage.
    // Names that don't match any uploaded file are silently skipped — the editor will
    // simply not show them. Same lookup pattern as `db=` above.
    let attachedFiles: Array<{ name: string; url: string }> | undefined
    if (assetsAttr && language === 'python') {
      const names = assetsAttr.split(',').map(s => s.trim()).filter(Boolean)
      const resolved: Array<{ name: string; url: string }> = []
      for (const name of names) {
        const file = resolveFile(files, name)
        if (file?.url) resolved.push({ name: file.name, url: file.url })
      }
      if (resolved.length > 0) attachedFiles = resolved
    }

    // Kara: resolve the level's audio/music/data file names and speaker portraits
    // (`portrait-<speaker>.png`) against the skript files, like `assets=`.
    const karaWorld = karaWorldAttr ? decodeHtmlEntities(karaWorldAttr) : undefined
    let karaAssets: Record<string, string> | undefined
    if (karaWorld) {
      const level = parseKaraLevel(karaWorld)
      karaAssets = {}
      for (const name of karaAssetNames(level)) {
        const file = resolveFile(files, name)
        if (file?.url) karaAssets[name] = file.url
      }
      for (const speaker of karaSpeakers(level)) {
        const file = resolveFile(files, `portrait-${speaker}.png`)
        if (file?.url) karaAssets[`portrait:${speaker}`] = file.url
      }
    }

    // HTML editor renders a sandboxed-iframe live preview instead of the
    // Run-button + output panel that Python/JS/SQL share, so we route it to
    // its own component rather than threading another branch through CodeEditor.
    // Lazy-mount gating: defer off-screen editors to spread mount cost across
    // scroll (see DeferredMount). Exam editors mount eagerly — exam state
    // restoration and snapshotting shouldn't depend on scroll position.
    const isExam = exam === 'true'
    const lineCount = decodedCode.split('\n').length
    // Approximate the editor's eventual height so the placeholder reserves a
    // sensible amount of space. Deliberately NOT pixel-perfect: real rendered
    // height depends on font metrics / line-height / zoom that vary across
    // OS+browser, so any hardcoded per-pixel formula would drift. Exactness
    // isn't needed — DeferredMount uses an 800px rootMargin, so editors mount
    // ~a screen before they're visible and the placeholder->editor height
    // correction lands off-screen. Verified: visible-content CLS ≈ 0 under
    // normal scrolling despite the reservation being only roughly right. Uses
    // CodeEditor's own height constants (LINE_HEIGHT 20, MIN 200, MAX 600,
    // +60 chrome). HTML editors with an explicit height bypass this.
    const estimatedHeight = Math.max(200, Math.min(600, lineCount * 20 + 60))

    if (language === 'html') {
      const parsedHeight = heightAttr ? parseInt(heightAttr, 10) : NaN
      const height = Number.isFinite(parsedHeight) && parsedHeight > 0 ? parsedHeight : undefined
      return (
        <div {...props}>
          {/* Print: the author's HTML source as a code block (print-code.tsx). */}
          <EditorPrintFrame staticPrint paper={<PrintCode files={[{ name: 'index.html', content: decodedCode }]} language="html" />}>
            <DeferredMount
              pageId={pageId}
              componentId={`code-editor-${id}`}
              estimatedHeight={height ?? estimatedHeight}
              eager={isExam}
              printMount={false}
              placeholder={<CodeEditorPlaceholder code={decodedCode} language="html" />}
            >
              <HtmlPreviewEditor
                key={id}
                id={id}
                pageId={pageId}
                initialCode={decodedCode}
                height={height}
              />
            </DeferredMount>
          </EditorPrintFrame>
        </div>
      )
    }

    const isOutputOnly = outputOnly === 'true'
    const parsedHeight = heightAttr ? parseInt(heightAttr, 10) : NaN
    const editorHeight = Number.isFinite(parsedHeight) && parsedHeight > 0 ? parsedHeight : undefined

    return (
      // data-interactive: the preview's click→cursor handler skips interactive
      // elements, so clicking into the live editor keeps focus there instead of
      // jumping the markdown cursor (which would steal focus instantly). The
      // data-source-line-* spread from {...props} still lets the cursor→preview
      // highlight find this block.
      <div {...props} data-interactive="true">
        {/* Print: the author's starter files as code blocks (print-code.tsx),
            SQL with its schema image. Output-only editors print their output
            instead and handle print themselves (CodeEditor), so they mount. */}
        <EditorPrintFrame
          staticPrint={!isOutputOnly}
          paper={
            <>
              <PrintCode files={initialFiles && initialFiles.length > 0 ? initialFiles : [{ name: 'main', content: decodedCode }]} language={language} />
              {schemaImageUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- skript file, printed as is
                <img src={schemaImageUrl} alt="Database schema" className="my-4 max-w-full" />
              )}
            </>
          }
        >
        <DeferredMount
          pageId={pageId}
          componentId={`code-editor-${id}`}
          estimatedHeight={editorHeight ?? estimatedHeight}
          eager={isExam}
          printMount={isOutputOnly}
          placeholder={<CodeEditorPlaceholder code={decodedCode} language={language} />}
        >
          <CodeEditor
            key={id}
            id={id}
            pageId={pageId}
            skriptId={skriptId}
            language={language as 'python' | 'javascript' | 'sql'}
            initialCode={decodedCode}
            initialFiles={initialFiles}
            showCanvas={showCanvas !== 'false'}
            db={dbUrl}
            schemaImage={schemaImageUrl}
            schemaImageDark={schemaImageDarkUrl}
            singleFile={initialFiles ? initialFiles.length <= 1 && single === 'true' : single === 'true'}
            solution={decodedSolution}
            exam={exam === 'true'}
            checkCode={checkCode ? decodeHtmlEntities(checkCode) : undefined}
            checkStages={checkStages}
            checkPoints={checkPoints ? parseInt(checkPoints, 10) : undefined}
            maxChecks={maxChecks ? parseInt(maxChecks, 10) : undefined}
            attachedFiles={attachedFiles}
            allowUpload={allowUploadAttr === 'true'}
            acceptUploads={acceptAttr}
            height={editorHeight}
            outputOnly={isOutputOnly}
            karaWorld={karaWorld}
            karaAssets={karaAssets}
            karaCodeWidth={karaCodeWidthAttr ? Math.min(90, Math.max(10, parseInt(karaCodeWidthAttr, 10) || 50)) : undefined}
            karaTile={karaTileAttr ? parseInt(karaTileAttr, 10) || undefined : undefined}
            toolbox={language === 'python' ? parseToolboxName(toolboxAttr) : undefined}
            lockedLines={parseLockedLines(lockedAttr)}
          />
        </DeferredMount>
        </EditorPrintFrame>
      </div>
    )
  }

  // <eduvideo> / legacy <muxvideo> (uploaded, self-hosted video) - passes files through
  function MuxVideoComponent({ ...props }: React.HTMLAttributes<HTMLElement> & Record<string, unknown>) {
    const src = (props['src'] as string) || ''
    const alt = (props['alt'] as string) || ''
    // poster: optional override — accepts a filename (resolved via files) or
    // an absolute URL. When omitted, the MuxVideo component falls back to the
    // encoder's poster (metadata.poster).
    const poster = (props['poster'] as string) || undefined
    // Valueless attributes (`<muxvideo src="x" gif />`) arrive as '' — and for
    // names property-information knows as boolean HTML properties (loop,
    // autoplay→autoPlay) as `true`. Accept every shape.
    const bool = (...keys: string[]): boolean =>
      keys.some((k) => props[k] === true || props[k] === '' || props[k] === 'true')
    const pin = bool('pin')
    const gif = bool('gif')
    const autoplay = bool('autoplay', 'autoPlay')
    const loop = bool('loop')
    // Width/align/wrap, same syntax as <excali> (src/lib/media-layout.ts).
    const layout: MediaLayout = {
      width: parseMediaWidth(props['width']) ?? 100,
      align: parseMediaAlign(props['align']),
      wrap: parseMediaFlag(props['wrap']),
    }
    const line = toLine(props['data-source-line-start'] ?? props['dataSourceLineStart'])
    const editable = Boolean(onMuxVideoChange && src)
    const flags = { gif, autoplay, loop, pin }

    return (
      <ResizableWrapper
        initialWidth={layout.width}
        align={layout.align}
        wrap={layout.wrap}
        onLayoutChange={editable ? (next) => onMuxVideoChange!(src, buildMuxVideoTag(src, alt, poster, flags, next), line) : undefined}
        // Editor-only options toolbar (client renderer passes onMuxVideoChange).
        extraControls={editable ? (
          <MuxVideoOptions
            src={src}
            alt={alt}
            poster={poster}
            flags={flags}
            layout={layout}
            onChange={(s, md) => onMuxVideoChange!(s, md, line)}
          />
        ) : undefined}
      >
        <MuxVideo
          src={src}
          alt={alt}
          poster={poster}
          files={files}
          pin={pin}
          gif={gif}
          autoplay={autoplay}
          loop={loop}
          className="w-full rounded-lg overflow-hidden"
        />
        {alt && !alt.includes('autoplay') && !alt.includes('loop') && !alt.includes('gif') && (
          <span className="block text-center text-sm text-muted-foreground mt-2">
            {alt}
          </span>
        )}
      </ResizableWrapper>
    )
  }

  // Excalidraw image component (for custom element from remark plugin) - passes files through
  function ExcalidrawImageComponent({ ...props }: React.HTMLAttributes<HTMLElement> & Record<string, unknown>) {
    const src = (props['src'] as string) || ''
    const alt = (props['alt'] as string) || ''
    const dataAlign = (props['data-align'] as string) || 'center'
    const dataWrap = (props['data-wrap'] as string)
    const dataNozoom = (props['data-nozoom'] as string)
    // Check both kebab-case (from HTML) and camelCase formats
    const sourceLineStart = (props['data-source-line-start'] as string) || (props['dataSourceLineStart'] as string) || undefined
    const sourceLineEnd = (props['data-source-line-end'] as string) || (props['dataSourceLineEnd'] as string) || undefined
    const printWidth = (props['print-width'] as string) || (props['printWidth'] as string) || undefined

    return (
      <ExcalidrawImage
        src={src}
        alt={alt}
        align={dataAlign as 'left' | 'center' | 'right'}
        wrap={dataWrap === 'true'}
        nozoom={dataNozoom === 'true'}
        files={files}
        onWidthChange={onImageWidthChange ? (markdown) => onImageWidthChange(src, markdown, toLine(sourceLineStart)) : undefined}
        onEdit={onExcalidrawEdit}
        sourceLineStart={sourceLineStart}
        sourceLineEnd={sourceLineEnd}
        printWidth={printWidth}
      />
    )
  }

  // Youtube embed component
  function YoutubeEmbedComponent({ ...props }: React.HTMLAttributes<HTMLElement> & Record<string, unknown>) {
    const id = (props['data-id'] as string) || (props['dataId'] as string) || ''
    const playlist = (props['data-playlist'] as string) || (props['dataPlaylist'] as string) || ''
    const startTimeStr = (props['data-start-time'] as string) || (props['dataStartTime'] as string) || ''
    const startTime = startTimeStr ? parseInt(startTimeStr, 10) : undefined
    const endTimeStr = (props['data-end-time'] as string) || (props['dataEndTime'] as string) || ''
    const endTime = endTimeStr ? parseInt(endTimeStr, 10) : undefined
    const caption = (props['data-caption'] as string) || (props['dataCaption'] as string) || ''
    const thumbnail = (props['data-thumbnail'] as string) || (props['dataThumbnail'] as string) || ''
    const pin = (props['data-pin'] as string) === 'true' || (props['dataPin'] as string) === 'true'
    const line = toLine(props['data-source-line-start'] ?? props['dataSourceLineStart'])
    // Which embed of this id on that line (or page, without a line): rehypeSourceLine.
    const nthRaw = Number(props['data-source-nth'] ?? props['dataSourceNth'])
    const nth = Number.isInteger(nthRaw) && nthRaw >= 0 ? nthRaw : 0
    const layout: MediaLayout = {
      width: parseMediaWidth(props['data-width'] ?? props['dataWidth']) ?? 100,
      align: parseMediaAlign(props['data-align'] ?? props['dataAlign']),
      wrap: parseMediaFlag(props['data-wrap'] ?? props['dataWrap']),
    }

    // thumbnail may be a bare filename (resolve via SkriptFiles) or an absolute URL
    const resolvedThumbnail = thumbnail
      ? thumbnail.startsWith('http') ? thumbnail : resolveUrl(files, thumbnail)
      : undefined

    return (
      <Youtube
        id={id || undefined}
        playlist={playlist || undefined}
        startTime={startTime}
        endTime={endTime}
        caption={caption || undefined}
        thumbnail={resolvedThumbnail}
        pin={pin}
        onStartTimeChange={onYoutubeStartTimeChange && id ? (t) => onYoutubeStartTimeChange(id, t, line, nth) : undefined}
        layout={layout}
        onLayoutChange={onYoutubeLayoutChange && id ? (next) => onYoutubeLayoutChange(id, next, buildYoutubeTag({ id, playlist, startTime, endTime, caption, layout: next }), line, nth) : undefined}
      />
    )
  }

  // Flag icon component - :flag-en-gb: / :flag-de-ch:, extension hardcoded
  // per code since only these two files exist in /public/flags/ (see
  // src/app/(app)/auth/signup/page.tsx, the FLAG_CODES source of truth).
  const FLAG_ICON_EXT: Record<string, string> = { 'ch': 'svg', 'de-ch': 'png', 'en-gb': 'svg' }
  // The Swiss flag is square; the others are 10:7.
  const SQUARE_FLAGS = new Set(['ch'])
  function FlagIconComponent({ ...props }: React.HTMLAttributes<HTMLElement> & Record<string, unknown>) {
    const code = (props['data-code'] as string) || (props['dataCode'] as string) || ''
    const ext = FLAG_ICON_EXT[code]
    if (!ext) return null

    // `!`: `.prose-theme img { block mx-auto rounded-lg }` would put the flag on its own line.
    const square = SQUARE_FLAGS.has(code)
    // eslint-disable-next-line @next/next/no-img-element -- tiny static SVG/PNG flag icon; Next's image optimizer refuses local SVGs without dangerouslyAllowSVG
    return <img src={`/flags/${code}.${ext}`} alt="" width={square ? 14 : 20} height={14} className={`inline-block! mx-0! align-[-0.15em] object-cover ${square ? 'rounded-[3px]!' : 'rounded-xs!'}`} />
  }

  // Tabs container component - renders tabs UI directly from HTML children
  // We can't use the Tabs component here because element.type comparison fails
  // between server and client bundles
  function TabsContainerComponent({ children, ...props }: React.HTMLAttributes<HTMLElement> & Record<string, unknown>) {
    const dataItems = (props['data-items'] as string) || (props['dataItems'] as string) || '[]'
    let items: string[] = []
    try {
      items = JSON.parse(dataItems)
    } catch {
      console.error('Failed to parse tabs items:', dataItems)
    }

    // Collect tab contents from children (tab-item elements)
    const tabContents: ReactNode[] = []
    Children.forEach(children, (child) => {
      if (isValidElement(child)) {
        // Each child is a tab-item element, get its children
        const childProps = child.props as { children?: ReactNode }
        tabContents.push(childProps.children)
      }
    })

    if (items.length === 0 || tabContents.length === 0) {
      return <>{children}</>
    }

    // Use the Tabs component with pre-extracted content
    return (
      <Tabs
        items={items}
        tabContents={tabContents}
        sourceLineStart={(props['data-source-line-start'] ?? props['dataSourceLineStart']) as string | undefined}
        sourceLineEnd={(props['data-source-line-end'] ?? props['dataSourceLineEnd']) as string | undefined}
      />
    )
  }

  // Quiz components
  function QuizQuestionComponent({ children, ...props }: React.HTMLAttributes<HTMLElement> & Record<string, unknown>) {
    const id = (props['id'] as string) || ''
    const type = normalizeQuestionType(props['type'])
    // Explicit author value if set; otherwise undefined so the Question can
    // default it per context (exam pages default feedback OFF — see QuestionInner).
    const showFeedbackSet = props['showFeedback'] !== undefined || props['showfeedback'] !== undefined
    const showFeedback = showFeedbackSet
      ? props['showFeedback'] !== false && props['showfeedback'] !== 'false'
      : undefined
    // feedback="check|instant|none" (non-exam pages; see QuestionInner) and
    // attempts="3" | "unlimited" for check mode.
    const feedbackRaw = props['feedback'] as string | undefined
    const feedback =
      feedbackRaw === 'check' || feedbackRaw === 'instant' || feedbackRaw === 'none' ? feedbackRaw : undefined
    const attemptsRaw = props['attempts'] as string | undefined
    const attempts =
      attemptsRaw === undefined
        ? undefined
        : attemptsRaw === 'unlimited'
          ? Infinity
          : Number.isFinite(Number(attemptsRaw)) && Number(attemptsRaw) >= 1
            ? Math.floor(Number(attemptsRaw))
            : undefined
    const minValue = props['minValue'] !== undefined ? Number(props['minValue']) : (props['minvalue'] !== undefined ? Number(props['minvalue']) : undefined)
    const maxValue = props['maxValue'] !== undefined ? Number(props['maxValue']) : (props['maxvalue'] !== undefined ? Number(props['maxvalue']) : undefined)
    const step = props['step'] !== undefined ? Number(props['step']) : undefined
    // Optional labels for the two ends of a number-slider question.
    const minLabel = (props['minLabel'] as string) ?? (props['minlabel'] as string)
    const maxLabel = (props['maxLabel'] as string) ?? (props['maxlabel'] as string)
    // Coupled-video gate: pause the video at this mark until the question is
    // answered correctly. Accepts "90", "1:30", or "1:02:03".
    const gateAt = (props['gate-at'] as string) ?? (props['gateAt'] as string) ?? (props['gateat'] as string) ?? (props['data-gate-at'] as string)
    // Free-text auto-check (predict-the-output). `expected` is encodeURIComponent'd
    // so multi-line output survives HTML + sanitize; decode it back here.
    const expectedRaw = (props['data-expected'] ?? props['dataExpected']) as string | undefined
    let expected: string | undefined
    if (expectedRaw !== undefined) {
      try {
        expected = decodeURIComponent(expectedRaw)
      } catch {
        expected = expectedRaw
      }
    }
    // Slider auto-check: `expected` is a plain attribute here (a value for
    // number, an interval like "-1..1" for range), unlike the text variant which
    // arrives encodeURIComponent'd in data-expected.
    const plainExpected = props['expected'] as string | undefined
    const tolerance = props['tolerance'] !== undefined ? Number(props['tolerance']) : undefined
    const window_ = props['window'] !== undefined ? Number(props['window']) : undefined
    const points = props['points'] !== undefined ? Number(props['points']) : undefined
    const ignoreCase = props['ignore-case'] === 'true' || props['ignorecase'] === 'true'
    const ignoreWhitespace = props['ignore-whitespace'] === 'true' || props['ignorewhitespace'] === 'true'
    // type="cloze": accepted answers per gap (rehypeClozeGaps, lib/cloze-question.ts).
    const clozeRaw = (props['data-cloze'] ?? props['dataCloze']) as string | undefined
    let clozeKey: string[][] | undefined
    if (type === 'cloze' && clozeRaw) {
      try {
        const parsed = JSON.parse(decodeURIComponent(clozeRaw))
        if (Array.isArray(parsed)) clozeKey = parsed.map((g) => (Array.isArray(g) ? g.map(String) : []))
      } catch {
        clozeKey = undefined
      }
    }

    // No page to store answers against (AI Edit change preview, dashboard
    // previews without context): render the question statically.
    if (!pageId) {
      return (
        <StaticQuestion
          type={type}
          minValue={minValue}
          maxValue={maxValue}
          expected={expected ?? plainExpected}
          clozeKey={clozeKey}
        >
          {children}
        </StaticQuestion>
      )
    }

    // Stroke anchor (rehypeHeadingSectionIds): a stable wrapper div, so
    // annotation SVGs portaled into it survive Question re-renders.
    const sectionId = (props['data-section-id'] ?? props['dataSectionId']) as string | undefined
    const dynamicHeight = (props['data-dynamic-height'] ?? props['dataDynamicHeight']) as string | undefined
    const line = toLine(props['data-source-line-start'] ?? props['dataSourceLineStart'])
    return (
      <>
      {onSourceRewrite && line && (
        <QuestionGizmo
          line={line}
          type={props['type']}
          feedback={feedbackRaw}
          attempts={attemptsRaw}
          hasId={id !== ''}
          clozeGapCount={clozeKey?.length}
          ignoreCase={ignoreCase}
          rewrite={onSourceRewrite}
        >
          {children}
        </QuestionGizmo>
      )}
      <div data-section-id={sectionId} data-dynamic-height={dynamicHeight}>
        <Question
          id={id}
          pageId={pageId}
          type={type}
          showFeedback={showFeedback}
          feedback={feedback}
          attempts={attempts}
          minValue={minValue}
          maxValue={maxValue}
          step={step}
          minLabel={minLabel}
          maxLabel={maxLabel}
          gateAt={gateAt}
          expected={expected ?? plainExpected}
          tolerance={tolerance}
          window={window_}
          points={points}
          ignoreCase={ignoreCase}
          ignoreWhitespace={ignoreWhitespace}
          clozeKey={clozeKey}
          sourceLineStart={(props['data-source-line-start'] ?? props['dataSourceLineStart']) as string | undefined}
          sourceLineEnd={(props['data-source-line-end'] ?? props['dataSourceLineEnd']) as string | undefined}
        >
          {children}
        </Question>
      </div>
      </>
    )
  }

  // QuizOptionComponent - wrapper that preserves props for parent Question to read
  // Note: uses "correct" instead of "is" because "is" is a reserved React attribute
  // `match` = the row's target in a type="match" question (lib/match-question.ts).
  function QuizOptionComponent({ children, correct, feedback, from, match }: React.HTMLAttributes<HTMLElement> & { correct?: string; feedback?: string; from?: string; match?: string }) {
    return (
      <Option correct={correct} feedback={feedback} from={from} match={match}>
        {children}
      </Option>
    )
  }

  // Anchor component - resolves relative file links to /api/files/{id} URLs
  function AnchorComponent({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & Record<string, unknown>) {
    const originalHref = (props['data-original-href'] as string) || (props['dataOriginalHref'] as string)

    if (originalHref) {
      // This is a relative file link — resolve via SkriptFiles.
      // S3 objects have Content-Disposition set at upload time, so direct URL works.
      const file = resolveFile(files, originalHref)
      if (file) {
        return (
          <a href={file.url} download={file.name} {...props}>
            {children}
          </a>
        )
      }
      // File not found in skript files — render as-is (broken link)
    }

    // Regular link — pass through
    return <a href={href} {...props}>{children}</a>
  }

  // <audio controls src="clip.mp3"> and <source src="clip.mp3"> — resolve a
  // bare filename to the file's current URL, like AnchorComponent does for
  // links. Absolute URLs pass through. A name that isn't in the skript files
  // is left as-is (the browser shows a broken player, not a crash).
  const resolveMediaSrc = (src: unknown): string | undefined => {
    if (typeof src !== 'string' || !src) return undefined
    if (/^(https?:)?\/\//.test(src) || src.startsWith('/') || src.startsWith('data:')) return src
    return resolveFile(files, src)?.url ?? src
  }
  function AudioComponent({ src, children, ...props }: React.AudioHTMLAttributes<HTMLAudioElement>) {
    return <audio src={resolveMediaSrc(src)} {...props}>{children}</audio>
  }
  function SourceComponent({ src, ...props }: React.SourceHTMLAttributes<HTMLSourceElement>) {
    return <source src={resolveMediaSrc(src)} {...props} />
  }

  // When custom block-level components (e.g. <ColorSliders />) appear on their
  // own line in markdown, rehype wraps them in <p>. HTML forbids <div> inside
  // <p>, causing hydration errors. When a <p> contains only a single custom
  // React component (no surrounding text), it's block-level — render as <div>.
  function ParagraphComponent({ children, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
    const childArray = Children.toArray(children)
    const hasBlockChild =
      childArray.length === 1 &&
      isValidElement(childArray[0]) &&
      typeof childArray[0].type === 'function'
    if (hasBlockChild) {
      return <div {...props}>{children}</div>
    }
    return <p {...props}>{children}</p>
  }

  return {
    // HTML element overrides
    p: ParagraphComponent,
    pre: PreComponent,
    code: (props: React.HTMLAttributes<HTMLElement>) => <CodeComponent {...props} isExam={isExam} />,
    img: ImgElementComponent,
    a: AnchorComponent,
    audio: AudioComponent,
    source: SourceComponent,
    blockquote: BlockquoteComponent,
    // GFM task lists: clickable, persisted per visitor (task-list-item.tsx).
    li: (props: React.LiHTMLAttributes<HTMLLIElement>) =>
      typeof props.className === 'string' && props.className.split(' ').includes('task-list-item')
        ? <TaskListItem {...props} pageId={pageId} />
        : <li {...props} />,
    h1: createHeading(1),
    h2: createHeading(2),
    h3: createHeading(3),
    h4: createHeading(4),
    h5: createHeading(5),
    h6: createHeading(6),

    // Custom elements from remark plugins (lowercase for HTML parsing)
    'code-editor': CodeEditorComponent,
    'tabs-container': TabsContainerComponent,
    'tab-item': TabItem,
    'youtube-embed': (props: React.HTMLAttributes<HTMLElement> & Record<string, unknown>) => (
      <PrintFallback label={(props['data-caption'] ?? props['dataCaption'] ?? 'Video') as string} href={youtubeUrl(props)} image={youtubeThumb(props)}><YoutubeEmbedComponent {...props} /></PrintFallback>
    ),
    'flag-icon': FlagIconComponent,
    'mermaid-diagram': (props: { 'data-definition'?: string }) => {
      const encoded = props['data-definition'] ?? ''
      return <MermaidDiagram definition={decodeHtmlEntities(encoded)} />
    },
    // ```plot fence. No decodeHtmlEntities here (unlike mermaid): parse5 has
    // already decoded the attribute, and a second pass would turn a literal
    // &lt; in a label into <.
    // <molecule smiles="CCO" name="Ethanol" /> — the drawing itself comes from
    // /api/render/molecule.svg, so openchemlib never enters a browser bundle.
    'molecule': (props: Record<string, unknown>) => {
      const num = (key: string): number | undefined => {
        const raw = props[key]
        const parsed = typeof raw === 'number' ? raw : parseInt(String(raw ?? ''), 10)
        return Number.isFinite(parsed) ? parsed : undefined
      }
      const align = props['align']
      return (
        <MoleculeDiagram
          smiles={(props['smiles'] as string) ?? ''}
          name={props['name'] as string | undefined}
          width={num('width')}
          height={num('height')}
          displayWidth={num('display-width') ?? num('displayWidth')}
          align={align === 'left' || align === 'right' ? align : 'center'}
          wrap={props['wrap'] === 'true' || props['wrap'] === ''}
          onLayoutChange={onMoleculeChange ? (smiles, md) => onMoleculeChange(smiles, md, toLine(props['data-source-line-start'] ?? props['dataSourceLineStart'])) : undefined}
        />
      )
    },
    'function-plot': (props: { 'data-spec'?: string; dataSpec?: string }) => (
      <FunctionPlot spec={props['data-spec'] ?? props.dataSpec ?? ''} />
    ),
    // ```vega-lite fence, or ```agate (inline JSON or `spec: file.vl.json`); vega loads
    // on demand in the component. parse5 already decoded the attributes. Relative
    // `data.url` entries resolve against the skript's csv/tsv/json files: an inline
    // spec gets the ones its text names, a spec file (fetched later) gets all of
    // them. URLs are cache-busted (cacheBustedUrl). O(files) per chart.
    'vega-lite-chart': (props: { 'data-spec'?: string; dataSpec?: string; 'data-src'?: string; dataSrc?: string }) => {
      const src = props['data-src'] ?? props.dataSrc
      if (!src) {
        const spec = props['data-spec'] ?? props.dataSpec ?? ''
        return <VegaLiteChart spec={spec} dataFiles={vegaDataFiles(files, spec)} />
      }
      const file = resolveFile(files, src) ?? resolveFile(files, src.split('/').pop() ?? src)
      return <VegaLiteChart spec="" srcUrl={file && cacheBustedUrl(file)} srcName={src} dataFiles={vegaDataFiles(files)} />
    },
    'tikz-figure': (props: { 'data-source'?: string; dataSource?: string }) => {
      const source = props['data-source'] ?? props.dataSource ?? ''
      if (tikzRender) return <TikzServerFigure source={source} render={tikzRender} />
      return <TikzFigureClient source={source} skriptId={skriptId} preambleUrl={resolveFile(files, TIKZ_PREAMBLE_FILE)?.url} />
    },
    'eduvideo': (props: React.HTMLAttributes<HTMLElement> & Record<string, unknown>) => (
      <PrintFallback label="Video"><MuxVideoComponent {...props} /></PrintFallback>
    ),
    // Legacy name of <eduvideo> (from when videos were hosted on Mux).
    'muxvideo': (props: React.HTMLAttributes<HTMLElement> & Record<string, unknown>) => (
      <PrintFallback label="Video"><MuxVideoComponent {...props} /></PrintFallback>
    ),
    'excalidraw-image': ExcalidrawImageComponent,
    'question': QuizQuestionComponent,
    // Table gizmo (editor preview only): edit cells in place, rows/columns,
    // merge/split, widths — see components/markdown/table-gizmo.tsx.
    ...(onSourceRewrite && getSource ? {
      'table': (props: React.HTMLAttributes<HTMLTableElement> & Record<string, unknown>) => {
        const line = toLine(props['data-source-line-start'] ?? props['dataSourceLineStart'])
        if (!line) return <table {...props} />
        return <TableGizmo {...props} line={line} rewrite={onSourceRewrite} getSource={getSource} />
      },
      'td': (props: React.HTMLAttributes<HTMLTableCellElement>) => <EditableCell tag="td" {...props} />,
      'th': (props: React.HTMLAttributes<HTMLTableCellElement>) => <EditableCell tag="th" {...props} />,
    } : {}),
    'quiz-option': QuizOptionComponent,
    'answer': QuizOptionComponent,
    'cloze-gap': ClozeGap,
    'survey': Survey,
    // <question-steps completed="keep|hide">: one question at a time. Editor flag:
    // onSourceRewrite is only passed by an editable preview.
    'question-steps': (props: Record<string, unknown>) => <QuestionSteps {...props} editor={!!onSourceRewrite} />,
    // <lock requires="a, slug/b" hint page> + <key id answer>: escape-room
    // unlocks (lock.tsx, logic in src/lib/locks.ts).
    'lock': (props: { children?: ReactNode; requires?: string; hint?: string; page?: string }) => (
      <Lock
        requires={props.requires}
        hint={props.hint}
        page={props.page}
        pageId={pageId}
        skriptId={skriptId}
        pageIds={lockPageIds}
        editor={!!onSourceRewrite}
      >
        {props.children}
      </Lock>
    ),
    'key': (props: { id?: string; answer?: string; placeholder?: string; label?: string }) => (
      <KeyInput
        id={props.id}
        answer={props.answer}
        placeholder={props.placeholder}
        label={props.label}
        pageId={pageId}
        editor={!!onSourceRewrite}
      />
    ),
    // <stickme> pins any wrapped content to the margin (general-purpose).
    // An optional id gives the resize width its own persistence slot. `width`
    // sets the pinned default width ("800px", "800", "50%"); a user's dragged
    // width (localStorage) still wins over it. class/style
    // are forwarded to the content wrapper (e.g. `style="background:white"` to
    // back a transparent Excalidraw SVG); the pipeline already parses style into
    // an object and allows class/style via the sanitize wildcard.
    'stickme': function StickMeTag(props: {
      children?: ReactNode
      id?: string
      width?: string
      className?: string
      style?: CSSProperties
    }) {
      return (
        <StickMe
          storageKey={props.id ? `stickme:${props.id}` : undefined}
          defaultWidth={props.width}
          className={props.className}
          style={props.style}
        >
          {props.children}
        </StickMe>
      )
    },
    // <next-stage> divides a document into sequential hand-in stages. On a real
    // (server-rendered, has-pageId) page it's split out before compile and
    // StageFlow renders the advance button instead; this visible divider only
    // shows in previews / non-staged renders so authors see the stage break.
    'next-stage': function NextStageMarker(props: { label?: string }) {
      return (
        <div className="my-8 flex flex-col items-center gap-1.5 border-t border-border pt-6" aria-hidden>
          <span className="inline-flex items-center gap-2 rounded-lg border border-dashed border-primary/50 bg-primary/5 px-4 py-2 text-sm font-medium text-foreground">
            {props.label || 'Next stage'} <span aria-hidden>→</span>
          </span>
          <span className="text-xs text-muted-foreground">
            Stage break — in the exam, students get this button to hand in this section and continue.
          </span>
        </div>
      )
    },
    // <excali> component - shorthand for excalidraw drawings
    // Usage: <excali src="my-drawing" /> (no .excalidraw extension needed)
    'excali': function ExcaliComponent(props: {
      src: string
      alt?: string
      width?: string
      align?: 'left' | 'center' | 'right'
      wrap?: boolean
      lightonly?: boolean
      nozoom?: boolean
      'print-width'?: string
      printWidth?: string
      'data-source-line-start'?: string | number
      'data-source-line-end'?: string | number
    }) {
      const { src, alt = '', width, align = 'center' } = props
      const printWidth = props['print-width'] ?? props.printWidth
      const lineStart = props['data-source-line-start']
      // Bare boolean attrs (`<excali wrap />`) parse as the empty string —
      // HTML boolean-attribute presence, but falsy in JS — so a plain
      // truthy check would treat every hand-written `wrap`/`lightonly` as off.
      const wrap = props.wrap !== undefined && props.wrap !== false && (props.wrap as unknown) !== 'false'
      const lightonly = props.lightonly !== undefined && props.lightonly !== false && (props.lightonly as unknown) !== 'false'
      const nozoom = props.nozoom !== undefined && props.nozoom !== false && (props.nozoom as unknown) !== 'false'
      // Ensure src has .excalidraw extension
      const filename = src.endsWith('.excalidraw') ? src : `${src}.excalidraw`

      return (
        <ExcalidrawImage
          src={filename}
          alt={alt}
          style={width ? { width } : undefined}
          align={align}
          wrap={wrap}
          lightonly={lightonly}
          nozoom={nozoom}
          files={files}
          onWidthChange={onImageWidthChange ? (markdown) => onImageWidthChange(filename, markdown, toLine(lineStart)) : undefined}
          onEdit={onExcalidrawEdit}
          printWidth={printWidth || undefined}
          sourceLineStart={lineStart != null ? String(lineStart) : undefined}
          sourceLineEnd={props['data-source-line-end'] != null ? String(props['data-source-line-end']) : undefined}
        />
      )
    },
    // <evidence-board>: Kara evidence of this skript. Portraits and audio are
    // resolved from every skript file named portrait-*.png or ending in .mp3/.wav.
    'evidence-board': (props: Record<string, unknown>) => {
      const assets: Record<string, string> = {}
      for (const f of Object.values(files?.files ?? {})) {
        if (!f.url) continue
        const portrait = f.name.match(/^portrait-(.+)\.png$/i)
        if (portrait) assets[`portrait:${portrait[1].toLowerCase()}`] = f.url
        else if (/\.(mp3|wav|ogg)$/i.test(f.name)) assets[f.name] = f.url
      }
      return (
        <EvidenceBoard
          skriptId={skriptId}
          title={typeof props.title === 'string' ? props.title : undefined}
          levels={typeof props.levels === 'string' ? props.levels : undefined}
          assets={assets}
          clues={karaClues ?? []}
        />
      )
    },
    // <kara-archive of="w5-l3">: the student's archived winning code of a Kara
    // level (archive: true); fallback = `fallback` attr or the children's text.
    'kara-archive': (props: Record<string, unknown>) => {
      const extractText = (node: unknown): string => {
        if (typeof node === 'string') return node
        if (Array.isArray(node)) return node.map(extractText).join('')
        if (node && typeof node === 'object' && 'props' in node) return extractText((node as { props?: { children?: unknown } }).props?.children)
        return ''
      }
      const str = (k: string) => (typeof props[k] === 'string' ? (props[k] as string) : undefined)
      const children = extractText(props.children)
      return (
        <KaraArchive
          skriptId={skriptId}
          of={str('of') ?? ''}
          title={str('title')}
          fallback={children.trim() ? children : str('fallback')}
        />
      )
    },
    // <theme-toggle>: the toolbar's light/dark button, inline in the text.
    // <page-nav>: prev/next page; data comes from the server renderer (none in previews).
    'page-nav': () => <PageNav prev={pageNav?.prev ?? null} next={pageNav?.next ?? null} />,
    'theme-toggle': () => <span className="not-prose inline-flex align-middle"><PublicThemeToggle /></span>,
    // <spacer> author-placed writing area. Attrs arrive kebab/camel (HAST) or
    // bare (raw HTML); accept all. onSpacerChange is passed by the client
    // renderer only, so gizmos render in the editor and never on public pages.
    'spacer': (props: Record<string, unknown>) => {
      const str = (...keys: string[]): string | undefined => {
        for (const k of keys) {
          const v = props[k]
          if (typeof v === 'string') return v
        }
        return undefined
      }
      const line = (...keys: string[]): string | undefined => {
        for (const k of keys) {
          const v = props[k]
          if (typeof v === 'string' || typeof v === 'number') return String(v)
        }
        return undefined
      }
      const id = str('id')
      // `height` is a known HTML property, so property-information delivers it as
      // a NUMBER; `pattern` is custom and stays a string. Accept both shapes.
      const rawHeight = props['height'] ?? props['data-height'] ?? props['dataHeight']
      const parsedHeight = typeof rawHeight === 'number' ? rawHeight : parseInt(String(rawHeight ?? ''), 10)
      const height = Number.isFinite(parsedHeight) ? parsedHeight : 200
      const rawPattern = str('pattern', 'data-pattern', 'dataPattern')
      const pattern: SpacerPattern =
        rawPattern === 'blank' || rawPattern === 'lines' || rawPattern === 'dots'
          ? rawPattern
          : 'checkered'
      return (
        <ContentSpacer
          id={id}
          height={height}
          pattern={pattern}
          printHeight={str('print-height', 'printHeight')}
          onChange={onSpacerChange}
          // Line numbers arrive as numbers (data-* with numeric values).
          sourceLineStart={line('data-source-line-start', 'dataSourceLineStart')}
          sourceLineEnd={line('data-source-line-end', 'dataSourceLineEnd')}
        />
      )
    },

    // <cta href="/auth/signup">Create free account</cta>
    // Label from children, or from `label` when self-closing. Attributes reach
    // us kebab-cased (HAST) or bare (raw HTML), so accept both spellings.
    'cta': (props: Record<string, unknown>) => {
      const str = (...keys: string[]): string | undefined => {
        for (const k of keys) {
          const v = props[k]
          if (typeof v === 'string' && v !== '') return v
        }
        return undefined
      }
      const variant = str('variant', 'data-variant', 'dataVariant')
      const size = str('size', 'data-size', 'dataSize')
      const align = str('align', 'data-align', 'dataAlign')
      const external = str('external', 'data-external', 'dataExternal')

      return (
        <CtaButton
          href={str('href', 'data-href', 'dataHref')}
          label={str('label', 'data-label', 'dataLabel')}
          variant={['default', 'secondary', 'outline', 'ghost'].includes(variant ?? '')
            ? (variant as CtaVariant)
            : undefined}
          size={['default', 'sm', 'lg'].includes(size ?? '') ? (size as CtaSize) : undefined}
          align={['left', 'center', 'right'].includes(align ?? '') ? (align as CtaAlign) : undefined}
          external={external === undefined ? undefined : external !== 'false'}
          font={str('font', 'data-font', 'dataFont')}
          weight={str('weight', 'data-weight', 'dataWeight')}
          fontSize={str('fontsize', 'fontSize', 'data-fontsize', 'dataFontsize')}
          note={str('note', 'data-note', 'dataNote')}
          noteHref={str('notehref', 'noteHref', 'data-notehref', 'dataNotehref')}
        >
          {props.children as React.ReactNode}
        </CtaButton>
      )
    },

    // <newsletter /> — sign-up for Eduskript product updates (guests: double
    // opt-in; teachers: one-click enable). Variant picked client-side from the
    // session, see newsletter-box.tsx. Old Brevo attrs (list-id) are ignored.
    'newsletter': (props: Record<string, unknown>) => {
      const str = (k: string): string | undefined =>
        typeof props[k] === 'string' && props[k] !== '' ? (props[k] as string) : undefined
      return (
        <NewsletterBox
          lang={str('lang') ?? pageLanguage}
          title={str('title')}
          description={str('description')}
          button={str('button')}
        />
      )
    },

    // <banner> — sticky announcement bar; children re-parsed as markdown.
    // Layout lives in globals.css (.es-banner). See page-banner.tsx.
    'banner': PageBanner,
    // <effect type="snow" /> — full-page weather/celebration canvas, portaled
    // to <body>. See page-effect.tsx and src/lib/page-effects.ts.
    'effect': (props: Record<string, unknown>) => {
      const str = (k: string) => (typeof props[k] === 'string' ? (props[k] as string) : undefined)
      return <PageEffect type={str('type')} intensity={str('intensity')} on={str('on')} until={str('until')} duration={str('duration')} />
    },
    // <helpvideo topic="create-skript">Wie erstelle ich ein neues Skript?</helpvideo>
    // Opens the docked help clip help-<topic>.mp4 (src/lib/help-videos/store.ts).
    'helpvideo': (props: { topic?: string; children?: ReactNode }) =>
      props.topic ? <HelpVideoLink topic={props.topic}>{props.children}</HelpVideoLink> : <>{props.children}</>,

    // <image> is an alias for <img> — both use the same handler
    'image': ImgElementComponent,

    // Organization components
    'ourteachers': function OurTeachersComponent(props: {
      roles?: ('owner' | 'admin' | 'member')[]
      limit?: number
      className?: string
    }) {
      return <OurTeachers orgSlug={organizationSlug} {...props} />
    },

    // Demo/marketing components
    'demoeditor': DemoEditor,

    // YouTube timestamp links. Attributes arrive as raw strings with lowercased
    // names (no MDX), so legacy JSX-style `time={135} videoId="..."` shows up as
    // time="{135}" / videoid. Strip braces; also accept "2:15" / "1:02:15".
    'yt': function YTComponent(props: { time?: string | number; videoid?: string; videoId?: string; label?: string }) {
      const raw = String(props.time ?? '0').replace(/^\{|\}$/g, '').trim()
      const time = raw.split(':').reduce((acc, part) => acc * 60 + (Number(part) || 0), 0)
      return <YT time={time} videoId={props.videoid ?? props.videoId ?? ''} label={props.label ?? ''} />
    },

    // Layout components
    'flex': Flex,
    'flex-item': FlexItem,

    // Full-width container - breaks out of #paper padding
    'fullwidth': Fullwidth,

    // PDF embed - resolves filename to URL and renders in an iframe
    'pdf': (props: { src?: string; height?: string }) => {
      return (
        <PdfEmbed
          src={props.src || ''}
          height={props.height}
          files={files}
        />
      )
    },

    // GeoGebra applet — embeds an online material by id (from a share link).
    // Attrs arrive kebab-case (raw HTML) or camelCase (HAST); accept both.
    'geogebra': (props: Record<string, unknown>) => {
      const str = (...keys: string[]): string | undefined => {
        for (const k of keys) {
          const v = props[k]
          if (typeof v === 'string') return v
        }
        return undefined
      }
      const toBool = (v?: string) => v === 'true' || v === ''
      return (
        <PrintFallback label="GeoGebra applet">
        <Geogebra
          materialId={str('material-id', 'materialId', 'data-material-id')}
          src={str('src', 'data-src')}
          height={str('height', 'data-height')}
          width={str('width', 'data-width')}
          showToolbar={toBool(str('show-toolbar', 'showToolbar'))}
          showAlgebraInput={toBool(str('show-algebra-input', 'showAlgebraInput'))}
          correctWhen={str('correct-when', 'correctWhen')}
          pageId={pageId}
          files={files}
        />
        </PrintFallback>
      )
    },

    // PhET simulation — iframe + CC BY attribution. See phet-sim.tsx.
    'phet': (props: Record<string, unknown>) => {
      const str = (k: string): string | undefined =>
        typeof props[k] === 'string' ? (props[k] as string) : undefined
      return (
        <PrintFallback label={`Simulation${str('title') ? `: ${str('title')}` : ''}`}>
          <PhetSim sim={str('sim')} locale={str('locale')} height={str('height')} title={str('title')} />
        </PrintFallback>
      )
    },

    // Public price table (live plans). See pricing-table.tsx.
    // <importer>: link-button to /import (no upload here, see importer-button.tsx).
    'importer': (props: Record<string, unknown>) => {
      const str = (k: string): string | undefined =>
        typeof props[k] === 'string' ? (props[k] as string) : undefined
      return <ImporterButton lang={str('lang')} label={str('label')} sub={str('sub')} />
    },

    'pricing': (props: Record<string, unknown>) => {
      const str = (k: string): string | undefined =>
        typeof props[k] === 'string' ? (props[k] as string) : undefined
      return <PricingTable lang={str('lang')} />
    },

    // <assess>: the answer to its h2 section (strokes / photo), optional AI
    // feedback with `ai`, gradable with `points` (scoring/components.ts).
    // <ai-feedback …> is the alias of <assess ai …>. See ai-feedback.tsx.
    'assess': (props: Record<string, unknown>) => {
      const v = props.ai
      return renderAssess(props, v !== undefined && v !== null && v !== false && v !== 'false')
    },
    'ai-feedback': (props: Record<string, unknown>) => renderAssess(props, true),

    // Server-side TCP-connect "ping" terminal (not ICMP). host is author-set.
    'ping': (props: Record<string, unknown>) => {
      const str = (...keys: string[]): string | undefined => {
        for (const k of keys) {
          const v = props[k]
          if (typeof v === 'string') return v
        }
        return undefined
      }
      return <PingTerminal host={str('host')} count={str('count')} os={str('os')} />
    },

    // Live login-code display for an inbound-email hook (CloudMailin → codes).
    // host is author-set via the hook token. See login-codes.tsx.
    'login-codes': (props: Record<string, unknown>) => {
      const str = (k: string): string | undefined =>
        typeof props[k] === 'string' ? (props[k] as string) : undefined
      return <LoginCodes hook={str('hook')} interval={str('interval')} />
    },

    // Audience gate: <onlyfor auth|anon|students|class="3a">…children…</onlyfor>.
    // ownerPageSlug scopes students/class to the page owner. See only-for.tsx.
    'onlyfor': (props: Record<string, unknown>) => {
      // print / screen: media, not audience. CSS shows them per view (globals.css).
      const flag = (k: string) => props[k] !== undefined && props[k] !== false && props[k] !== 'false'
      // onTagAttributeChange is only passed by the editor preview.
      if (flag('print')) return <MediaOnly media="print" editor={!!onTagAttributeChange}>{props.children as React.ReactNode}</MediaOnly>
      if (flag('screen')) return <MediaOnly media="screen">{props.children as React.ReactNode}</MediaOnly>
      return <OnlyFor {...props} ownerPageSlug={ownerPageSlug} />
    },

    // <solution hidden>: reference solution for <ai-feedback> only. Its
    // children are dropped HERE, on the server, so they are not in the HTML or
    // the RSC payload. Not a secret though: the raw page markdown also reaches
    // the client (AnnotationWrapper's `content` prop). Editors see a marker.
    //
    // <solution teacher>: authors only. Public renders get it stripped
    // (lib/teacher-content.ts) down to a data-teacher-slot placeholder that
    // TeacherSolutionSlot fills for authors; the editor preview has the body.
    'solution': (props: Record<string, unknown>) => {
      const title = typeof props.title === 'string' ? props.title : undefined
      if (props.hidden != null && props.hidden !== false) {
        return onTagAttributeChange ? <HiddenSolutionMarker title={title} /> : null
      }
      const slot = teacherSlot(props)
      if (slot != null) return <TeacherSolutionSlot slot={slot} pageId={pageId} />
      const teacher = props.teacher != null && props.teacher !== false && props.teacher !== 'false'
      const solutionId = (props['data-solution-id'] ?? props['dataSolutionId']) as string | undefined
      return (
        <Solution title={title} pageId={pageId} teacher={teacher} solutionId={solutionId}>
          {props.children as React.ReactNode}
        </Solution>
      )
    },

    // The editor flag: onTagAttributeChange is only passed by the editor preview.
    'pagebreak': (props: Record<string, unknown>) => {
      const line = props['data-source-line-start'] ?? props['dataSourceLineStart']
      return <PageBreak editor={!!onTagAttributeChange} line={line != null ? String(line) : undefined} />
    },
    // Inline fill-in line; width in cm/mm/px like spacer print-height.
    // Fill-in line. `width`: length of the line in cm on paper (default 4cm).
    // Plain <blank> is an inline-block, for blanks inside running text.
    // With `label` ("Name:") it is a form field: label + line kept together,
    // and a paragraph holding such fields becomes one flex row
    // (globals.css .blank-field), where the lines shrink proportionally
    // instead of wrapping when the row is wider than the column (larger
    // font, narrower screen). Fields never wrap; the line has a 1.5em minimum.
    //
    // answer="…" (authors only, lib/teacher-content.ts): written into the
    // line in pen colour by BlankLine.
    'blank': (props: Record<string, unknown>) => {
      const px = parsePrintLength(props.width as string | undefined) ?? parsePrintLength('4cm')!
      const label = typeof props.label === 'string' ? props.label : undefined
      const slot = teacherSlot(props) ?? undefined
      // Editor preview: the answer arrives as a <blank-answer> child (rehypeQuizFeedback).
      const children = Children.toArray(props.children as React.ReactNode)
      const line = slot != null || children.length > 0
        ? <BlankLine width={px} slot={slot} pageId={pageId}>{children.length > 0 ? children : undefined}</BlankLine>
        : <span aria-hidden="true" className="blank-line" style={{ width: px }}>{'\u00a0'}</span>
      if (!label) return line
      return (
        <span className="blank-field">
          <span className="whitespace-nowrap">{label}</span>
          {line}
        </span>
      )
    },

    // Parsed answer="…" of a <blank> (rehypeQuizFeedback); rendered by the blank above.
    'blank-answer': ({ children }: { children?: React.ReactNode }) => <>{children}</>,

    'sensor-lab': (props: Record<string, unknown>) => (
      <SensorLab sensors={typeof props.sensors === 'string' ? props.sensors : undefined} />
    ),

    'leaderboard': (props: Record<string, unknown>) => {
      const line = Number(props['data-source-line-start'] ?? props['dataSourceLineStart'])
      const source = props.source as string | undefined
      return (
        <>
          <Leaderboard
            source={source}
            value={props.value as string | undefined}
            limit={props.limit as string | undefined}
            pageId={pageId}
          />
          {onTagAttributeChange && line > 0 && (
            <ShareListOptions value={source} onChange={(v) => onTagAttributeChange('leaderboard', line, 'source', v)} />
          )}
        </>
      )
    },

    // User-created plugins (sandboxed iframes)
    // Inner text content is passed as config.content to the plugin
    'plugin': (props: Record<string, unknown>) => {
      // Extract text content from children
      const extractText = (node: unknown): string => {
        if (typeof node === 'string') return node
        if (Array.isArray(node)) return node.map(extractText).join('')
        if (node && typeof node === 'object' && 'props' in node) {
          const el = node as { props?: { children?: unknown } }
          return extractText(el.props?.children)
        }
        return ''
      }
      const innerContent = extractText(props.children).trim()

      const configProps = Object.fromEntries(
        Object.entries(props).filter(([k]) => !['src', 'id', 'height', 'children', 'data-source-line-start', 'data-source-line-end', 'dataSourceLineStart', 'dataSourceLineEnd'].includes(k))
      )
      if (innerContent) {
        configProps.content = innerContent
      }

      const line = Number(props['data-source-line-start'] ?? props['dataSourceLineStart'])
      return (
        <PrintFallback label="Interactive exercise">
        <PluginContainer
          onShareChange={onTagAttributeChange && line > 0
            ? (v: string | null) => onTagAttributeChange('plugin', line, 'share', v)
            : undefined}
          src={String(props.src || '')}
          id={props.id as string}
          height={props.height as string}
          pageId={pageId}
          files={getPluginFiles()}
          {...configProps}
        />
        </PrintFallback>
      )
    },
  }
}
