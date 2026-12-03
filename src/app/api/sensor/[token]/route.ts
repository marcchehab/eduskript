/**
 * Relay between a phone measuring with its sensors and the page showing `<sensor-lab>`.
 *
 * Two directions, both over this route:
 * - phone → page: POST {data, status?} (a batch every 500 ms while recording); the page listens
 *   with GET (SSE).
 * - page → phone: POST {command: start|stop|hello}; the phone listens with GET ?role=phone.
 *
 * In-process relay (a Map of listeners on globalThis), deliberately not the Postgres event bus:
 * ~100 phones × 2 POST/s would otherwise mean ~200 NOTIFYs/s. Consequence: it only works while
 * Eduskript runs as ONE server process (true on the VPS); with several instances phone and page
 * may hit different processes and the data never arrives. Nothing is stored server-side.
 *
 * No login on either side: the random token from the QR code is the only key. Anyone who knows it
 * can read and inject data for that one session; nothing else is reachable. No rate limit beyond
 * the body/row caps.
 *
 * @see src/lib/sensor/sensors.ts, src/components/markdown/sensor-lab.tsx
 */

import { NextRequest } from 'next/server'
import { SENSOR_TOKEN_RE, validateBatch } from '@/lib/sensor/sensors'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

interface RouteParams { params: Promise<{ token: string }> }

type Listener = (chunk: string) => void
// globalThis survives dev hot reloads, so POST and GET keep seeing the same map.
const g = globalThis as unknown as { __sensorRelay?: Map<string, Set<Listener>> }
const relay = (g.__sensorRelay ??= new Map<string, Set<Listener>>())

const MAX_BODY_BYTES = 64 * 1024
const STATUSES = new Set(['ready', 'start', 'stop', 'off', 'recording'])
const phoneChannel = (token: string) => `${token}:phone`
const MAX_STREAM_MS = 30 * 60 * 1000

export async function POST(request: NextRequest, { params }: RouteParams) {
  const { token } = await params
  if (!SENSOR_TOKEN_RE.test(token)) return new Response('Bad token', { status: 400 })
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return new Response('Too large', { status: 413 })

  let body: unknown
  try { body = await request.json() } catch { return new Response('Bad JSON', { status: 400 }) }
  const { data, status, command } = (body ?? {}) as { data?: unknown; status?: unknown; command?: unknown }

  if (command !== undefined) {
    if (command !== 'start' && command !== 'stop' && command !== 'hello') return new Response('Bad command', { status: 400 })
    const phones = relay.get(phoneChannel(token))
    if (phones?.size) {
      const chunk = `data: ${JSON.stringify({ type: 'command', command })}\n\n`
      for (const l of phones) l(chunk)
    }
    return Response.json({ listeners: phones?.size ?? 0 })
  }

  const batch = validateBatch(data ?? {})
  if (!batch) return new Response('Bad data', { status: 400 })
  const st = typeof status === 'string' && STATUSES.has(status) ? status : undefined

  const listeners = relay.get(token)
  if (listeners?.size) {
    const chunk = `data: ${JSON.stringify({ type: 'data', data: batch, ...(st ? { status: st } : {}) })}\n\n`
    for (const l of listeners) l(chunk)
  }
  // The phone shows "page not connected" when nobody listens.
  return Response.json({ listeners: listeners?.size ?? 0 })
}

export async function GET(request: NextRequest, { params }: RouteParams) {
  const { token } = await params
  if (!SENSOR_TOKEN_RE.test(token)) return new Response('Bad token', { status: 400 })
  const channel = request.nextUrl.searchParams.get('role') === 'phone' ? phoneChannel(token) : token

  const stream = new TransformStream()
  const writer = stream.writable.getWriter()
  const encoder = new TextEncoder()
  let active = true

  const send: Listener = (chunk) => { if (active) writer.write(encoder.encode(chunk)).catch(cleanup) }
  const ping = setInterval(() => send(': ping\n\n'), 25000)
  const lifetime = setTimeout(cleanup, MAX_STREAM_MS) // EventSource reconnects by itself

  function cleanup() {
    if (!active) return
    active = false
    clearInterval(ping)
    clearTimeout(lifetime)
    const set = relay.get(channel)
    set?.delete(send)
    if (set && !set.size) relay.delete(channel)
    writer.close().catch(() => {})
  }

  if (!relay.has(channel)) relay.set(channel, new Set())
  relay.get(channel)!.add(send)
  request.signal.addEventListener('abort', cleanup)
  send(`data: ${JSON.stringify({ type: 'connected' })}\n\n`)

  return new Response(stream.readable, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}
