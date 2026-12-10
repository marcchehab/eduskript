import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { VersionCardDisplay, formatVersionDateTime } from '@/components/public/code-editor/version-card-display'

describe('version card hover timestamp', () => {
  const createdAt = new Date(2026, 11, 10, 9, 7, 5).getTime()

  it('formats date and time including seconds', () => {
    const s = formatVersionDateTime(createdAt)
    expect(s).toContain('2026')
    expect(s).toMatch(/09:07:05|9:07:05/)
  })

  it('shows the full timestamp as title on the card', () => {
    const { container } = render(
      <VersionCardDisplay version={{ createdAt, label: 'Run', synced: true } as never} defaultLabel="v1" />,
    )
    expect(container.firstElementChild?.getAttribute('title')).toBe(formatVersionDateTime(createdAt))
  })
})
