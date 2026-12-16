import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/contexts/current-site-context', () => ({ useCurrentSite: () => ({ siteId: 's1' }) }))
vi.mock('@/hooks/use-realtime-events', () => ({ useRealtimeEvents: () => {} }))
vi.mock('@/lib/email-mapping-db', () => ({ getReverseMappingsForClass: () => Promise.resolve({}) }))

import { QuizProgressBar } from '@/components/markdown/quiz-progress-bar'

const student = (id: string, selected: number[] | null) => ({
  studentId: id, pseudonym: '', displayName: id,
  data: selected ? { selected, isSubmitted: true } : null,
  submittedAt: selected ? 1 : null,
})

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
    stats: { total: 4, correct: 0, partial: 0, wrong: 3, notAnswered: 1 },
    responses: [student('a', [0, 1]), student('b', [1]), student('c', [1, 2]), student('d', null)],
  }))))
})

describe('QuizProgressBar poll (choice question without a correct answer)', () => {
  it('counts votes per option and marks the winner', async () => {
    render(<QuizProgressBar classId="c1" className="G5" pageId="p" componentId="q" questionType="multiple"
      correctIndices={[]} options={['Tram', 'TWINT', 'Maps']} />)
    expect(await screen.findByText('TWINT')).toBeTruthy()
    const counts = ['Tram', 'TWINT', 'Maps'].map(l => screen.getByText(l).parentElement!.textContent)
    expect(counts).toEqual(['Tram1', 'TWINT3', 'Maps1'])
    expect(screen.getByText('TWINT').className).toContain('font-semibold')
    expect(screen.getByText('Tram').className).not.toContain('font-semibold')
    expect(screen.queryByText(/wrong/)).toBeNull()
  })

  it('keeps right/wrong for questions with a correct answer', async () => {
    render(<QuizProgressBar classId="c1" className="G5" pageId="p" componentId="q" questionType="single"
      correctIndices={[1]} options={['Tram', 'TWINT', 'Maps']} />)
    expect(await screen.findByText('3 wrong')).toBeTruthy()
    expect(screen.queryByText('Tram')).toBeNull()
  })
})
