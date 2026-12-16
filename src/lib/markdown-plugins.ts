/**
 * Markdown Plugin Arrays
 *
 * Separated from markdown-compiler.ts to avoid circular dependencies
 * with rehype plugins that need to re-process markdown content.
 */

import type { PluggableList } from 'unified'
import remarkMath from 'remark-math'
import remarkGfm from 'remark-gfm'
import { remarkTabs } from './remark-plugins/tabs'
import { remarkImageResolver } from './remark-plugins/image-resolver'
import { remarkImageAttrs } from './remark-plugins/image-attrs'
import { remarkExcalidraw } from './remark-plugins/excalidraw'
import { remarkCodeEditor } from './remark-plugins/code-editor'
import { remarkCodeCopy } from './remark-plugins/code-copy'
import { remarkCodeAnnotations } from './remark-plugins/code-annotations'
import { remarkInlineCodeLang } from './remark-plugins/inline-code-lang'
import { remarkCallouts } from './remark-plugins/callouts'
import { remarkMuxVideo } from './remark-plugins/mux-video'
import { remarkYoutube } from './remark-plugins/youtube'
import { remarkYoutubeImage } from './remark-plugins/youtube-image'
import { remarkFlagIcon } from './remark-plugins/flag-icon'
import { remarkQuiz } from './remark-plugins/quiz'
import { remarkSurvey } from './remark-plugins/survey'
import { remarkFileLinkResolver } from './remark-plugins/file-link-resolver'
import { remarkMermaid } from './remark-plugins/mermaid'
import { remarkPlot } from './remark-plugins/plot'
import { remarkTikz } from './remark-plugins/tikz'
import { remarkVegaLite } from './remark-plugins/vega-lite'

/**
 * Remark plugins - transform markdown AST
 */
export const remarkPlugins: PluggableList = [
  remarkTabs,
  remarkSurvey, // Must run before remarkQuiz — lowercases <Survey>; remarkQuiz then processes nested <Question>s
  remarkQuiz,
  remarkGfm,
  remarkMath,
  remarkYoutubeImage,
  remarkFlagIcon,
  remarkImageAttrs,
  remarkImageResolver,
  remarkExcalidraw,
  remarkMuxVideo,
  remarkMermaid,
  remarkTikz,
  remarkVegaLite, // ```vega-lite / ```agate; before remarkCodeEditor/remarkCodeCopy
  remarkPlot, // before remarkCodeEditor/remarkCodeCopy: they claim every remaining fence
  remarkCodeEditor,
  remarkCodeAnnotations, // after remarkCodeEditor: only plain code blocks remain
  remarkCodeCopy, // after remarkCodeEditor: only plain code blocks remain
  remarkInlineCodeLang,
  remarkCallouts,
  remarkYoutube,
  remarkFileLinkResolver,
]
