# Classes and Students

Group your students into classes. Use classes to give different sections different access to the same content, run exams at different times, broadcast annotations live, and track per-student work — all while protecting student privacy by default.

---

## Creating a class

1. **Dashboard → Classes**
2. Click **+ New class**
3. Give it a name (e.g., "CS101 Fall 2026, Section A")
4. Get an **invite code** and a **join URL**

That's it. The class is live; students can join.

---

## How students enroll

Share the invite code or join URL. Students:

1. Visit the join URL (or paste the code into their dashboard)
2. Sign in (Google, GitHub, Microsoft, or email)
3. They're enrolled

Students appear in your class roster within seconds.

> [!tip] Codes work in person too
> The 6-character code can be shared on a slide ("Join with code XYZAB1"), in the lecture hall, in a Slack channel, on a printed handout. They're not secrets — they just need to be communicated.

---

## Class settings

| Setting | What it does |
|---------|--------------|
| **Name** | Display name for the class |
| **Invite code** | Unique 6-character code for joining (regenerable) |
| **Join URL** | Direct link that auto-fills the code |
| **Allow anonymous** | Let unauthenticated visitors access class content (use sparingly) |
| **Pre-authorized roster** | Bulk-import students by pseudonym (for institutional integrations) |

**Regenerate** the invite code if it leaks (an old student shares it after they've left, the URL ends up on Reddit, etc.). Old code stops working immediately.

---

## Student privacy — privacy by default

Eduskript is built for use in regulated educational settings (German Datenschutz especially). Student privacy is the default, not an afterthought:

- **No email required from students** — they sign in via OAuth, no email or other PII stored
- **Pseudonymous by default** — students appear under a hash-based pseudonym (e.g. `student_a4b8c2d1`)
- **Identity consent** — students explicitly opt-in to having their real name visible to you
- **No tracking across teachers** — a student in your class isn't visible to another teacher unless they're also in *that* teacher's class

What you can see by default (without identity consent):
- The student's pseudonym
- Whether they've visited each page
- Their code in editors, scoped per pseudonym
- Their annotations (if they've made any visible)

What you can NOT see without consent:
- Real name
- Email
- Other classes they're in
- Activity outside your class

When a student opts in to identity consent, you see their real name in the roster, alongside the pseudonym.

---

## Anonymous mode (whole-class)

For sensitive topics where you want students to participate without being identified to *each other*:

- **Allow anonymous** in class settings — students can join without authenticating at all
- They get a per-session pseudonym (e.g. `anonymous_3f8a`)
- Useful for: anonymous polling, sensitive discussion topics, demos without enrollment

Their work is saved per-session via cookies; closing the tab loses it. For graded work, students should sign in.

---

## Pre-authorized students (bulk import)

For institutional settings where you have a class roster in advance:

1. **Class settings → Pre-authorized roster → Upload CSV**
2. CSV format: one column `pseudonym` (whatever ID your institution uses)
3. When a student signs in matching that pseudonym, they're auto-enrolled

Useful for institutional SSO integrations where students are identified by an institutional ID rather than a self-chosen username.

---

## What you can see per student

For enrolled students, the class dashboard shows:

- **Pseudonym** (and real name if consented)
- **Last seen** — most recent activity timestamp
- **Pages visited** — which pages they've opened
- **Code work** — what they've written in editors (latest state)
- **Annotations** — what they've drawn (if they've made any visible)
- **Quiz / exercise results** — auto-graded scores from `python-check` and `<question>`
- **Submissions** — exam attempts with code snapshots

Click any student to drill into their per-page work.

---

## Multiple classes for the same student

A student can be in **multiple classes** simultaneously. The same lesson page behaves correctly in each context — annotations, exam state, and per-class unlocks are scoped per class.

This means:
- The same skript can be used across morning + afternoon sections
- An exam can have different open/closed states per class
- A teacher can run a course and a tutoring group on the same content with separate rosters

---

## Class Sites: a different structure per class

Teaching the same subject at different levels? A **Class Site** gives some of your classes their own sidebar on your site — other collections, other skripts, another order — while the URL stays the same.

1. **Dashboard → Site Builder**. The structure at the top is your **default structure**.
2. Below it, under **Class Sites**, enter a name (e.g. «4a Basics») and click **Add class site**. It starts as a copy of the default structure.
3. Click **Edit structure** (or pick it in the **Editing:** bar at the top) and build it exactly like the default one: drag collections and skripts from the library, reorder, remove.
4. Tick the classes that should see it.

What students see:

- **Logged-in students** of an assigned class see the class site's sidebar. Everyone else — visitors, students of other classes, you — sees the default structure.
- **A class has at most one class site.** Ticking a class that already belongs to another class site moves it.
- **A student in several classes** with different class sites gets the first one in your Class Sites list (use the arrows to reorder). They can switch under **My Classes → Site structure**; the choice is saved.
- **Only the sidebar differs.** The frontpage, page URLs, annotations, answers and exams are the same for all classes.
- **Nothing is hidden.** A page that is not in a student's class site still opens by its URL. A skript that only a class site shows is also reachable by URL for everyone — it just isn't in the default sidebar. If something must stay closed, keep it unpublished or make it an exam.
- **Collections are shared.** A class site lists collections, not copies: adding a skript to a collection changes it in every structure that shows the collection. For a different selection, create a separate collection.

> [!note] First paint
> The public page is cached and the same for everyone, so a student briefly sees the default sidebar before their class structure loads.

---

## Archiving classes

At semester end, archive a class to:
- Remove it from your dashboard's main list
- Keep historical data (pseudonyms, submissions, work) for reference
- Stop accepting new joins via the invite code

Archived classes are read-only — students retain access to view their work, but new submissions are blocked.

To fully delete a class (and all its student work), use **Class settings → Delete** — irreversible.

---

## Classes cheat sheet

| Goal | Where |
|------|-------|
| Create a class | Dashboard → Classes → New |
| Get invite code / join URL | Class detail → top toolbar |
| See student roster | Class detail → Students tab |
| Enable anonymous access | Class settings → Allow anonymous |
| Bulk-import roster | Class settings → Pre-authorized roster |
| See a student's work | Click the student in the roster |
| Regenerate the code | Class settings → Regenerate invite code |
| Archive at semester end | Class settings → Archive |
| Give a class its own structure | Site Builder → Class Sites |
| Pick a structure as a student | My Classes → Site structure |
