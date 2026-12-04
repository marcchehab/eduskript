/**
 * Enumerate the gradable components on an exam page by parsing its markdown,
 * in document order, so the grading table can list every question (with its
 * declared max points + a label) even before any student answers — and so the
 * aggregator knows the authoritative max from the teacher's current markdown.
 *
 * One table, GRADABLE_KINDS, says how each kind is found (an HTML tag outside
 * code fences, or a ``` fence info string) and which componentId the runtime
 * stores its score under. The componentIds must match the runtime:
 * - quiz:   `quiz-${id}` from `<question id>` (quiz.tsx). Until 2026-06-22
 *           rehype-sanitize clobbered `id` with `user-content-`, so the quiz
 *           component saw `id="user-content-q1"` and wrote its answers under
 *           `quiz-user-content-q1`. Commit 3b02b16f set `clobberPrefix: ''`
 *           (to fix footnote anchors), which silently renamed every quiz
 *           componentId. Rows written before that date carry the old key —
 *           `scripts/normalize-clobbered-component-ids.mjs` renames them.
 * - python: `python-check-${for}` from a ```python-check for="<id>" points```
 *           block (its `for` is the editor's id). The python *score* lives under
 *           `python-check-<id>`, not `code-editor-<id>`.
 * - sql:    `sql-${id}` from a ```sql editor id solution points``` block — the
 *           id code-editor/index.tsx reports (reportScore). Needs `solution` AND
 *           `points`; the score is all-or-nothing (result set equals solution's).
 * - plugin: `plugin-score-${id ?? src}` from `<plugin src id points>` — the
 *           synced record plugin-container.tsx writes when the plugin calls
 *           `publish({ score })`. Needs `points`. The score comes from the
 *           student's browser ("reported by plugin"), so a teacher should check it.
 * - assess: `ai-feedback-${id}`, else `ai-feedback-idx${n}` from `<assess points>`
 *           or its alias `<ai-feedback points>` — the record ai-feedback.tsx
 *           saves (image of the student's section + AI feedback). n = position
 *           among ALL assess/ai-feedback tags (with or without points), counted
 *           by feedback-context.ts so it matches the route and the DOM order.
 *           Needs `points`. Scored by the teacher (override), optionally
 *           pre-filled by the AI's suggestion (source "ai", `<assess ai>` only).
 *
 * Quiz and python count even without `points` (max falls back to 1, as before
 * sql/plugin existed); sql and plugin only with `points`.
 *
 * Limitation: only components with an explicit `id`/`for` are enumerated
 * (plugins may use `src`, assess falls back to its position). When an author omits the id, the runtime
 * componentId is a client-side content hash we can't reliably reproduce
 * server-side, so those are skipped — the grading UI should nudge authors to
 * set ids. Tags are matched per line, so a tag split over several lines is missed.
 *
 * Related: [[score-component]], [[aggregate]].
 */

import { parseMatchQuestionMarkdown } from '@/lib/match-question'
import { parseOrderQuestionMarkdown } from '@/lib/order-question'
import { parseClozeQuestionMarkdown } from '@/lib/cloze-question'
import { normalizeQuestionType } from '@/lib/question-type'

import { assessTagIndexByLine } from '@/lib/ai/feedback-context'

export type GradableKind = 'quiz' | 'python' | 'sql' | 'plugin' | 'assess'

export interface GradableComponent {
  componentId: string
  kind: GradableKind
  /** Quiz subtype; undefined for the other kinds. */
  questionType?: 'single' | 'multiple' | 'text' | 'number' | 'range' | 'match' | 'order' | 'cloze'
  /** Declared max points from the markdown, if the author set `points=`. */
  maxPoints?: number
  /** Human label for the table — nearest preceding heading (any level). */
  label?: string
  /** Nearest preceding h1/h2 heading — the exercise the component belongs to,
   *  for per-section totals (sectionTotals). Undefined before any h1/h2. */
  section?: string
  /** python only: the assert block body (for re-running at grading time). */
  checkCode?: string
  /** python only: the editor's starter/default code (already given to the
   *  student) — so rubric generation doesn't credit pre-provided scaffolding. */
  starterCode?: string
  /** quiz type="match" only: rows (raw markdown label + correct target), so
   *  answers can be shown as "label → target" (submissions.ts). */
  matchRows?: Array<{ label: string; match: string }>
  /** quiz type="order" only: item labels (raw markdown) in correct order. */
  orderItems?: string[]
  /** quiz type="cloze" only: accepted answers per gap + comparison options. */
  clozeGaps?: string[][]
  clozeOptions?: { ignoreCase: boolean; ignoreWhitespace: boolean }
}

function attr(tag: string, name: string): string | undefined {
  // Matches name="value" or name='value' (case-insensitive attribute name).
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))
  return m ? m[1] : undefined
}

function num(v: string | undefined): number | undefined {
  if (v === undefined) return undefined
  const n = Number(v)
  return Number.isFinite(n) ? n : undefined
}

export interface GradableKindRule {
  kind: GradableKind
  /** 'tag': an HTML opening tag on a line outside fences (matched against the
   *  line); 'fence': the info string of an opening ``` fence. */
  source: 'tag' | 'fence'
  match: RegExp
  /** componentId for the matched tag / info string; null = not gradable.
   *  `ctx.line` is the 0-based source line, `ctx.assessIndex` maps a line to
   *  its assess-tag position (only the assess rule needs it). */
  componentId: (text: string, ctx: { line: number; assessIndex: Map<number, number> }) => string | null
}

/** The gradable kinds, checked in this order. See the header for the ids. */
export const GRADABLE_KINDS: GradableKindRule[] = [
  {
    kind: 'quiz',
    source: 'tag',
    match: /<question(?=[\s>/])[^>]*>/i,
    componentId: (t) => {
      const id = attr(t, 'id')
      return id ? `quiz-${id}` : null
    },
  },
  {
    kind: 'plugin',
    source: 'tag',
    match: /<plugin\b[^>]*>/i,
    componentId: (t) => {
      const key = attr(t, 'id') || attr(t, 'src')
      return key && attr(t, 'points') !== undefined ? `plugin-score-${key}` : null
    },
  },
  {
    kind: 'assess',
    source: 'tag',
    // The opening tag up to `>` on this line; attributes on later lines of a
    // multi-line tag are not seen (see the header limitation).
    match: /<(?:assess|ai-feedback)\b[^>]*>?/i,
    componentId: (t, ctx) => {
      if (attr(t, 'points') === undefined) return null
      const id = attr(t, 'id')
      if (id) return `ai-feedback-${id}`
      const n = ctx.assessIndex.get(ctx.line)
      return n === undefined ? null : `ai-feedback-idx${n}`
    },
  },
  {
    kind: 'python',
    source: 'fence',
    match: /^python-check\b/i,
    componentId: (info) => {
      const id = attr(info, 'for') ?? attr(info, 'id')
      return id ? `python-check-${id}` : null
    },
  },
  {
    kind: 'sql',
    source: 'fence',
    match: /^sql\b.*\beditor\b/i,
    componentId: (info) => {
      const id = attr(info, 'id')
      // `solution` may hold quotes (WHERE x = 'a'), so only test its presence.
      return id && /\bsolution\s*=/i.test(info) && attr(info, 'points') !== undefined ? `sql-${id}` : null
    },
  },
]

/** First rule of `source` that matches `text` and yields a componentId. For a
 *  tag, `matched` is the opening tag alone (attributes are read from it). */
function matchRule(
  source: 'tag' | 'fence',
  text: string,
  ctx: { line: number; assessIndex: Map<number, number> },
): { rule: GradableKindRule; matched: string; componentId: string } | null {
  for (const rule of GRADABLE_KINDS) {
    if (rule.source !== source) continue
    const m = text.match(rule.match)
    if (!m) continue
    const matched = source === 'tag' ? m[0] : text
    const componentId = rule.componentId(matched, ctx)
    if (componentId) return { rule, matched, componentId }
  }
  return null
}

/**
 * Parse gradable components in document order. We walk the content once,
 * tracking the most recent heading (label) and h1/h2 heading (section), and
 * emit a component for every GRADABLE_KINDS match. Kind-specific extras
 * (quiz type + match rows, python asserts + starter code) are attached after.
 */
export function parseGradableComponents(content: string): GradableComponent[] {
  const out: GradableComponent[] = []
  const lines = content.split('\n')
  const assessIndex = assessTagIndexByLine(content)
  let lastHeading: string | undefined
  let lastSection: string | undefined
  let inFence = false
  // While inside a ```python-check``` fence, accumulate its body (the asserts)
  // onto the component we just pushed, for re-running at grading time.
  let pendingCheck: GradableComponent | null = null
  let checkBody: string[] = []
  // The student editors' starter code, keyed by editor id (= the check's `for`),
  // captured so rubric generation can exclude pre-provided scaffolding. The
  // editor block precedes its python-check block, so the map is ready in time.
  const starterById = new Map<string, string>()
  let pendingEditorId: string | null = null
  let editorBody: string[] = []

  const emit = (kind: GradableKind, componentId: string, text: string): GradableComponent => {
    const component: GradableComponent = {
      componentId,
      kind,
      maxPoints: num(attr(text, 'points')),
      label: lastHeading,
    }
    if (lastSection !== undefined) component.section = lastSection
    out.push(component)
    return component
  }

  for (let lineNo = 0; lineNo < lines.length; lineNo++) {
    const line = lines[lineNo]
    const fenceMatch = line.match(/^\s*```+\s*(.*)$/)
    if (fenceMatch) {
      if (!inFence) {
        inFence = true
        const info = fenceMatch[1].trim()
        const hit = matchRule('fence', info, { line: lineNo, assessIndex })
        if (hit) {
          const component = emit(hit.rule.kind, hit.componentId, info)
          if (hit.rule.kind === 'python') {
            component.starterCode = starterById.get(hit.componentId.slice('python-check-'.length))
            pendingCheck = component
            checkBody = []
          }
        } else if (/^python\b/i.test(info) && /\beditor\b/i.test(info)) {
          // Student code editor — accumulate its default body as starter code.
          pendingEditorId = attr(info, 'id') ?? null
          editorBody = []
        }
      } else {
        // Closing fence — attach the accumulated check body / starter code.
        if (pendingCheck) {
          pendingCheck.checkCode = checkBody.join('\n')
          pendingCheck = null
        }
        if (pendingEditorId !== null) {
          starterById.set(pendingEditorId, editorBody.join('\n'))
          pendingEditorId = null
        }
        inFence = false
      }
      continue
    }
    if (inFence) {
      if (pendingCheck) checkBody.push(line)
      else if (pendingEditorId !== null) editorBody.push(line)
      continue // ignore other fence content (incl. <question> in examples)
    }

    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/)
    if (headingMatch) {
      lastHeading = headingMatch[2].trim()
      if (headingMatch[1].length <= 2) lastSection = lastHeading
      continue
    }

    // Opening tags (one gradable tag per line in practice).
    const hit = matchRule('tag', line, { line: lineNo, assessIndex })
    if (!hit) continue
    const component = emit(hit.rule.kind, hit.componentId, hit.matched)
    if (hit.rule.kind === 'quiz') {
      const type = normalizeQuestionType(attr(hit.matched, 'type'))
      component.questionType = type
      if (type === 'match' || type === 'order' || type === 'cloze') {
        // The question body: from the opening tag to the first </question>
        // (the outer loop still scans those lines; answers are not headings
        // or questions, so nothing is emitted twice).
        const rest = [line.slice(line.indexOf(hit.matched) + hit.matched.length), ...lines.slice(lineNo + 1)].join('\n')
        const end = rest.search(/<\/question>/i)
        const body = end >= 0 ? rest.slice(0, end) : rest
        if (type === 'match') component.matchRows = parseMatchQuestionMarkdown(body).rows
        else if (type === 'order') component.orderItems = parseOrderQuestionMarkdown(body)
        else {
          component.clozeGaps = parseClozeQuestionMarkdown(body)
          component.clozeOptions = {
            ignoreCase: (attr(hit.matched, 'ignore-case') ?? attr(hit.matched, 'ignorecase')) === 'true',
            ignoreWhitespace: (attr(hit.matched, 'ignore-whitespace') ?? attr(hit.matched, 'ignorewhitespace')) === 'true',
          }
        }
      }
    }
  }

  return out
}

export interface SectionTotal {
  /** The h1/h2 heading; null for components before any h1/h2. */
  section: string | null
  earned: number
  max: number
}

/**
 * Display-only per-section sums ("Aufgabe 3: 5/6") for the grading view, in
 * document order. Not a score of its own — the total and grade still come from
 * the components (aggregate.ts). Consecutive components of the same section
 * form one entry; a section heading repeated later in the page starts a new one.
 */
export function sectionTotals(components: Array<{ section?: string | null; earned: number; max: number }>): SectionTotal[] {
  const out: SectionTotal[] = []
  for (const c of components) {
    const section = c.section ?? null
    const last = out[out.length - 1]
    if (last && last.section === section) {
      last.earned = round1(last.earned + c.earned)
      last.max = round1(last.max + c.max)
    } else {
      out.push({ section, earned: c.earned, max: c.max })
    }
  }
  return out
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

/**
 * Return the markdown slice for the exercise SECTION that contains a component —
 * from the nearest h1/h2 heading at or before it to the next h1/h2 heading (or
 * EOF). Used to give the AI scorer only the relevant exercise instead of the
 * whole exam page.
 *
 * WHY: a reasoning model (minimax) handed the entire 13k-char exam can spiral on
 * a single ambiguous submission — chain-of-thought eats the whole token budget,
 * it emits EMPTY content, and the request then times out (the browser sees an
 * HTML 504, hence "JSON.parse: unexpected character at line 1 column 1"). The
 * trigger isn't size: the 9.7k "Teil 2" section scores cleanly in ~4s, but the
 * full page spirals because Part 1's nine "predict the exact output" programs
 * derail it. Scoping to the section drops that noise. Verified with
 * scripts/reasoning-probe.mjs.
 *
 * Boundary is h1/h2 — NOT every heading: a single exercise often spans several
 * h3 sub-parts and multiple editors that all need the shared exercise context,
 * so cutting at h3 would starve them. Headings inside ``` code fences (e.g. a
 * `# comment` in a python editor block) are ignored — they aren't markdown
 * headings.
 *
 * Returns null when the component can't be located (caller falls back to the
 * full page).
 */
export function extractComponentContext(content: string, componentId: string): string | null {
  // Recover the author-facing id (the `for`/`id` attr) from the componentId.
  // Legacy `quiz-user-content-<id>` keys (pre-2026-06-22, see the header note)
  // are still accepted here so grading an un-migrated exam finds its section.
  const rawId = componentId.startsWith('python-check-')
    ? componentId.slice('python-check-'.length)
    : componentId.startsWith('quiz-user-content-')
      ? componentId.slice('quiz-user-content-'.length)
      : componentId.startsWith('quiz-')
        ? componentId.slice('quiz-'.length)
        : null
  if (!rawId) return null

  const lines = content.split('\n')
  // Single forward pass, tracking ``` fence state, to find both the component's
  // anchor line and every h1/h2 heading OUTSIDE fences. Fence-awareness matters:
  // a `# comment` inside a python editor block is NOT a markdown heading and must
  // not become a section boundary.
  let anchor = -1
  let inFence = false
  const h1h2: number[] = []
  for (let i = 0; i < lines.length; i++) {
    const fenceMatch = lines[i].match(/^\s*```+\s*(.*)$/)
    if (fenceMatch) {
      const info = fenceMatch[1].trim()
      if (!inFence) {
        inFence = true
        if (anchor < 0) {
          const isCheck = /^python-check\b/i.test(info) && (attr(info, 'for') === rawId || attr(info, 'id') === rawId)
          const isEditor = /^python\b/i.test(info) && /\beditor\b/i.test(info) && attr(info, 'id') === rawId
          if (isCheck || isEditor) anchor = i
        }
      } else {
        inFence = false
      }
      continue
    }
    if (inFence) continue
    if (/^#{1,2}\s+/.test(lines[i])) h1h2.push(i)
    else if (anchor < 0) {
      const qMatch = lines[i].match(/<question(?=[\s>/])[^>]*>/i)
      if (qMatch && attr(qMatch[0], 'id') === rawId) anchor = i
    }
  }
  if (anchor < 0) return null

  // Section start: nearest h1/h2 at or before the anchor (0 if the component
  // precedes any h1/h2 — keep the leading content rather than dropping it).
  // Section end: next h1/h2 strictly after start.
  let start = 0
  let end = lines.length
  for (const h of h1h2) {
    if (h <= anchor) start = h
    else { end = h; break }
  }
  return lines.slice(start, end).join('\n').trim() || null
}
