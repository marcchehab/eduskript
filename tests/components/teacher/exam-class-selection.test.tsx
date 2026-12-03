import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { TeacherClassProvider, useTeacherClass } from '@/contexts/teacher-class-context'
import { useExamClassSelection } from '@/components/teacher/use-exam-class-selection'

// Simulation finding (Machen 7): after a reload the exam page's class picker
// jumped back to the first unlocked class instead of the stored one. The child
// effect ran before the provider restored localStorage, and its fallback
// overwrote the stored value.

const params = { value: new URLSearchParams() }
vi.mock('next/navigation', () => ({ useSearchParams: () => params.value }))
vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { id: 't1', accountType: 'teacher' } }, status: 'authenticated' }),
}))
vi.mock('@/contexts/current-site-context', () => ({ useCurrentSite: () => ({ siteId: 'site-1' }) }))
vi.mock('@/hooks/use-site-access', () => ({ useSiteAccess: () => ({ canManage: true, isOwner: true }) }))

const classes = [
  { id: 'c-3b', name: '3b' },
  { id: 'c-e2e', name: 'E2E Class' },
]

function Probe() {
  useExamClassSelection(true, classes)
  const { selectedClass } = useTeacherClass()
  return <div data-testid="selected">{selectedClass?.name ?? 'none'}</div>
}

function mount() {
  return render(
    <TeacherClassProvider>
      <Probe />
    </TeacherClassProvider>
  )
}

beforeEach(() => {
  localStorage.clear()
  params.value = new URLSearchParams()
})

describe('exam class selection after reload', () => {
  it('keeps the stored class instead of falling back to the first one', () => {
    localStorage.setItem('eduskript-teacher-class', JSON.stringify({ id: 'c-e2e', name: 'E2E Class' }))
    mount()
    expect(screen.getByTestId('selected').textContent).toBe('E2E Class')
    expect(JSON.parse(localStorage.getItem('eduskript-teacher-class')!).id).toBe('c-e2e')
  })

  it('falls back to the first unlocked class when nothing is stored', () => {
    mount()
    expect(screen.getByTestId('selected').textContent).toBe('3b')
  })

  it('a ?classId= deep link wins over the stored class', () => {
    localStorage.setItem('eduskript-teacher-class', JSON.stringify({ id: 'c-3b', name: '3b' }))
    params.value = new URLSearchParams('classId=c-e2e')
    mount()
    expect(screen.getByTestId('selected').textContent).toBe('E2E Class')
  })
})
