# Gamification: Leaderboards

A leaderboard ranks the students of a class by the points they collect on a page, or across several pages. It updates live while the class works, and students appear by nickname, never by real name.

For class games that you run round by round, see [Gamification: Live Plugins](https://eduskript.org/en/components/gamification-live-plugins).

---

## The quickest leaderboard

Put one tag on a page that has scored components:

```markdown
<question id="vertex" type="single" points="2">
Where is the vertex of $f(x) = (x-2)^2 + 1$?
<answer correct>$(2 \mid 1)$</answer>
<answer>$(-2 \mid 1)$</answer>
</question>

<plugin src="informatikgarten/graph-zeichnen">
f(x) = (x-1)^2 - 2 | key=(1,-2)
</plugin>

<leaderboard />
```

In the editor: **Insert → Interactive → Leaderboard**.

Every leaderboard **collects its whole page**: it adds up the points of every component on the page that declares points:

- `<question points="2">` (quiz questions)
- Python checks with `points="10"`
- SQL editors with `solution="…" points="5"` (all or nothing)
- `<ai-feedback points="5">` (the model's estimate)
- plugins that report a score with `plugin.publish({ score })`

The best result per component counts. A result from before you added the leaderboard counts once the student redoes it.

![The leaderboard as a student sees it: own row highlighted, nickname at the bottom](leaderboard-student.png)

> [!info] Older pages with `collect="page"`
> Early versions needed `collect="page"` on the tag. That attribute is gone; every leaderboard collects its page. The old attribute is ignored.

---

## Attributes

| Attribute | Default | Meaning |
|-----------|---------|---------|
| `source` | `class` | Which list to show. `class` = one list per class. Any other name (e.g. `kapitel-3`) = a named list. |
| `value` | `score` | Which published number to rank by. |
| `limit` | `10` | Number of rows. A student outside the top rows still sees their own row below. |

### One list for a whole chapter

Use the same `source` on several pages. Each page adds its components to the same list, so the ranking covers the chapter:

```markdown
<!-- on page 1, page 2, page 3 … -->
<leaderboard source="kapitel-3" />
```

`source="class"` ranks within each class; a student in two classes appears in both lists, and a selector in the leaderboard's header switches between them. A named list like `kapitel-3` is one list across all classes of your site, with all students mixed and no class selector.

Exam pages are never collected.

---

## Sharing a plugin's score to another page: `share`

A plugin on the same page as a leaderboard is collected automatically. To send a plugin's score to a list **without** a leaderboard on that page (for example, the leaderboard sits on a summary page), set `share` on the plugin:

```markdown
<plugin src="informatikgarten/graph-zeichnen" share="kapitel-3" keep="best" />
```

- `share="class"` or `share="<list name>"`: the list the score goes into. Matches `source` on the leaderboard.
- `keep="best"` (default) keeps the student's highest score; `keep="last"` keeps the latest.
- Several plugins with the same `share` add up.

In the editor preview, a trophy selector on the plugin and on the leaderboard sets the list (Class, Custom name, or No list).

`share` only does something if the plugin publishes a score. Whether it does is up to the plugin's author; a plugin's description usually says so (e.g. *"publish({score}) = solved tasks"*).

---

## What you see as the teacher

As the site owner you see every student of the class. With a pencil you can rename a nickname that is not appropriate. If a student agreed to share their identity with you, their email appears next to the nickname.

![The leaderboard as the teacher sees it: rename buttons and emails of students who consented](leaderboard-teacher.png)

Students see the list only when they are logged in and members of one of your classes. Each student can change their own nickname with **Change** below the list. Logged-out visitors see *"Log in to see this leaderboard."*

---

## For plugin authors: `plugin.publish`

To make your plugin count on leaderboards, publish a number:

```javascript
plugin.publish({ score: 120 }).then(function (result) {
  // result.stored is false when no list applies or the viewer is not a class member
})
```

- Values must be numbers from 0 to 1,000,000. Keys starting with `_` are reserved and dropped.
- `setData` stays private to the student; only what you pass to `publish` is shared.
- An optional second argument carries a small JSON payload (max. 8000 characters) that the class can read, for example a drawing to show after a round. Live games build on this, see [Gamification: Live Plugins](https://eduskript.org/en/components/gamification-live-plugins).
- `plugin.getResults({ value: 'score', limit: 10 })` reads the list inside the plugin, with nicknames only.

> [!warning] Not for grades
> Scores come from the student's browser, and a student with developer tools can forge them. Leaderboards are for motivation. For grades use the exam and scoring features.

---

## Cheat sheet

| Goal | Syntax |
|------|--------|
| Rank the class by the points on this page | `<leaderboard />` |
| Top 5 only | `<leaderboard limit="5" />` |
| One list across several pages | `<leaderboard source="kapitel-3" />` on each page |
| Send a plugin's score to a list | `<plugin src="…" share="kapitel-3" />` |
| Keep the latest instead of the best score | `<plugin src="…" share="…" keep="last" />` |
| Publish a score (plugin code) | `plugin.publish({ score: 120 })` |
