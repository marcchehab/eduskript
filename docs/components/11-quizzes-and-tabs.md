# Quizzes and Tabs

Two more built-in components: `<question>` for multiple-choice quizzes, and `<tabs-container>` for grouped content with switchable views.

---

## Quizzes

A quiz is a `<question>` block with one or more `<answer>` children. Marking an answer as `correct` makes it the right answer.

### Single-choice (radio buttons)

```html
<question id="q-single-demo" type="single">
  <p>Which keyword defines a function in Python?</p>
  <answer>function</answer>
  <answer correct>def</answer>
  <answer>fn</answer>
  <answer>lambda</answer>
</question>
```

Renders as:

<question id="q-single-demo" type="single">
  <p>Which keyword defines a function in Python?</p>
  <answer>function</answer>
  <answer correct>def</answer>
  <answer>fn</answer>
  <answer>lambda</answer>
</question>

Students see a list with radio buttons; can pick one. Click **Check** to see if it's right.

### Multi-choice (checkboxes)

```html
<question id="q-multi-demo" type="multiple">
  <p>Which of these are immutable in Python?</p>
  <answer correct>tuple</answer>
  <answer>list</answer>
  <answer correct>str</answer>
  <answer correct>frozenset</answer>
  <answer>dict</answer>
</question>
```

Renders as:

<question id="q-multi-demo" type="multiple">
  <p>Which of these are immutable in Python?</p>
  <answer correct>tuple</answer>
  <answer>list</answer>
  <answer correct>str</answer>
  <answer correct>frozenset</answer>
  <answer>dict</answer>
</question>

Students must pick **all and only** the correct answers to be marked correct.

### Free-text answer

````html
<question id="q-text-demo" type="text">
  <p>What is the output of <code>print(2 ** 10)</code>?</p>

```expected
1024
```
</question>
````

Renders as:

<question id="q-text-demo" type="text">
  <p>What is the output of <code>print(2 ** 10)</code>?</p>

```expected
1024
```
</question>

The student types an answer. The auto-check compares it line by line with the ```` ```expected ```` block and gives partial credit for matching lines. Leave a blank line before the block. Without `expected`, the question is not auto-checked and the teacher scores it by hand.

There is one expected output per question, and comparison is case-sensitive. Add `ignore-case="true"` or `ignore-whitespace="true"` to relax it. For a one-line answer, `expected="Bern"` on the tag works too. `<answer correct>` has no effect on text questions.

```html
<question id="q-text-variants-demo" type="text" expected="Bern" ignore-case="true">
  <p>What is the capital of Switzerland?</p>
</question>
```

Renders as:

<question id="q-text-variants-demo" type="text" expected="Bern" ignore-case="true">
  <p>What is the capital of Switzerland?</p>
</question>

### Matching

```html
<question id="q-match-demo" type="match" points="3">
Match each function to its parabola.
<answer match="Parabola 1">$f(x)=x^2-1$</answer>
<answer match="Parabola 2">$f(x)=x^2-5$</answer>
<answer match="Parabola 3" feedback="Shifted up by 3.">$f(x)=x^2+3$</answer>
<answer match="Parabola 4"></answer>
</question>
```

Renders as:

<question id="q-match-demo" type="match" points="3">
Match each function to its parabola.
<answer match="Parabola 1">$f(x)=x^2-1$</answer>
<answer match="Parabola 2">$f(x)=x^2-5$</answer>
<answer match="Parabola 3" feedback="Shifted up by 3.">$f(x)=x^2+3$</answer>
<answer match="Parabola 4"></answer>
</question>

Each `<answer match="…">` with content is one row in the left column. The right column lists every `match` value of the question in a shuffled order (the same for a student on every visit, different between students), so the order gives nothing away. Students connect each row to a target by dragging a line from the row to the target, or by tapping the row and then the target; with the keyboard: Enter on a row, arrow keys to a target, Enter. Dragging a row into empty space or clicking its × removes the line. A target may belong to several rows. An empty `<answer match="…"></answer>` only adds a distractor target. Scoring gives partial credit: `points` × correct rows / rows. After a check, every row is marked, wrong rows show the correct target, and an answer's `feedback` appears under its row.

### Ordering

```html
<question id="q-order-demo" type="order" points="3">
Put the steps of a program run in order.
<answer>Read the input</answer>
<answer>Compute the result</answer>
<answer>Print the result</answer>
<answer>Exit</answer>
</question>
```

Renders as:

<question id="q-order-demo" type="order" points="3">
Put the steps of a program run in order.
<answer>Read the input</answer>
<answer>Compute the result</answer>
<answer>Print the result</answer>
<answer>Exit</answer>
</question>

Write one `<answer>` per item, **in the correct order**. Students get the items shuffled (the same order for a student on every visit, never already solved) and reorder them by dragging (mouse: anywhere on the item; touch: the grip on the left, so swiping over the text still scrolls the page), with the up/down arrows on each item, or with the keyboard: Space picks an item up, the arrow keys move it, Space puts it down. An untouched list is not an answer yet; Check is enabled after the first move.

Scoring gives partial credit by how many items have to be moved: the items in the longest run that is already in the right relative order stay, the others have to move. Each item that has to move costs `points` / (items − 1): one misplaced item out of 4 gives 2 of 3 points, a fully reversed list 0. After a check, the items that have to move are marked red; once the question is finished the correct order is listed.

### Cloze (fill in the gaps)

```html
<question id="q-cloze-demo" type="cloze" points="3" ignore-case="true">
The capital of Switzerland is {{Bern}}, the capital of Italy is {{Rome|Roma}}.
In Python, a function is defined with `{{def}}`.
</question>
```

Renders as:

<question id="q-cloze-demo" type="cloze" points="3" ignore-case="true">
The capital of Switzerland is {{Bern}}, the capital of Italy is {{Rome|Roma}}.
In Python, a function is defined with `{{def}}`.
</question>

The text of the question is the cloze text; every `{{…}}` becomes an input field. Separate accepted answers with `|`: `{{Rome|Roma}}`. Spaces at the start and end and double spaces never count. Answers are case-sensitive unless the question has `ignore-case="true"`; `ignore-whitespace="true"` ignores all spaces (`x=3` equals `x = 3`). Gaps work in normal text, lists, tables and inline code, not in ```` ``` ```` code blocks or in `$…$` math. An answer cannot contain `|`, `{` or `}`. The input width follows the longest accepted answer.

Scoring gives partial credit: `points` × correct gaps / gaps. Check is enabled once every gap is filled. After a check, each gap is marked; once the question is finished, the expected answer appears next to every wrong gap.

### Question attributes

| Attribute | Values | Effect |
|-----------|--------|--------|
| `id` | string | Unique ID per page; used to track student responses |
| `type` | `single` / `multiple` / `text` / `number` / `range` / `match` / `order` / `cloze` | Question style. Default `multiple`, so set it explicitly |
| `points` | number (default 1) | Score weight |
| `feedback` | `check` (default) / `instant` / `none` | When correctness is revealed on a non-exam page. `check`: a Check answer button, nothing shown until pressed, locks when finished. `instant`: on every change. `none`: silent, no correctness (polls). Exam pages ignore this and stay silent until the exam is returned |
| `attempts` | number (default 1) / `unlimited` | Check mode: how many Check presses before the question locks. A wrong non-final check marks only the student's own picks; the correct answer stays hidden. A correct answer always finishes the question |
| `showFeedback` | `true` / `false` | Legacy alias: `true` = `feedback="instant"`, `false` = `feedback="none"` |
| `expected` | string | Auto-check target for text (attribute, or an ```` ```expected ```` block for multi-line output), number, and range questions |
| `ignore-case` / `ignore-whitespace` | `true` | Text and cloze questions: ignore letter case / all spaces when checking |

```html
<question id="q-def" type="single" points="2" attempts="2">
Which keyword defines a function in Python?
<answer feedback="That is JavaScript.">function</answer>
<answer correct="true">def</answer>
<answer feedback="That is Rust.">fn</answer>
</question>
```

Renders as:

<question id="q-def" type="single" points="2" attempts="2">
Which keyword defines a function in Python?
<answer feedback="That is JavaScript.">function</answer>
<answer correct="true">def</answer>
<answer feedback="That is Rust.">fn</answer>
</question>

### What students see

- Question text + answer choices
- On a normal page: a **Check answer** button. ✓ green or ✗ red marks, the per-answer feedback text and the score appear after pressing it; the inputs lock once the question is finished
- On an exam page: no button, no marks. The answer autosaves and is handed in with the exam; marks appear on the returned exam

Their answer is saved per-student-per-page; coming back later shows their previous response.

### Step by step

Wrap several questions in `<question-steps>` and students see them one at a time: the next question appears only once the current one is done, as in bettermarks. Text, images or code before a question belong to its step; whatever follows the last question appears when all are done.

```html
<question-steps completed="keep">
First, add the numbers.
<question id="steps-demo-1" type="single">
What is 2 + 3?
<answer>4</answer>
<answer correct="true">5</answer>
<answer>6</answer>
</question>
Now double the result.
<question id="steps-demo-2" type="single">
What is 5 · 2?
<answer correct="true">10</answer>
<answer>12</answer>
</question>
Well done.
</question-steps>
```

Renders as:

<question-steps completed="keep">
First, add the numbers.
<question id="steps-demo-1" type="single">
What is 2 + 3?
<answer>4</answer>
<answer correct="true">5</answer>
<answer>6</answer>
</question>
Now double the result.
<question id="steps-demo-2" type="single">
What is 5 · 2?
<answer correct="true">10</answer>
<answer>12</answer>
</question>
Well done.
</question-steps>

| Attribute | Values | Effect |
|-----------|--------|--------|
| `completed` | `keep` (default) / `hide` | `keep`: solved steps stay visible. `hide`: solved steps disappear; the step just solved stays until the next one is solved, so its feedback can be read |

- **Done** means: with the Check button, answered correctly. Inside steps, `attempts` defaults to unlimited. If you set `attempts`, a question whose attempts are used up also counts as done (the answer is revealed and the next step opens). With `feedback="instant"`: answered and not wrong. With `feedback="none"`: answered.
- Progress comes from the saved answers, so it survives a reload. Give every question its own `id`; without one, questions share one saved answer and the steps get mixed up.
- In the editor preview all steps are shown. Teachers see a **Show all steps** button on the page.
- On assignments and exams there is no feedback during the attempt, so nobody knows whether an answer is correct. There, all steps are shown at once, and teachers see a note. Use `<question-steps>` on normal pages.

### Editing questions in the preview

In the page editor, a bar above every question shows its type, feedback mode and attempts, and which answers are correct. Change them right there: pick another type, click an answer to mark it correct (single choice moves the mark), **+ Answer** adds an option, **Add id** adds a missing id. Ordering questions list their items in the correct order with **+ Item**; cloze questions show the number of gaps and an **Ignore case** switch. Each change edits only the tags of that question in the markdown. Students never see the bar.

---

## Tabs

Tabbed containers group related content with switchable views. Useful for: language alternatives, OS-specific instructions, beginner/advanced versions of the same content, before/after comparisons.

### Basic syntax

````html
<tabs-container>
  <tab-item label="Python">
    Standard Python solution.

    ```python
    print("Hello")
    ```
  </tab-item>

  <tab-item label="JavaScript">
    JavaScript equivalent.

    ```javascript
    console.log("Hello")
    ```
  </tab-item>

  <tab-item label="Rust">
    Rust version (compiled).

    ```rust
    println!("Hello");
    ```
  </tab-item>
</tabs-container>
````

Renders as:

<tabs-container>
  <tab-item label="Python">

Standard Python solution.

```python
print("Hello")
```

  </tab-item>
  <tab-item label="JavaScript">

JavaScript equivalent.

```javascript
console.log("Hello")
```

  </tab-item>
  <tab-item label="Rust">

Rust version (compiled).

```rust
println!("Hello");
```

  </tab-item>
</tabs-container>

Students see a tab bar at the top with the three labels; clicking switches between them.

### Tabs can hold any content

Markdown, code blocks, code editors, callouts, images, math — anything that works in the body of a page works inside a `<tab-item>`.

````html
<tabs-container>
  <tab-item label="Description">
    The Pythagorean theorem states that for a right triangle:
    $a^2 + b^2 = c^2$
  </tab-item>

  <tab-item label="Try it">
    ```python editor id="pythagoras"
    a, b = 3, 4
    c = (a**2 + b**2) ** 0.5
    print(f"c = {c}")
    ```
  </tab-item>

  <tab-item label="Proof">
    > [!example] Geometric proof
    > Take four right triangles with legs $a$ and $b$ ...
  </tab-item>
</tabs-container>
````

### Default open tab

Add `default` to one tab to make it open initially (otherwise the first tab is open by default):

```html
<tabs-container>
  <tab-item label="macOS">macOS instructions</tab-item>
  <tab-item label="Windows" default>Windows instructions</tab-item>
  <tab-item label="Linux">Linux instructions</tab-item>
</tabs-container>
```

### Tabs cheat sheet

| Goal | Syntax |
|------|--------|
| Tabbed container | `<tabs-container>...</tabs-container>` |
| Individual tab | `<tab-item label="Label">content</tab-item>` |
| Default open tab | `<tab-item label="..." default>` |
| Embed a code editor in a tab | Standard ` ```python editor ` inside the `<tab-item>` |

---

## When to use which

| Situation | Use |
|-----------|-----|
| Test a student's recall of a fact | `<question type="single">` or `type="text">` |
| Test programming behavior | `python editor` + `python-check` (auto-grading chapter) |
| Show the same content in multiple flavors | `<tabs-container>` |
| Hide hint until clicked | Collapsed callout (`> [!tip]-`) |
| Hide a long solution | Collapsed callout with code block |

For self-grading code exercises, `python-check` is much more powerful than `<question>`. For factual recall and discrete-answer questions, `<question>` is faster to write.
