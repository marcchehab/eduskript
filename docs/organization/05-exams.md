# Assignments and Exams

Students hand in work and you score it: homework, a worksheet done in class, a written test. Eduskript has two page types for this:

- **Assignment** — students work in their normal browser and hand in when they are done.
- **Exam** — the same, but the page only opens in [Safe Exam Browser](https://safeexambrowser.org) (SEB). Every exam requires SEB; an assignment never does.

Everything else is the same for both: the content is ordinary markdown, students hand in with one button, you score every answer on the page itself and return the result. "Score" here means points; the 1–6 grade is calculated from the points with a grade key you set.

---

## Create an assignment or exam

Open the skript's page list (**Pages** in the skript header). Below the pages are three buttons: **New page**, **New assignment** and **New exam**.

![The page list with the buttons New page, New assignment and New exam](assignments-new-buttons.png)

Assignments and exams are marked "(assignment)" or "(exam)" in the list. To change the type of an existing page, open **Page settings** (the page icon next to the publish status) and choose **Page**, **Assignment** or **Exam** under **Page type**.

![Page settings with the page type selector](assignments-page-type.png)

In the page editor, an assignment or exam shows a bar above the editor with:

- the type ("Assignment", or "Exam · Requires Safe Exam Browser")
- **Unlock for all** — opens the page to every logged-in student, without assigning it to a class
- **Assign to classes** — see below
- **Grading** — the class overview and grade key
- a link button that copies the student link

---

## What can be scored

Every component with a `points` attribute counts. Points are added up per page and shown per h2 heading when you grade, so one h2 per task is a good structure.

| Component | How it is scored |
|---|---|
| `<question id="q1" points="2">` (single, multiple, text) | automatically |
| `python-check for="editor-id" points="3"` | the checks run again on your device when you grade |
| ```` ```sql editor id="s1" solution="SELECT …" points="3" ```` | the student's result is compared with the solution's (all or nothing) |
| `<plugin id="p1" points="4" />` | the score the plugin reports with `plugin.publish({ score })`, marked "reported by plugin" |
| `<assess points="4" />` | by you: the student's pen strokes in the section, or a photo/screenshot |
| `<assess points="4" ai />` | as above, and the AI suggests points and gives the student feedback |

You can override every score, automatic or not.

### Handwritten answers: assess

`<assess>` stands for the answer to the section above it: what the student writes or draws on the page with the pen, or a photo or screenshot they attach. Its answer area reaches back to the previous h1, h2 or h3 heading, so sub-tasks with their own `### a)` and `### b)` headings do not overlap. Give students space with a `<spacer>` before the tag:

```markdown
## Task 3: Show your working

### a)

Calculate $\frac{1}{2} + \frac{1}{3}$.

<spacer pattern="checkered" height="200" />

<assess points="2" ai />

### b)

Calculate $\frac{3}{4} \cdot \frac{2}{5}$.

<spacer pattern="checkered" height="200" />

<assess points="2" ai />

<solution hidden>
a) 5/6, b) 6/20 = 3/10
</solution>
```

`<solution hidden>` is shown to no student; the AI and you (when grading) get it. All attributes (`prompt`, `label`, photo upload) are described in **Components → Code Editors & Scoring → Scoring open-ended answers: assess**.

---

## Assign to a class

Click **Assign to classes** in the page editor. Each class gets one of four states:

![The Assign to classes dialog with one state per class](assignments-assign-to-classes.png)

> [!abstract] Hidden
> Not assigned. Students of this class don't see it. Default.

> [!abstract] Closed
> Visible to the class, but nobody can enter.

> [!abstract] Lobby
> Students can open it and see a waiting screen. For exams: everyone starts SEB and waits until you open.

> [!abstract] Open
> Students can work on it and hand in.

The state is per class: the same exam can be open for one class and closed for the next. On the page itself (your view, with a class selected), the class toolbar at the top has the same states and lets you set a different state for a single student, for example for extra time.

Two conditions must be met before students can open it:

1. The skript is placed on your site (**Site Builder**). The dialog tells you if it isn't.
2. The skript and the page are published. Otherwise students get a 404; the dialog warns you.

---

## What students see

Students find their work under **Assignments & Exams** in their dashboard. **Open** lists everything assigned to their classes that they haven't handed in yet; **Handed in** lists the rest, with grade and points once you return it.

![The student list with the sections Open and Handed in](assignments-student-list.png)

On an assignment, **Hand in** sits top right in the page controls. Next to it, **Save backup** downloads an encrypted file of all answers; if handing in fails (for example without a connection), the student gives you that file and you recover the answers from it.

![An assignment with the Hand in button top right](assignments-hand-in.png)

While students work, their answers are saved continuously: quiz answers show "Saving…" and then "Saved", pen strokes are saved like all annotations. **Hand in** asks "Hand in now?" and warns that answers can't be changed afterwards. After handing in, the student is taken back to Assignments & Exams, where the entry shows "Awaiting correction" until you return it. On an exam, the student then sees a page saying they can close Safe Exam Browser.

---

## Grading

Click **Grading** in the page editor and choose a class. The overview shows:

- class average, pass rate and grade distribution
- the **grade key**: formula (two-segment or linear), max points (calculated from the page, can be changed), pass percentage and rounding
- every student with total, grade and status; **Copy** puts the table on the clipboard for a spreadsheet

![The grading overview with grade key and class list](assignments-grading-overview.png)

Click a student's name to open the page in grading mode. You see the page as the student handed it in, with a score field and a feedback field under every scored component. The arrows at the left and right edge move to the previous and next student.

The grading bar at the top shows the student's total and grade. The list button next to it shows the points per h2 heading:

![The grading bar with points per task](assignments-grading-section-totals.png)

Below each score field you see where the score comes from:

- **check** — scored automatically (quiz, Python check, SQL)
- **AI** — suggested by the AI (`<assess points ai>`); the field is prefilled with the suggestion
- **reported by plugin** — from a plugin with `points`
- a number you type overrides any of these; the arrow next to the field reverts to the automatic score

![An assess answer with the points suggested by the AI](assignments-grading-ai-points.png)

For `<assess>` you see the student's strokes on the page, an image of the answer area, the hidden solution, the score field and a feedback field for the student:

![Overridden score, feedback and the note that strokes changed after hand-in](assignments-grading-override-handed-in.png)

Strokes are shown **as handed in**. Students can keep writing on the page after handing in. If they did, the note at the bottom of the page says "changed after hand-in"; **Show current** switches to their current strokes, **Show as handed in** switches back. Scores always refer to the version handed in.

Two more buttons in the grading bar:

- **Run all checks** re-runs the Python checks of every student who handed in, on your device.
- **AI scoring** generates scoring rubrics for the page and lets the AI score the whole class. It is locked as long as any result is returned.

---

## Returning

**Return** (one student) or **Return all** (whole class) makes the result visible to students. **Take back** hides it again; scores are kept. After changing scores of a returned student, **Re-return** in the overview updates what the student sees.

After the return, the student opens the page and sees grade and points at the top ("Your work has been returned"), their answers as handed in, and below every scored component the points and your feedback:

![The returned page from the student's view](assignments-returned.png)

In Assignments & Exams the entry shows grade and points. Students cannot hand in a second time; if someone should redo it, you reopen their submission in the class toolbar.

---

## Safe Exam Browser (SEB)

[Safe Exam Browser](https://safeexambrowser.org) is a locked-down browser: no other applications, no other websites, no copy-paste from outside.

- **Configuration check** — the exam page only opens inside SEB with the configuration Eduskript generates. Pasting the URL into Chrome doesn't work.
- **No app switching** — SEB takes over the screen.
- **Full screen** — the window can't be shrunk or minimised.

Students install SEB once. The link button in the exam's bar copies the SEB link; share it with students before the exam.

> [!info] Without SEB: use an assignment
> For in-class quizzes, practice tests and homework, choose **Assignment**: same hand-in and grading, no SEB. `max-checks` on `python-check` limits guessing even without SEB.

---

## Code exercises in exams

Everything from the regular code editor works: Python, JavaScript, SQL, multi-file editors. Two options matter for exams:

- `exam` on the editor: students run their code but don't see whether the checks pass.
- `max-checks` on `python-check`: limits how often a student can run the checks.

````markdown
```python editor id="exam-q1" exam
def solution(n):
    # Your implementation here
    pass
```

```python-check for="exam-q1" max-checks="3" points="15"
assert solution(5) == 25, "solution(5) should return 25."
assert solution(0) == 0, "solution(0) should return 0."
assert solution(-3) == 9, "solution(-3) should return 9."
```
````

---

## Typical exam workflow

1. **New exam** in the skript's page list; write the tasks with `points`.
2. Share the SEB link with students in advance; they install SEB.
3. Open the exam in your own SEB to test it.
4. 5 minutes before: **Assign to classes** → **Lobby** for the class.
5. At start time: **Open**.
6. At end time: **Closed**. Students who haven't handed in can't any more.
7. **Grading**: check the scores, adjust the grade key, **Return all**.

For an assignment, steps 2–4 fall away: set the class to **Open**, and students find it under Assignments & Exams → Open.

---

## Timing

There is no built-in time limit, countdown or deadline. You control the duration by switching the state: **Open** at the start, **Closed** at the end. For extra time, set a different state for a single student in the class toolbar.

---

## Limits

- No deadlines, no reminders, no second hand-in by the student. Only you can reopen a submission.
- The **Open** list doesn't update by itself; students reload the page.
- The class overview can show too few points for students you haven't opened yet. **Run all checks** (or opening the student) fills in the automatic scores.
- `<assess>` only counts strokes **above** the tag, back to the previous heading. Put the space for the answer (a `<spacer>`) before the tag.
- With `<assess points ai>`, each new AI request by the student replaces the suggested points until they hand in. Your override always wins.
- SQL scores are calculated in your browser; if the database fails to load there, the score shows 0. **Run all checks** doesn't re-score SQL or plugins.
- For plugins only the reported score is saved, not the plugin's state; in grading the plugin shows your own state.
- SEB and `max-checks` make cheating harder, not impossible. For high-stakes exams, combine them with supervision in the room.

---

## Cheat sheet

| Goal | Where |
|------|-------|
| New assignment or exam | Skript → Pages → **New assignment** / **New exam** |
| Change the page type | Page settings → Page type |
| Require Safe Exam Browser | Choose **Exam** (always requires SEB) |
| Make it available to a class | Page editor → **Assign to classes** → Open |
| Different state for one student | Class toolbar on the page → select the student |
| Score handwriting | `<assess points="4" />` after the answer space |
| AI feedback and suggested points | `<assess points="4" ai />` |
| Limit attempts on code checks | `max-checks="3"` on `python-check` |
| Grade key, class overview | Page editor → **Grading** |
| Score one student | Grading → click the student's name |
| Give results to students | **Return** / **Return all** |
| Students find their work | Dashboard → **Assignments & Exams** |
