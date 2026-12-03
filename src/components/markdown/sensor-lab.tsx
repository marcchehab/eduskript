'use client'

/**
 * `<sensor-lab sensors="acc_g,gyro" />`: measure with a phone, get the raw data on the page.
 *
 * Shows a QR code with a random token. The phone opens /sensor/<token>?s=… (sensors preselected
 * from the attribute; students can change them there), taps Ready, and from then on measurements
 * start/stop on the phone or with the button here (commands relayed to the phone). Batches go
 * to /api/sensor/<token> and arrive here over SSE. No analysis: per sensor a live chart (axes toggle)
 * and a CSV download.
 *
 * Storage is client-only: runs live in this browser's localStorage per page path (best effort:
 * ~5 MB quota, a long multi-sensor run may not fit and is then kept in memory only). The token is
 * kept in sessionStorage so a reload keeps the phone paired.
 *
 * @see src/lib/sensor/sensors.ts, src/app/(app)/sensor/[token]/route.ts, src/app/api/sensor/[token]/route.ts
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Pencil, X } from 'lucide-react'
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog'
import { SENSORS, SENSOR_KEYS, parseSensorList, type Batch, type Row, type SensorKey, type SensorSpec } from '@/lib/sensor/sensors'

interface Run { id: number; started: number; name?: string; data: Partial<Record<SensorKey, Row[]>> }

const runName = (r: Run) => r.name || `Run ${r.id}`

// Per sensor and run; beyond this new rows are dropped (~28 min at 60 Hz).
const MAX_ROWS = 100_000
const COLORS = ['#e03131', '#2f9e44', '#1971c2', '#f08c00']
const TOKEN_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789'

/** Page → phone command via the relay; false if no phone page is listening. */
async function sendCommand(token: string, command: 'start' | 'stop' | 'hello'): Promise<boolean> {
  try {
    const r = await fetch(`/api/sensor/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ command }) })
    return r.ok && (await r.json()).listeners > 0
  } catch { return false }
}

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return Array.from(bytes, b => TOKEN_CHARS[b % TOKEN_CHARS.length]).join('')
}

export function SensorLab({ sensors }: { sensors?: string }) {
  const preset = parseSensorList(sensors)
  const [token, setToken] = useState<string | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [phoneUrl, setPhoneUrl] = useState('')
  const [connected, setConnected] = useState(false)
  // What the phone reports: none = never heard of it, off = page open but not armed.
  const [phone, setPhone] = useState<'none' | 'off' | 'ready' | 'recording'>('none')
  const live = phone === 'recording'
  const [cmdError, setCmdError] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  // Runs are mutated in place (appending ~120 rows per 500 ms); `tick` triggers the re-render.
  const runsRef = useRef<Run[]>([])
  const [, setTick] = useState(0)
  const [selId, setSelId] = useState<number | null>(null) // null = latest
  const [editId, setEditId] = useState<number | null>(null)
  // Shared by all charts of the shown run: hovered time (ms) and zoomed time span (null = whole run).
  const [hoverT, setHoverT] = useState<number | null>(null)
  const [view, setView] = useState<TimeRange | null>(null)
  const storeKey = useRef('')
  const presetKey = preset.join(',')

  useEffect(() => {
    storeKey.current = `sensor-lab:${location.pathname}`
    try {
      const saved = localStorage.getItem(storeKey.current)
      if (saved) runsRef.current = JSON.parse(saved) as Run[]
    } catch { /* corrupt or unavailable: start empty */ }
    let t = sessionStorage.getItem(`${storeKey.current}:token`)
    if (!t) { t = newToken(); sessionStorage.setItem(`${storeKey.current}:token`, t) }
    const url = `${location.origin}/sensor/${t}?s=${presetKey}`
    setToken(t); setPhoneUrl(url); setTick(n => n + 1)
    void import('qrcode').then(QR => QR.toDataURL(url, { margin: 1, width: 360 })).then(setQr).catch(() => setQr(null))
  }, [presetKey])

  const save = useCallback(() => {
    try { localStorage.setItem(storeKey.current, JSON.stringify(runsRef.current)); setSaveFailed(false) }
    catch { setSaveFailed(true) }
  }, [])

  useEffect(() => {
    if (!token) return
    const es = new EventSource(`/api/sensor/${token}`)
    // Ask an already-open phone for its state (reply: status ready/recording/off).
    es.onopen = () => { setConnected(true); void sendCommand(token, 'hello') }
    es.onerror = () => setConnected(false)
    es.onmessage = (msg) => {
      let ev: { type?: string; data?: Batch; status?: string }
      try { ev = JSON.parse(msg.data) } catch { return }
      if (ev.type !== 'data') return
      const st = ev.status
      if (st === 'ready' || st === 'off') { setPhone(st); return }
      if (st === 'recording') setPhone('recording')
      const hasRows = Object.values(ev.data ?? {}).some(r => r?.length)
      if (st !== 'start' && st !== 'stop' && !hasRows) return
      const runs = runsRef.current
      if (st === 'start' || !runs.length) {
        runs.push({ id: (runs.at(-1)?.id ?? 0) + 1, started: Date.now(), data: {} })
        setSelId(null)
      }
      // Late batches after 'stop' (POSTs can overtake each other) still belong to the last run.
      const run = runs[runs.length - 1]
      for (const [k, rows] of Object.entries(ev.data ?? {}) as [SensorKey, Row[]][]) {
        const arr = (run.data[k] ??= [])
        for (const r of rows) if (arr.length < MAX_ROWS) arr.push(r)
      }
      if (st === 'start') setPhone('recording')
      if (st === 'stop') { setPhone('ready'); save() }
      setTick(n => n + 1)
    }
    return () => es.close()
  }, [token, save])

  const runs = runsRef.current
  const run = (selId != null && runs.find(r => r.id === selId)) || runs.at(-1)
  const lastId = runs.at(-1)?.id
  const full = run ? fullRange(run) : null
  const shownId = run?.id
  useEffect(() => { setView(null) }, [shownId]) // zoom belongs to one run
  const changed = () => { save(); setTick(n => n + 1) }

  const deleteRun = (id: number) => {
    const i = runs.findIndex(r => r.id === id)
    if (i < 0) return
    runs.splice(i, 1)
    if (selId === id) setSelId(null)
    changed()
  }
  const renameRun = (id: number, name: string) => {
    const r = runs.find(x => x.id === id)
    if (r) { r.name = name.trim() || undefined; changed() }
    setEditId(null)
  }
  const clearAll = () => { runs.length = 0; setSelId(null); changed() }

  return (
    <div className="sensor-lab not-prose my-6 rounded-lg border border-border p-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="flex shrink-0 flex-col items-center gap-2 sm:w-44">
          {qr
            // eslint-disable-next-line @next/next/no-img-element -- data: URL, nothing to optimize
            ? <img src={qr} alt="QR code for the phone measurement page" className="h-40 w-40 rounded bg-white p-1" />
            : <div className="h-40 w-40 rounded bg-muted" />}
          <div className="text-center text-xs text-muted-foreground">
            Scan with your phone{phoneUrl && <> · <a href={phoneUrl} target="_blank" rel="noreferrer" className="underline">link</a></>}
          </div>
        </div>
        <div className="min-w-0 flex-1 text-sm">
          <div className="mb-2 text-muted-foreground">
            {!connected ? 'Connecting…'
              : live ? 'Measuring…'
              : phone === 'ready' ? 'Phone ready.'
              : 'Waiting for the phone. Scan the code, choose sensors, tap Ready.'}
          </div>
          {(phone === 'ready' || live) && token && (
            <button type="button"
              onClick={async () => setCmdError(!(await sendCommand(token, live ? 'stop' : 'start')))}
              className={`mb-3 rounded-md px-4 py-1.5 font-medium text-white ${live ? 'bg-orange-600 hover:bg-orange-700' : 'bg-blue-600 hover:bg-blue-700'}`}>
              {live ? 'Stop measurement' : 'Start measurement'}
            </button>
          )}
          {cmdError && <div className="mb-2 text-xs text-orange-600">The phone did not get the command. Is its page still open?</div>}
          {runs.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {runs.map(r => {
                const active = r.id === run?.id
                const isLive = live && r.id === lastId
                if (editId === r.id) {
                  return (
                    <input key={r.id} autoFocus defaultValue={runName(r)} maxLength={40}
                      className="w-36 rounded border border-primary bg-background px-2 py-0.5"
                      onBlur={e => renameRun(r.id, e.currentTarget.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') e.currentTarget.blur()
                        if (e.key === 'Escape') setEditId(null)
                      }} />
                  )
                }
                return (
                  <span key={r.id} className={`inline-flex items-center rounded border ${active ? 'border-primary bg-primary/10' : 'border-border'}`}>
                    <button type="button" onClick={() => setSelId(r.id === lastId ? null : r.id)} onDoubleClick={() => setEditId(r.id)}
                      title={`Started ${new Date(r.started).toLocaleString()} · double-click to rename`} className="py-0.5 pl-2 pr-1">
                      {runName(r)}{isLive && ' ●'}
                    </button>
                    {active && (
                      <button type="button" onClick={() => setEditId(r.id)} title="Rename" className="px-1 text-muted-foreground hover:text-foreground">
                        <Pencil className="h-3 w-3" />
                      </button>
                    )}
                    {!isLive && (
                      <button type="button" onClick={() => deleteRun(r.id)} title="Delete run" className="pl-0.5 pr-1.5 text-muted-foreground hover:text-destructive">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </span>
                )
              })}
              {!live && runs.length > 1 && (
                <ConfirmationDialog title="Delete all runs?" description={`All ${runs.length} runs on this page are deleted from this browser. Download CSV files first if you need them.`}
                  confirmText="Delete all" variant="destructive" onConfirm={clearAll}
                  trigger={<button type="button" className="ml-auto text-xs text-muted-foreground underline">clear all</button>} />
              )}
            </div>
          )}
          {saveFailed && <div className="mt-2 text-xs text-orange-600">Too much data to keep after a reload. Download the CSV files.</div>}
        </div>
      </div>
      {run && full && (
        <Overview key={run.id} run={run} full={full} view={view} setView={setView} hoverT={hoverT} />
      )}
      {run && full && SENSOR_KEYS.filter(k => run.data[k]?.length).map(k => (
        <SensorChart key={`${run.id}-${k}`} sensor={k} rows={run.data[k]!} fileBase={runName(run)}
          range={view ?? full} hoverT={hoverT} onHover={setHoverT} />
      ))}
    </div>
  )
}

interface ChartProps {
  sensor: SensorKey; rows: Row[]; fileBase: string
  range: TimeRange; hoverT: number | null; onHover: (t: number | null) => void
}

function SensorChart({ sensor, rows, fileBase, range, hoverT, onHover }: ChartProps) {
  const spec = SENSORS[sensor]
  const series = [...spec.cols, ...('magnitude' in spec && spec.magnitude ? ['|v|'] : [])]
  const [hidden, setHidden] = useState<Set<string>>(() => new Set('hidden' in spec ? spec.hidden : []))
  const cvRef = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const cv = cvRef.current
    if (!cv) return
    const ro = new ResizeObserver(() => setWidth(cv.clientWidth))
    ro.observe(cv)
    return () => ro.disconnect()
  }, [])

  const n = rows.length
  // Row under the shared cursor (null = show the latest row). Outside this sensor's data
  // (e.g. GPS started later) there is no row, rather than a far-away one.
  const tol = (range.t1 - range.t0) * 0.02
  const hover = hoverT == null || !n || hoverT < rows[0][0]! - tol || hoverT > rows[n - 1][0]! + tol ? null : nearestRow(rows, hoverT)
  useEffect(() => { drawChart(cvRef.current, rows, series, hidden, hover, range) }, [rows, n, series.length, hidden, width, hover, range.t0, range.t1]) // eslint-disable-line react-hooks/exhaustive-deps

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    onHover(range.t0 + ((e.clientX - rect.left - PAD.l) / (rect.width - PAD.l - PAD.r)) * (range.t1 - range.t0))
  }

  const last = rows[hover ?? n - 1]
  const toggle = (s: string) => setHidden(h => { const x = new Set(h); if (x.has(s)) x.delete(s); else x.add(s); return x })

  const downloadCsv = () => {
    const head = ['t (s)', ...spec.cols.map((c, i) => `${c} (${spec.units[i]})`)].join(',')
    const body = rows.map(r => [(r[0]! / 1000).toFixed(3), ...r.slice(1).map(v => (v == null ? '' : String(v)))].join(',')).join('\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([head + '\n' + body + '\n'], { type: 'text/csv' }))
    a.download = `${fileBase.toLowerCase().replace(/[^a-z0-9äöü]+/g, '-').replace(/^-|-$/g, '') || 'run'}-${sensor}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div className="mt-4 border-t border-border pt-3 text-sm">
      <div className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">{spec.label}</span>
        {series.map((s, i) => {
          const unit = i < spec.units.length ? spec.units[i] : spec.units[0]
          const v = i < spec.cols.length ? last?.[i + 1] : magnitude(last)
          return (
            <button key={s} type="button" onClick={() => toggle(s)} title="Show/hide in chart"
              className={`rounded px-1.5 font-mono text-xs tabular-nums ${hidden.has(s) ? 'opacity-40 line-through' : ''}`}
              style={{ color: COLORS[i] ?? 'currentColor' }}>
              {s} = {v == null ? '–' : v.toFixed(2)} {unit}
            </button>
          )
        })}
        <span className="ml-auto text-xs text-muted-foreground">{n} rows</span>
        <button type="button" onClick={downloadCsv} className="rounded border border-border px-2 py-0.5 text-xs">CSV</button>
      </div>
      <div>
        <canvas ref={cvRef} className="h-44 w-full cursor-crosshair touch-none" onPointerMove={onPointerMove} onPointerLeave={() => onHover(null)} />
      </div>
    </div>
  )
}

const DEG = 180 / Math.PI

/**
 * Curve for the overview strip: the tilt from horizontal, because that is what most phone
 * experiments change over time. From orientation: acos(cos β · cos γ); else from acc_g:
 * atan(|a_xy| / |a_z|) (only valid at rest); else the first sensor's |v| or first column.
 */
function overviewCurve(run: Run): { rows: Row[]; value: (r: Row) => number | null; label: string } | null {
  const o = run.data.orient, a = run.data.acc_g
  if (o?.length) return {
    rows: o, label: 'Tilt (°)',
    value: r => (r[2] == null || r[3] == null ? null : Math.acos(Math.cos(r[2] / DEG) * Math.cos(r[3] / DEG)) * DEG),
  }
  if (a?.length) return {
    rows: a, label: 'Tilt (°)',
    value: r => (r[1] == null || r[2] == null || r[3] == null ? null : Math.atan2(Math.hypot(r[1], r[2]), Math.abs(r[3])) * DEG),
  }
  const k = SENSOR_KEYS.find(x => run.data[x]?.length)
  if (!k) return null
  const spec: SensorSpec = SENSORS[k]
  return { rows: run.data[k]!, label: spec.label, value: r => (spec.magnitude ? magnitude(r) : r[1]) }
}

const OV_H = 48
const EDGE_PX = 6
const MIN_SPAN_MS = 100

/**
 * Whole-run strip above the charts. Drag = select a span (all charts zoom to it); drag the
 * selection's edges to resize, its middle to move; click outside it or double-click = whole run.
 */
function Overview({ run, full, view, setView, hoverT }: {
  run: Run; full: TimeRange; view: TimeRange | null; setView: (v: TimeRange | null) => void; hoverT: number | null
}) {
  const cvRef = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(0)
  const drag = useRef<{ mode: 'new' | 'a' | 'b' | 'move'; anchor: number; moved: boolean } | null>(null)
  const curve = overviewCurve(run)
  const n = curve?.rows.length ?? 0

  useEffect(() => {
    const cv = cvRef.current
    if (!cv) return
    const ro = new ResizeObserver(() => setWidth(cv.clientWidth))
    ro.observe(cv)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const cv = cvRef.current
    if (!cv || !curve) return
    const w = cv.clientWidth, h = cv.clientHeight
    if (!w || !h) return
    const dpr = Math.min(window.devicePixelRatio || 1, 3)
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr) }
    const ctx = cv.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const fg = getComputedStyle(cv).color || '#888'
    const X = (t: number) => PAD.l + ((t - full.t0) / (full.t1 - full.t0)) * (w - PAD.l - PAD.r)
    let lo = Infinity, hi = -Infinity
    for (const r of curve.rows) { const v = curve.value(r); if (v != null) { if (v < lo) lo = v; if (v > hi) hi = v } }
    if (!Number.isFinite(lo)) return
    // At least 2 units tall, so a phone lying still shows a flat line, not magnified noise.
    if (hi - lo < 2) { const m = (hi + lo) / 2; lo = m - 1; hi = m + 1 }
    const Y = (v: number) => h - 3 - ((v - lo) / (hi - lo)) * (h - 6)

    ctx.strokeStyle = fg; ctx.globalAlpha = 0.25; ctx.strokeRect(PAD.l + 0.5, 0.5, w - PAD.l - PAD.r - 1, h - 1)
    ctx.globalAlpha = 0.8; ctx.lineWidth = 1.2; ctx.beginPath()
    let started = false
    for (const r of curve.rows) {
      const v = curve.value(r)
      if (v == null) continue
      if (!started) { ctx.moveTo(X(r[0]!), Y(v)); started = true } else ctx.lineTo(X(r[0]!), Y(v))
    }
    ctx.stroke()
    ctx.globalAlpha = 0.7; ctx.fillStyle = fg; ctx.font = '11px system-ui, sans-serif'
    ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.fillText(`${hi.toFixed(0)}`, PAD.l - 4, 0)
    ctx.textBaseline = 'bottom'; ctx.fillText(`${lo.toFixed(0)}`, PAD.l - 4, h)
    ctx.globalAlpha = 1

    if (view) {
      const xa = X(view.t0), xb = X(view.t1)
      ctx.fillStyle = getComputedStyle(document.body).backgroundColor || '#fff'
      ctx.globalAlpha = 0.65
      ctx.fillRect(PAD.l, 0, xa - PAD.l, h); ctx.fillRect(xb, 0, w - PAD.r - xb, h)
      ctx.globalAlpha = 1; ctx.strokeStyle = '#1971c2'; ctx.lineWidth = 2
      ctx.beginPath(); ctx.moveTo(xa, 0); ctx.lineTo(xa, h); ctx.moveTo(xb, 0); ctx.lineTo(xb, h); ctx.stroke()
    }
    if (hoverT != null && hoverT >= full.t0 && hoverT <= full.t1) {
      ctx.strokeStyle = fg; ctx.globalAlpha = 0.6; ctx.lineWidth = 1
      ctx.beginPath(); ctx.moveTo(X(hoverT), 0); ctx.lineTo(X(hoverT), h); ctx.stroke(); ctx.globalAlpha = 1
    }
  }, [curve, n, full.t0, full.t1, view, hoverT, width])  

  if (!curve) return null

  const tAt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const t = full.t0 + ((e.clientX - rect.left - PAD.l) / (rect.width - PAD.l - PAD.r)) * (full.t1 - full.t0)
    return Math.min(full.t1, Math.max(full.t0, t))
  }
  const pxPerMs = (e: React.PointerEvent<HTMLCanvasElement>) => (e.currentTarget.clientWidth - PAD.l - PAD.r) / (full.t1 - full.t0)

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const t = tAt(e), edge = EDGE_PX / pxPerMs(e)
    if (view && Math.abs(t - view.t0) < edge) drag.current = { mode: 'a', anchor: t, moved: false }
    else if (view && Math.abs(t - view.t1) < edge) drag.current = { mode: 'b', anchor: t, moved: false }
    else if (view && t > view.t0 && t < view.t1) drag.current = { mode: 'move', anchor: t, moved: false }
    else drag.current = { mode: 'new', anchor: t, moved: false }
  }
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current
    if (!d) return
    const t = tAt(e)
    if (!d.moved && Math.abs(t - d.anchor) * pxPerMs(e) < 3) return
    d.moved = true
    if (d.mode === 'new') setView({ t0: Math.min(d.anchor, t), t1: Math.max(Math.max(d.anchor, t), Math.min(d.anchor, t) + MIN_SPAN_MS) })
    else if (d.mode === 'a' && view) setView({ t0: Math.min(t, view.t1 - MIN_SPAN_MS), t1: view.t1 })
    else if (d.mode === 'b' && view) setView({ t0: view.t0, t1: Math.max(t, view.t0 + MIN_SPAN_MS) })
    else if (d.mode === 'move' && view) {
      const span = view.t1 - view.t0
      const t0 = Math.min(full.t1 - span, Math.max(full.t0, view.t0 + t - d.anchor))
      d.anchor = t
      setView({ t0, t1: t0 + span })
    }
  }
  const onUp = () => {
    if (drag.current && !drag.current.moved && drag.current.mode === 'new') setView(null)
    drag.current = null
  }

  return (
    <div className="mt-4 border-t border-border pt-3 text-sm">
      <div className="mb-1 flex items-center gap-3 text-xs text-muted-foreground">
        <span>Overview: {curve.label} · drag to zoom</span>
        {view && (
          <>
            <span className="font-mono tabular-nums">{(view.t0 / 1000).toFixed(2)}–{(view.t1 / 1000).toFixed(2)} s</span>
            <button type="button" onClick={() => setView(null)} className="ml-auto rounded border border-border px-2 py-0.5 text-foreground">Reset zoom</button>
          </>
        )}
      </div>
      <canvas ref={cvRef} style={{ height: OV_H }} className="w-full cursor-ew-resize touch-none select-none"
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onDoubleClick={() => setView(null)} />
    </div>
  )
}

function magnitude(r: Row | undefined): number | null {
  if (!r || r[1] == null || r[2] == null || r[3] == null) return null
  return Math.hypot(r[1], r[2], r[3])
}

/**
 * Line chart of the visible series over t. Downsamples to min/max per pixel column, so spikes
 * stay visible: O(rows) per draw.
 */
const PAD = { l: 46, r: 8, t: 6, b: 20 }

interface TimeRange { t0: number; t1: number }

/** Whole run over all sensors: earliest to latest sample, at least 5 s. */
function fullRange(run: Run): TimeRange | null {
  let t0 = Infinity, t1 = -Infinity
  for (const rows of Object.values(run.data)) {
    if (!rows?.length) continue
    t0 = Math.min(t0, rows[0][0]!); t1 = Math.max(t1, rows[rows.length - 1][0]!)
  }
  return Number.isFinite(t0) ? { t0, t1: Math.max(t1, t0 + 5000) } : null
}

/** First index with t >= x (rows sorted by t): binary search, O(log n). */
function lowerBound(rows: Row[], x: number): number {
  let lo = 0, hi = rows.length
  while (lo < hi) { const m = (lo + hi) >> 1; if (rows[m][0]! < x) lo = m + 1; else hi = m }
  return lo
}

/** Index of the row closest to t (rows sorted by t): binary search, O(log n). */
function nearestRow(rows: Row[], t: number): number {
  let lo = 0, hi = rows.length - 1
  while (lo < hi) { const m = (lo + hi) >> 1; if (rows[m][0]! < t) lo = m + 1; else hi = m }
  return lo > 0 && t - rows[lo - 1][0]! < rows[lo][0]! - t ? lo - 1 : lo
}

function drawChart(cv: HTMLCanvasElement | null, rows: Row[], series: string[], hidden: Set<string>, hover: number | null, range: TimeRange) {
  if (!cv) return
  const w = cv.clientWidth, h = cv.clientHeight
  if (!w || !h) return
  const dpr = Math.min(window.devicePixelRatio || 1, 3)
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr) }
  const ctx = cv.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  if (!rows.length) return

  const value = (r: Row, si: number) => (series[si] === '|v|' ? magnitude(r) : r[si + 1])
  const visible = series.map((s, i) => i).filter(i => !hidden.has(series[i]))
  // Only rows inside the shown span (+1 on each side so lines reach the edges); y fits to them.
  const shown = rows.slice(Math.max(0, lowerBound(rows, range.t0) - 1), lowerBound(rows, range.t1) + 1)
  let lo = Infinity, hi = -Infinity
  for (const r of shown) for (const i of visible) { const v = value(r, i); if (v != null) { if (v < lo) lo = v; if (v > hi) hi = v } }
  if (!Number.isFinite(lo)) { lo = -1; hi = 1 }
  if (hi - lo < 1e-6) { lo -= 1; hi += 1 }
  const padV = (hi - lo) * 0.06; lo -= padV; hi += padV

  const pad = PAD
  const { t0, t1 } = range
  const X = (t: number) => pad.l + ((t - t0) / (t1 - t0)) * (w - pad.l - pad.r)
  const Y = (v: number) => h - pad.b - ((v - lo) / (hi - lo)) * (h - pad.t - pad.b)
  const fg = getComputedStyle(cv).color || '#888'

  ctx.font = '11px system-ui, sans-serif'; ctx.fillStyle = fg; ctx.strokeStyle = fg; ctx.lineWidth = 1
  const step = niceStep((hi - lo) / 4)
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle'
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    ctx.globalAlpha = Math.abs(v) < step / 2 ? 0.5 : 0.18
    ctx.beginPath(); ctx.moveTo(pad.l, Y(v)); ctx.lineTo(w - pad.r, Y(v)); ctx.stroke()
    ctx.globalAlpha = 0.7; ctx.fillText(fmtTick(v, step), pad.l - 4, Y(v))
  }
  const ts = niceStep((t1 - t0) / 1000 / 6)
  ctx.textAlign = 'center'; ctx.textBaseline = 'top'
  for (let s = Math.ceil(t0 / 1000 / ts) * ts; s <= t1 / 1000; s += ts) ctx.fillText(`${fmtTick(s, ts)} s`, X(s * 1000), h - pad.b + 4)
  ctx.globalAlpha = 1
  ctx.save()
  ctx.beginPath(); ctx.rect(pad.l, 0, w - pad.l - pad.r, h - pad.b); ctx.clip()

  const cols = Math.max(1, Math.floor(w - pad.l - pad.r))
  for (const si of visible) {
    ctx.strokeStyle = COLORS[si] ?? fg; ctx.lineWidth = 1.5; ctx.beginPath()
    let started = false, bucket: number | null = null, mn = 0, mx = 0
    const flush = () => {
      if (bucket == null) return
      const x = pad.l + bucket
      if (!started) { ctx.moveTo(x, Y(mn)); started = true } else ctx.lineTo(x, Y(mn))
      if (mx !== mn) ctx.lineTo(x, Y(mx))
    }
    for (const r of shown) {
      const v = value(r, si)
      if (v == null) continue
      const b = Math.max(-1, Math.min(cols + 1, Math.floor(X(r[0]!) - pad.l)))
      if (b !== bucket) { flush(); bucket = b; mn = mx = v } else { if (v < mn) mn = v; if (v > mx) mx = v }
    }
    flush()
    ctx.stroke()
  }
  ctx.restore()

  if (hover != null && rows[hover] && rows[hover][0]! >= t0 && rows[hover][0]! <= t1) {
    const x = X(rows[hover][0]!)
    ctx.strokeStyle = fg; ctx.globalAlpha = 0.6; ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, h - pad.b); ctx.stroke()
    ctx.globalAlpha = 1
    // Time label on the axis, over the tick labels (background = page colour behind the canvas).
    const label = `${(rows[hover][0]! / 1000).toFixed(3)} s`
    ctx.font = '11px ui-monospace, monospace'
    const lw = ctx.measureText(label).width + 8, lx = Math.min(Math.max(x - lw / 2, pad.l), w - pad.r - lw)
    ctx.fillStyle = getComputedStyle(document.body).backgroundColor || '#fff'
    ctx.fillRect(lx, h - pad.b + 1, lw, pad.b - 1)
    ctx.fillStyle = fg; ctx.textAlign = 'left'; ctx.textBaseline = 'top'
    ctx.fillText(label, lx + 4, h - pad.b + 4)
    for (const si of visible) {
      const v = value(rows[hover], si)
      if (v == null) continue
      ctx.fillStyle = COLORS[si] ?? fg
      ctx.beginPath(); ctx.arc(x, Y(v), 3, 0, Math.PI * 2); ctx.fill()
    }
  }
}

function niceStep(raw: number): number {
  if (!(raw > 0)) return 1
  const p = 10 ** Math.floor(Math.log10(raw)), f = raw / p
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p
}

function fmtTick(v: number, step: number): string {
  const d = Math.max(0, -Math.floor(Math.log10(step)))
  return (Math.abs(v) < step / 1e6 ? 0 : v).toFixed(d)
}
