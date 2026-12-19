/**
 * Auto-generated syntax reference for the AI assistant.
 * Pulls from actual plugin implementations to stay in sync.
 */

import { calloutTypes } from '@/lib/remark-plugins/callouts'
import { TIKZ_PACKAGES } from '@/lib/tikz/document'

/**
 * pageSlug of the user that owns the built-in plugins (mod-calc, cipher-lab, etc.).
 * Configurable via BUILTIN_PLUGIN_OWNER env var; defaults to "eduadmin",
 * which is autoseeded on every deployment.
 */
const BUILTIN_PLUGIN_OWNER = process.env.BUILTIN_PLUGIN_OWNER || 'eduadmin'

/**
 * Generates markdown syntax documentation for the AI assistant.
 * This ensures the AI always knows about current supported features.
 */
export function generateSyntaxReference(): string {
  const sections: string[] = []

  // General rules
  sections.push(`## HTML Component Rules

All custom tags and attributes must be **lowercase** with **string values**. This is not MDX — no PascalCase tags or JSX expressions.

**Self-closing tags** are supported and preferred for components without children: \`<plugin src="eduadmin/mod-calc" />\`. Do NOT expand them to open+close pairs.

**Correct:**
\`\`\`html
<plugin src="eduadmin/mod-calc" formula="rsa-enc" />
<plugin src="eduadmin/color-sliders" />
<question id="q1" type="single">...</question>
\`\`\`

**Wrong:**
\`\`\`html
<Question id="q1" type="single">          <!-- PascalCase tag -->
<plugin src="eduadmin/mod-calc" formula={rsa}>  <!-- JSX expression -->
\`\`\`

PascalCase/camelCase doesn't error — the parser silently lowercases both tag AND attribute names before anything else runs. So \`<Question>\` becomes \`<question>\` (harmless), but an attribute like \`startTime\` silently becomes \`starttime\` and the component receives nothing — a much quieter failure than an error. Always author tags and attributes lowercase (kebab-case for multi-word attributes) to begin with.`)

  // Callouts
  const baseTypes = Object.entries(calloutTypes)
    .filter(([key, value]) => key === value)
    .map(([key]) => key)

  const aliases = Object.entries(calloutTypes)
    .filter(([key, value]) => key !== value)
    .map(([alias, base]) => `${alias} → ${base}`)

  sections.push(`## Callouts (Obsidian-style)

**CRITICAL SYNTAX:** The title MUST be on the SAME LINE as \`[!type]\`. Never put the title on a new line.

Syntax: \`> [!type] Title text here\` (title on same line!)
Collapsible: \`> [!type]- Title\` (closed) or \`> [!type]+ Title\` (open)
Margin box: \`> [!type|margin] Title\` puts a small box in the right page margin, level with the block after it (inline in reading mode and print). Works with every type.
Wheel of science (which step students do themselves): \`model\`, \`predict\`, \`test\`, \`generalize\` (German: modell, vorhersagen, prüfen/pruefen, verallgemeinern), usually as \`> [!vorhersagen|margin]\` right before the task; without a title the keyword is the title.

**Base types:** ${baseTypes.join(', ')}

**Aliases:** ${aliases.join(', ')}

**CORRECT examples:**
\`\`\`markdown
> [!tip] Pro Tip
> This is helpful information.

> [!warning] Wichtiger Hinweis
> Be careful with this.

> [!lernziele] Lernziele
> - Objective 1
> - Objective 2

> [!info]- Click to expand (starts collapsed)
> Hidden content here.
\`\`\`

**WRONG - DO NOT DO THIS:**
\`\`\`markdown
> [!tip]
> **Pro Tip**
> Content here.
\`\`\`
The title "Pro Tip" must be on the \`[!tip]\` line, not below it!`)

  // Code Editors
  sections.push(`## Interactive Code Editors

Syntax: \`\`\`language editor [options]\`\`\`

**Executable languages** (the editor actually runs the code):
- \`python\` - Pyodide / Skulpt, runs in the browser
- \`javascript\` - sandboxed Web Worker, no DOM access
- \`sql\` - sql.js (SQLite WASM), needs \`db="..."\`
- \`html\` - sandboxed iframe with a live preview pane (see below)

Other language identifiers (java, cpp, go, rust, php, css, json, yaml, xml, …) only get syntax highlighting when used with \`editor\` — there is no runtime to execute them.

**Options:**
- \`single\` - Hide file tabs for simple examples
- \`exam\` - Exam mode: pair with a \`python-check\` block to grade silently. The student runs the code but does NOT see whether checks passed (no green/red feedback, no solution reveal). Use for graded assessments; use plain \`python editor\` (no \`exam\`) for practice exercises where students should see immediate feedback.
- \`id="unique-id"\` - Persistent state across page loads. **Required** when pairing with \`python-check\` (the check uses \`for="<id>"\`).
- \`file="name.py"\` - Multi-file editor: repeat the fence with the same \`id\` and a different \`file=\` to add a tab. \`\`\`python editor id="ex1" file="main.py"\`\`\` followed by \`\`\`python editor id="ex1" file="helper.py"\`\`\` merges into one two-tab editor. Not wired up for \`html\` yet (one file per HTML editor).
- \`assets="a.csv,b.png"\` - Teacher-attached read-only files (resolved from skript file storage) the student's code can open, e.g. \`pd.read_csv('a.csv')\`. Python only.
- \`allow-upload\` / \`accept="image/*,.csv"\` - Lets the student upload their own file into the editor (in-browser only, never sent to the server); \`accept\` restricts the file picker by MIME type/extension. Python only.
- \`toolbox="befehle.py"\` - Pinned toolbox tab (cube icon, cannot be closed or renamed) bound to the skript-scoped file of that name: every editor in the skript with the same \`toolbox\` edits the same file, and any Python editor can \`from befehle import *\`. The file is created (\`# Ihre Werkzeugkiste\`) on the student's first edit; until then an import fails with ModuleNotFoundError, AURORA shows \`error.module\` and the tab flashes. Per student, on-device for anonymous visitors, synced when logged in. Works with \`single\` (the tab row then shows main + toolbox). Python only.
- \`locked="1,4-6"\` - Lines of the starter code the student cannot edit (1-based, comma-separated, ranges allowed). They stay part of the program and run normally; shown with a grey background. Locks follow the line when students add lines above it. First file only.
- \`db="database.db"\` - For SQL: specify database file
- \`solution="SELECT ..."\` - For SQL: expected solution query. Enables automatic pass/fail verification after each run. Multi-line solutions use \`\\n\` literals: \`solution="SELECT a, b\\nFROM t"\`
- \`schema-image="name"\` - For SQL: override the auto-generated ER diagram with a specific Excalidraw/image asset instead of deriving it from \`db\`
- \`height="500"\` - Pixel height of the editor. For HTML, this is the total height of the editor + preview pane (default 400).
- \`output-only\` - Auto-runs once on load and starts with the code panel collapsed, so only the output/plot shows. Ideal for displaying a matplotlib figure without the reader running anything. The reader can click "Show code" to reveal, edit, and rerun. Works with \`python\`; combine with \`height="..."\` to size the plot area.

Both the code panel and the plot panel can be collapsed and re-opened live (buttons on each panel); the Run button stays reachable while the code panel is collapsed.

Examples:
\`\`\`markdown
\`\`\`python editor
print("Hello, World!")
\`\`\`

\`\`\`sql editor db="netflix.db"
SELECT * FROM movies LIMIT 10;
\`\`\`

\`\`\`sql editor db="chinook.db" solution="SELECT Name FROM Track"
-- Schreib deine Abfrage hier
\`\`\`

\`\`\`javascript editor single
console.log("Simple example");
\`\`\`
\`\`\`

### HTML editor (live preview)

\`\`\`html editor\`\`\` renders a split view: CodeMirror on the left, a sandboxed iframe on the right that re-renders ~500 ms after each keystroke. Use it to teach HTML/CSS/JS together — students see the page they are building as they type.

\`\`\`markdown
\`\`\`html editor
<style>h1 { color: crimson }</style>
<h1>Hallo</h1>
<button onclick="alert('Klick!')">Klick</button>
\`\`\`
\`\`\`

Behaviour and constraints (different from the other editors):
- The iframe sandbox is \`allow-scripts allow-modals allow-forms\`. Inline event handlers, \`<script>\`, \`alert\`/\`prompt\`, and \`<form>\` work. There is no \`allow-same-origin\`, so user code cannot reach Eduskript's window, cookies, or storage. There is no \`allow-top-navigation\`, so the host tab cannot be redirected.
- External resources (CDN scripts, Google Fonts, remote images) load normally — no CSP blocks them.
- No \`exam\` mode and no \`python-check\` pairing — HTML editors are not auto-graded.
- One file per editor for now; \`file=\` multi-block grouping is not yet wired up for HTML.
- \`id\` and \`height\` work as documented above; persistence and Reset behave like the other editors.

### Python Checks (auto-grading)

Pair a \`python editor\` with a \`python-check\` block to verify student code with \`assert\` statements. The editor MUST have an \`id\`, and the check block references it via \`for="<id>"\`. The check block is never rendered — it only runs when the student clicks "Check".

\`\`\`markdown
\`\`\`python editor id="fib"
def fibonacci(n):
    # Your code here
    pass
\`\`\`

\`\`\`python-check for="fib" points="10" max-checks="5"
assert fibonacci(0) == 0, "fibonacci(0) should return 0."
assert fibonacci(1) == 1, "fibonacci(1) should return 1."
assert fibonacci(5) == 5, "fibonacci(5) should return 5."
\`\`\`
\`\`\`

**python-check attributes:**
- \`for="<id>"\` — **required**, must match the editor's \`id\`
- \`points="<n>"\` — optional score value
- \`max-checks="<n>"\` — optional limit on check attempts

**Available in checks:**
- All names defined by the student's code (variables, functions) are accessible directly.
- \`output\` — the student's captured **stdout as a single string** (not a list). Includes trailing newlines from \`print()\`. To compare line-by-line, use \`output.splitlines()\` against a list of strings, or compare \`output\` against a literal string with \`\\n\` separators. **Never** compare \`output\` directly to a list — \`str == list\` is always \`False\`.
  - ✅ \`assert output.splitlines() == ["0", "1", "Done!"], "..."\`
  - ✅ \`assert output == "0\\n1\\nDone!\\n", "..."\`
  - ✅ \`assert "Done!" in output, "..."\`  (substring check)
  - ❌ \`assert output == ["0", "1", "Done!"], "..."\`  (always fails)

**Writing good checks — DOs and DON'Ts:**

- ✅ **Test behavior directly.** Each \`assert\` should test one observable outcome (an output, a return value, a side effect).
- ✅ **The message is the test name shown to the student.** Plain strings work: \`assert fn(5) == 25, "fn(5) should return 25."\` So do f-strings — \`{var}\` placeholders are evaluated at runtime against the student's namespace, so \`f"got {x}"\` renders the actual value. If a placeholder can't be evaluated (variable out of scope, bad expression) it falls back to \`…\` so the student never sees raw braces.
- ✅ **Optional pass message** via a \`|\` separator: \`"fail message|pass message"\`. The fail message shows on failure, the pass message shows on success. Without \`|\` the same message is shown for both states — use that for a neutral test description. Example: \`assert fn(5) == 25, f"fn(5) should return 25 but got {fn(5)}.|Nice — fn(5) = 25!"\`
- ❌ **Don't add preflight checks that pass on stub code**, e.g. \`assert "fn_name" in globals()\` or \`assert result is not None\`. These pass *before the student does anything*, inflating the score from 0% to ~30% and giving false reassurance. If the student's function is missing, the runner already surfaces a clear error on every test that uses it — that's enough.
- ✅ **For open challenges with multiple valid solutions**, test *behavior* with multiple inputs/edge cases, not implementation form. Example: \`assert "umbrella" in advise(10, True).lower(), "Cold rainy weather should suggest an umbrella."\`
- ❌ **Don't repeat the same test path with different inputs**. Three asserts that all hit the same code branch waste score signal.

If you omit \`for\` or the editor \`id\`, the check block is silently dropped.

**Multi-stage checks:** several \`python-check for="x"\` blocks targeting the same editor become ordered stages (document order = stage order) instead of one flat check — the student clears one stage before the next unlocks. Each stage can add \`gate-at="<points>"\` (minimum score to unlock the next stage) and \`label="..."\` (stage name shown to the student).

### Copy button (plain, non-\`editor\` code blocks)

A fenced block WITHOUT \`editor\` (just \`\`\`python \`\`\`) is not interactive — it's a read-only, syntax-highlighted display block (see the "Code Blocks" reference for plain blocks and inline code). It shows a copy button on hover; add \`copy=false\` (or \`no-copy\`) to the info string to hide it, \`copy\`/\`copy=true\` to force it on. Hidden by default on exam pages.

### Line annotations (plain, non-\`editor\` code blocks)

Mark individual lines of a read-only block as added, removed, highlighted or focused — Shiki's notation, stripped from the code before it renders:

\`\`\`python
import turtle
import os              # [!code ++]
ship = turtle.Turtle() # [!code ++]
turtle.done()          # [!code --]
window.tracer(0)       # [!code highlight]
ship.setx(new_x)       # [!code focus]
\`\`\`

- \`++\` green (added), \`--\` red (removed), \`highlight\` neutral tint, \`focus\` blurs every other line until the block is hovered.
- \`[!code ++:3]\` applies the mark to that line and the 2 following — useful for a block of new lines.
- A line whose only content is the marker becomes an empty added line.
- Any comment token works (\`#\`, \`//\`, \`--\`, \`;\`, \`%\`, \`/* */\`, \`<!-- -->\`), and the comment is removed with the marker.
- Without comments: line ranges in the info string — \`\`\`python {2,5-7} add={3-4} del={9} focus={1}\`\`\` (a bare \`{...}\` means highlight).
- Colour tints for colour coding (no diff sign): \`red\`, \`green\`, \`blue\`, \`yellow\`, \`purple\` — \`\`\`sql red={2} green={3} blue={4}\`\`\` or \`-- [!code blue]\`. Use them to match coloured tables or diagrams (same tints as \`rgb(248 113 113 / .22)\`, \`rgb(74 222 128 / .22)\`, \`rgb(96 165 250 / .25)\`, \`rgb(250 204 21 / .25)\`, \`rgb(192 132 252 / .22)\`).
- Only plain blocks; an \`editor\` block keeps its text verbatim (students edit it).

### Kara (grid world)

Pair a \`python editor\` (with \`id\`) with a \`kara-world\` block to get a Kara level: code on top, a sci-fi top-down world below. Run executes the whole program, then the world replays it line by line — students step forward/back (buttons, ←/→, slider), see the current line highlighted, sensor results (\`wall_front() → False\`) inline in the code and prints per step; the program's variables appear as labelled boxes under the world with their value at the current step (no config). Story events (terminal logs, evidence chips) and the level result pop up as message cards; solved levels save stars and evidence per student.

\`\`\`python editor id="k1"
while not on_exit():
    move()
\`\`\`

\`\`\`kara-world for="k1" tile="40"
#########
#>..*..E#
#########
===
#########
#>.*...E#
#########
---
goal: exit, collect
energy: 20
memory: 4
intro: Frachtraum B. Holen Sie das Fass und verschwinden Sie. | speaker=BRANDT
chip: log-1 | Webers Laborbuch | Gerald ist weg. | speaker=WEBER
aurora.win: Beeindruckend.
\`\`\`

- Several grids separated by \`===\` are variants: students pick the world for Run (‹ World 2/3 ›) and press **Test all worlds** to run every variant; with several variants stars are saved only from Test all worlds (minimum over all worlds), so a hardcoded answer cannot earn stars. Config lines after \`---\`.
- Grid legend: \`.\`/space floor, \`#\` wall (auto-joined), \`x\` crate / \`T\` table / \`P\` desk / \`L\` locker / \`R\` red barrel / \`Y\` yellow barrel, \`K\` stacked coffee crates (obstacles), \`*\` green barrel (put/remove), \`B\`/\`M\` box (pushable), \`o\` box target, \`O\` box on target, \`c\` evidence chip (picked up by walking over it), \`D\` closed door, \`d\` open door, \`=\`/\`|\` laser, \`S\` switch (\`press_switch()\` toggles ALL doors and lasers), \`~\` acid (Kara falls in), \`E\` exit (place it IN a wall row, directly above a floor cell: MOP-7 must turn north and drive into it; drawn as an open door), \`t\` terminal (\`read_log()\` while facing it), \`s\` slime (decoration), \`q\` broken box target (looks like \`o\`, but \`on_target()\` is always False there), \`a\` open airlock (a box pushed onto it is gone; Kara drives over it), \`m\` music switch (\`press_switch()\` there turns every \`~\` into a walkable slime bridge (Gerald) and back; doors/lasers unaffected; a plain \`S\` never touches acid), \`g\` acid that starts bridged, \`> < ^ v\` Kara. The world wraps at the edges — close it with \`#\`.
- Config: \`output: 10 | 7 | 14\` (goal: the last printed line must equal the value of the current variant, by index; one value = all variants), \`goal: exit, collect, boxes, chips, logs\` (all must hold; \`logs\` = every terminal read with \`read_log()\`; \`target\` = Kara ends on a target cell \`o\`, e.g. a charging pad), \`intro: text | speaker=BRANDT | audio=file.mp3\` (repeatable level briefing shown as a card with portrait and a Listen button ABOVE the editor; several lines = short dialogue in order; speaker defaults to AURORA; collapses to one line once solved), \`door.ask: zaehle_faesser = 4 | 2 | 7\` (door code: a \`move()\` into a closed door \`D\` first calls the student's function without arguments — traced, its actions cost energy and their side effects stay; the door opens when the return value equals this variant's value (\`True\`/\`False\` must be a bool, anything else compares as str); wrong answer = error sub door_code, function missing = door_missing (needs \`from befehle import ...\` when it lives in the toolbox); repeatable: the i-th door in reading order asks the i-th line, the last line covers the rest), \`aurora.door.ok: text\` (card when a door code was right; no default), \`energy: N\` / \`memory: N\` (2nd/3rd star: actions / program statements), \`id: level-id\` (progress key), \`log: text | speaker=NAME | audio=file.mp3\` (one per terminal, reading order), \`chip: id | title | text | speaker=… | audio=… | look=cup\` (one per chip; look = map sprite: cup, note, logbook, datachip (default), camera, bottle), \`aurora.start|win|fail|loop|error: text | audio=…\` (start = idle line under the world), \`aurora.error.<sub>: text\` (AURORA comment per error class; sub = wall, terminal, door, laser, box, acid, item, no_item, no_switch, no_terminal, door_code (\`{name}\`, \`{got}\` = the returned value, \`{want}\` = eine Zahl / True oder False / ein Text), door_missing, name, module, indent, syntax, type, recursion, forbidden (exec/eval/compile/__import__/globals/setattr refuse the run; \`{name}\` = the name), tamper (an attribute starting with _, e.g. \`kara._w.x = 9\`, refuses the run), locked (a loop the level forbids, \`{name}\` = for/while); lookup error.<sub> → error → built-in German default), \`aurora.lint.<code>: text\` (AURORA's comment on a static check when the run does not win; code = bare_call (\`turn_right\` without ()), sensor_no_call (\`if wall_front:\`), no_return (printing function used in a condition), never_called (def never called), indented_call (main program indented into the last def; \`{name}\` = that def), toolbox_call (a call outside any def in befehle.py ran on import; \`{name}\` = 'befehle.py:<line>'); \`{line}\` and \`{name}\` are filled in), \`aurora.fail.3: text\` (replaces aurora.fail from the 3rd failed run in a row), \`aurora.fail.<goal>: text\` (replaces aurora.fail when that goal is the FIRST missing one, order exit, collect, boxes, chips, logs, output; the English goal list always shows too), \`aurora.win.memory\` / \`aurora.win.energy\` (replace aurora.win when the goal was reached but that limit was exceeded), \`forbid: for, while\` (refuse runs using these loops, error sub locked), \`steps: 400\` (step limit of a run, default 50000; low values let an endless loop end quickly with aurora.loop), \`under: E\` (the cell under Kara's start is this legend char in every world, e.g. start on the exit; not for walls, terminals or chips). Without level lines AURORA uses built-in German defaults for win/fail/loop/error, \`music: file.mp3\` (ambient loop, off until turned on).
- Generated worlds: \`generate: <kind> key=value …\` (repeatable) appends deterministic variants after the hand-drawn grids (a grid before \`---\` is optional). Ranges \`a..b\` or one number. \`corridor len=5..14 items=0..3 count=6\` (1-row corridor, Kara west facing east, exit at the east end, green barrels in between), \`room w=3..7 h=2..5 slime=all|0.3 count=5\` (closed room, Kara top-left facing east, green barrels on every cell or with probability p, no exit — use \`goal: collect\`), \`maze w=9 h=9 loops=0 count=6\` (perfect maze, odd size incl. outer walls, Kara at (1,1) facing east, exit at the farthest dead end; \`loops=k\` removes k walls and puts the exit where neither the right- nor the left-hand rule ever comes — for a deliberately failing wall-follower level), \`stairs steps=3..8 count=4\` (staircase down to the south-east: move, n × stufe, move). Seed: \`seed=…\` or the level \`id:\`, else the line itself — the same text always gives the same worlds (browser and checker agree). \`place: c far\` puts a chip (any floor legend char) on the reachable cell farthest from Kara in every generated world. Max count 20.
- Aftermath (after-win replay): \`aftermath: <generate spec>\` or a grid after a line \`=== aftermath\` (before \`---\`; the grid wins) = a hidden world that is NOT a variant. After a win (one-world level, or Test all worlds won) the editor runs the same program once more there; the panel shows the \`aftermath.text: …\` card (default AURORA «Ich habe Ihr Programm kurz in der Schleuse getestet. Nur kurz.»), then plays it fast with an «Airlock test · not scored» banner. Never counts for stars. \`aftermath.end: text\` = card at its end (default: normal result line, e.g. aurora.loop at the step limit), \`aftermath.steps: N\` = its step limit (default 300). Plays automatically once per page view; afterwards a rocket button replays it.
- Archive: \`archive: true\` saves the student's program at each win (per student, local + synced when logged in, no teacher view). \`<kara-archive of="<level id>" title="…">\` (blank line, a \`\`\`python fence with fallback code, blank line, \`</kara-archive>\`) shows it read-only in a terminal frame (default header «Archiv · Wartungsauftrag 4471 · Tag 120, 23:41»); without a saved program it shows the fallback (fence, or \`fallback="line1\\nline2"\`). Level id = \`id:\` of the kara-world block, else the editor id.
- Debugger: the replay controls have a «Step over / Step into» toggle (shown when the run went through a helper file). Step over (default): the line marker stays on the call in main.py, every action still animates. Step into: the editor switches to the helper tab (e.g. befehle.py) and marks the line the action ran on. The counter shows the call depth (\`depth 3\`). Level config \`debug: into\` starts in step-into mode (recursion levels).
- Call stack: level config \`callstack: on\` shows the running function calls as stacked retro dialog windows over the world (\`treppe(n=3)\`, \`treppe(n=2)\`, … newest on top, Büroklämmerli on the top one, max 12 + \`+ N more\`); each return closes windows. A RecursionError floods the world with windows, then AURORA's recursion line (\`aurora.error.recursion\`). For recursion levels.
- Portraits: skript file \`portrait-<speaker>.png\` (lower-case speaker name). Audio/music names resolve against skript files.
- \`tile="40"\`: max tile size in px (default 48).
- \`code-width="20"\` (on the \`kara-world\` fence): initial code width in % for the side-by-side layout (default 50). Students can switch to code-above-world with a toolbar button.
- Commands (no import needed): \`move()\`, \`turn_left()\`, \`turn_right()\`, \`put_barrel()\`, \`remove_barrel()\`, \`press_switch()\`, \`read_log()\`; sensors \`wall_front/left/right()\`, \`box_front()\`, \`door_front()\`, \`laser_front()\`, \`acid_front()\`, \`terminal_front()\`, \`on_barrel()\`, \`on_switch()\`, \`on_exit()\`, \`on_target()\`. camelCase aliases and the original Kara names (\`tree_front\`, \`on_leaf\`, …) work too.
- Data sensors (free, 0 energy; shown inline as \`scan() → ['leer', 'fass']\`): \`scan()\` → list of what lies ahead, nearest first, up to the next wall (wall not included; a terminal or closed door is the last entry): \`'leer'\`, \`'fass'\`, \`'kiste'\`, \`'schleim'\`, \`'tuer'\`, \`'laser'\`, \`'saeure'\`, \`'terminal'\`, \`'chip'\`, \`'ausgang'\`, \`'schalter'\`, \`'ziel'\`, \`'schleuse'\`, \`'bruecke'\` (bridged acid). \`position()\` → \`(x, y, richtung)\`, x right, y down, (0, 0) top left, richtung \`'N'\`/\`'O'\`/\`'S'\`/\`'W'\`. \`ship_map()\` → list of strings, the CURRENT world in legend chars (\`karte[y][x]\`; MOP-7 not drawn, its cell shows what is under it; open door \`d\`, laser off \`.\`). \`look_at(x, y)\` → one legend char (IndexError outside the grid), each call counts as a look: result detail «Looks 40/50»; config \`looks: N\` = limit, the energy star then needs energy AND looks within their limits.
- Marks (free, 0 energy; for making BFS / Dijkstra visible): \`mark(v)\` writes a label (str(v) at most 3 chars, e.g. a distance) on MOP-7's cell, \`mark_at(x, y, v)\` on any cell without moving, \`marked()\` → the value on the current cell as given (int stays int) or None. \`mark(None)\`/\`mark('')\` wipes. Marks show as small cyan labels and replay step by step (the wave grows line by line). \`ship_map()\` does not show marks; bridged acid shows as \`g\`.
- Field costs: \`costs: s=3\` (config; several: \`costs: s=3, o=2\`) — a \`move()\` that ends on a cell with that legend char (static look: \`s\` slime, \`o\`, \`a\`, \`E\`, …) costs N energy instead of 1; turns and other actions stay 1. Pairs with \`energy: N\` for Dijkstra levels (shortest ≠ cheapest).
- Level data: \`data: postfach = ["Rechnung", "Spam", "Gerald"] | ["Spam"]\` (config, repeatable, one variable per line) defines a global variable in the student's code, per variant by index like \`output\` (one value = all variants). Value = JSON or a Python literal (\`('A', 3)\`, \`'text'\`, \`True\`), or \`@manifest.json\` = skript file with JSON (\`data: manifest = @manifest-1.json | @manifest-2.json\`). \`|\` inside quotes/brackets does not split. Missing value/file = ValueError before the program runs.
- \`<evidence-board title="Fallwand"></evidence-board>\` shows the evidence the student collected across the skript. Optional \`levels="w1-,w2-"\`: only evidence from levels whose id starts with one of these prefixes (no spoilers from later pages).
- \`<theme-toggle></theme-toggle>\` renders the light/dark mode button inline (e.g. «Wir empfehlen den Darkmode: <theme-toggle></theme-toggle>»).
- \`<page-nav></page-nav>\` (anywhere, typically at the bottom) shows previous / next page of the skript (published, not unlisted).
- Limit: 50'000 executed lines. \`python-check\` does not work with Kara editors.

### Turtle auto-grading

Turtle exercises are gradeable through the same \`python-check\` mechanism. Pyodide's stdlib doesn't ship turtle, so the runner installs a recording stub that captures every move into a global \`turtle_path\` list (tuples of \`(x, y, pen_down)\`). Three helper functions are then available inside any \`python-check\`:

- **\`turtle_solution_matches(solution_code, tolerate_rotation=True, match_colors=False)\`** — preferred. Pass a string of teacher-written turtle code; the runner exec's it through the same recording stub and compares the figures. No need to enumerate vertices by hand. Set \`match_colors=True\` to also require each segment to have the same pen color in solution and student (call \`t.color("red")\` etc. consistently on both sides — strings are compared lowercased).
- **\`turtle_matches(expected, tolerate_rotation=True)\`** — comparison against a hand-written list of segments \`[((x1,y1),(x2,y2)), …]\`. Use when the figure is short enough to type out.
- **\`turtle_path_matches(expected, tolerance=1.0, tolerate_rotation=True)\`** — strict vertex-order comparison. Use only when the order of moves is part of the exercise; for "did the student draw the right figure?" use \`turtle_solution_matches\` or \`turtle_matches\`.

All three are translation-invariant (bounding-box origin) and, by default (\`tolerate_rotation=True\`), try the four cardinal rotations — pass \`tolerate_rotation=False\` if orientation is part of what you're grading. \`turtle_matches\` and \`turtle_solution_matches\` compare the **set of drawn segments** — direction of strokes, order of strokes, and retracing don't matter; only the figure matters. So a student drawing a square CW vs CCW vs starting from a different corner all match.

Example using a reference solution:

\`\`\`markdown
\`\`\`python editor id="stairs"
import turtle
t = turtle.Turtle()
# student writes their solution here
\`\`\`

\`\`\`python-check for="stairs"
solution = """
import turtle
t = turtle.Turtle()
def square(t, side):
    for _ in range(4):
        t.forward(side)
        t.left(90)
square(t, 30)
t.penup()
t.goto(30, 30)
t.pendown()
square(t, 30)
"""
assert turtle_solution_matches(solution), "Draw a 2-step stairs of two 30×30 squares."
\`\`\`
\`\`\`

**Limitations:**
- Pyodide's turtle is a recording stub, not a renderer. Style methods (\`fillcolor\`, \`pensize\`, \`hideturtle\`, \`speed\`, \`tracer\`, …) are accepted but no-ops. \`color\`/\`pencolor\` are recorded per segment so \`turtle_solution_matches(..., match_colors=True)\` can grade colours; everything else is figure-only. The Skulpt run the student sees on Run renders all style methods correctly; only the auto-grader ignores the no-op ones.
- Multi-line \`assert\` with backslash continuations works (the parser handles it), but multi-line strings inside an assert (triple-quoted) confuse the splitter. Put long solution strings as a setup-line assignment first, then assert on the variable.`)

  // Inline code language highlighting
  sections.push(`## Inline Code Language Highlighting

Append \`{:lang}\` right after the closing backtick of inline code to color it like a fenced code block, without breaking it out into its own block:

\`\`\`markdown
The expression \`[x**2 for x in range(10)]\`{:python} is a list comprehension.
\`\`\`

Same language set as \`editor\`/fenced code blocks: python, javascript/js, typescript/ts, sql, php, java, cpp, rust, go, html, css, json, xml, yaml. No marker → plain, uncolored inline code (the default).`)

  // Flag icons
  sections.push(`## Flag Icons

\`:flag-ch:\` (Swiss flag), \`:flag-en-gb:\` or \`:flag-de-ch:\` (German/Swiss language flag) drops an inline flag icon anywhere in text, e.g. a heading: \`## User Manual :flag-en-gb:\`. Only these three codes exist; any other code is left as literal text.`)

  // Math
  sections.push(`## Math (KaTeX)

**Inline math:** \`$expression$\`
**Display math:** \`$$expression$$\`

Examples:
- Inline: \`The formula $E = mc^2$ is famous.\`
- Display:
\`\`\`markdown
$$
\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}
$$
\`\`\`

**Chemistry (mhchem):** \`\\ce{...}\` inside \`$...$\`/\`$$...$$\` for reaction equations — auto-subscripts numbers, \`<=>\` for equilibrium arrows, \`^2+\`/\`^-\` for charges. Prefer this over hand-rolled \`\\mathrm{}\`.
\`\`\`markdown
$$
\\ce{N2(g) + 3 H2(g) <=> 2 NH3(g)}
$$
\`\`\`

**Colored terms:** use \`\\textcolor{color}{...}\` (scoped to its argument), NEVER \`\\color{color}\` (a switch that colors everything until the end of the math group or the next \`\\color\`). \`\\color\` requires a \`\\color{black}\`-style "reset" to stop coloring the rest of the expression — but \`black\` is hardcoded and breaks in dark mode (invisible text on a dark background). \`\\textcolor\` needs no reset; text outside its braces just inherits the page's normal (theme-aware) color.
\`\`\`markdown
$\\textcolor{orange}{8 \\cdot 1} + \\textcolor{blue}{4 \\cdot 1} + \\textcolor{green}{2 \\cdot 0} + \\textcolor{red}{1 \\cdot 1} = 13_{10}$
\`\`\`
Wrong: \`$\\color{orange}8 \\cdot 1 + \\color{blue}4 \\cdot 1 \\color{black} = ...$\` — the trailing \`\\color{black}\` is unreadable in dark mode.`)

  // Images
  sections.push(`## Images

**Basic markdown:** \`![alt text](image.png)\` — renders centered at full width

**With size/layout control:** Use HTML \`<img>\` tags with attributes:

\`\`\`html
<img src="image.png" alt="Description" style="width: 50%" />

<img src="image.png" alt="Left-aligned" style="width: 40%" align="left" />

<img src="image.png" alt="Floated left with text wrap" style="width: 40%" align="left" wrap="true" />

<img src="diagram.png" alt="Dark-mode friendly" invert="dark" />
\`\`\`

**Attributes:**
- \`style="width: X%"\` — Image width (percentage)
- \`align="left|center|right"\` — Alignment (default: center)
- \`wrap="true"\` — Float image so text wraps around it
- \`invert="dark|light|always"\` — Invert colors (useful for diagrams)
- \`saturate="70"\` — Saturation adjustment when inverted
- \`nozoom="true"\` — Suppress the fullscreen/zoom button and lightbox (e.g. a UI screenshot that's itself a link)

A \`{key=value;key2}\` attribute block right after the image (e.g. \`{invert}\`, \`{invert=light;saturate=70}\`) IS implemented, but only for \`invert\`/\`saturate\`/\`print-width\` — \`{width=...}\` is parsed but silently has no effect (use \`style="width: X%"\` instead).

Excalidraw diagrams: Reference \`.excalidraw\` files directly. The system auto-detects light/dark SVG variants. Use \`<excali src="name" lightonly />\` (or the \`lightonly\` attribute on the shorthand) to always show the light variant regardless of viewer theme, e.g. for diagrams without a meaningful dark version. Use \`<excali src="name" nozoom />\` to suppress the fullscreen/zoom button and lightbox.`)

  // Text alignment
  sections.push(`## Text alignment

Wrap content in a \`<left>\`, \`<center>\`, or \`<right>\` block to align it. Inner content is parsed as markdown with or without surrounding blank lines.

\`\`\`markdown
<center>
## Centered heading
A centered paragraph below.
</center>
\`\`\`

The closing tag is required.`)

  // Width, PDFs, audience
  sections.push(`## Full width, PDF embeds, audience gates

- \`<fullwidth>…</fullwidth>\` breaks out of the page margins for edge-to-edge content (e.g. a row of \`<flex>\` boxes). \`<nobr>…</nobr>\` keeps a phrase on one line.
- \`<pdf src="handout.pdf" height="600" />\` embeds an uploaded PDF in the browser's PDF viewer (filename resolved from the skript's files).
- \`<onlyfor auth>…</onlyfor>\` shows content to signed-in viewers only; \`anon\` to signed-out viewers only (e.g. a sign-in hint); \`students\` to the page owner's students; \`class="3a"\` to one class (name or invite code). Others see a short locked notice, \`prompt="…"\` sets its text. A soft gate: the content is hidden in the browser, not kept secret; use \`<solution teacher>\` for material students must not get. \`<onlyfor print>\` / \`<onlyfor screen>\` select the medium instead (see Printing).`)

  // Flex layouts
  sections.push(`## Flex Layouts (\`<flex>\` / \`<flex-item>\`)

Side-by-side columns that stack on mobile (\`flex-col\` below md, \`flex-row\` at md+).

\`\`\`html
<flex gap="medium">
  <flex-item>
    Left column content. Markdown works inside.
  </flex-item>
  <flex-item>
    Right column content.
  </flex-item>
</flex>
\`\`\`

**\`<flex>\` attributes** (all optional):
- \`gap="none|small|medium|large"\` (default \`medium\`)
- \`direction="row|column"\` — currently has no visible effect (a CSS-merge bug always forces column-on-mobile/row-on-desktop regardless of this attribute); don't rely on it to force a row on mobile.
- \`justify="start|center|end|between|around|evenly"\`
- \`align="start|center|end|stretch|baseline"\`
- \`wrap="true|false"\` (default \`true\`)
- \`style="..."\` and \`class="..."\` pass through

**\`<flex-item>\` attributes** (all optional):
- \`width="33%"\` — explicit width (overrides equal-share distribution). Percentages are shares of the row after gaps, so 33/33/34 fills one row exactly
- \`grow="false"\` — opt out of growing
- \`style="..."\` (e.g. \`background-color\`, \`padding\`) and \`class="..."\` pass through

**Equal columns:** omit \`width\` entirely — items default to \`flex: 1\` with \`flex-basis: 0\`, so they divide space equally regardless of content. Only set \`width\` when you want a deliberately uneven split (e.g. \`width="30%"\` + an auto-growing sibling).

Markdown inside \`<flex-item>\` is parsed whether or not you leave blank lines around it.`)

  // Tables
  sections.push(`## Tables

Use GFM pipe tables. Alignment goes in the delimiter row (\`:---\`, \`:---:\`, \`---:\`); escape a \`|\` inside a cell as \`\\|\`; a line break inside a cell is \`<br>\`.

Only for merged cells or column widths, write an HTML table (this is also what the editor's table gizmo writes):

\`\`\`html
<table>
<colgroup><col style="width: 30%"><col style="width: 70%"></colgroup>
<thead>
<tr><th>Term</th><th>Meaning</th></tr>
</thead>
<tbody>
<tr><td colspan="2" align="center">**Merged** cell</td></tr>
<tr><td rowspan="2">$x^2$</td><td>first</td></tr>
<tr><td>second</td></tr>
</tbody>
</table>
\`\`\`

Cell text is markdown (bold, links, \`$math$\`). No blank line anywhere inside the \`<table>\` (it would end the HTML block); keep \`<colgroup>\` on one line.`)

  // Custom CSS
  sections.push(`## Custom CSS

Use \`<style>\` blocks to add scoped CSS for custom styling:

\`\`\`html
<style>
.my-table td, .my-table th {
  padding: 0.4rem 1rem;
  text-align: center;
}
</style>

<table class="my-table">
<thead><tr><th>Header</th></tr></thead>
<tbody><tr><td>Data</td></tr></tbody>
</table>
\`\`\`

Inline \`style="..."\` attributes also work on any element.`)

  // Videos
  sections.push(`## Videos (uploaded)

Reference uploaded video files (Videos panel) by name.

\`![Video description](lecture.mp4)\`

The alt text is the caption. Playback options are attributes on the tag form (valueless):

\`\`\`html
<eduvideo src="geogebra-class.mp4" gif />
<eduvideo src="intro.mp4" alt="Overview" autoplay loop />
<eduvideo src="lecture.mp4" poster="cover.png" pin />
<eduvideo src="lecture.mp4" width="50%" align="left" wrap />
\`\`\`

**Attributes:** \`gif\` — play it like an animated GIF (muted autoplay, looping, no controls, not clickable; browsers only autoplay muted video); \`autoplay\` (muted), \`loop\`, \`pin\` (pins into a corner overlay when scrolled past), \`poster\` (filename or URL overriding the auto thumbnail), \`alt\` (caption). Layout like \`<excali>\`: \`width="50%"\` (of the column), \`align="left|center|right"\`, \`wrap\` (text flows around).

In the dashboard preview these toggle from a toolbar in the video's top-right corner.

**Audio:** \`<audio controls src="clip.mp3"></audio>\` — the filename is resolved from the skript's files at render time, like a link. Also accepts \`<source src="clip.mp3">\` children and absolute URLs.`)

  sections.push(`## Pinned content (stickme)

Wrap any content (image, diagram, schema, video) in \`<stickme>\` to dock it to the right margin once its top reaches the viewport top; it follows the reader down the page and its original slot shows a placeholder. Readers resize it with a handle (saved per browser). With several on a page, only the lowest scrolled-past one is pinned.

\`\`\`html
<stickme id="schema" width="50%">

![Database schema](schema.excalidraw)

</stickme>
\`\`\`

**Attributes:** \`width\` — default pinned width: \`"800px"\` (or \`"800"\`) or \`"50%"\` of the page width, default one third; a reader's resize overrides it. \`id\` — separate saved size for this instance. \`style\`/\`class\` — applied to the content (e.g. \`style="background:white"\` behind transparent drawings).`)

  // YouTube
  sections.push(`## YouTube Embeds

Three equivalent forms — all render the same player. Pick whichever reads best.

**Markdown image syntax** (recognised YouTube URL → embed; alt becomes a caption beneath):

\`\`\`markdown
![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)
![Caption shown beneath](https://youtu.be/dQw4w9WgXcQ?t=120)
![](https://www.youtube.com/playlist?list=PLxyz)
\`\`\`

**JSX-style tag** (case-insensitive):

\`\`\`html
<youtube id="dQw4w9WgXcQ" />
<youtube id="dQw4w9WgXcQ" startTime={120} caption="Caption" />
<youtube playlist="PLxyz..." />
<youtube id="dQw4w9WgXcQ" thumbnail="custom-teaser.png" />
<youtube id="dQw4w9WgXcQ" width="50%" align="right" wrap />
\`\`\`

\`thumbnail\` overrides the default YouTube-hosted teaser image (auto maxresdefault/hqdefault) with a custom one. Accepts an uploaded filename, resolved via the skript's files, or an absolute URL.

**Custom element** (the underlying form, data-prefixed attributes):

\`\`\`html
<youtube-embed data-id="dQw4w9WgXcQ"></youtube-embed>
<youtube-embed data-id="dQw4w9WgXcQ" data-start-time="120" data-caption="Caption"></youtube-embed>
<youtube-embed data-playlist="PLxyz..."></youtube-embed>
<youtube-embed data-id="dQw4w9WgXcQ" data-thumbnail="custom-teaser.png"></youtube-embed>
\`\`\`

**Attributes:** \`id\`/\`data-id\` (video ID) OR \`playlist\`/\`data-playlist\` — one is required. \`startTime\`/\`data-start-time\` (seconds), \`endTime\`/\`data-end-time\` (seconds, playback stops there) and \`caption\`/\`data-caption\` are optional.`)

  // GeoGebra
  sections.push(`## GeoGebra Applets

Embed an interactive GeoGebra applet by its online material id (the code at the end of a geogebra.org share link, e.g. \`geogebra.org/m/dNPHaqgb\`). Self-closing, lowercase tag, string attributes.

\`\`\`html
<geogebra material-id="dNPHaqgb" />
<geogebra material-id="dNPHaqgb" height="500" show-toolbar="true" show-algebra-input="true" />
\`\`\`

**Attributes:** \`material-id\` (required), \`height\` (px — OPTIONAL; omit it and the applet auto-fits its content so nothing is clipped; set it only to pin a fixed height), \`width\` (px, default fits the page), \`show-toolbar\` and \`show-algebra-input\` (default off — a clean read-only embed), \`correct-when\` (name of a boolean object in the construction that is true when the answer is right — captures per-student correctness for the teacher's class tally). Students can use the applet without a GeoGebra account; on exam pages their construction is captured for grading automatically.`)

  // PhET simulations
  sections.push(`## PhET Simulations

Embed one of PhET's ~120 free interactive simulations (University of Colorado Boulder, CC BY 4.0) by its slug — the last part of \`phet.colorado.edu/en/simulations/<slug>\`. Physics, chemistry, maths, biology; almost all are translated to German. The required attribution is rendered automatically below the sim. Self-closing, lowercase tag.

\`\`\`html
<phet sim="projectile-motion" locale="de" />
<phet sim="calculus-grapher" locale="de" height="600" />
\`\`\`

**Attributes:** \`sim\` (required, e.g. \`projectile-motion\`, \`forces-and-motion-basics\`, \`energy-skate-park\`, \`pendulum-lab\`, \`graphing-quadratics\`, \`calculus-grapher\`, \`balancing-chemical-equations\`), \`locale\` (sim language, e.g. \`de\`; untranslated sims fall back to English), \`height\` (px — optional, default keeps the sim's 1024×618 ratio), \`title\`. Only use slugs you are sure exist; the editor's Insert → PhET picker lists them all.`)

  // Spacer writing area
  sections.push(`## Spacer (writing area)

A blank vertical space students write on by hand with the annotation pens — e.g. room to solve an equation, sketch, or show working below an exercise. Choose a background pattern: \`checkered\` (grid/graph paper), \`lines\`, \`dots\`, or \`blank\`. Self-closing, lowercase tag.

\`\`\`html
<spacer id="sp-solve1" pattern="checkered" height="200" />
<spacer pattern="lines" height="300" />
\`\`\`

**Attributes (all optional):** \`pattern\` — \`checkered\` (default) | \`lines\` | \`dots\` | \`blank\`; \`height\` — px (default 200, range 40–1000); \`id\` — stable identifier (auto-added when inserted from the toolbar; keeps in-preview resize/restyle edits pointing at the right tag). In the editor the spacer shows a bottom drag-handle to change height and a top-right toolbar to switch pattern or delete it; on the published page it renders as a plain patterned area.`)

  // Call-to-action button
  sections.push(`## CTA button

A call-to-action link styled as a button, matching the site's own UI and theme. Use it for signup or "read more" links on landing and front pages — never draw a button as an image.

\`\`\`html
<cta href="/auth/signup">Create free account</cta>
<cta href="https://example.org/docs" label="Read the docs" variant="outline" size="default" align="left" />
\`\`\`

**Attributes:** \`href\` (required); label from the children or from \`label\` when self-closing; \`variant\` — \`default\` (default) | \`secondary\` | \`outline\` | \`ghost\`; \`size\` — \`lg\` (default) | \`default\` | \`sm\`; \`align\` — \`center\` (default) | \`left\` | \`right\`; \`external\` — \`true\`/\`false\` to force or prevent opening in a new tab (absolute URLs open in a new tab by default).`)

  // Import button
  sections.push(`## Import button

A button linking to the anonymous skript import (/import), where visitors convert their own Word/PDF file into an Eduskript skript. The supported formats are shown inside the button. It only links — the upload and its privacy/AI notice happen on /import.

\`\`\`html
<importer lang="de" />
<importer label="Try it with your own worksheet" sub="Word or PDF · no account · free" />
\`\`\`

**Attributes (all optional):** \`lang\` — \`de\` for German default text, anything else English; \`label\` — custom button text; \`sub\` — custom second line (default: the supported formats).`)

  // Product-update sign-up
  sections.push(`## Newsletter signup

A sign-up box for Eduskript product updates (mails about new Eduskript features, not the teacher's own list). Visitors without an account enter their email and confirm via a mailed link; signed-in teachers who haven't enabled product updates get a one-click button; everyone else sees nothing.

\`\`\`html
<newsletter />
<newsletter lang="de" title="Neues von Eduskript" description="Ein paar Mails im Jahr." button="Anmelden" />
\`\`\`

**Attributes (all optional):** \`lang\` — \`de\` or \`en\` (default: the site language); \`title\`, \`description\`, \`button\` — custom texts.`)

  // Announcement banner
  sections.push(`## Banner

A slim announcement bar that sticks to the top of the viewport while the page scrolls. Per page, not site-wide — put it on its own lines, ideally as the first thing on the page so it sits flush with the paper's top edge. Content is inline markdown.

\`\`\`html
<banner>
New: [Atlas](https://atlas.eduskript.org) maps every public Eduskript site.
</banner>
<banner id="atlas-2026" dismissible="false" color="#2563eb" text="white">…</banner>
\`\`\`

**Attributes (all optional):** \`id\` — keys the viewer's dismiss state (default: hash of the text, so new wording re-shows it); \`dismissible\` — \`false\` removes the close button; \`color\` — background: a palette name (\`paper\` = page background, \`muted\` = muted UI surface, or \`yellow|green|blue|pink|orange|red|purple\` translucent tints; all theme-aware) or any CSS color (default orange); \`text\` — text/link color: a text palette name (\`text\` = the page's normal text color, or \`red|blue|green|orange|purple|…\`; all theme-aware) or any CSS color (default white). Dismissal is stored per browser in localStorage.`)

  // Full-page effects
  sections.push(`## Page effects

A full-page animated effect over the whole page (snow, rain, confetti …). It never blocks clicks, pens or editors. Self-closing tag, anywhere on the page (one per effect).

\`\`\`html
<effect type="snow" />
<effect type="rain_lightning" intensity="light" until="2026-12-24" />
<effect type="confetti" on="leaderboard-top" />
\`\`\`

**Attributes:** \`type\` — \`snow\`, \`rain\`, \`rain_lightning\` (alias \`storm\`), \`hearts\`, \`leaves\`, \`bubbles\` (continuous) or \`confetti\`, \`fireworks\` (one show); \`intensity\` — \`light|medium|heavy\` (default medium); \`on\` — \`load\` (default) or \`leaderboard-top\` (plays when the viewer climbs to rank 1 of a \`<leaderboard>\` on the page); \`duration\` — seconds a continuous effect runs (default: forever on load, 8 s on leaderboard-top); \`until\` — \`YYYY-MM-DD\`, hidden after that day. Off for viewers with reduced motion; a small button bottom-left lets viewers turn continuous effects off (remembered per browser). Not printed.`)

  // Assess (answer + AI feedback)
  sections.push(`## Assess (section answers, AI feedback)

\`<assess>\` marks the answer to the exercise in its h2 section: what students draw or write by hand on the page with the annotation pens (e.g. a derivation next to the exercise, lines on a diagram), or a photo/screenshot they attach. Place it after the exercise and the space students write in. Self-closing, lowercase tag. Three forms:

\`\`\`html
<assess points="4" />
<assess ai prompt="Check each simplification step. Point out the first error, do not reveal the solution." />
<assess points="4" ai prompt="..." />
\`\`\`

- \`points="N"\` — the section is graded (assignments and exams): the teacher sees the student's strokes on the page plus the attached image, the section's \`<solution>\` blocks and a score field. On hand-in the strokes of the section are saved as the answer.
- \`ai\` — a button students press to get AI feedback: the strokes and images ABOVE the tag, back to the previous h1, h2 or h3 heading, are rendered to an image and sent to a vision model with the markdown from the previous h1/h2 down to the tag and the teacher's \`prompt\`. Nothing below the tag is sent, so an example answer can sit right after it. Students can also paste a screenshot (hover the dashed box, Ctrl+V) or take a picture.
- \`points\` + \`ai\` — the AI also suggests points; the teacher accepts or overrides them when grading.
- Without \`ai\` there is no AI button; students can still attach a photo or screenshot.
- \`attempts="1"\` — like a quiz in check mode: each send that gets AI feedback (or each attached image without \`ai\`) uses one attempt; when none are left the buttons disappear and the answer is final. A failed AI request does not count. Default: unlimited. For live class challenges with a \`<leaderboard>\`: \`<assess points="2" ai attempts="1" />\` scores a drawing once, and the AI's points go straight into the leaderboard.

Sub-parts: give each part an h3 (\`### a)\`, \`### b)\`) and its own \`<assess>\`; each tag's answer is the strokes since the previous h1/h2/h3, so parts don't overlap. Point totals in grading are per h2.

\`<ai-feedback …>\` is an alias of \`<assess ai …>\` and keeps working.

**Reference solution:** put it in a \`<solution>\` block next to the tag (the solution itself takes no \`points\`) — the tag uses the \`<solution>\` blocks between it and the next \`<assess>\` or h1/h2; the first tag of an h2 section also gets those above it in that section. Text, math and images (\`<excali src>\`, \`![](file.png)\`) inside are all sent to the AI and shown to the teacher when grading. A normal \`<solution>\` stays a collapsible box students can open, so the AI may reveal it; \`<solution hidden>\` is shown to no student (only the AI and the grading teacher get it) and the AI won't reveal it:

\`\`\`markdown
<assess ai prompt="Check the forces." />

<solution hidden>

<excali src="kraefte-loesung" />

</solution>
\`\`\`

**Attributes:** \`points\` — max points, makes the section gradable; \`ai\` — AI feedback button; \`prompt\` — teacher instructions for the AI (not shown to students); \`solution\` — legacy: a hidden reference drawing/image name; prefer a \`<solution hidden>\` block; \`id\` — optional stable identifier (tags map to their prompt and stored answer by position automatically, even with several per page; set an id if you will insert tags above it after students have started); \`label\` — AI button text (default "Get AI feedback"). With several tags under one h2, each sees everything above it (other tags' prompts excluded). AI feedback works for logged-out visitors too; requests are rate-limited per user or IP.`)

  // Ping terminal
  sections.push(`## Ping Terminal

An interactive terminal where students type the ping command themselves
(\`ping wairualodge.co.nz\`, \`ping -c 6 8.8.8.8\`). Useful where a school network
blocks ICMP, since the measurement runs from the server. Self-closing, lowercase tag.

\`\`\`html
<ping />
<ping host="wairualodge.co.nz" count="4" os="windows" />
\`\`\`

**Attributes (all optional):** \`host\` — auto-runs \`ping <host>\` once on first view as a demo, then students keep typing; \`count\` — probe count for that demo run (1–8, default 4); \`os\` — initial output style (\`linux\` | \`macos\` | \`windows\`; defaults to auto-detecting the viewer's OS). A top-right button switches the OS style live across all output. Students type \`ping [-c N] <host>\`; \`clear\` clears the screen; up/down arrows recall history.

**Honest note:** it is NOT ICMP — it times a TCP connect (port 443, then 80) from the server. RTT, resolved IP and packet loss are real; \`bytes\`/\`icmp_seq\` are cosmetic and TTL is omitted. Because it runs from the server, RTT reflects the server's location, not the student's connection. **Requires a logged-in user**; private/internal addresses are blocked and requests are rate-limited.`)

  // Mermaid
  sections.push(`## Mermaid Diagrams

Use a \`\`\`mermaid\`\`\` code fence. Diagrams render directly in the page with automatic light/dark theme switching.

\`\`\`markdown
\`\`\`mermaid
graph LR
  A --> B --> C
\`\`\`
\`\`\`

Supports all mermaid diagram types: flowcharts, sequence diagrams, class diagrams, state, ER, gantt, etc.`)

  // TikZ diagrams
  sections.push(`## TikZ Diagrams

Use a \`\`\`tikz\`\`\` code fence for a TikZ picture (state diagrams, tapes, trees, geometry). TeX runs on the server; the result is a static SVG image (light + dark), so it works in callouts, lists and \`<flex-item>\`, students can draw on it, and an \`<ai-feedback>\` tag in the same h2 section picks it up.

\`\`\`tikz
% alt: Automaton with two states
\\begin{tikzpicture}[auto, node distance=2.6cm]
  \\node[state, initial] (q0) {$q_0$};
  \\node[state, accepting, right=of q0] (q1) {$q_1$};
  \\path[->] (q0) edge[bend left] node {a} (q1)
              (q1) edge[bend left] node {b} (q0);
\\end{tikzpicture}
\`\`\`

- Libraries \`automata\`, \`positioning\`, \`arrows.meta\`, \`calc\` are always loaded. Others: a \`\\usetikzlibrary{shapes.geometric}\` line anywhere in the block. \`patterns\` (hatched fills) is not supported: the area stays empty.
- Packages via \`\\usepackage{…}\` in the block: ${TIKZ_PACKAGES.join(', ')} only. No other packages, no \`\\input\`.
- A block without \`\\begin{tikzpicture}\` is wrapped in one.
- \`% alt: …\` and \`% caption: …\` comment lines set the alt text and a caption.
- **Skript preamble:** a file named \`tikz-preamble.tex\` in the skript's files is put in front of every block of that skript — the place for \`\\definecolor\`, \`\\tikzset\` styles and \`\\newcommand\` macros shared by all diagrams. A block that starts with a macro defined there (e.g. \`\\zd{…}\`) is not wrapped.
- Text is set in Computer Modern; umlauts can be typed directly. In dark mode black becomes light, white becomes the page colour and pale fills are dimmed; other colours stay.
- A TeX error is shown in place of the picture (first error and the line it happened at).
`)

  // Function plots
  sections.push(`## Function Plots

Use a \`\`\`plot\`\`\` code fence for a graph of one or more functions. It renders as a static SVG image (light + dark), so students can draw on it with the annotation pens and an \`<ai-feedback>\` tag placed below it (same h2 section) picks the graph up automatically.

\`\`\`markdown
\`\`\`plot
x: -4..4
y: -3..3
grid
f(x) = 1/3x^3 - x
g(x) = 2sin(x), blue, dashed
A = (-1, 2/3), label="A"
vline x=-1 dashed
\`\`\`
\`\`\`

**One entry per line, order does not matter, \`#\` starts a comment:**
- \`f(x) = <term>\`, \`y = <term>\` or a bare \`<term>\` — a curve. Later curves may use earlier ones: \`g(x) = f(x) + 2\`.
- \`A = (a, b)\` — a point. \`vline x=-1\` / \`hline y=2\` — a guide line.
- \`x: -4..4\`, \`y: -3..3\` — the window. Leave \`y:\` out and it is derived from the curve.
- Flags: \`grid\` / \`nogrid\`, \`axes\` / \`noaxes\`, \`legend\` / \`nolegend\`, \`aspect: equal\`, \`size: 640x400\`, \`caption: …\`, \`alt: …\` (image alt text; default is the caption, else the plotted terms, which give away graph-matching tasks).
- Options after a comma: a colour word (\`red\`, \`blue\`, \`green\`, \`orange\`, \`purple\`, \`teal\`, \`pink\`, \`brown\`, \`gray\`, \`grey\`, \`black\`) or \`color=#2563eb\`, \`label="…"\`, \`dashed\`, \`dotted\`, \`thick\`.

**Terms:** implicit multiplication works the way it is written on paper (\`2x\`, \`2sin(x)\`, \`1/3x^3\`). Functions: \`sin cos tan asin acos atan sinh cosh tanh exp ln log log2 sqrt abs sign floor ceil round min max mod\` — \`ln\` is the natural logarithm, \`log\`/\`lg\` are both base 10. Constants \`pi\` and \`e\`. Poles (\`1/x\`, \`tan\`) are detected, so no vertical line is drawn through an asymptote.

\`x: -4..4\` sets the window; \`x = 3\` draws a vertical line. Colon versus equals is the difference.

A fence with only a window and \`grid\` gives an empty coordinate system to draw on.`)

  // Vega-Lite data charts
  sections.push(`## Data Charts (Vega-Lite)

Use a \`\`\`vega-lite\`\`\` code fence with a Vega-Lite JSON spec for bar, line, scatter, area or other data charts. Drawn in the browser as interactive SVG (hover tooltips), light/dark aware; a spec without a top-level \`width\` fills the column.

\`\`\`markdown
\`\`\`vega-lite
{
  "data": {"values": [{"jahr": 2000, "mio": 7.2}, {"jahr": 2010, "mio": 7.9}, {"jahr": 2020, "mio": 8.7}]},
  "mark": {"type": "bar", "tooltip": true},
  "encoding": {
    "x": {"field": "jahr", "type": "ordinal"},
    "y": {"field": "mio", "type": "quantitative", "title": "Bevölkerung (Mio.)"}
  }
}
\`\`\`
\`\`\`

- Body must be strict JSON (double quotes, no comments, no trailing commas).
- **Data files:** \`"data": {"url": "name.csv"}\` loads a .csv / .tsv / .json file uploaded to the skript (matched by name, a folder path is reduced to the file name). Absolute \`https:\` URLs are fetched as-is.
- **Spec in a file (Obsidian "Agate" syntax):** \`\`\`agate\`\`\` with one line \`spec: chart.vl.json\` loads the spec from that skript file. \`\`\`agate\`\`\` with a JSON body works like \`\`\`vega-lite\`\`\`.
- Do not hard-code dark-only or light-only colours for text/axes; the theme sets them. Pick series colours that read on both backgrounds.
- Limits: client-side only, so \`<ai-feedback>\` does NOT see the chart (use \`\`\`plot\`\`\` for graph tasks students draw on); invalid JSON or a missing file shows an error box in place of the chart.`)

  // Structural formulas
  sections.push(`## Structural Formulas (Chemistry)

\`<molecule>\` draws a structural formula from a SMILES string. Self-closing, lowercase tag.

\`\`\`html
<molecule smiles="CC(=O)Oc1ccccc1C(=O)O" name="Aspirin" />
<molecule smiles="O" name="Wasser" width="240" height="180" />
\`\`\`

**Attributes:** \`smiles\` (required — the standard molecule notation: \`CCO\` ethanol, \`c1ccccc1\` benzene, \`O\` water), \`name\` (caption below the drawing), \`width\` / \`height\` in px (default 420×300), plus the same layout attributes an image takes: \`display-width\` (percent of the column), \`align="left|center|right"\`, \`wrap="true"\`. In the editor these come from the drag handles, so they rarely need typing.

Rendered server-side as an \`<img>\`, so students can draw on it with the annotation pens and an \`<ai-feedback>\` tag placed below it (same h2 section) captures it. Element colours follow the usual convention; dark mode only lightens the black ink. A SMILES that cannot be parsed renders an image stating the problem — it never breaks the page.`)

  // Plugins
  const owner = BUILTIN_PLUGIN_OWNER
  sections.push(`## Built-in Plugins

Embed interactive plugins with \`<plugin src="<author>/<slug>" [attrs]></plugin>\`. Plugins are user-scoped; on this deployment the built-ins live under the \`${owner}\` namespace.

**Available built-in plugins:**

- \`${owner}/mod-calc\` — Modular exponentiation calculator (cryptography)
  - \`formula="dlog|rsa-enc|rsa-dec"\`, \`base\`, \`exp\`, \`mod\`, \`lang="en|de"\`
- \`${owner}/color-sliders\` — RGB/hex color picker (no attrs)
- \`${owner}/cipher-lab\` — Caesar/Vigenère cipher tool
  - \`cipher="caesar|vigenere"\`, \`cipherkey\`, \`text\`, \`lang="en|de"\`
- \`${owner}/mod-clock\` — Modular arithmetic clock
  - \`mod\` (default 7), \`modmax\` (default 29, slider cap, max 200), \`max\` (default 500), \`font\` (default 7), \`lang\`
- \`${owner}/diffie-hellman\` — DH key exchange simulator
  - \`p\` (default 23), \`g\` (default 5), \`a\` (default 4), \`b\` (default 3), \`lang\`
- \`${owner}/dijkstra-visualizer\` — Dijkstra's algorithm on a draggable graph
  - \`initialnodecount\` (default 7), \`initialdirected\` (default false), \`initialspeed\` (100–2000, higher = faster; default 1300), \`lang\`
- \`${owner}/data-cube-visualizer\` — 3D RGB data cube for image quantization
  - \`lang="en|de"\`
- \`${owner}/inclined-plane\` — inclined-plane physics sim (planck.js) with live force vectors and a v-t chart
  - \`scenario="endless|slide|sled|lift|pulley"\` (initial tab, default endless), \`tabs="false"\` hides the tab bar, \`lang="en|de"\`
  - start values for that scenario: \`alpha\` (degrees), \`mus\`/\`muh\` (static μ), \`muk\`/\`mug\` (kinetic μ), \`m\`, \`m2\` (pulley), \`vlift\`, \`beta\` (lift). alpha above arctan(μs) → block slides on load

**Universal attribute:** \`height="500"\` (optional, pixels) overrides the plugin's default height.

Example:
\`\`\`html
<plugin src="${owner}/mod-clock" mod="12" max="144" lang="de" height="500"></plugin>
<plugin src="${owner}/cipher-lab" cipher="caesar" text="HELLO" lang="en"></plugin>
\`\`\`

All attributes are lowercase string values (not JSX expressions). Self-closing form \`<plugin ... />\` is also valid.

**Data files for plugins:** upload the file to the skript of the page (e.g. \`lustrum-data.json\`), then in the plugin call \`plugin.readFile('lustrum-data.json')\` → \`{ name, text, contentType, updatedAt }\` or \`{ error }\`. Text only (.json, .csv, .tsv, .txt, .js), max 5 MB, only files of that skript (not URLs). A new upload updates the data without changing the plugin.

**Sharing results (leaderboards):** a plugin that calls \`plugin.publish({ score: 120 })\` shares only if its tag has \`share\`. \`share="class"\` shares within the student's classes; any other name, e.g. \`share="toplist-logarithms"\`, is a list across all classes of the site. \`keep="best"\` (default) or \`keep="last"\` sets which value counts per student and embedding. Several plugins with the same \`share\` add up.

**Live class games:** Eduskript has NO \`live\` attribute; \`live="1"\` on a plugin that does not implement a live mode is silently ignored. A plugin is live only if its own code implements it: the site owner writes one state per embedding with \`plugin.setShared(value)\`, students read it via \`plugin.getResults({ payload: true })\` (\`isOwner\`, \`member\`, \`shared\`, server \`now\`) and submit with \`plugin.publish({ score }, payload)\`, \`plugin.onResultsChanged\` signals changes. Needs \`share\` on the tag. Only use a live attribute when the plugin's description documents one (e.g. \`graph-zeichnen\`: \`share="class" live="1"\`); when writing a plugin, implement the live mode with these calls.

\`\`\`html
<plugin src="${owner}/mod-clock" share="toplist-logarithms" />
<leaderboard source="toplist-logarithms" value="score" limit="10" />
\`\`\`

\`<leaderboard>\` is self-closing and may stand anywhere; \`source\` matches \`share\`. Only logged-in class members see it and appear in it; students are shown by nickname.

**Collecting a whole page:** every \`<leaderboard source="kapitel-3" />\` also adds the points of every component on the page that declares points, without \`share\` on each: \`<question points="2">\`, \`python-check points="10"\`, \`\`\`\`sql editor solution="..." points="5"\`\`\`\` (all or nothing), \`<assess points="5" ai>\` / \`<ai-feedback points="5">\` (the model's estimate), and plugins calling \`plugin.publish({ score })\`. The best result per component counts. The same \`source\` on several pages collects across them. Exam pages are not collected.

**Grading on assignments and exams:** \`points="N"\` on a plugin makes it a graded component: the score it reports with \`plugin.publish({ score })\` (capped to 0..N; best one, or the latest with \`keep="last"\`) appears in grading as "reported by plugin", and the teacher can override it. Give the plugin an \`id\` so the score stays attached when \`src\` changes. Gradable on an assignment or exam: \`<question id points>\`, \`python-check for points\`, \`\`\`\`sql editor id solution points\`\`\`\`, \`<plugin id points>\`, \`<assess points>\` (see Assess).`)

  // Tabs
  sections.push(`## Tabs

Create tabbed content using HTML elements (markdown inside tabs is supported):

\`\`\`markdown
<tabs-container data-items='["Python", "JavaScript"]'>
<tab-item>

\`\`\`python
print("Hello")
\`\`\`

</tab-item>
<tab-item>

\`\`\`javascript
console.log("Hello");
\`\`\`

</tab-item>
</tabs-container>
\`\`\`

**IMPORTANT:** Each tab's content goes inside \`<tab-item>\` tags. The \`data-items\` array defines tab labels in order. Markdown inside a tab is parsed with or without surrounding blank lines.`)

  // Quiz
  sections.push(`## Quizzes

Interactive multiple choice using \`<question>\` and \`<answer>\` HTML tags. Put the question text inside the tag, on the line before the answers — it renders as the card's heading. Prompt and answers support markdown and \`$math$\`:

\`\`\`markdown
<question id="q1" type="single">
What is 2 + 2?
<answer correct="true">4</answer>
<answer feedback="Too low">3</answer>
<answer feedback="Too high">5</answer>
</question>
\`\`\`

**question attributes:**
- \`id="unique-id"\` — Always set it. Without an id, all such questions on a page share one stored answer, and exam grading does not list them. Ids must not change once students have answered
- \`type="multiple"\` — Multiple choice / checkboxes (the default if \`type\` is omitted; \`multi\` is accepted as an alias). **Always set \`type\` explicitly** — omitting it silently gives checkboxes, not a single-select radio group. Other types: \`single\` (radio, one answer), \`text\` (free-text answer), \`number\` (slider), \`range\` (two-handle slider), \`match\` (matching / Zuordnen), \`order\` (ordering / Reihenfolge), \`cloze\` (fill in the gaps / Lückentext), see below
- \`feedback="check|instant|none"\` — when correctness is revealed on a NON-exam page. \`check\` (default): a **Check answer** button; nothing is revealed until pressed, and the question locks once it is correct or the attempts are used up. \`instant\`: right/wrong shown on every change (sliders with feedback bands, if dragging is the point). \`none\`: silent, no correctness at all (polls, exit tickets — the teacher still sees the class tally). **Exam pages ignore this attribute**: answers autosave silently, are handed in with the stage/exam, and feedback appears on the returned exam. Teachers always see correctness when grading.
- \`attempts="3"\` or \`attempts="unlimited"\` — check mode only, default 1. After a wrong check with attempts left, only the student's own picks are marked (the correct answer stays hidden), and they may change the answer and check again. A correct answer always finishes the question.
- \`showFeedback="true"\` — legacy alias for \`feedback="instant"\` (\`"false"\` = \`feedback="none"\`). Prefer \`feedback\`.
- \`points="2"\` — max points for grading (default 1). Text questions get partial credit by similarity; single/multiple-choice score full points on an exact match of the correct set, else 0. Teachers can override any per-question score when grading an exam. For an explicit id (so the score is reliably attributed), set \`id="..."\`.

**Number sliders** (\`type="number"\`) — set the range with \`minValue\` / \`maxValue\` / \`step\`. Use \`minLabel\` / \`maxLabel\` to caption the two ends; the captions render beneath the slider at either end, so don't bake them into the body text:

\`\`\`markdown
<question id="python-rating" type="number" minValue="1" maxValue="10" step="0.1" minLabel="irrelevant" maxLabel="would use it">
How relevant is Python for your work?
</question>
\`\`\`

**Slider auto-check** — give a \`number\` or \`range\` question an \`expected\` target and it grades itself, with partial credit and graded hints:

\`\`\`markdown
<question id="hochpunkt" type="number" points="2" attempts="3"
          minValue="-2" maxValue="2" step="0.1" expected="-1" tolerance="0.15">
At which $x$ does $f$ have its maximum?
<answer from="1" feedback="Correct — $f'(x) = x^2 - 1 = 0$ and $f''(-1) < 0$."></answer>
<answer from="0.7" feedback="Close. Set $f'(x) = x^2 - 1$ to zero."></answer>
<answer feedback="Not yet. Differentiate first, then solve $f'(x) = 0$."></answer>
</question>
\`\`\`

- \`expected="-1"\` for \`type="number"\`, \`expected="-1..1"\` for \`type="range"\` (two handles).
- \`tolerance\` — distance that still counts as fully correct (number only, default half a step). \`window\` — distance beyond the tolerance over which the score fades to zero (default a quarter of the slider span). Range questions score by interval overlap divided by union, so guessing too wide costs as much as too narrow.
- \`<answer from="0.7" feedback="…">\` are feedback bands: the highest threshold the student's ratio reaches wins, a band without \`from\` is the catch-all. Bands only pick the wording — the points come from the ratio × \`points\`.
- Without \`expected\` a slider stays ungraded and the teacher scores it by hand, as before.

**Matching questions** (\`type="match"\`, "Zuordnen") — each \`<answer match="Target">content</answer>\` is one row in the left column; the right column lists every distinct \`match\` value of the question in a shuffled order (stable per student), and the student connects each row to a target by drawing a line (drag, tap row then target, or keyboard); a target may belong to several rows. An \`<answer>\` with \`match\` but no content only adds a distractor target. Score: \`points\` × correct rows / rows (partial credit). After a check, every row and line is marked right/wrong, wrong rows show the correct target (dashed line on the returned/finished question), and an answer's \`feedback="…"\` is shown under its row. Same \`feedback\` / \`attempts\` / exam behaviour as the other types; Check is enabled once every row has a target.

\`\`\`markdown
<question id="zuordnen-parabeln" type="match" points="3">
Ordnen Sie jeder Funktion die passende Parabel zu.
<answer match="Parabel 1">$f(x)=x^2-1$</answer>
<answer match="Parabel 2">$f(x)=x^2-5$</answer>
<answer match="Parabel 3" feedback="Nach oben verschoben: $+3$.">$f(x)=x^2+3$</answer>
<answer match="Parabel 4"></answer>
</question>
\`\`\`

**Ordering questions** (\`type="order"\`, "Reihenfolge") — one \`<answer>\` per item, written **in the correct order**. Students get the items shuffled (stable per student, never already solved) and reorder them by dragging, the up/down arrows or the keyboard. An untouched list is not an answer (Check is enabled after the first move). Score: partial credit by the items that have to be moved — the longest run already in correct relative order stays; each other item costs \`points\` / (items − 1) (one misplaced item of 4 → 2 of 3 points, fully reversed → 0). After a check the items that have to move are marked; the finished question lists the correct order. \`correct\`/\`match\` are not used.

\`\`\`markdown
<question id="ablauf" type="order" points="3">
Bringen Sie die Schritte in die richtige Reihenfolge.
<answer>Eingabe lesen</answer>
<answer>Ergebnis berechnen</answer>
<answer>Ergebnis ausgeben</answer>
</question>
\`\`\`

**Cloze questions** (\`type="cloze"\`, "Lückentext") — the question text is the cloze text; every \`{{answer}}\` becomes an input field, \`|\` separates accepted alternatives: \`{{Rom|Roma}}\`. No \`<answer>\` tags. Trimmed, double spaces collapsed; case-sensitive unless \`ignore-case="true"\`; \`ignore-whitespace="true"\` ignores all spaces. Gaps work in text, lists, tables and inline code, NOT in fenced code blocks or \`$…$\` math; an answer cannot contain \`|\`, \`{\` or \`}\`. Score: \`points\` × correct gaps / gaps. Check is enabled once every gap is filled; the finished question shows the expected answer next to wrong gaps.

\`\`\`markdown
<question id="hauptstaedte" type="cloze" points="2" ignore-case="true">
Die Hauptstadt der Schweiz ist {{Bern}}, die Hauptstadt Italiens ist {{Rom|Roma}}.
</question>
\`\`\`

**answer attributes:**
- \`correct="true"\` — Marks the correct answer; set it on every correct answer of a \`multiple\` question. Bare \`correct\` means the same, but always write \`correct="true"\`. Choice questions only: \`text\`, \`number\` and \`range\` take their target from \`expected\`
- \`feedback="..."\` — Shown when this wrong option is selected. Markdown and \`$math$\` are rendered.
- \`from="0.7"\` — Feedback band threshold for slider questions (see above)
- \`match="Target"\` — Matching questions: the target this row belongs to (see above)

Spacing is forgiving: a prompt line and blank lines around the \`<answer>\` tags are optional — the question renders correctly either way.

**Free-text auto-check (predict-the-output):** a \`type="text"\` question can be auto-graded against an expected output written as an \`\`\`expected fenced block inside the question (leave a blank line before it), or a one-line target as \`expected="…"\` on the tag. The typed answer gets **partial credit** by a line-exact-match ratio (× \`points\`, default 1, rounded to 0.1 pts) with a diff — the fraction of expected lines matched exactly (LCS-based), not fuzzy character similarity, so a one-character typo loses that whole line's credit. An exact match (after normalizing: each line trimmed, surrounding blank lines dropped; comparison is strictly line-by-line) is fully correct. Optional flags: \`ignore-case="true"\`, \`ignore-whitespace="true"\`. Example:

<question id="predict1" type="text" points="2">
Predict the output:

\`\`\`expected
0
2
4
\`\`\`
</question>

**Step-by-step questions** (\`<question-steps>\`, bettermarks-style): wrap normal questions; the next one appears only once the current one is done. Text, images or code before a question belong to its step; content after the last question appears when all are done.

\`\`\`markdown
<question-steps completed="keep">
First, add the numbers.
<question id="s1" type="single">
What is 2 + 3?
<answer correct="true">5</answer>
<answer>6</answer>
</question>
Now double it.
<question id="s2" type="text" expected="10">
Result?
</question>
Well done.
</question-steps>
\`\`\`

- \`completed="keep"\` (default): solved steps stay visible. \`completed="hide"\`: solved steps disappear (the one just solved stays until the next is solved).
- "Done" = check mode: correct (attempts default to **unlimited** inside steps; with an explicit \`attempts\`, using them up also counts as done); \`feedback="instant"\`: answered and not wrong; \`feedback="none"\`: answered.
- Progress comes from the saved answers, so it survives a reload. Every question needs its own \`id\`.
- On assignment/exam pages there is no feedback during the attempt, so all steps are shown at once (no gating). Don't use it there.

**Locks** (escape room, \`<lock>\` + \`<key>\`): content stays hidden until puzzles are solved. A puzzle is anything with an \`id\`: a \`<key>\` code word, a \`<question>\` answered correctly, a python editor whose check passes (all stages), an SQL editor with \`solution=\` that is correct, a Kara level (≥1 star).

\`\`\`markdown
<key id="tatwaffe" answer="Brecheisen | Stemmeisen" placeholder="Tatwaffe?" />

<lock requires="tatwaffe">
Only this paragraph is locked.
</lock>

<lock requires="blut, dna" hint="Solve the blood type and the DNA match first.">
## Verhör
A whole section, may contain further puzzles.
</lock>
\`\`\`

- \`requires="a, b"\`: all must be solved. \`requires="tatort/a"\`: puzzle \`a\` on the page with slug \`tatort\` in the same skript.
- \`<lock page requires="…" />\` anywhere on a page locks the whole page (it stays in the sidebar).
- \`<key>\`: \`answer\` alternatives separated by \`|\`; case, accents and extra spaces are ignored. Optional \`label\`, \`placeholder\`.
- A curtain, not real security: locked content and key answers are in the page source. Open for authors in the editor, on assignment/exam pages and in print; teachers can reveal it and see a class bar (who unlocked it).

**Migration:** If you encounter \`<Option>\`, \`<quiz-option>\`, or any PascalCase variant, convert them to \`<answer>\`.

**Do NOT use** the \`:::quiz\` fence syntax — it is not implemented.`)

  // Staged exam pages
  sections.push(`## Staged pages (\`<next-stage>\`)

Split a single document into sequential, hand-in-locked **stages** with a \`<next-stage>\` divider on its own line. Only stages up to the current one are shown; the student clicks a button (with a confirm modal) to advance, which **locks the previous stage read-only and cannot be undone** (it persists across reloads).

Use it to gate later material on handing in earlier work — e.g. **predict-the-output questions in stage 1, runnable code editors in stage 2**, so a student can't run the shown program to obtain the prediction (they must lock their stage-1 answers first). Example:

## Stage 1 — predict the output
…questions + read-only code blocks…

<next-stage label="Hand in & continue">

## Stage 2 — write the program
\`\`\`python editor id="task"
\`\`\`

- Put \`<next-stage>\` on its own line at the top level (not inside a code block).
- All button/modal strings are optional and **overridable for localization**: \`label\` (advance + confirm button), \`title\` (modal heading), \`confirm\` (modal body), \`cancel\` (cancel button).
- One-way: once advanced, the student cannot return to a handed-in stage.
- Most useful on exam pages, but works on any page.`)

  // Slide presentations
  sections.push(`## Slide presentations (\`---\`, \`---/\`, \`---x\`)

Any page can be presented full-screen as slides — the same source renders as a scrolling page OR as a deck, so there is **no special wrapper**. Slides are split from the markdown you already write.

A new slide starts at:
- a level-1 or level-2 heading (\`#\` / \`##\`) — the heading leads the new slide;
- a \`---\` thematic break (this also renders as a horizontal rule on the page);
- a \`---/\` divider on its own line — an **invisible** break that splits slides but renders nothing on the page.

A \`---x\` line **excludes** the following content from the deck, up to the next break/heading — the text still shows on the scrolling page, just not on the slides. Use it for long background prose you don't want projected. Example:

## Photosynthesis
The headline reaction…

---/

## Two stages
- Light reactions
- Calvin cycle

---x

### Teacher notes
Background reading kept on the page but off the slides.

---

## Recap

- Put each marker on its own line at the top level (not inside a fenced code block).
- Empty slides (adjacent breaks, a divider right before a heading) are dropped automatically.
- Interactive components (code editors, quizzes, math) work inside slides.
- Exam pages are not presentable.`)

  return sections.join('\n\n')
}

/**
 * Get a condensed version for token-constrained contexts.
 */
export function getCondensedSyntaxReference(): string {
  const baseTypes = Object.entries(calloutTypes)
    .filter(([key, value]) => key === value)
    .map(([key]) => key)

  return `## Supported Markdown Syntax

**HTML component rules:** All custom tags and attributes must be lowercase with string values. No PascalCase, no JSX expressions.
  - Use self-closing tags for components without children: \`<plugin src="eduadmin/mod-calc" />\`
  - Correct: \`<plugin src="eduadmin/mod-calc" />\`, \`<question id="q1" type="single">\`
  - Wrong: \`<Question initialCount={7}>\` (PascalCase, JSX) — doesn't error, silently lowercases to \`<question initialcount="{7}">\`, so the attribute is just lost
  - Plugin results: \`share="class"\` or a list name on \`<plugin>\` shares \`plugin.publish()\` values; \`<leaderboard source="class" value="score" limit="10" />\` shows them; it also adds all components with \`points\` on the page
  - Assessment grading: \`<plugin id="x" points="4" />\` counts the score the plugin reports via \`publish({ score })\` (teacher can override); SQL editors grade with \`id\` + \`solution\` + \`points\`; \`<assess points="4" />\` after an h2 exercise grades the section's pen strokes / attached photo by hand (\`ai\` adds AI feedback + suggested points)
  - Plugin data files: upload e.g. \`data.json\` to the skript, the plugin reads it with \`plugin.readFile('data.json')\` (text, max 5 MB, same skript only)
  - No \`live\` attribute exists: a plugin is a live class game only if its code implements it (\`plugin.setShared\` by the site owner + \`getResults\`/\`publish\`/\`onResultsChanged\`, needs \`share\`); \`live="1"\` only works on plugins whose description documents it

**Callouts:** \`> [!type] Title on same line\` - CRITICAL: title MUST be on same line as [!type]
  - Types: ${baseTypes.join(', ')}
  - Aliases: lernziele→success, hint→tip, exercise→abstract
  - Collapsible: \`> [!type]-\` (closed) or \`> [!type]+\` (open)
  - Margin box: \`> [!type|margin] Title\` (right page margin, level with the next block); wheel-of-science steps model/predict/test/generalize (de: modell/vorhersagen/prüfen/verallgemeinern), e.g. \`> [!vorhersagen|margin]\`
  - WRONG: \`> [!tip]\\n> **Title**\` - NEVER put title on new line!

**Code Editors:** \`\`\`language editor [single] [exam] [output-only] [id="x"] [file="name.py"] [assets="a.csv,b.png"] [allow-upload] [accept="..."] [toolbox="befehle.py"] [locked="1,4-6"] [db="file.db"] [solution="SELECT ..."] [schema-image="name"] [height="500"]\`\`\` — \`output-only\` auto-runs on load and shows just the output/plot (collapsed code, expandable); great for matplotlib figures.
  - Executable: python, javascript, sql, html. Other language IDs only get syntax highlighting.
  - \`html editor\` is special: split view with a sandboxed iframe live-preview (\`allow-scripts allow-modals allow-forms\`, no \`allow-same-origin\`). No exam/python-check pairing.
  - \`single\`: hides file tabs (single-file mode).
  - Kara grid world: add \`\`\`kara-world for="<editor id>" [tile="40"]\`\`\` with ASCII grid(s) (\`===\` = variants, tested together by Test all worlds; per-variant \`output: a | b | c\`) and config after \`---\` (\`generate: corridor|room|maze|stairs key=a..b count=N\` for deterministic random variants, \`place: c far\`; \`door.ask: fn = a | b\` door codes checking a return value; \`aftermath:\` / \`=== aftermath\` grid + \`aftermath.text\` after-win replay; \`archive: true\` + \`<kara-archive of="id">\` shows the saved winning code; \`debug: into\` replay steps into befehle.py; \`callstack: on\` call stack as pop-up windows (recursion); \`data: name = json | json\` / \`@file.json\` per-variant globals; \`looks: N\` limit for look_at(); \`costs: s=3\` field costs; mark/mark_at/marked labels; goal incl. \`logs\`, energy, memory, intro (briefing above the editor, repeatable, \`| speaker=\`), log, chip, aurora.*). Legend: \`#\` wall, \`x/T/P/L/R/Y\` obstacles, \`*\` barrel, \`B\` box, \`o\` target, \`c\` chip, \`D\` door, \`=\` laser, \`S\` switch, \`~\` acid, \`E\` exit, \`t\` terminal, \`q\` broken target, \`a\` airlock, \`m\` music switch (bridges \`~\`), \`g\` bridged acid, \`>\` Kara. See the Kara section. \`<evidence-board>\` lists collected evidence.
  - \`exam\`: silent grading — pair with python-check; student runs code but never sees pass/fail feedback. Use for assessments, NOT practice. Default (no \`exam\`) shows feedback after each "Check" click.
  - \`file="name.py"\`: repeat the fence with the same \`id\` and a different \`file=\` to merge into one multi-tab editor (Python/JS/SQL only, not HTML yet).
  - \`assets="a.csv,b.png"\` / \`allow-upload\` + \`accept="..."\`: teacher-attached read-only files, or let the student upload their own (Python only).
  - \`toolbox="befehle.py"\`: pinned tab for a skript-wide student file (created on first edit), importable from every Python editor of the skript (\`from befehle import *\`).
  - \`locked="1,4-6"\`: starter lines students can't edit but that still run (e.g. the given input line of a fix-the-bug exercise).
  - \`solution="SELECT ..."\`: SQL only — shows pass/fail after each run. Multi-line: use \`\\n\` literals inside the quotes. \`schema-image="name"\` overrides the auto-generated ER diagram.
  - \`height="500"\`: pixel height of the editor (any language); for HTML this is the editor + preview pane total (default 400).

**Python Checks:** pair \`\`\`python editor id="x"\`\`\` with \`\`\`python-check for="x"\`\`\` containing \`assert\` statements.
  - \`for="<id>"\` is REQUIRED and must match the editor's \`id\` — otherwise the check block is silently dropped.
  - Optional: \`points="10"\`, \`max-checks="5"\`. Check block is never rendered, only runs on "Check".
  - Several \`python-check for="x"\` blocks targeting the same editor become ordered stages (document order) instead of one flat check; each stage can add \`gate-at="<points>"\` and \`label="..."\`.
  - **Turtle exercises:** \`turtle_solution_matches(solution_code, tolerate_rotation=True, match_colors=False)\` (preferred), \`turtle_matches(expected, tolerate_rotation=True)\`, \`turtle_path_matches(expected, tolerance=1.0, tolerate_rotation=True)\`. The first runs a teacher-supplied reference solution through the same recording stub; the runner compares the set of drawn segments. Translation-invariant and, by default, rotation-tolerant. Pass \`match_colors=True\` to also require matching pen colours per segment. Put long solution strings as a setup variable, then \`assert turtle_solution_matches(solution), "..."\`.

**Math:** \`$inline$\` and \`$$display$$\` (KaTeX). Chemistry: \`\\ce{N2(g) + 3 H2(g) <=> 2 NH3(g)}\` (mhchem) — prefer over hand-rolled \`\\mathrm{}\`. Colored terms: \`\\textcolor{orange}{8 \\cdot 1}\`, NEVER \`\\color{orange}...\` — \`\\color\` is an unscoped switch needing a \`\\color{black}\` reset that breaks dark mode (black text invisible on dark background); \`\\textcolor{}{}\` is scoped, so text outside it just stays the normal theme-aware color.

**Images:** \`![alt](img.png)\` or \`<img src="img.png" alt="alt" style="width: 50%" align="left" wrap="true" />\` — add \`nozoom="true"\` to suppress the fullscreen/zoom button (also works on \`<excali>\`).

**Text alignment:** wrap content in \`<left>\`, \`<center>\`, or \`<right>\` — markdown parses inside with or without surrounding blank lines. Closing tag required.

**Full width / PDF / audience:** \`<fullwidth>\` edge-to-edge content; \`<pdf src="handout.pdf" height="600" />\` embeds an uploaded PDF; \`<onlyfor auth|anon|students|class="3a" [prompt="…"]>\` shows content only to that audience (soft gate, hidden in the browser, not secret; use \`<solution teacher>\` for that).

**Videos (uploaded):** \`![caption](lecture.mp4)\` — the alt text becomes the caption. Playback options via \`<eduvideo>\` (old pages may use the legacy name \`<muxvideo>\`, same attributes): \`<eduvideo src="intro.mp4" gif />\` (muted autoplay loop, GIF-style), \`autoplay\` (muted), \`loop\`, \`pin\` (corner overlay when scrolled past), \`poster="cover.png"\`, \`alt="caption"\`, layout \`width="50%" align="left" wrap\`.

**Pinned content:** \`<stickme [id="x"] [width="800px|50%"]>…</stickme>\` — docks wrapped content to the right margin while scrolling; \`width\` = default pinned width (reader resize overrides), default one third of the page.

**Audio:** \`<audio controls src="clip.mp3"></audio>\` — filename resolved from the skript's files at render time; \`<source src>\` children and absolute URLs also work.
**Tables:** GFM pipe tables (\`| a | b |\`, alignment \`:---:\` in the delimiter row, \`\\|\` for a literal pipe, \`<br>\` for a line break). Only for merged cells / column widths: HTML \`<table>\` with \`colspan\`/\`rowspan\` and \`<colgroup><col style="width: 30%">…</colgroup>\` on one line; cell text stays markdown; no blank lines inside the table.
**Custom CSS:** \`<style>.my-class { ... }</style>\` — scoped CSS blocks are supported. Inline \`style="..."\` also works on any element.

**Flex layouts:** \`<flex gap="medium"><flex-item>Left</flex-item><flex-item>Right</flex-item></flex>\` — side-by-side columns that stack on mobile. Items divide space equally by default (no \`width\` needed); set \`width="30%"\` only for deliberately uneven splits. \`<flex>\` takes \`gap\`, \`direction\`, \`justify\`, \`align\`, \`wrap\`. \`<flex-item>\` accepts \`style\`/\`class\` for backgrounds and padding.

**Tabs:** HTML syntax only:
  \`<tabs-container data-items='["Tab1", "Tab2"]'><tab-item>Content1</tab-item><tab-item>Content2</tab-item></tabs-container>\`

**Quiz:** \`<question id="q1" type="single" points="1"><answer correct="true">Right</answer><answer feedback="Nope">Wrong</answer></question>\` — \`points\` (default 1) is the gradable max; choice questions auto-score full points on an exact match, teacher-overridable when grading.
  - \`type\` defaults to \`multiple\` (checkboxes) if omitted — **always set \`type="single"\` explicitly** for a one-answer radio group.
  - \`feedback="check|instant|none"\` (non-exam pages; default \`check\` = a Check answer button, hidden until pressed, locks when finished; \`instant\` = on every change; \`none\` = silent poll) and \`attempts="3"|"unlimited"\` (check mode, default 1; wrong non-final checks mark only the student's picks). Exam pages ignore both: silent autosave, feedback on the returned exam. \`showFeedback="true"\` is a legacy alias for \`feedback="instant"\`.
  - Put the question text inside the tag before the answers; it renders as the card heading. Markdown and \`$math$\` work in the prompt, in the answers and in \`feedback="…"\`.
  - Sliders auto-grade when given a target: \`<question type="number" expected="-1" tolerance="0.15">\` (or \`type="range" expected="-1..1"\`), with \`<answer from="0.7" feedback="…">\` bands from best to worst.
  - Matching ("Zuordnen"): \`<question type="match" points="3">\` with one \`<answer match="Target">row content</answer>\` per row; an empty \`<answer match="X"></answer>\` adds a distractor target. Students connect rows (left) to shuffled targets (right) with lines; points × correct rows / rows.
  - Ordering ("Reihenfolge"): \`<question type="order" points="3">\` with one \`<answer>\` per item IN THE CORRECT ORDER; students get them shuffled and sort them. Partial credit: each item that has to be moved costs points / (items − 1).
  - Cloze ("Lückentext"): \`<question type="cloze" points="2">\` whose text contains gaps \`{{answer}}\` / \`{{answer|alternative}}\` (no \`<answer>\` tags; not inside fenced code or \`$…$\`). Case-sensitive unless \`ignore-case="true"\`. points × correct gaps / gaps.
  - Always set \`id\`. Without it, all such questions on a page share one stored answer, and exam grading does not list them
  - Use \`correct="true"\` to mark the correct answer (bare \`correct\` means the same); choice questions only, the other types use \`expected\`
  - If you see \`<Option>\` or \`<quiz-option>\`, convert to \`<answer>\`
  - Do NOT use \`:::quiz\` syntax — it is not implemented

**Locks:** \`<lock requires="a, page-slug/b" hint="…">…</lock>\` hides content until puzzles a, b are solved; \`<lock page requires="…" />\` locks the whole page. Puzzles = ids of \`<key id="x" answer="A | B" />\` code words, correct \`<question>\`s, passed python checks, correct SQL (\`solution=\`), Kara levels. Soft (content in page source).

**Step-by-step:** \`<question-steps completed="keep|hide">\` around normal \`<question>\`s (each with an id) shows the next question only once the current one is done (correct in check mode; attempts default to unlimited inside). Text before a question belongs to its step; text after the last appears when all are done. Progress comes from saved answers. Not gated on assignment/exam pages (all shown).

**Free-text auto-check (predict-output):** \`<question id="x" type="text" points="2">\` with an \`\`\`expected fenced block inside (blank line before it) → partial-credit grading by line-exact-match ratio (not fuzzy similarity) of a predicted output, with a diff. Flags: \`ignore-case\`, \`ignore-whitespace\`. On non-exam pages the student presses Check answer to see the result (default \`feedback="check"\`); on exam pages nothing is revealed until the exam is returned.

**Staged pages:** \`<next-stage label="..." title="..." confirm="..." cancel="...">\` on its own line splits a document into one-way, hand-in-locked stages (only stages up to the current one render; advancing locks the previous one read-only). Ideal for exams: predict-output questions in stage 1, runnable editors in stage 2. All strings optional/localizable.

**Slide presentations:** any page can be presented full-screen as slides, split from the markdown itself (same source reads as a page OR a deck). A new slide starts at each \`#\`/\`##\` heading, each \`---\` (also a horizontal rule on the page), or \`---/\` (invisible break — splits slides, draws no rule). A \`---x\` line drops the following content from the deck until the next break/heading (still shown on the page) — for background prose you don't want projected. Markers go on their own line outside code blocks; empty slides are dropped; exam pages aren't presentable.

**Solutions:** \`<solution title="Aufgabe 3">markdown</solution>\` is a collapsed solution box (no \`> \` prefixes needed, math and code work inside). Hidden for students on exam pages. \`<solution hidden>\` is never shown to students, only sent to a neighbouring \`<assess ai>\` / \`<ai-feedback>\` as its reference solution and shown to the grading teacher (not printed). \`<solution teacher>\` is a solution box only the page's authors see (badge "Teachers only"; stripped server-side for students and anonymous viewers; a hidden reference for \`<assess>\`). Prefer it over \`> [!solution]-\` callouts; both move to the end in the print view. Students get a "Done" checkbox on each \`<solution>\` (ticked automatically on first opening; teachers with a class selected see a done/opened/not-yet bar above it). Its state is keyed by position within the h2 section; \`id="..."\` pins it when solutions are reordered.

**Printing (A4 print view, Print button on every page):** \`<pagebreak />\` starts a new printed page (invisible online). \`<spacer … print-height="6cm" />\` gives a writing area a different height on paper. Images and drawings take a print-only width: \`![](a.png){print-width=50%}\`, \`<img src="a.png" data-print-width="50%" />\`, \`<excali src="d" print-width="50%" />\` (editors can also drag it in the print preview). \`<blank width="6cm" />\` is an inline fill-in line (default 4cm). With \`label\` it is a form field; several in one paragraph form one row whose lines shrink instead of wrapping: \`<blank label="Name:" width="6cm" /> <blank label="Klasse:" width="2cm" /> <blank label="Datum:" width="3cm" />\`. \`<blank answer="$q_1$" />\` adds the answer (markdown/math): students get an empty line, authors see it written into the line in pen colour; works in table cells (no auto-checking). \`<onlyfor print>…</onlyfor>\` shows content only on paper, \`<onlyfor screen>…</onlyfor>\` only online. Videos, plugins and simulations print as a QR code to the page; quiz answer keys and solutions are listed at the end when they would be visible online. Authors can tick "Teacher copy" in the print bar: all solutions (teacher ones too) print right below their task, blanks are filled in, and the page is marked "Teacher copy"/"Lehrpersonen-Exemplar".

**Code-block file name:** \`\`\`python filename="window.py" shows the name in a title bar above the block.

**Code-block copy button:** plain \`\`\`lang code blocks show a copy button; add \`copy=false\` (or \`no-copy\`) to the info string to hide it, \`copy\`/\`copy=true\` to force it. Hidden by default on exam pages.

**Code-block line annotations:** in plain \`\`\`lang blocks, a trailing \`# [!code ++]\` marks a line as added (green), \`[!code --]\` removed (red), \`[!code highlight]\` highlighted, \`[!code focus]\` focused (rest blurred until hover), \`[!code red|green|blue|yellow|purple]\` colour-tinted (no diff sign, e.g. \`red={2} blue={4}\`). The marker and its comment are stripped from the rendered code. \`[!code ++:3]\` covers 3 lines; info-string ranges work too: \`\`\`python {2,5-7} add={3} del={9}\`\`\`. Not available in \`editor\` blocks.

**Inline code with a language:** \`code\`{:python} — a language marker right after the closing backtick of inline code gets the same per-token color highlighting as a fenced block, without breaking it out of the sentence. Same language set as code editors/blocks (python, javascript/js, typescript/ts, sql, php, java, cpp, rust, go, html, css, json, xml, yaml). No marker → plain, uncolored inline code (the default).

**YouTube:** \`![caption](https://youtu.be/VIDEO_ID?t=120)\` is the simplest form (alt becomes caption); add \`&end=300\` to stop playback at 300 s. Or \`<youtube id="VIDEO_ID" startTime={120} caption="..." />\`, or the underlying \`<youtube-embed data-id="VIDEO_ID" data-start-time="120" data-caption="..."></youtube-embed>\`. Use \`playlist\`/\`data-playlist\` for playlists, \`thumbnail\`/\`data-thumbnail\` (filename or URL) for a custom teaser image; \`width="50%" align="left|right" wrap\` on the \`<youtube>\` tag for size/position.

**Flag icons:** \`:flag-ch:\` / \`:flag-en-gb:\` / \`:flag-de-ch:\` inline anywhere in text, e.g. \`## User Manual :flag-en-gb:\`. Only these three codes exist.

**GeoGebra:** \`<geogebra material-id="dNPHaqgb" [show-toolbar="true"] [correct-when="correct"] />\` — embeds an interactive GeoGebra applet by material id (from a geogebra.org share link); auto-fits height by default (add \`height="450"\` to pin). \`correct-when\` captures per-student correctness for the teacher's class tally.

**PhET:** \`<phet sim="projectile-motion" locale="de" [height="600"] />\` — embeds a PhET simulation (CC BY 4.0, attribution added automatically) by slug from phet.colorado.edu; \`locale\` sets the sim language.

**Pricing:** \`<pricing lang="de" />\` — public price table (Free / Classroom / Supporter / School + "no traps" list) with live prices from the plan table; for landing pages. Put it on its own line; it has no signup button, add a \`<cta>\` after it if wanted.

**Spacer:** \`<spacer [pattern="checkered|lines|dots|blank"] [height="200"] [id="sp1"] />\` — blank writing area students solve on by hand with the pens; \`checkered\` is graph paper. Editor gives drag-to-resize + a pattern/delete toolbar; publishes as a plain patterned box.

**Import button:** \`<importer lang="de" />\` — button linking to the anonymous Word/PDF import (/import), shows the supported formats inside the button; optional \`label\` and \`sub\` (second line, replaces the format list). Links only (the upload with its privacy notice happens on /import).

**CTA button:** \`<cta href="/auth/signup">Create free account</cta>\` — a link styled as a button in the site's own theme; \`label\` instead of children when self-closing, plus \`variant\` (default|secondary|outline|ghost), \`size\` (lg|default|sm), \`align\` (center|left|right), and typography \`font\` (heading|body), \`weight\` (normal|medium|semibold|bold), \`fontsize\` (sm|base|lg|xl|2xl|3xl or a CSS length); \`note\` + \`notehref\` add a small muted link under the button (e.g. \`note="What does it cost?" notehref="#pricing"\`). Never draw a button as an image.

**Newsletter:** \`<newsletter [lang="de"] [title="..."] [description="..."] [button="..."] />\` — sign-up box for Eduskript product updates (guests: email + confirmation mail; teachers: one-click enable).

**Help video link:** \`<helpvideo topic="create-skript">Wie erstelle ich ein neues Skript?</helpvideo>\` — inline link that opens the help clip help-<topic>.mp4 in a docked panel which stays open across pages until closed; only use topics the author names.

**Banner:** \`<banner [id="..."] [dismissible="false"] [color="orange|muted|paper|#hex"] [text="text|red|#hex"]>inline markdown</banner>\` on its own lines, first on the page — sticky announcement bar at the top edge; viewers can dismiss it (remembered per browser, keyed by id or text).

**Assess / AI feedback:** \`<assess [points="4"] [ai] [prompt="teacher instructions for the AI"] [id="a1"] [label="Check my solution"] />\` after an h2 exercise = the section's answer (pen strokes in the section, or an attached photo/screenshot). \`points\` = graded by the teacher (answer saved on hand-in; teacher sees strokes, image, the section's \`<solution>\` and a score field). \`ai\` = button that sends the pen strokes above the tag back to the previous h1/h2 (rendered to an image) + that markdown, nothing below the tag, to a vision model for feedback; pasting a screenshot (hover box, Ctrl+V) or a photo works too; with \`points\` the AI also suggests points. Without \`ai\`: no AI button, photo/screenshot attach only. \`attempts="1"\` = one send (like a quiz), then the answer is final; failed AI requests don't count. \`<ai-feedback …>\` = alias of \`<assess ai …>\`. Reference solution = the \`<solution>\` blocks after the tag up to the next tag or h1/h2 (the first tag of an h2 also gets those above it); \`<solution hidden>\` = AI + grading teacher only, not revealed; visible \`<solution>\` = the AI may reveal it. Several tags per page map by position (\`id\` optional); AI feedback needs no login.

**Page effects:** \`<effect type="snow|rain|rain_lightning|hearts|leaves|bubbles|confetti|fireworks" [intensity="light|medium|heavy"] [on="load|leaderboard-top"] [duration="8"] [until="2026-12-24"] />\` — full-page canvas effect, never blocks clicks; \`leaderboard-top\` plays when the viewer reaches rank 1 of a \`<leaderboard>\` on the page.

**Ping:** \`<ping [host="wairualodge.co.nz"] [count="4"] [os="linux|macos|windows"] />\` — interactive terminal; students type \`ping [-c N] host\`. Server-side TCP connect (not ICMP; works where school wifi blocks ICMP). RTT/IP/loss are real; \`host\` auto-runs a demo; requires login; private addresses blocked; top-right button switches OS style.

**Mermaid:** \`\`\`mermaid fenced code block — renders natively, theme-aware.

**Data charts:** \`\`\`vega-lite fenced block with a Vega-Lite JSON spec (strict JSON) — interactive SVG with tooltips, theme-aware, column width unless the spec sets \`width\`. \`"data": {"url": "x.csv"}\` loads an uploaded skript file (.csv/.tsv/.json). Obsidian Agate form: \`\`\`agate with \`spec: chart.vl.json\` (spec from a skript file) or a JSON body. Client-side only: not seen by \`<ai-feedback>\`.

**Structural formulas:** \`<molecule smiles="CC(=O)Oc1ccccc1C(=O)O" [name="Aspirin"] [width="420"] [height="300"] />\` — chemistry structural formula from SMILES (\`CCO\` ethanol, \`O\` water), server-rendered as an \`<img>\`, so pens and \`<ai-feedback>\` work on it.

**TikZ:** \`\`\`tikz fenced block with a TikZ picture, rendered on the server to a static light/dark SVG (works in callouts). Libraries automata, positioning, arrows.meta, calc are preloaded; more via \`\\usetikzlibrary{…}\` in the block. A skript file \`tikz-preamble.tex\` (colours, styles, macros) is prepended to every block of the skript. \`% alt: …\` / \`% caption: …\` comments set alt text and caption.

**Function plots:** \`\`\`plot fenced code block, one entry per line: \`f(x) = 1/3x^3 - x\` (curve, implicit multiplication allowed), \`x: -4..4\` / \`y: -3..3\` (window, y optional), \`A = (2, 1)\` (point), \`vline x=-1\` / \`hline y=2\`, flags \`grid\`/\`nogrid\`/\`aspect: equal\`/\`size: 640x400\`/\`caption: …\`, per-entry options after a comma (colour word, \`label="…"\`, \`dashed\`, \`thick\`). \`ln\` natural, \`log\` base 10. Renders as a static SVG \`<img>\`, so \`<ai-feedback>\` below it in the same h2 section captures the graph — the way to build "draw the tangent" tasks.

**Built-in plugins:** \`<plugin src="${BUILTIN_PLUGIN_OWNER}/<slug>" [attrs] [height="500"]></plugin>\` — user-scoped; built-ins on this deployment under \`${BUILTIN_PLUGIN_OWNER}\`:
  - \`mod-calc\` (\`formula\`, \`base\`, \`exp\`, \`mod\`, \`lang\`), \`color-sliders\`, \`cipher-lab\` (\`cipher\`, \`cipherkey\`, \`text\`, \`lang\`)
  - \`mod-clock\` (\`mod\`, \`modmax\`, \`max\`, \`font\`, \`lang\`), \`diffie-hellman\` (\`p\`, \`g\`, \`a\`, \`b\`, \`lang\`)
  - \`dijkstra-visualizer\` (\`initialnodecount\`, \`initialdirected\`, \`initialspeed\` 100..2000 higher=faster, \`lang\`), \`data-cube-visualizer\` (\`lang\`)
  - \`inclined-plane\` (\`scenario\` endless|slide|sled|lift|pulley, \`tabs\`, \`lang\`, start values \`alpha\` \`mus\` \`muk\` \`m\` \`m2\` \`vlift\` \`beta\`)`
}
