import { useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import type { BayRow } from '../vision/rows'
import type { BayReading, Point, Quad } from '../vision/detect'

export interface MarkedBay {
  code: string
  polygon: Quad
  /** Not in the area yet. */
  fresh?: boolean
}

const middle = (polygon: Point[]): Point => [polygon.reduce((sum, p) => sum + p[0], 0) / polygon.length, polygon.reduce((sum, p) => sum + p[1], 0) / polygon.length]
const clamp = (value: number) => Math.min(1, Math.max(0, value))

/** The picture with every bay drawn over it. All positions are fractions of the picture, so any size works. */
export default function BayPhoto({
  children, ratio, bays, readings, rows, onRows, sweep,
}: {
  /** The picture or video itself, filling the frame. */
  children: ReactNode
  ratio: number
  bays: MarkedBay[]
  readings: Map<string, BayReading>
  /** Given while the bays are being marked: shows corner handles to drag. */
  rows?: BayRow[]
  onRows?: (rows: BayRow[]) => void
  /** Changes once per reading, to run the light across the picture. */
  sweep?: number | string
}) {
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{ row: number; corner: number } | null>(null)
  const w = 1000
  const h = w / ratio
  const line = (polygon: Point[]) => polygon.map(([x, y]) => `${(x * w).toFixed(1)},${(y * h).toFixed(1)}`).join(' ')

  const move = (event: ReactPointerEvent) => {
    const box = frame.current?.getBoundingClientRect()
    if (!drag.current || !box || !rows) return
    const { row, corner } = drag.current
    const to: Point = [clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height)]
    onRows?.(rows.map((item, i) => (i === row ? { ...item, corners: item.corners.map((point, k) => (k === corner ? to : point)) as Quad } : item)))
  }
  const nudge = (row: number, corner: number, dx: number, dy: number) =>
    onRows?.(rows!.map((item, i) => (i === row ? { ...item, corners: item.corners.map((p, k) => (k === corner ? [clamp(p[0] + dx), clamp(p[1] + dy)] : p)) as Quad } : item)))

  return (
    <div ref={frame} className="shot" style={{ aspectRatio: String(ratio) }} onPointerMove={move} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}>
      {children}
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={bays.map((bay) => `${bay.code} ${readings.get(bay.code) ? (readings.get(bay.code)!.occupied ? 'taken' : 'free') : 'not read'}`).join(', ')}>
        {bays.map((bay) => {
          const reading = readings.get(bay.code)
          const [x, y] = middle(bay.polygon)
          const size = Math.min(26, Math.max(13, (Math.max(...bay.polygon.map((p) => p[0])) - Math.min(...bay.polygon.map((p) => p[0]))) * w * 0.2))
          return (
            <g key={bay.code} data-state={bay.fresh ? 'new' : reading ? (reading.occupied ? 'taken' : 'free') : undefined}>
              <polygon points={line(bay.polygon)} />
              <text x={x * w} y={y * h} fontSize={size}>
                {bay.code}
              </text>
            </g>
          )
        })}
        {rows?.map((row, i) => <polygon key={i} className="shot-row" points={line(row.corners)} />)}
      </svg>
      {sweep !== undefined ? <i key={sweep} className="shot-sweep" aria-hidden /> : null}
      {rows?.flatMap((row, i) =>
        row.corners.map((point, k) => (
          <button
            key={`${i}-${k}`}
            type="button"
            className="shot-corner"
            aria-label={`Row ${i + 1}, ${['top left', 'top right', 'bottom right', 'bottom left'][k]} corner`}
            style={{ left: `${point[0] * 100}%`, top: `${point[1] * 100}%` }}
            onPointerDown={(event) => {
              event.preventDefault()
              event.currentTarget.focus()
              event.currentTarget.setPointerCapture(event.pointerId)
              drag.current = { row: i, corner: k }
            }}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 0.02 : 0.004
              const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key]
              if (!by) return
              event.preventDefault()
              nudge(i, k, by[0], by[1])
            }}
          />
        )),
      )}
    </div>
  )
}

