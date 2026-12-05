import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { TeacherClassProvider, useTeacherClass } from '@/contexts/teacher-class-context'

// The selected class is global per browser (localStorage). On another
// teacher's site the class-data APIs answer 403, so progress bars showed
// "Failed to load class responses". siteClass is null there.

const access = { isOwner: true }
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }))
vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { id: 't1', accountType: 'teacher' } }, status: 'authenticated' }),
}))
vi.mock('@/contexts/current-site-context', () => ({ useCurrentSite: () => ({ siteId: 'site-1' }) }))
vi.mock('@/hooks/use-site-access', () => ({ useSiteAccess: () => ({ canManage: access.isOwner, isOwner: access.isOwner }) }))

function Probe() {
  const { selectedClass, siteClass } = useTeacherClass()
  return <div data-testid="c">{`${selectedClass?.name ?? '-'}|${siteClass?.name ?? '-'}`}</div>
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('eduskript-teacher-class', JSON.stringify({ id: 'c1', name: '3b' }))
})

describe('siteClass', () => {
  it('is the selected class on an own site', () => {
    access.isOwner = true
    render(<TeacherClassProvider><Probe /></TeacherClassProvider>)
    expect(screen.getByTestId('c').textContent).toBe('3b|3b')
  })

  it('is null on a foreign site, the selection itself stays', () => {
    access.isOwner = false
    render(<TeacherClassProvider><Probe /></TeacherClassProvider>)
    expect(screen.getByTestId('c').textContent).toBe('3b|-')
  })
})
