import { describe, it, expect } from 'vitest'
import { findQuestionBlock, setAttr, setQuestionAttr, setAnswerCorrect, addAnswer } from '@/lib/quiz-source'

const PAGE = [
  '# Quiz', //                                         1
  '',
  '<question id="q1" type="single">', //               3
  'What is 2+2?',
  '<answer correct="true">4</answer>',
  '<answer feedback="is correct only in base 3">11</answer>',
  '</question>',
  '',
  '```markdown', //                                    9
  '<question id="example" type="single">',
  '<answer>X</answer>',
  '</question>',
  '```',
  '',
  '<question id="q2" type="multiple">', //             15
  '  <answer correct>A</answer>',
  '  <answer is="correct">B</answer>',
  '  <answer>C</answer>',
  '</question>',
].join('\n')

describe('setAttr', () => {
  it('sets, replaces and removes quoted and bare attributes', () => {
    expect(setAttr('<answer>', 'correct', 'true')).toBe('<answer correct="true">')
    expect(setAttr('<answer correct>', 'correct', 'true')).toBe('<answer correct="true">')
    expect(setAttr('<answer correct="false">', 'correct', null)).toBe('<answer>')
    expect(setAttr('<question id="a" type="single">', 'type', 'text')).toBe('<question id="a" type="text">')
    expect(setAttr('<x a="1" />', 'b', '2')).toBe('<x a="1" b="2" />')
  })

  it('does not touch text inside another attribute value', () => {
    expect(setAttr('<answer feedback="is correct here">', 'correct', null)).toBe('<answer feedback="is correct here">')
    expect(setAttr('<answer feedback="a > b">', 'correct', 'true')).toBe('<answer feedback="a > b" correct="true">')
  })
})

describe('findQuestionBlock', () => {
  it('finds the question on a line and counts its answers', () => {
    const b = findQuestionBlock(PAGE, 3)!
    expect(b.open).toBe('<question id="q1" type="single">')
    expect(b.answers).toHaveLength(2)
  })

  it('returns null for a line without a question or inside a fence', () => {
    expect(findQuestionBlock(PAGE, 1)).toBeNull()
    expect(findQuestionBlock(PAGE, 10)).toBeNull()
  })

  it('does not take <question-steps> for a question', () => {
    expect(findQuestionBlock('<question-steps>\n\n</question-steps>', 1)).toBeNull()
  })
})

describe('setQuestionAttr', () => {
  it('changes only the opening tag', () => {
    const out = setQuestionAttr(PAGE, 15, 'type', 'single')!
    expect(out).toContain('<question id="q2" type="single">')
    expect(out.replace('<question id="q2" type="single">', '<question id="q2" type="multiple">')).toBe(PAGE)
  })
})

describe('setAnswerCorrect', () => {
  it('marks one answer, multiple choice keeps the others', () => {
    const out = setAnswerCorrect(PAGE, 15, 2, true)!
    expect(out).toContain('  <answer correct="true">C</answer>')
    expect(out).toContain('  <answer correct>A</answer>')
  })

  it('unmarks an answer, including the legacy is="correct"', () => {
    const out = setAnswerCorrect(PAGE, 15, 1, false)!
    expect(out).toContain('  <answer>B</answer>')
  })

  it('single choice: marking one clears the others', () => {
    const out = setAnswerCorrect(PAGE, 3, 1, true, true)!
    expect(out).toContain('<answer>4</answer>')
    expect(out).toContain('<answer feedback="is correct only in base 3" correct="true">11</answer>')
    // The other question is untouched.
    expect(out).toContain('  <answer correct>A</answer>')
  })

  it('returns null for an index out of range', () => {
    expect(setAnswerCorrect(PAGE, 3, 5, true)).toBeNull()
  })
})

describe('addAnswer', () => {
  it('appends after the last answer with its indentation', () => {
    const out = addAnswer(PAGE, 15)!
    expect(out).toContain('  <answer>C</answer>\n  <answer>New answer</answer>\n</question>')
  })

  it('inserts before </question> when there are no answers', () => {
    const src = '<question id="t" type="single">\nPrompt\n</question>'
    expect(addAnswer(src, 1)).toBe('<question id="t" type="single">\nPrompt\n<answer>New answer</answer>\n</question>')
  })

  it('breaks a one-line question', () => {
    const src = '<question id="t"><answer>A</answer></question>'
    expect(addAnswer(src, 1)).toBe('<question id="t"><answer>A</answer>\n<answer>New answer</answer>\n</question>')
  })
})
