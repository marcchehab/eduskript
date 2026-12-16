# Markdown Pipeline

Markdown rendering goes through the React processor below. `src/lib/markdown.ts` is a separate *utility* module — not a processor.

1. **Markdown processor** (`src/components/markdown/markdown-renderer.client.tsx`,
   with a `markdown-renderer.server.tsx` SSR variant)
   - **Used by**: Public pages, dashboard, interactive preview
   - **Output**: React components via `rehype-react`
   - **When to modify**: For all remark/rehype plugin additions

2. **Markdown utilities** (`src/lib/markdown.ts`)
   - Not a processor — small helpers used by API routes/services:
     `generateSlug`, `generateExcerpt`, `isReservedSlug`, `validateMarkdown`

## Primary Processor Architecture

**File:** `src/components/markdown/markdown-renderer.tsx`

**Processing Flow:**
- Entry point: React component renders markdown via `unified()` pipeline
- Transforms: Markdown String → MDAST → HAST → React JSX
- Uses `rehype-react` to convert HTML AST to React components
- Renders directly as React JSX (no HTML string intermediate)
- Custom components: `<CodeMirrorCodeBlock>`, `<ImageWithResize>`, `<Heading>`, etc.

**Used By:**
- `src/app/[domain]/[collectionSlug]/[skriptSlug]/[pageSlug]/page.tsx` - Public pages
- `src/components/public/annotatable-content.tsx` - Annotatable content
- `src/components/dashboard/interactive-preview.tsx` - Dashboard preview

## Markdown utilities (`src/lib/markdown.ts`)

Not a markdown *processor* — a small utility module. Exports:
- `generateSlug(title)` / `isReservedSlug(slug)` — URL slug generation + reserved-word guard
- `generateExcerpt(content)` — plain-text excerpt for previews/SEO
- `validateMarkdown(content)` — lightweight content validation

Used by API routes and `src/lib/services/{skripts,pages}.ts`.

## Plugin Execution Order

The markdown transformation follows this **exact plugin order** (critical for proper rendering):

### Remark Plugins (Operate on Markdown AST)

1. **`remarkParse`** - Parse markdown string into MDAST (Markdown Abstract Syntax Tree)

2. **`remarkImageResolver`** (`src/lib/remark-plugins/image-resolver.ts`)
   - **Hybrid plugin**: Queries DB on server (skriptId), uses fileList on client
   - Resolves relative image paths to `/api/files/{id}` URLs
   - Skips absolute URLs, .excalidraw files, and video files (handled by other plugins)
   - Sets `data-original-src` attribute for reference

3. **`remarkExcalidraw`** (`src/lib/remark-plugins/excalidraw.ts`)
   - **Hybrid plugin**: Queries DB on server (skriptId), uses fileList on client
   - Handles `.excalidraw` files by finding light/dark SVG variants
   - Sets `data-light-src`, `data-dark-src`, `data-excalidraw` attributes
   - Falls back to `/missing-file/` URL with `?missing=` query param if variants not found

4. **`remarkMuxVideo`** (`src/lib/remark-plugins/mux-video.ts`)
   - AST-only: transforms `.mp4`/`.mov` references to uploaded-video components (self-hosted HLS on Infomaniak S3, CH)
   - The component resolves the `Video` row (poster, HLS URL, captions) from the skript's files at render time
   - Creates a custom `<eduvideo>` element (`<muxvideo>` is the legacy name, still rendered)

5. **`remarkCodeEditor`** (`src/lib/remark-plugins/code-editor.ts`)
   - Converts code blocks with `editor` keyword to interactive editors
   - Syntax: ` ```python editor``` ` or ` ```sql editor db="database.db"``` `
   - Transforms to custom `<code-editor>` element with `data-*` attributes
   - Supports multi-file syntax, IDs, and database references

6. **`remarkCallouts`** (`src/lib/remark-plugins/callouts.ts`)
   - Transforms Obsidian-style callouts: `> [!type]` syntax
   - **41 callout types** with aliases:
     - Base types: note, tip, warning, abstract, info, todo, success, question, failure, danger, bug, example, quote, solution, discuss
     - Aliases: `lernziele`→`success`, `hint`→`tip`, `exercise`→`abstract`, etc.
   - Foldable syntax: `> [!note]-` (folded) or `> [!note]+` (open)
   - Generates structure:
     ```html
     <blockquote class="callout callout-{type} [callout-foldable] [callout-folded]">
       <div class="callout-title {type}"></div>
       <div class="callout-content">...</div>
     </blockquote>
     ```

7. **`remarkMath`** - Parse LaTeX math (`$...$` or `$$...$$`)

8. **`remarkGfm`** - GitHub-Flavored Markdown (tables, strikethrough, task lists)

9. **`remarkServerImageOptimizer`** (Server-only, dynamically added)
   - Downloads remote images and caches in `/public/cache/images/[domain]/[skriptId]/`
   - Only runs in Node.js environment

### Rehype Plugins (Operate on HTML AST)

1. **`remarkRehype`** - Convert MDAST → HAST (HTML AST)
   - `allowDangerousHtml: true` preserves custom elements

2. **`rehypeSlug`** - Add IDs to headings
   - `# My Heading` → `<h1 id="my-heading">My Heading</h1>`

3. **`rehypeHeadingSectionIds`** (`src/lib/rehype-plugins/heading-section-ids.ts`)
   - Adds `data-section-id` (e.g., "h1-my-heading")
   - Adds `data-heading-text` (extracted text content)
   - Used by annotation system for precise targeting

4. **`rehypeAutolinkHeadings`** - Add anchor links to headings
   - Creates `<a class="heading-link" href="#...">` inside headings
   - `behavior: 'wrap'` wraps entire heading content

5. **`rehypeExcalidrawDualImage`** (`src/lib/rehype-plugins/excalidraw-dual-image.ts`)
   - Handles theme-aware Excalidraw drawings
   - Wraps in `<figure>` with both light/dark SVG variants
   - CSS shows appropriate variant based on theme class

6. **`rehypeImageOptimizer`** (`src/lib/rehype-plugins/image-optimizer.ts`)
   - Adds `loading="lazy"` and `decoding="async"` to all images

7. **`rehypeKatex`** - Process LaTeX math to HTML

8. **`rehypeHighlight`** - Syntax highlighting (non-editor code blocks only)

9. **`rehypeStringify`** - Convert HAST → HTML string
   - `allowDangerousHtml: true` preserves custom elements

## Client-Side Hydration

After server-side processing, the client performs selective hydration:

1. **Code Editors**: Finds `<code-editor>` custom elements, extracts `data-*` attributes, looks up DB file URL via fileList, mounts React `<CodeEditor>` in place.

2. **Callout Interactivity**: Finds `blockquote.callout-foldable`, attaches click handlers that toggle `.callout-folded`.

3. **Theme Updates**: Re-renders all code editors when theme changes, preserving user state.

## Markdown Context

The `MarkdownContext` object flows through the pipeline:

```typescript
interface MarkdownContext {
  pageId?: string              // For user data persistence
  domain?: string              // Username for file resolution
  skriptId?: string            // For file API lookups
  fileList?: Array<{           // Pre-fetched files for this skript
    id: string
    name: string
    url?: string
    isDirectory?: boolean
  }>
  theme?: 'light' | 'dark'     // For Excalidraw theme selection
}
```

**File List Usage:**
1. Server: Passed to `remarkImageResolver` and other file-resolving plugins
2. Client: Fetched via `/api/upload?skriptId={id}` during hydration
3. Used to resolve filenames → URLs for images and databases

## Key Design Patterns

1. **Data Attributes for Hydration** — plugins store metadata in `node.data.hProperties` (becomes HTML attributes); client reads via `getAttribute()` / `querySelectorAll()`.

2. **HTML Entity Escaping** — code content escaped to prevent XSS; client decodes via textarea trick.

3. **Lazy Hydration** — full HTML rendered immediately; React components only loaded for interactive elements.

4. **Theme-Aware Rendering** — Excalidraw light/dark variants both in DOM, CSS controls visibility; code editors re-render on theme change.

5. **Plugin Composition** — single responsibility per plugin; order matters (file resolution before image processing).

## Custom container tags (blank-line independence)

Author-written container tags (`<flex>/<flex-item>`, `<tabs-container>/<tab-item>`,
`<fullwidth>`, `<stickme>`, `<left>/<center>/<right>`, `<question>/<answer>`) are raw HTML,
so CommonMark's blank-line HTML-block rules would otherwise make them fragile (inner markdown
not rendered without blank lines; structure breaking). Two mechanisms make them robust:

- **`rehype-plugins/markdown-children.ts`** (`rehypeMarkdownChildren`) runs after `rehype-raw`
  (and **before** `rehypeAlignTags`) and re-parses the literal-text children of registered
  containers as markdown. Registry: `stickme, tab-item, flex-item, fullwidth, left, center,
  right, answer`. It only touches `text` children, so content already parsed via blank lines is
  left alone (blank / no-blank input converge). Nested containers are resolved by walking the
  freshly-parsed subtree, capped by `MAX_REPARSE_GENERATIONS`. Pure wrappers (`flex`,
  `tabs-container`, `survey`) are NOT registered — their content lives in the inner tags.
  `<answer>` unwraps a single wrapping `<p>` so option labels stay inline.

  `<question>` has a **separate** path in the same plugin: its literal prompt text is re-parsed
  and wrapped in a `<question-prompt>` element inserted before the answers. It cannot be spliced
  in bare — an extra element sibling would be counted as an answer by the dense option indexing
  below. `question-prompt` is allowlisted in `sanitizeSchema`; `quiz.tsx` renders it as the card
  heading and excludes it via `isAnswerElement`. Both paths run before `rehypeKatex`, so `$math$`
  inside a question or an answer renders.

- **`markdown-compiler.ts` → `normalizeQuestionSpacing`** (a pre-parse string pass alongside
  `expandSelfClosingTags`) collapses blank lines adjacent to `<answer>`/`</question>` tags.
  This keeps `<answer>` as **direct children** of `<question>` (a blank line before an answer
  makes CommonMark wrap the run in a `<p>`, detaching the options and rendering an empty quiz).
  It deliberately leaves prompt-text and ```` ```expected ```` fence spacing untouched.

Quiz option indices are **dense element-only** positions (0,1,2,…): `extractOptionsInfo` and the
render map in `components/markdown/quiz.tsx` count only `<answer>` elements (shared predicate
`isAnswerElement`), skipping the `<question-prompt>` wrapper and inter-answer whitespace text
nodes.

`feedback="…"` is an attribute, so its markdown and `$math$` would never be parsed.
`rehype-plugins/quiz-feedback.ts` parses each one into an `<answer-feedback>` **child** of the
`<answer>` (before sanitize and before `rehypeKatex`, so the formulas render like any other).
`quiz.tsx` splits that node off with `splitAnswerContent` and keeps the rest as the option label;
the raw attribute stays as a fallback. A child of `<answer>` never disturbs the dense indexing —
which is exactly why the parsed prompt needed its own `<question-prompt>` wrapper instead.

## Step-by-step questions (`<question-steps>`)

`<question-steps completed="keep|hide">` is in `CONTAINER_TAGS` (blank lines around it) and allowlisted
with `question-step`. `rehype-plugins/question-steps.ts` (after `rehypeQuizFeedback`, before sanitize)
groups the wrapper's direct children into one `<question-step>` per `<question>` (content before it +
the question; trailing content → a step with `data-trailing`) and sets `data-missing-ids`.
`components/markdown/question-steps.tsx` reveals steps; each `QuestionInner` reports "done" through
`useQuestionStep()` from its own saved state (`lib/question-steps.ts`), so progress needs no storage.
Gating is off in the editor preview, on exam pages (`useIsExamPage`), in review and print.
Regexes that look for `<question` must not match `<question-steps`: use `<question(?=[\s>/])`.

## Kara story components (`<evidence-board>`, `<kara-archive>`)

Both are lowercase raw-HTML tags, allowlisted in `markdown-compiler.ts` (`tagNames` +
`attributes`) and mapped in `markdown-components.tsx`; both read the student's Kara progress
record (`src/lib/kara/progress.ts`, userData key `kara-progress` under the skriptId).

- `<evidence-board title="…">` — evidence collected in this skript (`evidence-board.tsx`).
- `<kara-archive of="<level id>" title="…" fallback="…">` — the code saved at the latest win of
  a level with `archive: true` (`kara-archive.tsx`), read-only in a terminal frame. It is in
  `CONTAINER_TAGS` (blank line before the opening / after the closing tag) but NOT in
  `rehypeMarkdownChildren`: its children are fallback code, not markdown. The mapper flattens
  the children to text (a fenced block inside → its code); a fence that stayed literal text
  (no blank line after the opening tag) is unwrapped by `karaArchiveFallback`.

## Function plots (```plot)

`remarkPlot` (`src/lib/remark-plugins/plot.ts`) rewrites a ```` ```plot ```` fence to
`<function-plot data-spec="…">`; `src/lib/plot/` turns that body into two SVG strings (light +
dark) which `components/markdown/function-plot.tsx` emits as `<img src="data:image/svg+xml,…">`,
toggled with `dark:hidden` / `hidden dark:block` like Excalidraw. Notes:

- It **must** stay an `<img>`: `<ai-feedback>` composites the `<img>` elements above it (back to the previous h1/h2) into the
  vision-model request; inline SVG, mermaid divs and canvases are invisible to it.
- The fence body is **not** markdown — `function-plot` must never be added to
  `MARKDOWN_CHILDREN_ELEMENTS`, and unlike mermaid the component does **not** run
  `decodeHtmlEntities` on the attribute (parse5 already decoded it; a second pass would turn a
  literal `&lt;` in a label into `<`).
- `remarkPlot` walks every container, so plots work inside callouts and `<flex-item>` —
  `remarkMermaid` only visits root children and still has that gap.
- It runs before `remarkCodeEditor` / `remarkCodeCopy`, which claim every remaining fence.
- Parsing uses mathjs (implicit multiplication: `2x`, `2sin(x)`) on a hardened instance
  (`import`/`createUnit`/`evaluate`/`config` disabled) — never `eval`. `ln`/`log` are remapped to
  school notation in the evaluation scope. Scales, ticks and path data come from d3-scale/d3-shape.
- Bundle: `mathjs/number` (the number-only build) lands in the **dashboard editor** bundle, because
  the live preview compiles markdown in the browser — ~550 KB unminified in its own chunk. Public
  pages render through `markdown-renderer.server.tsx`, a server component, so students never
  download it.
- Poles are found by bisection, not by a single midpoint probe: `sample.ts:isPole` gates on
  "jump larger than the plot height + sign flip", then bisects toward the sign change. A single
  probe misreads `tan` whenever the pole sits near one end of a sample interval.

## Vega-Lite charts (```vega-lite, ```agate)

`remarkVegaLite` (`src/lib/remark-plugins/vega-lite.ts`, before `remarkPlot`) turns a
```` ```vega-lite ```` fence (JSON body) into `<vega-lite-chart data-spec="…">`, and an
```` ```agate ```` fence (Obsidian Agate plugin syntax) into the same element — with `data-spec`
for a JSON body, or `data-src="name.vl.json"` for a `spec: name.vl.json` line. Walks every
container. `vega-lite-chart` is in `VERBATIM_TAGS` (body is not markdown) and allow-listed in
`sanitizeSchema` with `data-spec` / `data-src`.

- `markdown-components.tsx` resolves `data-src` against the skript files (full name, then
  basename) and passes a name → URL map of the skript's csv/tsv/json files (`vegaDataFiles`,
  `src/lib/vega-lite.ts`; an inline spec only gets the files its text names). URLs go through
  `cacheBustedUrl` (`skript-files.ts`, `?v=<updatedAt>`), which only bites in the CSR file list
  (dashboard preview); SSR URLs are content-addressed S3 keys, so a re-upload already yields a
  new URL.
- `components/markdown/vega-lite-chart.tsx` (client) fetches the spec file, rewrites relative
  `data.url` (`resolveDataUrls`; unknown names → error box instead of a 404 fetch), adds
  container width (`withContainerWidth`), then `import('vega-embed')` with `ast: true`
  (vega-interpreter, no `new Function` on author expressions), SVG renderer, `dark` theme in
  dark mode, and its own tooltip (deferred hide: vega-tooltip blinked between adjacent marks).
- Bundle: vega/vega-lite/vega-embed are only reachable through that dynamic import; pages
  without a chart load none of it (2026-12 build: no client-reference manifest lists the vega
  chunks as entry files; ~875 KB min / ~297 KB gzip over three async chunks).
- Not SSR-rendered: no `<img>`, so `<ai-feedback>` cannot see it, and print shows it only once
  loaded. Use ```` ```plot ```` for figures students draw on.

## GFM footnotes

Footnotes come from `remarkGfm` + `remark-rehype`'s footnote handler. Two things
make them work here:

- **Anchor/backref links** — `remark-rehype` prefixes footnote ids *and* their
  matching `#…` hrefs with `user-content-` (e.g. `id="user-content-fn-x"` ↔
  `href="#user-content-fn-x"`). `rehype-sanitize`'s `defaultSchema` ALSO has
  `clobberPrefix: 'user-content-'` and clobbers `id`, so it re-prefixes only the
  `id` (not the href fragment) → `user-content-user-content-fn-x`, and every
  footnote jump (forward and backref) lands nowhere. Fix: `sanitizeSchema` sets
  `clobberPrefix: ''` so sanitize leaves the already-namespaced ids alone. See
  `markdown-compiler.ts`.

  **Side effect (bit us on 2026-07-26):** that setting is global, so *every*
  authored `id` stopped being clobbered too. `<question id="q1">` used to reach
  the quiz component as `id="user-content-q1"`, giving componentId
  `quiz-user-content-q1`; since commit 3b02b16f (2026-06-22) it is `quiz-q1`.
  Every quiz answer, checkpoint, and score written before that date is stored
  under the old key, so survey results / CSV export / exam grading found nothing
  and reported the questions as unanswered. Repair:
  `scripts/normalize-clobbered-component-ids.mjs`. Changing `clobberPrefix`
  again renames componentIds again — treat it as a data migration, not a
  rendering tweak.
- **Visible, localized heading** — `remark-rehype` defaults to a `sr-only`
  "Footnotes" `<h2>`. We pass `footnoteLabelProperties: {}` (drops `sr-only`,
  making it visible) and `footnoteLabel` from `footnoteLabelForLang(pageLanguage)`
  (de → "Fussnoten", fr/it variants, else "Footnotes"). `pageLanguage` is the
  site-level language, threaded from the page routes through
  `ServerMarkdownRenderer` / `MarkdownRenderer`. Styling lives in `globals.css`
  under `.prose-theme .footnotes`.

## Gizmo source rewrites (preview → markdown)

Preview gizmos (resize/align on images, `<excali>`, `<eduvideo>`, YouTube,
`<molecule>`; YouTube start time; the quiz bar on `<question>`, see `lib/quiz-source.ts`) change the markdown by searching the source
for the element's tag, not by a real source range.

**Current approach:** the element carries `data-source-line-start` (from
`rehypeSourceLine`, mapped back through preprocessing by `lineMap`). The
callback runs `replaceOutsideFences(content, pattern, replacement, line, nth)`
(`src/lib/markdown-fences.ts`): only a match that starts on that line and is
outside ``` fences counts. YouTube embeds also get `data-source-nth` (the nth
embed of that id on that line, or in the document without a line), and all
three source forms (`<youtube>`, `![](youtu.be/…)`, raw `<youtube-embed>`) are
counted in one pattern (`src/lib/youtube-rewrite.ts`). Other gizmos use line
only, so two identical images on ONE line still hit the first.

Known limits: a twin inside an HTML comment shifts the YouTube count; content
without a line (re-parsed `<question>` prompts) falls back to document order;
the whole content is replaced, so the editor's undo sees one big change.

**Table gizmo** (`components/markdown/table-gizmo.tsx`, `lib/table-source.ts`): in the
editable preview `table`, `td` and `th` are mapped to editor components (public pages keep the
plain elements). The table is found by `data-source-line-start` (GFM header line or the line of
`<table`), cells by DOM `tr.rowIndex` / `td.cellIndex`, which equal the source row and cell order
(a headerless pipe table renders an empty header row first: offset 1). Leaving a cell replaces
only that cell's text; structural edits re-serialize the table. Merges and widths write an HTML
`<table>`: `colgroup`/`col` are allowlisted in `sanitizeSchema` (`colspan`/`rowspan`/`style`/
`align` come from the default `'*'` list), `<colgroup>` is written on one line (whitespace text
inside it is invalid DOM nesting for React), and markdown in the cells renders through the generic
raw-HTML path of `rehypeMarkdownChildren` (rawOrigin text). An HTML block ends at a blank line, so
the serializer never writes one inside the table and adds one after `</table>` when text follows
directly. A pipe table whose header cells are all empty is the "no header row" form; CSS hides
that `<thead>`. Tables inside re-parsed content (e.g. a `<question>` prompt) have no source line and get no gizmo; tables in `<flex-item>`/`<tab-item>` keep theirs (delimitContainerTags lets CommonMark parse them in place).

**Selection format toolbar** (`components/dashboard/selection-format-toolbar.tsx`,
`lib/preview-selection.ts`, `lib/text-color-source.ts`): maps a DOM text selection in the
editable preview to a character range without an offset map. The selected `p`/`li`/`h*` must
carry its own `data-source-line-start`; the lib parses the source (same blank-line
normalization as `preprocessMarkdown`, via `normalizeBlankLines`) and lists the visible
characters of the paragraph on that line with their offsets (whitespace ignored, a formula =
one placeholder). If they differ from the block's DOM characters, nothing is written. The
callout body paragraph (rebuilt by remarkCallouts, no position) uses the blockquote's line and
matches the end of the source characters. A markdown table cell (`td`/`th`) uses the table's
line plus the DOM row/column index. A selection inside one KaTeX formula is mapped to TeX
offsets by rendering the formula again with each token wrapped in `\htmlClass{es-tok-N}`
(`lib/tex-color.ts`, `instrumentTex`); the glyph sequence must equal the page's render,
otherwise the whole formula is used. `colorTexRange` then widens the range to whole TeX items.
Writes replace the whole content via `onSourceRewrite`, like the other gizmos.

**Deferred: exact source ranges (offset map).** The robust fix is to address
an element by its character range instead of pattern + line + count:

1. `preprocessMarkdown` returns an offset map (processed offset → original
   offset), not only a line map. Each preprocessing step must report its
   insertions/deletions. This is the hard part — today's `lineMap` is built by
   diffing lines and knows nothing about columns.
2. `rehypeSourceLine` adds `data-source-start` / `data-source-end` from
   `node.position.start.offset` / `end.offset`, mapped through the offset map.
3. One helper replaces `content.slice(start, end)`, after checking the slice
   still matches the expected tag (stale render → no-op, never a wrong edit).
   No regex search, no fence check, no twin counting.
4. Apply it as a CodeMirror transaction on that range instead of replacing the
   whole document, so undo history and cursor survive.

Rough effort: offset map ~1 day, migrating all gizmos to the helper ~½ day,
CodeMirror range transactions ~½ day. Not done yet (2026-11-07): line + nth
covers the realistic cases; revisit when gizmo edits should be undo-friendly.

## Debugging Tips

**Plugin not running:** check TypeScript types (especially `tree: Root` parameter). Add `console.log()` to verify execution.

**Wrong output:** plugin order matters. File resolver must run before image processing.

**Hydration fails:** custom element attributes missing or HTML entities not decoded.

**Theme not switching:** CSS classes not applied or images not duplicated.
