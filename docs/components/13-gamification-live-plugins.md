# Gamification: Live Plugins

A live plugin is a class game: you start a round on your device, every student's screen follows, and the class sees the result together. Think Kahoot, but inside your page and built for your subject.

This page uses the plugin **Parabelicus Maximus** (`graph-zeichnen`) as the example: students draw the graph of a function by hand, the plugin scores how close the drawing is, and the fastest accurate student of the game is crowned *Parabelicus Maximus*. The second gamification tool, the leaderboard, is on [Gamification: Leaderboards](https://eduskript.org/en/components/gamification-leaderboards).

---

## Live is a feature of the plugin, not of Eduskript

> [!warning] There is no `live` attribute in Eduskript
> Adding `live="1"` to a `<plugin>` tag does **not** make a plugin live. Eduskript passes every attribute to the plugin unchanged and does nothing else with it. A plugin is live only if its author built a live mode into it.
>
> Parabelicus Maximus happens to read an attribute called `live`, so `live="1"` switches *its* game mode on. On a plugin without a live mode, the same attribute is silently ignored.

What Eduskript provides is the plumbing a plugin author can use: one shared state per embedding that only you (the site owner) can write, results that each student publishes, and a realtime signal when either changes. How a round starts, how long it lasts and what the class sees is decided by the plugin's code.

To find out whether a plugin has a live mode, read its description in **Dashboard → Plugins**. Parabelicus Maximus says: *"With live="1" and share="class" as a class game that the teacher starts round by round."*

---

## Running a class game

```markdown
<plugin src="informatikgarten/graph-zeichnen" share="class" live="1" time="20" winner="Parabelicus Maximus" lang="en">
f(x) = -1/2(x+1)^2 + 3 | key=(-1,3)
f(x) = 2(x-2)^2 - 4 | key=(2,-4)
</plugin>
```

- `share="class"` is required. Without it the plugin can neither read nor write the shared state, and its live mode stays off.
- `live`, `time` (seconds per round), `winner` (title for rank 1) and `lang` are attributes of this plugin, not of Eduskript.
- Each line between the tags is one round.

Who can play:

- **You** must be logged in as the **owner of the site** the page is published on. Only the site owner can start rounds; a co-author of the skript cannot.
- **Students** must be logged in and members of one of your classes. Logged-out visitors get the plugin's practice mode.

### 1. Before the game

You see the empty coordinate system, a class selector (if you have more than one class) and **Start game**. Students see *"Waiting for the start …"*.

![Teacher view before the game: class selector and Start game button](live-plugin-teacher-start.png)

### 2. A round

After **Start game** every student gets a three-second countdown, then the function and a timer bar. Students draw and press **Submit**; at the deadline, whatever is drawn is submitted automatically. Faster submissions get more points. Your view counts the submissions as they come in.

![Student view during a round: function, timer and the student's drawing](live-plugin-student-drawing.png)

### 3. The reveal

When the time is up, the correct graph appears with everyone's drawings in grey, and the ranking with each student's points for this round. Students only see the others' drawings after the deadline. Press **Next round** when the class is ready.

![Reveal on the teacher's screen: correct graph, all drawings, ranking](live-plugin-reveal.png)

### 4. The final ranking

After the last round, **Final ranking** ends the game. The winner's screen shows the title from `winner`. **New game** resets everything for the next class.

![Final screen of the winning student](live-plugin-final.png)

> [!tip] Project your screen
> Your view is made for the projector: big ranking, all drawings overlaid, no personal total. Students play on their own devices.

---

## For plugin authors: building a live mode

A live plugin needs four SDK calls. The full reference is in the developer guide chapter on Plugins; this is the pattern Parabelicus Maximus uses.

### The shared state: one value, written by the teacher

```javascript
// Teacher presses "Start game" / "Next round" / "Final ranking"
plugin.setShared({ g: Date.now(), r: 0, ph: 'draw', c: classId })   // g: game id, r: round, ph: phase
plugin.setShared(null)                                   // "New game"
```

`setShared` only succeeds for the site owner; for everyone else it returns `{ stored: false }`. The server stamps the write time, and everything else follows from the clock: countdown, drawing time, reveal. No second message is needed to end a round.

### Who am I, and what is the state?

```javascript
plugin.getResults({ value: 'score', limit: 100, payload: true }).then(function (r) {
  // r.isOwner  → show the teacher controls
  // r.member   → a student in one of the owner's classes; otherwise practice mode
  // r.shared   → { value: { g, r, ph }, at: <server ms> } or null
  // r.now      → server time; compute elapsed time from r.shared.at and r.now,
  //              never from the device clock (clocks in a classroom differ by seconds)
  // r.entries  → [{ rank, nickname, value, isSelf, payload }]
  // r.classes, r.classId → the owner can switch between classes
})
```

Put the class the teacher picked into the shared state (`plugin.setShared({ …, c: classId })`), and let students pass it on: `plugin.getResults({ classId: shared.c, … })`. Without it, a student in several of your classes gets the ranking of their newest class, which may not be the one playing.

### A student's result: a number plus a payload

```javascript
plugin.publish({ score: total }, { g: gameId, r: round, t: total, p: roundPoints, s: packedStrokes })
```

The number feeds rankings and [leaderboards](https://eduskript.org/en/components/gamification-leaderboards). The payload (at most 8000 characters of JSON) carries whatever the class should see afterwards, here the drawing. Rankings and the overlay are built from the payloads of the current game id, so an old game never mixes in.

### Reacting to changes

```javascript
plugin.onResultsChanged(function (info) {
  // info.shared: true = the teacher changed the state, false = a student published
  fetchState()
})
```

The realtime event can be missed when a connection drops. Also poll `getResults` every few seconds while waiting for the teacher.

### Switching it on

Read your own attribute and only start the live mode when the host supports it:

```javascript
plugin.onReady(function (c) {
  var live = c.config.live === '1' || c.config.live === 'true'
  if (live && plugin.setShared && plugin.onResultsChanged) startLiveMode()
  else startPracticeMode()
})
```

Name the attribute whatever you like; `live` is only Parabelicus Maximus's convention. Document it in the plugin description so teachers know it exists.

### Limits to design around

- **One state per embedding, for all classes of the site.** Two classes playing the same page at the same time share the round. Use the class selector only to choose whose submissions you see.
- **Payloads are readable from the moment they are published.** The plugin hides other drawings until the deadline, but a student with developer tools could read them early. Fine for a game, not for an exam.
- **Values come from the browser.** A student can forge a score. Use live games and leaderboards for motivation, not for grades.
- **Two embeddings of the same plugin on one page** need different `id` attributes, otherwise they share one state.
- Lists only work on personal sites (`eduskript.org/<your-page>`), because classes belong to them.

---

## Cheat sheet

| Goal | Syntax |
|------|--------|
| Run Parabelicus Maximus as a class game | `<plugin src="…/graph-zeichnen" share="class" live="1">…</plugin>` |
| Make any plugin live | Not possible by attribute; the plugin must implement a live mode |
| Teacher writes the round (plugin code) | `plugin.setShared(value)` |
| Read state, role and results (plugin code) | `plugin.getResults({ payload: true })` |
| Student submits (plugin code) | `plugin.publish({ score }, payload)` |
| React to changes (plugin code) | `plugin.onResultsChanged(cb)` |
