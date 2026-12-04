# Writing Your Content

The Eduskript editor is split-screen: **markdown source on the left, live preview on the right**. As you type, the preview updates in real time. Both panes scroll-sync — scroll the source, the preview follows, and vice versa.

---

## The editor at a glance

![Editor layout: source on the left, live preview on the right](editor-layout.excalidraw)

The toolbar covers the basics: bold, italic, headings, lists, links, images, code blocks, callouts, math, color picker, file insertions. Select text (in the editor or directly in the preview) and a small toolbar appears above it with bold, italic and the text colors, like Word's mini toolbar. Most teachers settle into a workflow of typing markdown by hand for the small stuff and clicking the toolbar for the bigger components (Excalidraw drawings, code editors, callouts).

---

## Standard markdown — what works as expected

Eduskript uses **CommonMark + GitHub-Flavored Markdown** as a base, then adds custom extensions on top.

| Syntax | Result |
|--------|--------|
| `# Heading 1` | top-level heading |
| `## Heading 2` | second-level heading |
| `**bold**` | **bold** |
| `*italic*` | *italic* |
| `***both***` | ***both*** |
| `` `inline code` `` | `inline code` |
| `~~strikethrough~~` | ~~strikethrough~~ |
| `==highlight==` | highlighted text |
| `[link text](https://example.com)` | hyperlink |
| `![alt text](image.png)` | image (uploaded file) |
| `> blockquote` | block-quoted text |
| `- list item` | unordered list |
| `1. numbered` | ordered list |
| `- [ ] task` | task list with checkbox |
| Pipe tables | full GFM table support |
| `---` | horizontal rule |
| Triple backticks ` ``` ` | code block |

**Headings** are special — they auto-generate the page outline (table of contents in the right sidebar) and become anchor links you can share directly.

---

## Hover toolbars in the preview

Hover your mouse over rendered content in the preview pane and contextual toolbars appear:

- **Hover an image** → resize handles, alignment buttons, alt-text editor
- **Hover a code editor** → "Insert above / below" arrows, edit settings (id, language, db)
- **Hover an Excalidraw drawing** → "Open in editor" to modify
- **Hover a callout** → change the type, toggle collapsed/expanded
- **Hover a video** → poster picker, autoplay/loop toggles

This is the fastest way to tweak a component once it's in the page — no need to memorize attribute syntax.

---

## Tables

**Insert > Table** opens a grid: pick rows × columns and a pipe table with placeholder text lands at the cursor.

In the preview you edit a table like in Word:

- **Click a cell** to edit it in place. You type the cell's markdown (`**bold**`, `[link](…)`, `$x^2$`); a line break becomes `<br>`, a `|` is escaped for you.
- **Tab / Shift+Tab** move to the next / previous cell. Tab in the last cell adds a row. **Escape** discards the change in the cell.
- When you leave a cell, only that cell changes in the source.
- A bar above the table: insert a row above/below, delete the row, insert a column left/right, delete the column, align the column (left/center/right), header row on/off.
- **Merge cells:** drag across cells (or click one and Shift+click another), then **Merge**. **Split** undoes a merge.
- **Column widths:** drag the border between two columns.

A table stays a markdown pipe table as long as markdown can express it. Merged cells and column widths cannot be written as a pipe table, so the table is rewritten as an HTML `<table>` (the bar says *Converted to HTML table*). The cell text stays markdown. An HTML table stays HTML, also after you split all merged cells again.

Limits: a header row without text is the "no header row" form and is hidden. A table inside a quiz question's text has no source line in the preview and cannot be edited this way (edit it in the source). HTML tables with `<tfoot>` or a table inside a table are not editable in the preview.

---

## The top-bar features

| Button | What it does |
|--------|--------------|
| **Save** | Save your draft (`Ctrl+S` works too). Auto-saved every few seconds. |
| **Preview** | Open the rendered page in a new tab — see exactly what students see. Works for drafts. |
| **Publish** | Toggle the page between draft / published / unlisted. |
| **Manage** | Drawer with the skript's settings, page list, file/video panels. |
| **Files** | File panel for uploads (images, PDFs, databases, code). |
| **Videos** | Video panel for uploaded videos (hosted in Switzerland). |
| **AI ✨** | AI Edit — describe a change, the AI generates a diff for you to review. |
| **Fullscreen** | Hide everything else; just editor + preview. |

---

## Two ways to write the same thing

For most things, you can use **markdown** OR **HTML**. Markdown is shorter; HTML lets you set extra attributes.

```markdown
![A school of fish](fish.jpg)

<image src="fish.jpg" alt="A school of fish" width="50%" align="right" wrap />
```

Both render an image. The first uses the file's full width. The second floats the image right at 50% width with text wrapping around it.

The same applies to code editors, videos, callouts, plugins — pick whichever feels natural for the case at hand.

> [!warning] Custom HTML rules
> Custom Eduskript components must be **lowercase** with **string-quoted attribute values**. No JSX, no PascalCase.
> - ✅ `<code-editor data-language="python">`
> - ❌ `<CodeEditor language="python">` (PascalCase)
> - ❌ `<code-editor data-id={pageId}>` (JSX expression)
>
> Most modern browsers tolerate uppercase tags but Eduskript's renderer normalizes everything to lowercase before parsing.

---

## Drafts auto-save, and version history

Every page change is saved automatically. You can also:

- **Manually create a version** — adds a labeled snapshot to the version history
- **Restore an older version** — picks an old snapshot and replaces the current draft
- **Auto-versions every 100 keystrokes** — accidental deletes are recoverable

Find version history in the page editor's overflow menu (`⋯`).

---

## Mobile and tablet editing

The editor is responsive. On a phone, the preview collapses into a tab — you swipe between source and preview. Touch-friendly toolbar with bigger hit targets. Drawing on the page (annotations) works with finger or stylus.

That said, this is a tool for teachers — most of the heavy lifting happens at a desk. The mobile editor is for last-minute tweaks, not full lesson authoring.

---

## Drawing straight lines and shapes

Freehand is fine for notes, less so for axes, tangents and boxes. Two ways to get clean geometry, both available to anyone drawing on a page — teacher or student, mouse, stylus or finger:

| | |
|---|---|
| **Hold Shift while drawing** | The stroke becomes a straight line from where you started to where the pointer is now, its angle snapping to 15° steps — horizontal, vertical and 45° come out exact. Let go of Shift and you are back to freehand. |
| **Hold still for half a second, then lift** | The stroke is recognised and redrawn: a roughly straight one becomes a line, a closed round one a circle, a boxy one a rectangle. Anything that doesn't clearly fit is left exactly as drawn. |
| **Hold still, then keep drawing** | Once a line has snapped, it stays straight: moving on only moves its endpoint. Close to horizontal or vertical (within 4°) it lands exactly on the axis. |

The result is an ordinary stroke — the eraser, undo, sharing with a class and the AI feedback all treat it like anything else you draw.

**Straight lines stay editable.** With no pen or eraser selected, hover a straight line: a handle appears at each end. Drag a handle to move that end, drag the line itself to move the whole thing. Circles, rectangles and freehand strokes are not editable this way — for those, erase and redraw.

---

## Productive habits

> [!tip] Use the toolbar for what's hard to type
> Code editors, Excalidraw drawings, callouts, and color spans have just enough syntax that the toolbar saves time. For prose, headings, lists, and emphasis, type by hand — it's faster.

> [!tip] Headings are your outline
> Use `##` for major sections and `###` for sub-sections. Students see them in the right-side outline, can click to jump, and can share anchor links.

> [!tip] Preview on a real device
> Click Preview, copy the URL, open it on your phone or a colleague's laptop. Catches font-size and layout issues that only show up at certain widths.
