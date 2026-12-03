import { describe, it, expect } from 'vitest'
import { parseGradableComponents, extractComponentContext, sectionTotals, GRADABLE_KINDS } from '@/lib/scoring/components'

const fence = '```'

const md = `# Prüfung

## Teil 1

### Aufgabe 1 — Modulo (1 Punkt)

${fence}python
print(7 % 3)
${fence}

<question id="p1" type="text" points="1" showFeedback="false">
Was gibt dieses Programm aus?

${fence}expected
1
${fence}
</question>

### Aufgabe 3 — Wahl (2 Punkte)

<question id="q3" type="single" points="2">
<answer correct="true">A</answer>
<answer>B</answer>
</question>

## Teil 2

### Aufgabe 8 — Fläche (3 Punkte)

${fence}python editor exam id="a8"
def f():
    pass
${fence}

${fence}python-check for="a8" points="3"
assert f() == 1
${fence}
`

describe('parseGradableComponents', () => {
  it('enumerates questions + python-checks in document order with ids, types, points', () => {
    const comps = parseGradableComponents(md)
    expect(comps).toEqual([
      { componentId: 'quiz-p1', kind: 'quiz', questionType: 'text', maxPoints: 1, label: 'Aufgabe 1 — Modulo (1 Punkt)', section: 'Teil 1' },
      { componentId: 'quiz-q3', kind: 'quiz', questionType: 'single', maxPoints: 2, label: 'Aufgabe 3 — Wahl (2 Punkte)', section: 'Teil 1' },
      { componentId: 'python-check-a8', kind: 'python', maxPoints: 3, label: 'Aufgabe 8 — Fläche (3 Punkte)', section: 'Teil 2', checkCode: 'assert f() == 1', starterCode: 'def f():\n    pass' },
    ])
  })

  it('ignores plain code fences and <question> examples inside fences', () => {
    const sneaky = `${fence}markdown\n<question id="not-real" type="text" points="9">\n${fence}\n`
    expect(parseGradableComponents(sneaky)).toEqual([])
  })

  it('skips components without an explicit id', () => {
    const noId = `<question type="text" points="2">\nPrompt\n</question>`
    expect(parseGradableComponents(noId)).toEqual([])
  })

  it('defaults question type to multiple when unset', () => {
    const comps = parseGradableComponents(`<question id="x" points="1">\n<answer correct="true">A</answer>\n</question>`)
    expect(comps[0]).toMatchObject({ componentId: 'quiz-x', questionType: 'multiple' })
  })

  it('captures the python editor stub as the matching component starterCode', () => {
    const withStub = `### Aufgabe — doppelt
${fence}python editor id="e1code" points="4"
def doppelt(x):
    pass
${fence}
${fence}python-check for="e1code" points="4"
assert doppelt(2) == 4
${fence}`
    const py = parseGradableComponents(withStub).find((c) => c.componentId === 'python-check-e1code')
    expect(py?.starterCode).toContain('def doppelt(x):')
    expect(py?.starterCode).toContain('pass')
    expect(py?.checkCode).toContain('assert doppelt(2) == 4')
  })
})

describe('GRADABLE_KINDS table', () => {
  const all = `## Aufgabe 1

<question id="q1" type="single" points="2">
<answer correct="true">A</answer>
</question>

## Aufgabe 2

${fence}sql editor id="s1" db="shop.db" solution="SELECT name FROM t WHERE x = 'a'" points="3"
SELECT
${fence}

${fence}sql editor id="s-nopoints" db="shop.db" solution="SELECT 1"
${fence}

${fence}sql editor id="s-nosolution" db="shop.db" points="2"
${fence}

## Aufgabe 3

<plugin src="teacher/game" id="g1" points="4" />
<plugin src="teacher/other" points="1" />
<plugin src="teacher/ungraded" id="g2" />
`

  it('covers quiz, python, sql, plugin and assess', () => {
    expect(GRADABLE_KINDS.map((k) => k.kind).sort()).toEqual(['assess', 'plugin', 'python', 'quiz', 'sql'])
  })

  it('maps each kind to the runtime componentId, with max points and section', () => {
    expect(parseGradableComponents(all)).toEqual([
      { componentId: 'quiz-q1', kind: 'quiz', questionType: 'single', maxPoints: 2, label: 'Aufgabe 1', section: 'Aufgabe 1' },
      { componentId: 'sql-s1', kind: 'sql', maxPoints: 3, label: 'Aufgabe 2', section: 'Aufgabe 2' },
      { componentId: 'plugin-score-g1', kind: 'plugin', maxPoints: 4, label: 'Aufgabe 3', section: 'Aufgabe 3' },
      // No id: the runtime keys the score by src (plugin-container.tsx).
      { componentId: 'plugin-score-teacher/other', kind: 'plugin', maxPoints: 1, label: 'Aufgabe 3', section: 'Aufgabe 3' },
    ])
  })

  it('skips sql editors without solution or points and plugins without points', () => {
    const ids = parseGradableComponents(all).map((c) => c.componentId)
    expect(ids).not.toContain('sql-s-nopoints')
    expect(ids).not.toContain('sql-s-nosolution')
    expect(ids).not.toContain('plugin-score-g2')
  })

  it('does not treat a python editor as sql or a <plugin> inside a fence as gradable', () => {
    const md2 = `${fence}python editor id="p" points="2"\nprint(1)\n${fence}\n${fence}markdown\n<plugin src="a/b" id="x" points="3" />\n${fence}\n`
    expect(parseGradableComponents(md2)).toEqual([])
  })

  it('labels with the nearest heading but sections by the nearest h1/h2', () => {
    const md3 = `# Test\n\n## Aufgabe 1\n\n### a)\n\n<question id="a" points="1">\n</question>\n`
    expect(parseGradableComponents(md3)[0]).toMatchObject({ label: 'a)', section: 'Aufgabe 1' })
    expect(parseGradableComponents('<question id="b" points="1">\n</question>')[0].section).toBeUndefined()
  })
})

describe('sectionTotals', () => {
  it('sums earned and max per consecutive section, in order', () => {
    expect(sectionTotals([
      { section: 'Aufgabe 1', earned: 1, max: 2 },
      { section: 'Aufgabe 1', earned: 0.5, max: 1 },
      { section: 'Aufgabe 2', earned: 3, max: 3 },
    ])).toEqual([
      { section: 'Aufgabe 1', earned: 1.5, max: 3 },
      { section: 'Aufgabe 2', earned: 3, max: 3 },
    ])
  })

  it('groups components before any h1/h2 under null and rounds to 0.1', () => {
    expect(sectionTotals([
      { section: null, earned: 0.1, max: 1 },
      { earned: 0.2, max: 1 },
    ])).toEqual([{ section: null, earned: 0.3, max: 2 }])
  })

  it('starts a new entry when a section reappears later', () => {
    expect(sectionTotals([
      { section: 'A', earned: 1, max: 1 },
      { section: 'B', earned: 0, max: 1 },
      { section: 'A', earned: 1, max: 1 },
    ]).map((t) => t.section)).toEqual(['A', 'B', 'A'])
  })

  it('returns nothing for no components', () => {
    expect(sectionTotals([])).toEqual([])
  })
})

describe('extractComponentContext', () => {
  it('returns the h1/h2 section containing the component, excluding other parts', () => {
    const ctx = extractComponentContext(md, 'python-check-a8')
    expect(ctx).toContain('## Teil 2')
    expect(ctx).toContain('python-check for="a8"')
    // Part 1 (a different h2 section) must be excluded.
    expect(ctx).not.toContain('Teil 1')
    expect(ctx).not.toContain('Aufgabe 1 — Modulo')
  })

  it('keeps multiple h3 sub-parts under one h1/h2 together (shared exercise context)', () => {
    const f = '```'
    const multi = `## Aufgabe Roboter

Gemeinsamer Kontext für beide Teile.

### Teil a

${f}python editor id="ra" points="2"
def a():
    pass
${f}
${f}python-check for="ra" points="2"
assert a()
${f}

### Teil b

${f}python editor id="rb" points="2"
def b():
    pass
${f}
${f}python-check for="rb" points="2"
assert b()
${f}
`
    const ctx = extractComponentContext(multi, 'python-check-rb')
    // The shared intro and the sibling h3 sub-part both stay in context.
    expect(ctx).toContain('Gemeinsamer Kontext')
    expect(ctx).toContain('### Teil a')
    expect(ctx).toContain('### Teil b')
  })

  it('scopes to a quiz component by id', () => {
    const ctx = extractComponentContext(md, 'quiz-p1')
    expect(ctx).toContain('## Teil 1')
    expect(ctx).not.toContain('Teil 2')
  })

  // Pre-2026-06-22 rows still carry the `user-content-` clobber prefix (see the
  // header note in components.ts); grading them must still find the section.
  it('scopes to a quiz component by its legacy clobbered id', () => {
    const ctx = extractComponentContext(md, 'quiz-user-content-p1')
    expect(ctx).toContain('## Teil 1')
    expect(ctx).not.toContain('Teil 2')
  })

  it('returns null when the component is absent', () => {
    expect(extractComponentContext(md, 'python-check-nope')).toBeNull()
  })

  it('does not treat a # comment inside a code fence as a section boundary', () => {
    const f = '```'
    const withComment = `## Aufgabe

${f}python editor id="x" points="3"
def f():
    pass
# Zum Ausprobieren:
print(f())
${f}
${f}python-check for="x" points="3"
assert f()
${f}
`
    const ctx = extractComponentContext(withComment, 'python-check-x')
    // The fence comment must NOT split the section — the check stays in context.
    expect(ctx).toContain('# Zum Ausprobieren:')
    expect(ctx).toContain('python-check for="x"')
    expect(ctx).toContain('assert f()')
  })
})

describe('assess kind', () => {
  it('grades <assess points> and the <ai-feedback points> alias, keyed like ai-feedback.tsx', () => {
    const md = [
      '## A1',
      '<assess ai prompt="no points" />',
      '## A2',
      '<assess points="4" />',
      '## A3',
      '<ai-feedback id="fb" points="2" prompt="p" />',
      '```html',
      '<assess points="9" />',
      '```',
      '## A4',
      '<assess ai points="3" />',
    ].join('\n')
    const comps = parseGradableComponents(md)
    expect(comps.map((c) => [c.kind, c.componentId, c.maxPoints, c.section])).toEqual([
      ['assess', 'ai-feedback-idx1', 4, 'A2'],
      ['assess', 'ai-feedback-fb', 2, 'A3'],
      // idx3: the fenced example is not a tag; the first tag (no points) still counts.
      ['assess', 'ai-feedback-idx3', 3, 'A4'],
    ])
  })
})
