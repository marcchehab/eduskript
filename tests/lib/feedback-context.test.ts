import { describe, it, expect } from 'vitest'
import { extractFeedbackContext, solutionFilename } from '@/lib/ai/feedback-context'

const PAGE = `# Algebra basics

Intro text.

## Exercise 1

Simplify $2x + 3x$.

<ai-feedback id="fb1" prompt="Check each step." />

More notes.

## Exercise 2

Solve $x^2 = 9$.

### Hints

A hint under an h3.

<ai-feedback id="fb2" prompt="Do not reveal the solution." />

## Exercise 3

Nothing here.
`

describe('extractFeedbackContext', () => {
  it('finds the tag by id and scopes from the preceding h2 down to the tag', () => {
    const ctx = extractFeedbackContext(PAGE, 'fb1')
    expect(ctx).not.toBeNull()
    expect(ctx!.prompt).toBe('Check each step.')
    expect(ctx!.sectionMarkdown).toContain('## Exercise 1')
    expect(ctx!.sectionMarkdown).toContain('Simplify $2x + 3x$.')
    expect(ctx!.sectionMarkdown).not.toContain('More notes.') // below the tag
    expect(ctx!.sectionMarkdown).not.toContain('Exercise 2')
    expect(ctx!.sectionMarkdown).not.toContain('Algebra basics')
  })

  it('does not treat h3 headings as boundaries', () => {
    const ctx = extractFeedbackContext(PAGE, 'fb2')
    expect(ctx!.prompt).toBe('Do not reveal the solution.')
    expect(ctx!.sectionMarkdown).toContain('## Exercise 2')
    expect(ctx!.sectionMarkdown).toContain('Solve $x^2 = 9$.')
    expect(ctx!.sectionMarkdown).toContain('### Hints')
    expect(ctx!.sectionMarkdown).toContain('A hint under an h3.')
    expect(ctx!.sectionMarkdown).not.toContain('Exercise 3')
  })

  it('gives each of several tags under one h2 only the text above it', () => {
    const page = [
      '## Hallo',
      '',
      'Erste Erklärung.',
      '',
      '<ai-feedback id="a" prompt="Prompt A." />',
      '',
      'Zweite Erklärung.',
      '',
      '<ai-feedback id="b" prompt="Prompt B." />',
      '',
      'Beispiel darunter.',
    ].join('\n')
    const a = extractFeedbackContext(page, 'a')!
    expect(a.prompt).toBe('Prompt A.')
    expect(a.sectionMarkdown).toBe('## Hallo\n\nErste Erklärung.')

    const b = extractFeedbackContext(page, 'b')!
    expect(b.prompt).toBe('Prompt B.')
    expect(b.sectionMarkdown).toContain('Erste Erklärung.')
    expect(b.sectionMarkdown).toContain('Zweite Erklärung.')
    expect(b.sectionMarkdown).not.toContain('Prompt A.')
    expect(b.sectionMarkdown).not.toContain('<ai-feedback')
    expect(b.sectionMarkdown).not.toContain('Beispiel darunter.')
  })

  it('removes the inner content of earlier paired ai-feedback blocks', () => {
    const page = '## S\n\n<ai-feedback id="a" prompt="A">\ninner\n</ai-feedback>\n\nText.\n\n<ai-feedback id="b" prompt="B" />'
    const ctx = extractFeedbackContext(page, 'b')!
    expect(ctx.sectionMarkdown).toContain('Text.')
    expect(ctx.sectionMarkdown).not.toContain('inner')
  })

  it('strips ai-feedback tags from the section markdown', () => {
    const ctx = extractFeedbackContext(PAGE, 'fb1')
    expect(ctx!.sectionMarkdown).not.toContain('<ai-feedback')
    expect(ctx!.sectionMarkdown).not.toContain('Check each step.')
  })

  it('falls back to the first tag when no id is given', () => {
    const ctx = extractFeedbackContext(PAGE)
    expect(ctx!.prompt).toBe('Check each step.')
  })

  it('selects the nth tag by feedbackIndex when no id is given', () => {
    expect(extractFeedbackContext(PAGE, null, 0)!.prompt).toBe('Check each step.')
    const ctx = extractFeedbackContext(PAGE, null, 1)
    expect(ctx!.prompt).toBe('Do not reveal the solution.')
    expect(ctx!.sectionMarkdown).toContain('### Hints')
    expect(extractFeedbackContext(PAGE, null, 5)).toBeNull()
  })

  it('id wins over index when both are given', () => {
    expect(extractFeedbackContext(PAGE, 'fb2', 0)!.prompt).toBe('Do not reveal the solution.')
  })

  it('returns null when the id does not match any tag', () => {
    expect(extractFeedbackContext(PAGE, 'nope')).toBeNull()
  })

  it('returns null when the page has no ai-feedback tag', () => {
    expect(extractFeedbackContext('# Just text\n\nHello.')).toBeNull()
  })

  it('ignores tags and headings inside code fences', () => {
    const page = [
      '## Real section',
      '',
      '```html',
      '<ai-feedback id="fake" prompt="in a fence" />',
      '## not a heading',
      '```',
      '',
      'Above the tag.',
      '',
      '<ai-feedback id="real" prompt="Real prompt." />',
      '',
      '## Next section',
    ].join('\n')
    const ctx = extractFeedbackContext(page, 'real')
    expect(ctx!.prompt).toBe('Real prompt.')
    expect(ctx!.sectionMarkdown).toContain('## Real section')
    expect(ctx!.sectionMarkdown).toContain('## not a heading') // fence content kept, not a boundary
    expect(ctx!.sectionMarkdown).not.toContain('## Next section')
    expect(extractFeedbackContext(page, 'fake')).toBeNull()
  })

  it('uses the page start when there is no heading above the tag', () => {
    const page = 'Some intro.\n\n<ai-feedback prompt="p" />\n\n## Later'
    const ctx = extractFeedbackContext(page)
    expect(ctx!.sectionMarkdown).toContain('Some intro.')
    expect(ctx!.sectionMarkdown).not.toContain('## Later')
  })

  it('handles a multi-line opening tag', () => {
    const page = '## S\n\n<ai-feedback id="ml"\n  prompt="Multi line." />\n'
    const ctx = extractFeedbackContext(page, 'ml')
    expect(ctx!.prompt).toBe('Multi line.')
  })

  it('returns the solution attribute, and null without one', () => {
    const page = '## S\n\n<excali src="task" />\n\n<ai-feedback id="a" solution="task-solution" prompt="p" />\n\n<ai-feedback id="b" prompt="q" />\n'
    expect(extractFeedbackContext(page, 'a')!.solution).toBe('task-solution')
    expect(extractFeedbackContext(page, 'b')!.solution).toBeNull()
  })

  it("keeps an earlier tag's solution out of a later tag's section markdown", () => {
    const page = '## S\n\n<ai-feedback solution="secret-1" />\n\n<ai-feedback id="later" />\n'
    const ctx = extractFeedbackContext(page, 'later')
    expect(ctx!.solution).toBeNull()
    expect(ctx!.sectionMarkdown).not.toContain('secret-1')
  })
})

describe('solutionFilename', () => {
  it('maps a bare name or .excalidraw name to the light SVG export', () => {
    expect(solutionFilename('forces')).toBe('forces.excalidraw.light.svg')
    expect(solutionFilename('forces.excalidraw')).toBe('forces.excalidraw.light.svg')
    expect(solutionFilename(' forces ')).toBe('forces.excalidraw.light.svg')
  })

  it('passes image files through unchanged', () => {
    expect(solutionFilename('solution.png')).toBe('solution.png')
    expect(solutionFilename('Solution.JPG')).toBe('Solution.JPG')
    expect(solutionFilename('diagram.svg')).toBe('diagram.svg')
  })
})

describe('extractFeedbackContext — example tags in callout code blocks', () => {
  // "Quelltext anzeigen" callouts quote the markdown, incl. the tag, inside a
  // "> ```" fence. That copy must not count as a tag, or the second real tag
  // gets the first one's prompt.
  const CALLOUT_PAGE = `## A

<ai-feedback prompt="first" />

> [!code]- Show source
> \`\`\`markdown
> <ai-feedback prompt="first" />
> \`\`\`

## B

<ai-feedback prompt="second" />
`

  it('resolves index 1 to the second real tag', () => {
    expect(extractFeedbackContext(CALLOUT_PAGE, null, 1)?.prompt).toBe('second')
  })
})

describe('points attribute', () => {
  it('reads points from the tag', () => {
    expect(extractFeedbackContext('# A\n\nTask\n\n<ai-feedback points="5" />', undefined, 0)?.points).toBe(5)
    expect(extractFeedbackContext('# A\n\nTask\n\n<ai-feedback />', undefined, 0)?.points).toBeNull()
  })
})

describe('linked <solution> blocks', () => {
  const page = [
    '## A',                                   // 0
    'Task A.',                                // 1
    '<solution title="Before">',              // 2
    'Pre $x=1$',                              // 3
    '</solution>',                            // 4
    '<ai-feedback id="a1" />',                // 5
    '<solution hidden>',                      // 6
    '![](a.png)',                             // 7
    '</solution>',                            // 8
    'Task A2.',                               // 9
    '<ai-feedback id="a2" />',                // 10
    '<solution title="A2">x = 2</solution>',  // 11
    '```',                                    // 12
    '<solution>in a fence</solution>',        // 13
    '```',                                    // 14
    '## B',                                   // 15
    '<solution>orphan, no tag in B</solution>', // 16
  ].join('\n')

  it('links solutions above the first tag and below each tag, per section', () => {
    const a1 = extractFeedbackContext(page, 'a1')!
    expect(a1.solutions.map((s) => [s.title, s.hidden, s.markdown])).toEqual([
      ['Before', false, 'Pre $x=1$'],
      [null, true, '![](a.png)'],
    ])
    const a2 = extractFeedbackContext(page, 'a2')!
    expect(a2.solutions.map((s) => s.markdown)).toEqual(['x = 2'])
  })

  it('removes solutions from the exercise text', () => {
    const a2 = extractFeedbackContext(page, 'a2')!
    expect(a2.sectionMarkdown).toContain('Task A.')
    expect(a2.sectionMarkdown).toContain('Task A2.')
    expect(a2.sectionMarkdown).not.toContain('Pre $x=1$')
    expect(a2.sectionMarkdown).not.toContain('a.png')
  })

  it('linkedSolutions matches the server for a tag line (editor gizmo)', async () => {
    const { linkedSolutions } = await import('@/lib/ai/feedback-context')
    expect(linkedSolutions(page, 10).map((s) => s.title)).toEqual(['A2'])
    expect(linkedSolutions(page, 5)).toHaveLength(2)
  })
})

describe('<assess> tags', () => {
  const page = [
    '## A1', // 0
    'Task one.', // 1
    '<assess points="2" />', // 2
    '## A2', // 3
    'Task two.', // 4
    '<assess ai points="3" prompt="Check it, ai is fine." />', // 5
    '<solution hidden>', // 6
    'x = 4', // 7
    '</solution>', // 8
    '## A3', // 9
    '<ai-feedback id="fb" prompt="p" />', // 10
    '<assess id="x" ai="false" />', // 11
  ].join('\n')

  it('counts assess and ai-feedback in one order, with the ai flag', () => {
    const a = extractFeedbackContext(page, null, 0)!
    expect(a.ai).toBe(false)
    expect(a.componentId).toBe('ai-feedback-idx0')
    expect(a.points).toBe(2)

    const b = extractFeedbackContext(page, null, 1)!
    expect(b.ai).toBe(true)
    expect(b.componentId).toBe('ai-feedback-idx1')
    expect(b.prompt).toBe('Check it, ai is fine.')
    expect(b.solutions.map((s) => s.markdown)).toEqual(['x = 4'])

    expect(extractFeedbackContext(page, 'fb')).toMatchObject({ ai: true, componentId: 'ai-feedback-fb' })
    expect(extractFeedbackContext(page, 'x')).toMatchObject({ ai: false, componentId: 'ai-feedback-x' })
  })

  it('does not take "ai" inside an attribute value as the switch', async () => {
    const { isAiTag } = await import('@/lib/ai/feedback-context')
    expect(isAiTag('<assess prompt="be fair ai" />')).toBe(false)
    expect(isAiTag('<assess ai/>')).toBe(true)
    expect(isAiTag('<assess points="2" ai>')).toBe(true)
  })

  it('finds a component\'s solutions by componentId', async () => {
    const { solutionsForComponent } = await import('@/lib/ai/feedback-context')
    expect(solutionsForComponent(page, 'ai-feedback-idx1').map((s) => s.hidden)).toEqual([true])
    expect(solutionsForComponent(page, 'ai-feedback-idx0')).toEqual([])
    expect(solutionsForComponent(page, 'ai-feedback-nope')).toEqual([])
  })

  it('strips other assess tags from the section text', () => {
    const md = '## A\nText\n<assess prompt="secret" />\nMore\n<assess ai />'
    const ctx = extractFeedbackContext(md, null, 1)!
    expect(ctx.sectionMarkdown).not.toContain('secret')
    expect(ctx.sectionMarkdown).toContain('More')
  })

  it('names the h3 part the tag sits under, keeping the h2 text as context', () => {
    const md = '## Aufgabe 1\nIntro\n### a)\nFirst\n<assess ai points="2" />\n### b)\nSecond\n```\n### not a heading\n```\n<assess ai points="2" />\n## Aufgabe 2\n<assess ai />'
    const a = extractFeedbackContext(md, null, 0)!
    const b = extractFeedbackContext(md, null, 1)!
    expect(a.part).toBe('a)')
    expect(b.part).toBe('b)')
    expect(b.sectionMarkdown).toContain('Intro')
    expect(b.sectionMarkdown).toContain('First')
    expect(extractFeedbackContext(md, null, 2)!.part).toBeNull()
  })
})
