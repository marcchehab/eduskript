import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'

const theme = vi.hoisted(() => ({ resolvedTheme: 'light' as string }))
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: theme.resolvedTheme, forcedTheme: undefined }) }))

const embed = vi.hoisted(() => vi.fn())
vi.mock('vega-embed', () => ({ default: embed }))

import { VegaLiteChart } from '@/components/markdown/vega-lite-chart'

const SPEC = JSON.stringify({ mark: 'bar', data: { url: 'data/pop.csv' } })

beforeEach(() => {
  theme.resolvedTheme = 'light'
  embed.mockReset()
  embed.mockResolvedValue({ finalize: vi.fn() })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('VegaLiteChart', () => {
  it('embeds an inline spec with resolved data urls, container width and the interpreter', async () => {
    render(<VegaLiteChart spec={SPEC} dataFiles={{ 'pop.csv': 'https://s3/x.csv?v=1' }} />)
    await waitFor(() => expect(embed).toHaveBeenCalledTimes(1))
    const [, spec, opts] = embed.mock.calls[0]
    expect(spec).toMatchObject({ mark: 'bar', data: { url: 'https://s3/x.csv?v=1' }, width: 'container' })
    expect(opts).toMatchObject({ ast: true, renderer: 'svg', actions: false, theme: undefined })
  })

  it('uses the dark theme in dark mode', async () => {
    theme.resolvedTheme = 'dark'
    render(<VegaLiteChart spec='{"mark":"bar"}' />)
    await waitFor(() => expect(embed).toHaveBeenCalled())
    expect(embed.mock.calls[0][2]).toMatchObject({ theme: 'dark' })
  })

  it('shows an error for invalid JSON', async () => {
    render(<VegaLiteChart spec='{"mark": bar}' />)
    expect(await screen.findByText(/Vega-Lite: invalid JSON/)).toBeTruthy()
    expect(embed).not.toHaveBeenCalled()
  })

  it('shows an error for a JSON value that is not an object', async () => {
    render(<VegaLiteChart spec='[1,2]' />)
    expect(await screen.findByText(/must be a JSON object/)).toBeTruthy()
  })

  it('shows an error for a spec file missing from the skript files', async () => {
    render(<VegaLiteChart spec="" srcName="charts/x.vl.json" />)
    expect(await screen.findByText('Vega-Lite: file not found in skript files — charts/x.vl.json')).toBeTruthy()
    expect(embed).not.toHaveBeenCalled()
  })

  it('shows an error for a data file missing from the skript files', async () => {
    render(<VegaLiteChart spec={SPEC} dataFiles={{}} />)
    expect(await screen.findByText(/data file not found in skript files — data\/pop.csv/)).toBeTruthy()
    expect(embed).not.toHaveBeenCalled()
  })

  it('fetches a spec file and names it in errors', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: async () => SPEC })
    vi.stubGlobal('fetch', fetchMock)
    render(<VegaLiteChart spec="" srcUrl="https://s3/s.json?v=2" srcName="s.vl.json" dataFiles={{ 'pop.csv': 'https://s3/p.csv' }} />)
    await waitFor(() => expect(embed).toHaveBeenCalled())
    expect(fetchMock).toHaveBeenCalledWith('https://s3/s.json?v=2')
    expect(embed.mock.calls[0][1]).toMatchObject({ data: { url: 'https://s3/p.csv' } })
  })

  it('reports an HTTP error for the spec file', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }))
    render(<VegaLiteChart spec="" srcUrl="https://s3/s.json" srcName="s.vl.json" />)
    expect(await screen.findByText('Vega-Lite: could not load s.vl.json (HTTP 404)')).toBeTruthy()
  })

  it('shows a vega error and recovers once the spec is fixed', async () => {
    embed.mockRejectedValueOnce(new Error('Invalid specification'))
    const { rerender } = render(<VegaLiteChart spec='{"mark":"nope"}' />)
    expect(await screen.findByText('Invalid specification')).toBeTruthy()
    rerender(<VegaLiteChart spec='{"mark":"bar"}' />)
    await waitFor(() => expect(screen.queryByText('Invalid specification')).toBeNull())
    expect(embed).toHaveBeenCalledTimes(2)
  })

  it('removes its tooltip element and finalizes the view on unmount', async () => {
    const finalize = vi.fn()
    embed.mockResolvedValue({ finalize })
    const { unmount } = render(<VegaLiteChart spec='{"mark":"bar"}' />)
    await waitFor(() => expect(embed).toHaveBeenCalled())
    await waitFor(() => expect(document.querySelector('.vega-lite-chart')?.getAttribute('aria-busy')).toBe('false'))
    expect(document.querySelectorAll('.vega-lite-tooltip')).toHaveLength(1)
    unmount()
    expect(document.querySelectorAll('.vega-lite-tooltip')).toHaveLength(0)
    expect(finalize).toHaveBeenCalled()
  })
})
