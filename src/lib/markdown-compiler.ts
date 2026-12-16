/**
 * Safe Markdown Compiler
 *
 * Unified remark/rehype pipeline for rendering markdown to React.
 * This replaces MDX to eliminate JavaScript execution vulnerabilities.
 *
 * Key differences from MDX:
 * - No {expressions} - content is data, not code
 * - No imports/exports
 * - Uses rehype-sanitize to block XSS vectors
 * - Custom components via HTML element mapping (lowercase tags)
 */

import { find, svg } from 'property-information'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import rehypeReact from 'rehype-react'
import * as jsxRuntime from 'react/jsx-runtime'

// JSX runtime for rehype-react (required in production mode)
const production = {
  Fragment: jsxRuntime.Fragment,
  jsx: jsxRuntime.jsx,
  jsxs: jsxRuntime.jsxs,
}
import type { ComponentType, ReactNode } from 'react'
import type { PluggableList } from 'unified'
import rehypeKatex from 'rehype-katex'
import 'katex/contrib/mhchem' // registers \ce{} / \pu{} macros on the shared KaTeX instance
import rehypeSlug from 'rehype-slug'
import { remarkPlugins } from './markdown-plugins'
import { repairFileRefs } from './file-ref-repair'
import { rehypeSourceLine, rehypeMathBlockWrapper } from './rehype-plugins/source-line'
import { rehypeColorTitle } from './rehype-plugins/color-title'
import { rehypeHeadingSectionIds } from './rehype-plugins/heading-section-ids'
import { rehypeMarkdownChildren, rehypeCaptureRawRanges, rehypeMarkRawText } from './rehype-plugins/markdown-children'
import { rehypeQuizFeedback } from './rehype-plugins/quiz-feedback'
import { rehypeQuestionSteps } from './rehype-plugins/question-steps'
import { rehypeLockPage } from './rehype-plugins/lock-page'
import { rehypeClozeGaps } from './rehype-plugins/cloze-gaps'
import { expandClozeGaps, separateClozeClose } from './cloze-question'
import { rehypeAllowPluginAttrs } from './rehype-plugins/plugin-attrs'
import { rehypeColorClasses } from './rehype-plugins/color-classes'
import { rehypeMathHtml } from './rehype-plugins/math-html'
import { MathHtml } from '@/components/markdown/math-html'
import { rehypeExternalLinks } from './rehype-plugins/external-links'
import { rehypeStablePageLinks } from './rehype-plugins/stable-page-links'
import { rehypeAlignTags } from './rehype-plugins/align-tags'
import { rehypeSandboxIframes } from './rehype-plugins/sandbox-iframes'
import { rehypeUnwrapBlockTags } from './rehype-plugins/unwrap-block-tags'
import { stripSlideDirectives } from './markdown-slides'
import type { ResolvedPage } from './page-stable-link'

// Re-export remarkPlugins for backward compatibility
export { remarkPlugins }

/**
 * Rehype plugins - transform HTML AST (applied after sanitization)
 */
// NOTE: rehypeSourceLine is intentionally NOT in this shared array — it needs
// the per-document lineMap from preprocessing, so compileMarkdown adds it
// explicitly (with the map) after this list.
export const rehypePlugins: PluggableList = [
  rehypeSlug,
  // Must run BEFORE rehypeKatex: preserves block-math source positions in a
  // wrapper div for the editor↔preview cursor sync (see source-line.ts).
  // Also before rehypeHeadingSectionIds, which anchors that wrapper (KaTeX
  // replaces the <pre> inside, so an id on the <pre> would be lost).
  rehypeMathBlockWrapper,
  rehypeHeadingSectionIds,
  rehypeColorTitle,
  rehypeKatex,
  // Must run AFTER rehypeKatex so it can rewrite the spans KaTeX emits for
  // \textcolor{NAME}{…} into themed class names.
  rehypeColorClasses,
]

/**
 * Attribute allowlists of SVG elements, written as in the HTML source
 * (`stroke-width`, `xlink:href`). hast stores these as camelCase properties
 * (`strokeWidth`, `strokeDashArray`, `xLinkHref`; mapping from
 * property-information, the table hast itself uses), and rehype-sanitize
 * compares property names, so the hyphenated form alone let `stroke-width`, `text-anchor`, `font-size`
 * etc. be dropped silently from inline SVG. withSvgPropertyNames adds the
 * property name next to each such attribute.
 */
const SVG_ATTRIBUTES: Record<string, string[]> = {
  // SVG container attributes
  'svg': ['viewBox', 'width', 'height', 'xmlns', 'preserveAspectRatio', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'transform'],
  // SVG shape attributes (shared)
  'circle': ['cx', 'cy', 'r', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'opacity', 'transform'],
  'ellipse': ['cx', 'cy', 'rx', 'ry', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'opacity', 'transform'],
  'rect': ['x', 'y', 'width', 'height', 'rx', 'ry', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'transform'],
  'line': ['x1', 'y1', 'x2', 'y2', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'opacity', 'transform'],
  'polyline': ['points', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'transform'],
  'polygon': ['points', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'transform'],
  'path': ['d', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'transform', 'fill-rule', 'clip-rule'],
  'g': ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'transform', 'clip-path', 'mask'],
  'defs': [],
  'symbol': ['id', 'viewBox', 'preserveAspectRatio'],
  'use': ['href', 'xlink:href', 'x', 'y', 'width', 'height', 'fill', 'stroke', 'transform'],
  // SVG text
  'text': ['x', 'y', 'dx', 'dy', 'text-anchor', 'dominant-baseline', 'font-family', 'font-size', 'font-weight', 'fill', 'stroke', 'opacity', 'transform'],
  'tspan': ['x', 'y', 'dx', 'dy', 'fill', 'stroke', 'font-size', 'font-weight'],
  'textPath': ['href', 'xlink:href', 'startOffset', 'method', 'spacing'],
  // SVG animation attributes
  'animate': ['attributeName', 'values', 'from', 'to', 'by', 'dur', 'begin', 'end', 'repeatCount', 'repeatDur', 'fill', 'calcMode', 'keyTimes', 'keySplines', 'additive', 'accumulate'],
  'animateTransform': ['attributeName', 'type', 'values', 'from', 'to', 'by', 'dur', 'begin', 'end', 'repeatCount', 'repeatDur', 'fill', 'calcMode', 'keyTimes', 'keySplines', 'additive', 'accumulate'],
  'animateMotion': ['path', 'dur', 'begin', 'end', 'repeatCount', 'repeatDur', 'fill', 'calcMode', 'keyTimes', 'keySplines', 'keyPoints', 'rotate'],
  'set': ['attributeName', 'to', 'begin', 'dur', 'end', 'fill'],
  'mpath': ['href', 'xlink:href'],
  // SVG gradients
  'linearGradient': ['id', 'x1', 'y1', 'x2', 'y2', 'gradientUnits', 'gradientTransform', 'spreadMethod'],
  'radialGradient': ['id', 'cx', 'cy', 'r', 'fx', 'fy', 'gradientUnits', 'gradientTransform', 'spreadMethod'],
  'stop': ['offset', 'stop-color', 'stop-opacity'],
  // SVG filters
  'filter': ['id', 'x', 'y', 'width', 'height', 'filterUnits', 'primitiveUnits'],
  'feGaussianBlur': ['in', 'stdDeviation', 'result'],
  'feOffset': ['in', 'dx', 'dy', 'result'],
  'feBlend': ['in', 'in2', 'mode', 'result'],
  'feFlood': ['flood-color', 'flood-opacity', 'result'],
  'feComposite': ['in', 'in2', 'operator', 'k1', 'k2', 'k3', 'k4', 'result'],
  'feMerge': ['result'],
  'feMergeNode': ['in'],
  'feColorMatrix': ['in', 'type', 'values', 'result'],
  'feDropShadow': ['dx', 'dy', 'stdDeviation', 'flood-color', 'flood-opacity'],
  // SVG clipping and masking
  'clipPath': ['id', 'clipPathUnits'],
  'mask': ['id', 'x', 'y', 'width', 'height', 'maskUnits', 'maskContentUnits'],
  'pattern': ['id', 'x', 'y', 'width', 'height', 'patternUnits', 'patternContentUnits', 'patternTransform', 'viewBox'],
  // SVG markers
  'marker': ['id', 'viewBox', 'refX', 'refY', 'markerWidth', 'markerHeight', 'orient', 'markerUnits'],
}

/** hast property name of an SVG attribute (`stroke-dasharray` → `strokeDashArray`, `xlink:href` → `xLinkHref`). */
function svgPropertyName(attr: string): string {
  return find(svg, attr).property
}

function withSvgPropertyNames(attrs: Record<string, string[]>): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(attrs).map(([tag, list]) => [tag, [...new Set([...list, ...list.map(svgPropertyName)])]]),
  )
}

/**
 * Sanitization schema - allowlist of safe elements and attributes.
 * Blocks XSS vectors like <script>, onclick, javascript: URLs, etc.
 */
export const sanitizeSchema = {
  ...defaultSchema,
  // defaultSchema.clobberPrefix is 'user-content-' and clobber includes 'id'.
  // remark-rehype ALREADY prefixes footnote ids/hrefs with 'user-content-'
  // (matching pairs like id="user-content-fn-x" ↔ href="#user-content-fn-x").
  // Sanitize then re-prefixes only the `id` (not the href fragment), producing
  // id="user-content-user-content-fn-x" — so footnote anchor + backref links
  // jump nowhere. Empty prefix stops the double-prefix; the ids remain
  // namespaced because remark-rehype already added the prefix. See the test in
  // git history / docs/internals/06-markdown-pipeline.md.
  clobberPrefix: '',
  tagNames: [
    ...(defaultSchema.tagNames || []),
    // Custom components (lowercase HTML elements)
    'code-editor',
    'tabs-container',
    'tab-item',
    'youtube-embed',
    'flag-icon', // :flag-ch: / :flag-en-gb: / :flag-de-ch: inline icon (remarkFlagIcon)
    'eduvideo', // Uploaded video with playback options (mux-video.tsx)
    'muxvideo', // Legacy name of <eduvideo>, kept so existing pages render
    'excalidraw-image',
    'question',
    'question-prompt', // Inserted by rehypeMarkdownChildren around a question's re-parsed prompt text
    'quiz-option',
    'answer',
    'answer-feedback', // Parsed feedback="…" markdown, inserted by rehypeQuizFeedback
    'cloze-gap', // Gap of a type="cloze" question, inserted by rehypeClozeGaps
    'survey', // <Survey> region marker — wraps <Question>s for anonymous-submission flow
    'question-steps', // <question-steps completed="keep|hide">: one question at a time (question-steps.tsx)
    'question-step', // One step of a <question-steps>, inserted by rehypeQuestionSteps
    'lock', // <lock requires="a, page/b" hint page>: hidden until the puzzles are solved (lock.tsx)
    'key', // <key id answer="…">: code-word input, a puzzle for <lock> (lock.tsx)
    'mermaid-diagram',
    'function-plot', // ```plot fence; body rides in data-spec
    'tikz-figure', // ```tikz fence; body rides in data-source
    'vega-lite-chart', // ```vega-lite / ```agate fence; JSON in data-spec or spec file name in data-src (vega-lite-chart.tsx)
    'molecule', // SMILES structural formula, rendered by /api/render/molecule.svg
    'audio', // <audio controls src="clip.mp3">; src resolved by filename in markdown-components AudioComponent
    'source', // <source src="clip.mp3"> inside <audio>; src resolved the same way
    'stickme',
    'demoeditor',
    'ourteachers',
    'yt',
    'mark',  // <mark> for text highlighting showcase
    'u',     // <u> for underlined text (not in defaultSchema)
    'nobr',  // <nobr> non-standard but widely supported; prevents line breaks
    'image', // Alias for <img> — passes through sanitizer, mapped to img handler
    'excali', // <excali> shorthand for excalidraw drawings
    'spacer', // <spacer> author-placed writing area (blank/checkered/lines/dots)
    'solution', // <solution title> collapsed online, moved to the end in the print view
    'pagebreak', // <pagebreak /> new printed page, invisible online
    'blank', // <blank width="5cm" /> inline fill-in line (worksheets: Name, Datum)
    'blank-answer', // Parsed answer="…" markdown of a <blank>, inserted by rehypeQuizFeedback (authors only, lib/teacher-content.ts)
    'evidence-board', // <evidence-board> Kara evidence collected in this skript
    'kara-archive', // <kara-archive of="level"> student's archived winning Kara code (kara-archive.tsx)
    'theme-toggle', // <theme-toggle> inline light/dark switch (same button as the page toolbar)
    'page-nav', // <page-nav> previous/next page of the skript
    'flex', // <flex> layout container
    'flex-item', // <flex-item> child of flex
    'fullwidth', // Breaks out of #paper padding for edge-to-edge content
    'pdf', // PDF embed using browser's native PDF viewer
    'geogebra', // Interactive GeoGebra applet (deployggb.js) by material id
    'phet', // PhET simulation iframe by sim slug (phet-sim.tsx)
    'importer', // Link-button to /import with the supported formats (importer-button.tsx)
    'pricing', // Public price table, live plans from /api/plans (pricing-table.tsx)
    'ping', // Server-side TCP-connect "ping" terminal (not ICMP)
    'leaderboard', // List fed by plugins with share="…", see src/lib/plugin-share.ts
    'sensor-lab', // Phone sensors via QR code → live charts + CSV (sensor-lab.tsx)
    'ai-feedback', // Alias of <assess ai>: AI feedback on annotation strokes / pasted screenshots
    'assess', // Section answer (strokes/photo), optional AI feedback (ai), gradable (points)
    'login-codes', // Live login-code display for an inbound-email hook (CloudMailin)
    'onlyfor', // Audience gate (auth/anon/students/class) — wraps children
    'cta', // Call-to-action button link, styled with the app's button variants
    'helpvideo', // "How do I …?" link opening a docked help clip (help-video-link.tsx)
    'newsletter', // Product-update sign-up box (newsletter-box.tsx)
    'banner', // Sticky announcement bar at the top edge of the page (per page, not site-wide)
    'effect', // Full-page snow/rain/confetti canvas (page-effect.tsx)
    'plugin', // User-created plugins rendered in sandboxed iframes
    'iframe', // Raw embeds (geotraceroute, etc.) — sandbox forced post-sanitize by rehypeSandboxIframes
    'style', // <style> blocks for scoped CSS in markdown
    // Column widths of HTML tables (<colgroup><col style="width: 30%">), written
    // by the editor's table gizmo (lib/table-source.ts). span/style are allowed on '*'.
    'colgroup', 'col',
    // SVG elements
    'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc',
    'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'path',
    'text', 'tspan', 'textPath',
    // SVG animation elements
    'animate', 'animateTransform', 'animateMotion', 'set', 'mpath',
    // SVG gradients and filters
    'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'pattern',
    'filter', 'feGaussianBlur', 'feOffset', 'feBlend', 'feFlood', 'feComposite',
    'feMerge', 'feMergeNode', 'feColorMatrix', 'feDropShadow',
    // SVG markers
    'marker',
    // foreignObject for embedding HTML in SVG
    'foreignObject',
  ],
  attributes: {
    ...defaultSchema.attributes,
    // Allow className and style on all elements
    '*': [...(defaultSchema.attributes?.['*'] || []), 'className', 'style'],
    // Custom component attributes (camelCase for HAST, kebab-case for raw HTML)
    'code-editor': ['dataLanguage', 'dataCode', 'dataFiles', 'dataId', 'dataDb', 'dataSchemaImage', 'dataSingle', 'dataShowCanvas', 'dataSolution', 'dataExam', 'dataCheckCode', 'dataCheckStages', 'dataCheckPoints', 'dataMaxChecks', 'dataAssets', 'dataAllowUpload', 'dataAccept', 'dataHeight', 'dataOutputOnly', 'dataKaraWorld', 'dataKaraTile', 'dataKaraCodeWidth', 'dataToolbox', 'dataLocked', 'data-language', 'data-code', 'data-files', 'data-id', 'data-db', 'data-schema-image', 'data-single', 'data-show-canvas', 'data-solution', 'data-exam', 'data-check-code', 'data-check-stages', 'data-check-points', 'data-max-checks', 'data-assets', 'data-allow-upload', 'data-accept', 'data-height', 'data-output-only', 'data-kara-world', 'data-kara-tile', 'data-kara-code-width', 'data-toolbox', 'data-locked'],
    'tabs-container': ['dataItems', 'data-items'],
    'youtube-embed': ['dataId', 'dataPlaylist', 'dataStartTime', 'dataEndTime', 'dataCaption', 'dataThumbnail', 'dataPin', 'dataWidth', 'dataAlign', 'dataWrap', 'data-id', 'data-playlist', 'data-start-time', 'data-end-time', 'data-caption', 'data-thumbnail', 'data-pin', 'data-width', 'data-align', 'data-wrap'],
    'flag-icon': ['dataCode', 'data-code'],
    'mermaid-diagram': ['dataDefinition', 'data-definition'],
    'function-plot': ['dataSpec', 'data-spec'],
    'tikz-figure': ['dataSource', 'data-source'],
    'vega-lite-chart': ['dataSpec', 'data-spec', 'dataSrc', 'data-src'],
    'molecule': ['smiles', 'name', 'width', 'height', 'display-width', 'displayWidth', 'align', 'wrap'],
    // autoplay/loop are known HTML media properties, so property-information
    // hands them over camelCased (autoPlay) and as booleans — allow both
    // spellings (cf. the bool() reader in markdown-components.tsx).
    'eduvideo': ['src', 'alt', 'poster', 'pin', 'gif', 'autoplay', 'autoPlay', 'loop', 'width', 'align', 'wrap'],
    'muxvideo': ['src', 'alt', 'poster', 'pin', 'gif', 'autoplay', 'autoPlay', 'loop', 'width', 'align', 'wrap'],
    'excalidraw-image': ['src', 'alt', 'dataAlign', 'dataWrap', 'data-align', 'data-wrap', 'print-width', 'printWidth'],
    // <excali> component - shorthand for excalidraw (src without .excalidraw extension)
    'excali': ['src', 'alt', 'width', 'align', 'wrap', 'lightonly', 'print-width', 'printWidth'],
    // <spacer> writing area. id keys the round-trip find/replace on edit.
    'spacer': ['id', 'height', 'pattern', 'printHeight', 'print-height'],
    // teacher: authors only; dataTeacherSlot: placeholder left by stripTeacherContent (lib/teacher-content.ts)
    'solution': ['title', 'hidden', 'teacher', 'dataTeacherSlot', 'data-teacher-slot'],
    'blank': ['width', 'label', 'answer', 'dataTeacherSlot', 'data-teacher-slot'],
    'evidence-board': ['title', 'levels'],
    'kara-archive': ['of', 'title', 'fallback'],
    // <image> component attributes (src, alt, width, align, wrap, invert, saturate)
    'image': ['src', 'alt', 'width', 'align', 'wrap', 'invert', 'saturate'],
    // Plugin: intrinsic attrs the React PluginContainer reads as named props.
    // Per-document custom config attrs (font, mod, …) are added on the fly by
    // rehypeAllowPluginAttrs before sanitize — see rehype-plugins/plugin-attrs.ts.
    'plugin': ['src', 'id', 'height', 'width'],
    // iframe: 'sandbox' is intentionally omitted — rehypeSandboxIframes forces
    // a safe value after sanitize so authors can't weaken it.
    'iframe': ['src', 'width', 'height', 'title', 'loading', 'allowfullscreen', 'frameborder', 'className', 'style'],
    'audio': ['src', 'controls', 'preload', 'loop', 'muted', 'className', 'style'],
    'source': ['src', 'type'],
    'pdf': ['src', 'height'],
    // GeoGebra applet. material-id (online) is the primary source; src is
    // reserved for a future uploaded .ggb. Both kebab + camel for HAST/raw-HTML.
    'geogebra': ['material-id', 'materialId', 'src', 'height', 'width', 'show-toolbar', 'showToolbar', 'show-algebra-input', 'showAlgebraInput', 'correct-when', 'correctWhen'],
    // PhET sim: slug + locale are validated in src/lib/phet.ts before the URL is built.
    'phet': ['sim', 'locale', 'height', 'title'],
    'pricing': ['lang'],
    'importer': ['lang', 'label', 'sub'],
    'newsletter': ['lang', 'title', 'description', 'button'],
    'cta': ['href', 'label', 'variant', 'size', 'align', 'external', 'font', 'weight', 'fontsize', 'fontSize', 'note', 'notehref', 'noteHref'],
    // id keys the per-browser dismiss state; dismissible="false" hides the X;
    // color/text are CSS colors for background/foreground.
    'banner': ['id', 'dismissible', 'color', 'text'],
    'effect': ['type', 'intensity', 'on', 'until', 'duration'],
    'helpvideo': ['topic'],
    'ping': ['host', 'count', 'os'],
    'leaderboard': ['source', 'value', 'limit'],
    'sensor-lab': ['sensors'],
    // AI feedback on student work. prompt is the teacher's grading instruction;
    // the server re-reads it from page content, the attr here is authoring UX.
    'ai-feedback': ['id', 'prompt', 'label', 'attempts'],
    // <assess>: same, plus the bare `ai` switch. points/solution are read from
    // the page source server-side (feedback-context.ts, scoring/components.ts).
    'assess': ['id', 'prompt', 'label', 'ai', 'attempts'],
    'login-codes': ['hook', 'interval'],
    // class="3a" arrives as className (allowed on *); these are the rest.
    'onlyfor': ['auth', 'anon', 'students', 'prompt', 'class', 'print', 'screen'],
    'question': ['id', 'type', 'showfeedback', 'feedback', 'attempts', 'expected', 'tolerance', 'window', 'minvalue', 'maxvalue', 'step', 'minlabel', 'maxlabel', 'gateat', 'gate-at', 'dataGateAt', 'data-gate-at', 'points', 'data-expected', 'dataExpected', 'ignore-case', 'ignorecase', 'ignore-whitespace', 'ignorewhitespace', 'data-cloze', 'dataCloze'],
    'cloze-gap': ['data-gap', 'dataGap'],
    'quiz-option': ['correct', 'is', 'feedback'],
    'question-steps': ['completed', 'dataMissingIds', 'data-missing-ids'],
    'question-step': ['dataTrailing', 'data-trailing'],
    'lock': ['requires', 'hint', 'page'],
    'key': ['id', 'answer', 'placeholder', 'label'],
    'answer': ['correct', 'is', 'feedback', 'from', 'match'],
    'yt': ['time', 'videoid', 'label'],
    'stickme': ['id', 'width'],
    'next-stage': ['label', 'title', 'confirm', 'cancel'],
    'ourteachers': ['roles', 'limit', 'className'],
    'flex': ['gap', 'wrap', 'direction', 'justify', 'align', 'className'],
    'flex-item': ['width', 'grow', 'className'],
    // Extended img attributes — bare names (user-facing) and data- variants (pipeline/compat)
    'img': [
      ...(defaultSchema.attributes?.['img'] || []),
      'align', 'wrap', 'invert', 'saturate', 'inline',
      // Print-only width (print preview layout editing, src/lib/print/print-edits.ts)
      'print-width', 'printWidth', 'dataPrintWidth', 'data-print-width',
      'dataOriginalSrc', 'data-original-src',
      'dataAlign', 'data-align',
      'dataWrap', 'data-wrap',
      'dataInline', 'data-inline',
      'dataInvert', 'data-invert',
      'dataSaturate', 'data-saturate',
      'dataExcalidraw', 'data-excalidraw',
      'dataSourceLineStart', 'data-source-line-start',
      'dataSourceLineEnd', 'data-source-line-end',
    ],
    // Blockquote attributes for callouts
    'blockquote': [
      ...(defaultSchema.attributes?.['blockquote'] || []),
      'dataSectionId', 'data-section-id',
    ],
    // Heading attributes
    'h1': ['id', 'dataSectionId', 'data-section-id', 'dataHeadingText', 'data-heading-text'],
    'h2': ['id', 'dataSectionId', 'data-section-id', 'dataHeadingText', 'data-heading-text'],
    'h3': ['id', 'dataSectionId', 'data-section-id', 'dataHeadingText', 'data-heading-text'],
    'h4': ['id', 'dataSectionId', 'data-section-id', 'dataHeadingText', 'data-heading-text'],
    'h5': ['id', 'dataSectionId', 'data-section-id', 'dataHeadingText', 'data-heading-text'],
    'h6': ['id', 'dataSectionId', 'data-section-id', 'dataHeadingText', 'data-heading-text'],
    // Mark attributes (text highlighting)
    'mark': ['className'],
    // Code attributes
    'code': ['className', 'dataCopy', 'data-copy', 'dataFilename', 'data-filename', 'dataLang', 'data-lang', 'dataAdd', 'data-add', 'dataDel', 'data-del', 'dataHighlight', 'data-highlight', 'dataFocus', 'data-focus', 'dataTint', 'data-tint'],
    'pre': ['className'],
    // Span for KaTeX
    'span': ['className', 'style'],
    // Links
    'a': ['href', 'title', 'className', 'dataOriginalHref', 'data-original-href', 'download', 'target', 'rel'],
    // SVG elements: see SVG_ATTRIBUTES below (hyphenated names + their hast camelCase).
    ...withSvgPropertyNames(SVG_ATTRIBUTES),
    // foreignObject
    'foreignObject': ['x', 'y', 'width', 'height'],
  },
  protocols: {
    ...defaultSchema.protocols,
    href: ['http', 'https', 'mailto'],
    src: ['http', 'https', 'blob', 'data'],
  },
}

export interface CompileMarkdownOptions {
  /** React components to use for HTML elements */
  components?: Record<string, ComponentType<any>>
  /** Pre-resolved canonical URLs for `/p/{id}` stable links. Server callers
   *  resolve via `resolveStableLinks` before invoking; client renders pass
   *  nothing and the `/p/[id]` redirect route handles links at click time.
   *  Kept as a parameter so this module stays free of `server-only` imports
   *  and can be safely bundled into client components. */
  resolvedStableLinks?: Map<string, ResolvedPage>
  /** Emit heading `id` + `data-section-id`/`data-heading-text` anchors
   *  (rehypeSlug + rehypeHeadingSectionIds). Default true. Set false when the
   *  output is rendered alongside the same content (e.g. slide copies in the
   *  presenter) to avoid duplicate ids colliding with the page in the DOM. */
  anchors?: boolean
  /** Visible heading for the GFM footnotes section. Defaults to 'Footnotes'.
   *  Pass a localized string (e.g. 'Fussnoten') per the page/site language —
   *  see footnoteLabelForLang. The label is always rendered visible (sr-only
   *  is dropped via footnoteLabelProperties below). */
  footnoteLabel?: string
  /** Stored filenames of this skript (skriptFileNames), so repairFileRefs can
   *  tell a legacy name containing `)` from text after a link. */
  fileNames?: string[]
}

/**
 * Localized heading for the GFM footnotes section, keyed on a BCP-47 tag
 * (the site's pageLanguage; null/undefined → English). Kept small on purpose —
 * extend when a content language is actually used.
 */
export function footnoteLabelForLang(lang?: string | null): string {
  const l = (lang || 'en').toLowerCase()
  if (l.startsWith('de')) return 'Fussnoten' // Swiss spelling (no ß)
  if (l.startsWith('fr')) return 'Notes de bas de page'
  if (l.startsWith('it')) return 'Note a piè di pagina'
  return 'Footnotes'
}

/**
 * Compile markdown to React elements.
 *
 * This is a safe pipeline that:
 * 1. Parses markdown to AST
 * 2. Applies remark plugins (callouts, code-editor, etc.)
 * 3. Converts to HTML AST
 * 4. Parses raw HTML in markdown (rehype-raw)
 * 5. Sanitizes to remove XSS vectors
 * 6. Applies rehype plugins (slug, katex, etc.)
 * 7. Converts to React elements
 *
 * @param content - Markdown content to compile
 * @param options - Optional components mapping
 * @returns React elements ready to render
 */
// HTML void elements that are legitimately self-closing
const HTML_VOID_ELEMENTS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
])

/**
 * An attribute run inside a tag, as a regex source fragment.
 *
 * The naive `[^>]*` is wrong: a `>` inside a quoted value ends the scan early.
 * That is not exotic — `<ai-feedback prompt="C3H8 + 5 O2 -> 3 CO2" />` reads
 * perfectly natural and used to break, because the tag was then never
 * recognised as self-closing, parse5 treated it as an opening tag, and every
 * following element became its child. The component doesn't render children,
 * so the rest of the page silently vanished.
 *
 * The three alternatives are: an ordinary char, a double-quoted value, a
 * single-quoted value.
 */
const TAG_ATTRS = `(?:[^>"']|"[^"]*"|'[^']*')*`

/**
 * Expand self-closing custom element tags to explicit open+close pairs.
 * HTML only allows self-closing syntax for void elements (img, br, etc.).
 * Custom elements like <excali src="x" /> must become <excali src="x"></excali>.
 *
 * Skips lines inside fenced code blocks (same fence-tracking as
 * delimitContainerTags below) — otherwise a tag shown as a literal example
 * inside a ```-fence gets rewritten too, and rehypeRaw then renders the now
 * non-self-closing tag as a live component instead of code text.
 */
const SELF_CLOSING_RE = new RegExp(`<([a-zA-Z][\\w-]*)(${TAG_ATTRS}?)/>`, 'g')
const FENCE_RE = /^[ \t]*(```|~~~)/

function expandSelfClosingTags(markdown: string): string {
  let inFence = false
  return markdown
    .split('\n')
    .map((line) => {
      if (FENCE_RE.test(line)) {
        inFence = !inFence
        return line
      }
      if (inFence) return line
      return line.replace(SELF_CLOSING_RE, (match, tag, attrs) => {
        if (HTML_VOID_ELEMENTS.has(tag.toLowerCase())) return match
        return `<${tag}${attrs}></${tag}>`
      })
    })
    .join('\n')
}

/**
 * Make `<question>`/`<answer>` blank-line-independent.
 *
 * `<answer>` elements must be DIRECT children of `<question>` for the quiz
 * component to read them (Children.toArray). But a blank line before an
 * `<answer>` (or before `</question>`) makes CommonMark treat the run of
 * answers as a paragraph, wrapping them in a `<p>` — so the options detach from
 * the question and the quiz renders empty. Authors hit this constantly (the
 * "leave a blank line / don't leave a blank line" foot-gun).
 *
 * Fix: inside each `<question>…</question>`, collapse blank lines that sit
 * immediately before an `<answer>`, `</answer>`, or `</question>` tag down to a
 * single newline. This is deliberately narrow — it does NOT touch blank lines
 * around the prompt text or a ```expected fenced block (free-text auto-check),
 * so those keep working. Single newlines between answers are fine; the
 * resulting whitespace text nodes are handled by dense element-only indexing in
 * components/markdown/quiz.tsx.
 *
 * `<answer>` is deliberately NOT delimited by `delimitContainerTags` below
 * (that would make the prompt its own paragraph and the answers separate
 * blocks); questions rely on this collapse instead.
 */
function normalizeQuestionSpacing(markdown: string): string {
  return markdown.replace(new RegExp(`<question\\b${TAG_ATTRS}>[\\s\\S]*?</question>`, 'gi'), (block) =>
    block.replace(/\n[ \t]*(?:\n[ \t]*)+(<\/?(?:answer|question)\b)/gi, '\n$1')
  )
}

/**
 * Custom container tags that wrap markdown content. Each must be delimited from
 * surrounding content by blank lines, or CommonMark's HTML-block rules bite:
 * a blank line INSIDE the block terminates it early (later content + the
 * closing tag mis-nest), and missing a blank line AFTER the closing tag absorbs
 * the following markdown into the block (e.g. a `## Heading` rendered as literal
 * text). `<question>` is included so content after `</question>` isn't
 * swallowed; `<answer>` is NOT (see normalizeQuestionSpacing).
 */
const CONTAINER_TAGS = [
  'flex', 'flex-item', 'tabs-container', 'tab-item',
  'fullwidth', 'stickme', 'left', 'center', 'right', 'question', 'kara-archive', 'solution', 'question-steps',
  'lock',
]

/**
 * Guarantee a blank line before every opening container tag and after every
 * closing container tag that sits on its own line. This makes CommonMark treat
 * each tag as a standalone HTML block, so inner content parses as markdown and
 * adjacent / following content can't be absorbed — regardless of how the author
 * spaced things. Idempotent (won't stack blank lines). Lines inside fenced code
 * blocks are skipped so tag examples in docs survive verbatim.
 */
/**
 * Run all string preprocessing and return the processed markdown plus a
 * `lineMap` translating processed (1-based) line numbers back to the editor's
 * original line numbers. The blank-line transforms below add/remove lines, so
 * AST positions would otherwise be shifted — breaking the editor↔preview
 * cursor sync. rehypeSourceLine uses lineMap to undo the shift.
 *
 * Alignment trick: expandSelfClosingTags is line-count-preserving, and the
 * other two transforms ONLY insert or delete BLANK lines (never alter non-blank
 * content or order). So we anchor each processed line to its original by
 * walking non-blank lines in lockstep.
 */
function preprocessMarkdown(content: string, fileNames?: string[]): { text: string; lineMap: number[] } {
  // Blank the slide directive markers (`---/`, `---x`) first. Line-count-
  // preserving, so the lineMap alignment below is unaffected.
  // repairFileRefs is line-count-preserving too.
  // expandClozeGaps (cloze `{{…}}` → inert tokens) is line-count preserving too.
  const base = expandClozeGaps(repairFileRefs(expandSelfClosingTags(stripSlideDirectives(content)), fileNames))
  return normalizeBlankLines(base)
}

/**
 * The blank-line transforms of preprocessMarkdown (question spacing, cloze
 * close separation, container delimiting) plus the lineMap back to `base`'s
 * lines. Only blank lines are inserted or deleted, so a non-blank processed
 * line is character-identical to the base line it maps to. Also used by
 * lib/text-color-source.ts to parse the same block structure the renderer sees.
 */
export function normalizeBlankLines(base: string): { text: string; lineMap: number[] } {
  const text = delimitContainerTags(separateClozeClose(normalizeQuestionSpacing(base)))

  const baseLines = base.split('\n')
  const procLines = text.split('\n')
  const isBlank = (s: string | undefined) => s === undefined || s.trim() === ''
  const lineMap = new Array<number>(procLines.length)

  let bi = 0
  for (let pi = 0; pi < procLines.length; pi++) {
    if (!isBlank(procLines[pi])) {
      while (bi < baseLines.length && isBlank(baseLines[bi])) bi++
      lineMap[pi] = Math.min(bi + 1, baseLines.length) // 1-based original line
      bi++
    } else {
      // Blank line (kept or inserted): point at the next content line's origin.
      let nb = bi
      while (nb < baseLines.length && isBlank(baseLines[nb])) nb++
      lineMap[pi] = Math.min(nb + 1, baseLines.length)
    }
  }

  return { text, lineMap }
}

function delimitContainerTags(markdown: string): string {
  const tags = CONTAINER_TAGS.join('|')
  const openRe = new RegExp(`^[ \\t]*<(?:${tags})\\b${TAG_ATTRS}>[ \\t]*$`, 'i')
  const closeRe = new RegExp(`^[ \\t]*</(?:${tags})>[ \\t]*$`, 'i')
  const fenceRe = /^[ \t]*(```|~~~)/

  const lines = markdown.split('\n')
  const out: string[] = []
  let inFence = false
  const blank = (s: string | undefined) => s === undefined || s.trim() === ''

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (fenceRe.test(line)) inFence = !inFence

    if (!inFence && openRe.test(line)) {
      if (out.length > 0 && !blank(out[out.length - 1])) out.push('')
      out.push(line)
      // Also inside: without it the first lines become raw HTML text and a
      // closing tag right after a paragraph line is swallowed by the paragraph
      // (CommonMark: HTML type 7 cannot interrupt a paragraph), leaving the
      // container open to the end of the page. <question> keeps its raw
      // prompt text (see rehypeMarkdownChildren).
      if (!/^\s*<(question|kara-archive)(?=[\s>])/i.test(line) && !blank(lines[i + 1])) out.push('')
    } else if (!inFence && closeRe.test(line)) {
      if (!/^\s*<\/(question|kara-archive)>/i.test(line) && out.length > 0 && !blank(out[out.length - 1])) out.push('')
      out.push(line)
      if (!blank(lines[i + 1])) out.push('')
    } else {
      out.push(line)
    }
  }
  return out.join('\n')
}

export async function compileMarkdown(
  content: string,
  options?: CompileMarkdownOptions
): Promise<ReactNode> {
  const { components = {}, resolvedStableLinks = new Map<string, ResolvedPage>(), anchors = true, footnoteLabel, fileNames } = options ?? {}

  const { text: processed, lineMap } = preprocessMarkdown(content, fileNames)

  // Slides re-render the page's content, which would duplicate heading ids and
  // data-section-id anchors in the DOM. Drop those plugins when anchors=false.
  const rehypeList = anchors
    ? rehypePlugins
    : rehypePlugins.filter((p) => p !== rehypeSlug && p !== rehypeHeadingSectionIds)

  // Clone the schema per call: rehypeAllowPluginAttrs mutates the plugin
  // allowlist based on the attrs found in *this* document, so concurrent
  // renders can't pollute each other.
  const schema = structuredClone(sanitizeSchema)

  const processor = unified()
    .use(remarkParse)
    .use(remarkPlugins)
    .use(remarkRehype, {
      allowDangerousHtml: true,
      // GFM footnotes: visible, localized section heading. footnoteLabelProperties
      // {} drops the default `sr-only` class so the title shows (default text
      // 'Footnotes', overridden per language via footnoteLabel).
      ...(footnoteLabel ? { footnoteLabel } : {}),
      footnoteLabelProperties: {},
    })
    .use(rehypeCaptureRawRanges) // Source ranges of author HTML, so rehypeMarkdownChildren can tell its text from markdown text
    .use(rehypeRaw)
    .use(rehypeMarkRawText)
    // <p><banner>…</banner></p> → <banner>…</banner> (single-line form). Before
    // rehypeMarkdownChildren so the banner's text is re-parsed as a block.
    .use(rehypeUnwrapBlockTags)
    // Re-parse markdown inside custom container tags (flex-item, tab-item,
    // question, left/center/right, …) so they work with OR without blank
    // lines. MUST run before rehypeAlignTags: it re-parses <left>/<center>/
    // <right> text children while they're still those tags, then align rewrites
    // the (now markdown-populated) tag to <div>.
    .use(rehypeMarkdownChildren)
    // Turn feedback="…" attributes into <answer-feedback> children so their
    // markdown and $math$ render (must precede sanitize + rehypeKatex).
    .use(rehypeQuizFeedback)
    // Group <question-steps> children into one <question-step> per question
    // (before sanitize, which allowlists the inserted tag).
    .use(rehypeQuestionSteps)
    // <lock page> → the whole page inside that lock (before sanitize).
    .use(rehypeLockPage)
    // Cloze gap tokens → <cloze-gap> elements + data-cloze key on the question
    .use(rehypeClozeGaps)
    .use(rehypeAlignTags) // Rewrite <left>/<center>/<right> → <div class="es-align-*"> (before sanitize so it sees a plain div)
    .use(rehypeAllowPluginAttrs, schema) // Add this document's <plugin> attrs to the sanitize allowlist
    .use(rehypeExternalLinks) // Auto target=_blank for external links + title="_blank" opt-in
    .use(rehypeStablePageLinks, resolvedStableLinks) // Rewrite /p/{id} → canonical URL
    .use(rehypeSanitize, schema)
    .use(rehypeSandboxIframes) // Force a safe sandbox on iframes that survived sanitize
    .use(rehypeList)
    // Source-line attributes, with the lineMap so preview line numbers match
    // the editor's original lines (preprocessing shifted them).
    .use(rehypeSourceLine, lineMap)
    // Last: one element per formula instead of KaTeX's span tree (see math-html.ts).
    .use(rehypeMathHtml)
    .use(rehypeReact, {
      ...production,
      components: { 'math-html': MathHtml, ...components },
    } as Parameters<typeof rehypeReact>[0])

  const result = await processor.process(processed)
  return result.result as ReactNode
}
